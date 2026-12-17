using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Dispatch;
using RideSharing.Application.DTOs.Geo;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.Geo;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class LiveDispatchService : ILiveDispatchService
{
    private class SessionState
    {
        public string SessionId { get; set; } = string.Empty;
        public Guid PassengerId { get; set; }
        public string PassengerName { get; set; } = string.Empty;
        public string PassengerGender { get; set; } = "PreferNotToSay";
        public LiveDispatchRequest Request { get; set; } = null!;
        public List<DispatchCandidateDto> Candidates { get; set; } = new();
        public int CurrentDriverIndex { get; set; } = 0;
        public int SecondsRemaining { get; set; } = 30;
        public string Status { get; set; } = "Searching"; // Searching, Accepted, Declined, TimedOut, Cancelled
        public Guid? AcceptedRideId { get; set; }
        public DispatchCandidateDto? AcceptedDriver { get; set; }
        public string? BoardingOtp { get; set; }
        public CancellationTokenSource? Cts { get; set; }
        public TaskCompletionSource<bool>? StepTcs { get; set; }
    }

    private static readonly ConcurrentDictionary<string, SessionState> _sessions = new();
    private readonly IServiceProvider _serviceProvider;
    private readonly IHubContext<RideHub> _hub;
    private readonly IRouteCorridorMatcher _corridorMatcher;
    private readonly ILogger<LiveDispatchService> _logger;

    public LiveDispatchService(
        IServiceProvider serviceProvider,
        IHubContext<RideHub> hub,
        IRouteCorridorMatcher corridorMatcher,
        ILogger<LiveDispatchService> logger)
    {
        _serviceProvider = serviceProvider;
        _hub = hub;
        _corridorMatcher = corridorMatcher;
        _logger = logger;
    }

    public async Task<ApiResponse<DispatchSessionStatusDto>> StartDispatchAsync(Guid passengerId, LiveDispatchRequest req, CancellationToken ct = default)
    {
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RideSharingDbContext>();

        var passenger = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == passengerId, ct);
        if (passenger?.WomenOnlyPreference == true && !RideSharing.Application.Common.WomenOnlyPolicy.IsWomenOnlyText(req.GenderPreference))
        {
            req.GenderPreference = "FemaleOnly";
        }
        if (RideSharing.Application.Common.WomenOnlyPolicy.IsWomenOnlyText(req.GenderPreference) &&
            !RideSharing.Application.Common.WomenOnlyPolicy.IsVerifiedFemale(passenger?.Gender))
        {
            return ApiResponse<DispatchSessionStatusDto>.FailureResponse("Women Only ride matching is only available for female accounts.");
        }
        var passengerName = passenger != null ? $"{passenger.FirstName} {passenger.LastName}".Trim() : "Passenger";
        var pGender = passenger?.Gender == Gender.Female ? "Female" : (passenger?.Gender == Gender.Male ? "Male" : "PreferNotToSay");

        // Persist pending RideRequest immediately so /driver/requests always sees it on refresh or late open
        var pLatInit = req.PickupLat != 0 ? req.PickupLat : 33.6625;
        var pLngInit = req.PickupLng != 0 ? req.PickupLng : 73.0844;
        var dLatInit = req.DropoffLat != 0 ? req.DropoffLat : 33.6685;
        var dLngInit = req.DropoffLng != 0 ? req.DropoffLng : 73.0748;
        var pAddrInit = string.IsNullOrWhiteSpace(req.PickupAddress) ? "Pickup, Islamabad" : req.PickupAddress.Trim();
        var dAddrInit = string.IsNullOrWhiteSpace(req.DropoffAddress) ? "Destination, Islamabad" : req.DropoffAddress.Trim();

        if (RideSharing.Application.Common.ServiceAreaValidator.IsSameLocation(
                pLatInit, pLngInit, pAddrInit, dLatInit, dLngInit, dAddrInit))
        {
            return ApiResponse<DispatchSessionStatusDto>.FailureResponse(
                RideSharing.Application.Common.ServiceAreaValidator.SameLocationMessage);
        }

        // Supersede any older identical Open request from the same passenger so retries do not create duplicates
        var oldOpenSame = await db.RideRequests
            .Include(r => r.Route)
            .Where(r => r.UserId == passengerId && r.Status == RideRequestStatus.Open && !r.IsDeleted &&
                        r.Route != null &&
                        r.Route.SourceAddress == pAddrInit &&
                        r.Route.DestinationAddress == dAddrInit)
            .ToListAsync(ct);
        foreach (var oldReq in oldOpenSame)
        {
            oldReq.Status = RideRequestStatus.Cancelled;
            oldReq.UpdatedAt = DateTime.UtcNow;
        }

        var distKmInit = Math.Round(Math.Max(1.0, HaversineDistanceKm(pLatInit, pLngInit, dLatInit, dLngInit) * 1.25), 1);

        var paxRoute = new RideSharing.Domain.Entities.Route
        {
            Id = Guid.NewGuid(),
            UserId = passengerId,
            SourceAddress = pAddrInit,
            SourceLatitude = (decimal)pLatInit,
            SourceLongitude = (decimal)pLngInit,
            DestinationAddress = dAddrInit,
            DestinationLatitude = (decimal)dLatInit,
            DestinationLongitude = (decimal)dLngInit,
            DistanceKm = distKmInit,
            DurationMinutes = (int)Math.Max(5, Math.Round(distKmInit * 2.5)),
            IsDriverRoute = false,
            IsActive = true,
            CreatedAt = DateTime.UtcNow
        };
        db.Routes.Add(paxRoute);

        var paxRequest = new RideRequest
        {
            Id = Guid.NewGuid(),
            UserId = passengerId,
            RouteId = paxRoute.Id,
            TravelDate = DateOnly.FromDateTime(DateTime.UtcNow),
            PreferredDepartureTime = TimeOnly.FromDateTime(DateTime.UtcNow),
            SeatsNeeded = Math.Max(1, req.Seats),
            GenderPreference = RideSharing.Application.Common.WomenOnlyPolicy.ParseGenderPreference(req.GenderPreference, passenger?.WomenOnlyPreference ?? false),
            TimeToleranceMinutes = 30,
            Status = RideRequestStatus.Open,
            Notes = $"PaymentMethod:{req.PaymentMethod}",
            CreatedAt = DateTime.UtcNow
        };
        db.RideRequests.Add(paxRequest);
        await db.SaveChangesAsync(ct);

        var sysSettings = await db.SystemSettings.AsNoTracking().FirstOrDefaultAsync(ct);
        var defaultRadius = sysSettings?.SearchRadiusKm > 0 ? sysSettings.SearchRadiusKm : 6.0;
        var radius = req.RadiusKm > 0 ? req.RadiusKm : defaultRadius;
        var pLat = req.PickupLat != 0 ? req.PickupLat : 33.6625;
        var pLng = req.PickupLng != 0 ? req.PickupLng : 73.0844;

        // Query candidates matching corridor & forward direction within search radius
        var candidates = await BuildCandidateDriversAsync(
            db, pLat, pLng, req.DropoffLat, req.DropoffLng, radius,
            req.GenderPreference, Math.Max(1, req.Seats), passenger?.Gender ?? Gender.PreferNotToSay, passenger?.WomenOnlyPreference ?? false, ct);

        var sessionId = $"disp-{Guid.NewGuid():N}";
        var session = new SessionState
        {
            SessionId = sessionId,
            PassengerId = passengerId,
            PassengerName = passengerName,
            PassengerGender = pGender,
            Request = req,
            Candidates = candidates,
            CurrentDriverIndex = 0,
            SecondsRemaining = 30,
            Status = candidates.Count > 0 ? "Searching" : "TimedOut",
            Cts = new CancellationTokenSource()
        };

        _sessions[sessionId] = session;

        if (candidates.Count > 0)
        {
            foreach (var cand in candidates)
            {
                var previewOffer = new
                {
                    id = paxRequest.Id,
                    requestId = paxRequest.Id,
                    sessionId,
                    passengerId,
                    passengerName,
                    pickupAddress = req.PickupAddress,
                    dropoffAddress = req.DropoffAddress,
                    pickupLat = req.PickupLat,
                    pickupLng = req.PickupLng,
                    dropoffLat = req.DropoffLat,
                    dropoffLng = req.DropoffLng,
                    estimatedFare = req.EstimatedFare > 0 ? req.EstimatedFare : 185m,
                    distanceKm = cand.DistanceKm,
                    seats = req.Seats,
                    paymentMethod = req.PaymentMethod,
                    genderPreference = req.GenderPreference,
                    passengerGender = pGender,
                    rating = 5.0,
                    isOnActiveRoute = true,
                    showPopup = cand.AvailableSeats > 0,
                    expiresAtUtc = DateTime.UtcNow.AddSeconds(60)
                };
                _ = _hub.Clients.Group(RideHub.UserGroup(cand.DriverId)).SendAsync("PassengerRequestReceived", previewOffer, ct);
                _ = _hub.Clients.Group(RideHub.DriverUserGroup(cand.DriverId)).SendAsync("PassengerRequestReceived", previewOffer, ct);
                _ = _hub.Clients.Group(RideHub.UserGroup(cand.DriverId)).SendAsync("RideRequestReceived", previewOffer, ct);
                _ = _hub.Clients.Group(RideHub.DriverUserGroup(cand.DriverId)).SendAsync("RideRequestReceived", previewOffer, ct);
            }

            // Start background cascade loop
            _ = Task.Run(() => RunCascadeLoopAsync(sessionId), CancellationToken.None);
        }

        return ApiResponse<DispatchSessionStatusDto>.SuccessResponse(MapStatusDto(session), "Dispatch session started.");
    }

    public Task<ApiResponse<DispatchSessionStatusDto>> GetSessionStatusAsync(string sessionId, CancellationToken ct = default)
    {
        if (!_sessions.TryGetValue(sessionId, out var session))
        {
            return Task.FromResult(ApiResponse<DispatchSessionStatusDto>.FailureResponse("Dispatch session not found."));
        }

        return Task.FromResult(ApiResponse<DispatchSessionStatusDto>.SuccessResponse(MapStatusDto(session)));
    }

    public async Task<ApiResponse<object>> AcceptOfferAsync(string sessionId, Guid driverId, CancellationToken ct = default)
    {
        if (!_sessions.TryGetValue(sessionId, out var session))
        {
            if (sessionId.StartsWith("demo-", StringComparison.OrdinalIgnoreCase))
            {
                session = new SessionState
                {
                    SessionId = sessionId,
                    PassengerId = Guid.NewGuid(),
                    PassengerName = sessionId.Contains("2") ? "Hamza Abbasi" : "Fatima Zahra",
                    Status = "Searching",
                    CurrentDriverIndex = 0,
                    Request = new LiveDispatchRequest
                    {
                        PickupAddress = sessionId.Contains("2") ? "Faizabad Bus Terminal, Islamabad" : "I-8/4 Street 12, Islamabad",
                        DropoffAddress = sessionId.Contains("2") ? "Zero Point Interchange, Islamabad" : "Blue Area, Islamabad",
                        Seats = 1,
                        PaymentMethod = sessionId.Contains("2") ? "Cash" : "Online payment",
                        EstimatedFare = sessionId.Contains("2") ? 160m : 210m
                    },
                    Candidates = new List<DispatchCandidateDto>
                    {
                        new DispatchCandidateDto { DriverId = driverId, DriverName = "Driver" }
                    }
                };
                _sessions[sessionId] = session;
            }
            else
            {
                return ApiResponse<object>.FailureResponse("Dispatch session not found or expired.");
            }
        }

        if (session.Status != "Searching")
            return ApiResponse<object>.FailureResponse($"Cannot accept offer in '{session.Status}' state.");

        var currentCandidate = session.Candidates.FirstOrDefault(c => c.DriverId == driverId)
            ?? session.Candidates.ElementAtOrDefault(session.CurrentDriverIndex);
        if (currentCandidate == null || currentCandidate.DriverId != driverId)
            return ApiResponse<object>.FailureResponse("This offer is no longer assigned to you.");

        // Lock session to Accepted
        // Create ride in DB
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RideSharingDbContext>();

        var driverProfile = await db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driverId && !p.IsDeleted, ct);
        if (driverProfile != null && !driverProfile.IsAvailable)
        {
            return ApiResponse<object>.FailureResponse("DRIVER_OFFLINE: You are currently Offline. Go Online to accept rides.");
        }

        var driverUser = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == driverId && !u.IsDeleted, ct);
        var paxGenderUser = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == session.PassengerId && !u.IsDeleted, ct);
        var activeTrip = await db.DriverTrips.AsNoTracking()
            .Where(t => t.DriverId == driverId && !t.IsDeleted &&
                        (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
            .OrderByDescending(t => t.CreatedAt)
            .FirstOrDefaultAsync(ct);

        string? acceptCorridorGenderFilter = null;
        if (driverProfile != null && !string.IsNullOrWhiteSpace(driverProfile.PreferredCorridor))
        {
            try
            {
                using var gfDoc = System.Text.Json.JsonDocument.Parse(driverProfile.PreferredCorridor);
                if (gfDoc.RootElement.TryGetProperty("genderFilter", out var gfProp))
                    acceptCorridorGenderFilter = gfProp.GetString();
            }
            catch { }
        }

        var genderEval = RideSharing.Application.Common.WomenOnlyPolicy.Evaluate(
            paxGenderUser?.Gender,
            RideSharing.Application.Common.WomenOnlyPolicy.ParseGenderPreference(session.Request.GenderPreference, paxGenderUser?.WomenOnlyPreference ?? false),
            paxGenderUser?.WomenOnlyPreference ?? false,
            driverUser?.Gender,
            activeTrip?.PassengerGenderPreference ?? PassengerGenderPreference.Anyone,
            driverProfile?.AllowedGender ?? GenderPreference.Any,
            driverUser?.WomenOnlyPreference ?? false,
            acceptCorridorGenderFilter);

        if (!genderEval.IsEligible)
        {
            return ApiResponse<object>.FailureResponse($"WOMEN_ONLY_RESTRICTION: {genderEval.RejectionReason}");
        }

        session.Status = "Accepted";
        session.AcceptedDriver = currentCandidate;
        session.BoardingOtp = new Random().Next(1000, 9999).ToString();

        // Check wallet before accepting offer
        var walletService = scope.ServiceProvider.GetRequiredService<IDriverWalletService>();
        decimal estFare = session.Request.EstimatedFare > 0 ? session.Request.EstimatedFare : 180m;
        decimal requiredCommission = Math.Round(estFare * 0.05m, 2);
        var (canAccept, errorCode, errorMsg) = await walletService.CanDriverAcceptRideAsync(driverId, requiredCommission, ct);
        if (!canAccept)
        {
            return ApiResponse<object>.FailureResponse(errorMsg ?? "WALLET_INSUFFICIENT: Wallet balance is insufficient to accept this ride. Please recharge via EasyPaisa.");
        }
        int availableSeats = 4;
        int totalSeats = 4;
        string viaLabel = "Via Islamabad Expressway · Faizabad";
        var bookedRidersList = new List<Dictionary<string, object>>();

        if (driverProfile != null && !string.IsNullOrWhiteSpace(driverProfile.PreferredCorridor))
        {
            try
            {
                var doc = System.Text.Json.JsonDocument.Parse(driverProfile.PreferredCorridor);
                if (doc.RootElement.TryGetProperty("seats", out var sp)) availableSeats = sp.GetInt32();
                else if (doc.RootElement.TryGetProperty("availableSeats", out var asp)) availableSeats = asp.GetInt32();
                if (doc.RootElement.TryGetProperty("totalSeats", out var tsp)) totalSeats = tsp.GetInt32();
                if (doc.RootElement.TryGetProperty("selectedViaRouteLabel", out var vlp)) viaLabel = vlp.GetString() ?? viaLabel;
                if (doc.RootElement.TryGetProperty("bookedRiders", out var brp) && brp.ValueKind == System.Text.Json.JsonValueKind.Array)
                {
                    foreach (var el in brp.EnumerateArray())
                    {
                        var item = System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, object>>(el.GetRawText());
                        if (item != null) bookedRidersList.Add(item);
                    }
                }
            }
            catch { }
        }

        // Enforce seat limit validation (CHANGE 4)
        // Enforce Part B: Remaining Seat Lock (authoritative backend check)
        var hasSeatLock = await db.Rides.AsNoTracking()
            .AnyAsync(r => !r.IsDeleted && r.RemainingSeatsLocked &&
                           (r.Status == RideStatus.Confirmed || r.Status == RideStatus.DriverArriving ||
                            r.Status == RideStatus.DriverArrived || r.Status == RideStatus.InProgress) &&
                           r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted), ct);
        if (hasSeatLock)
            return ApiResponse<object>.FailureResponse("Remaining seats are temporarily locked by an active shared-journey agreement.");

        if (session.Request.Seats > availableSeats)
        {
            session.Status = "Searching";
            return ApiResponse<object>.FailureResponse("Not enough seats remaining.");
        }

        var passengerUser = await db.Users.FirstOrDefaultAsync(u => u.Id == session.PassengerId, ct);
        var passengerGender = passengerUser?.Gender == Gender.Female ? "Female" : (passengerUser?.Gender == Gender.Male ? "Male" : "Any");

        // Decrement available seats & append rider
        availableSeats = Math.Max(0, availableSeats - session.Request.Seats);
        var newRider = new Dictionary<string, object>
        {
            ["passengerId"] = session.PassengerId.ToString(),
            ["name"] = session.PassengerName,
            ["gender"] = passengerGender,
            ["seatsBooked"] = session.Request.Seats,
            ["pickup"] = session.Request.PickupAddress,
            ["dropoff"] = session.Request.DropoffAddress,
            ["paymentMethod"] = session.Request.PaymentMethod,
            ["fare"] = session.Request.EstimatedFare > 0 ? session.Request.EstimatedFare : 180m,
            ["status"] = "Confirmed",
            ["bookedAt"] = DateTime.UtcNow
        };
        bookedRidersList.Add(newRider);

        if (driverProfile != null)
        {
            var updatedCorridor = new Dictionary<string, object>();
            if (!string.IsNullOrWhiteSpace(driverProfile.PreferredCorridor))
            {
                try
                {
                    var existing = System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, object>>(driverProfile.PreferredCorridor);
                    if (existing != null) updatedCorridor = existing;
                }
                catch { }
            }
            updatedCorridor["seats"] = availableSeats;
            updatedCorridor["availableSeats"] = availableSeats;
            updatedCorridor["totalSeats"] = totalSeats;
            updatedCorridor["selectedViaRouteLabel"] = viaLabel;
            updatedCorridor["bookedRiders"] = bookedRidersList;
            updatedCorridor["updatedAt"] = DateTime.UtcNow;

            driverProfile.PreferredCorridor = System.Text.Json.JsonSerializer.Serialize(updatedCorridor);
        }

        var driver = await db.Users.FirstOrDefaultAsync(u => u.Id == driverId, ct);
        var vehicle = await db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == driverId && v.IsActive && !v.IsDeleted, ct)
                      ?? await db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == driverId && !v.IsDeleted, ct);
        var activeDriverTrip = await db.DriverTrips
            .Where(t => t.DriverId == driverId && !t.IsDeleted &&
                        (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
            .OrderByDescending(t => t.CreatedAt)
            .FirstOrDefaultAsync(ct);

        // Find or create a Route for this live ride
        var route = new Route
        {
            Id = Guid.NewGuid(),
            UserId = driverId,
            SourceLatitude = (decimal)session.Request.PickupLat,
            SourceLongitude = (decimal)session.Request.PickupLng,
            SourceAddress = session.Request.PickupAddress,
            DestinationLatitude = (decimal)session.Request.DropoffLat,
            DestinationLongitude = (decimal)session.Request.DropoffLng,
            DestinationAddress = session.Request.DropoffAddress,
            DistanceKm = session.Candidates[session.CurrentDriverIndex].DistanceKm,
            PreferredDepartureTime = TimeOnly.FromDateTime(DateTime.UtcNow),
            IsDriverRoute = true,
            AvailableSeats = session.Request.Seats,
            CreatedAt = DateTime.UtcNow
        };
        db.Routes.Add(route);

        var rideId = Guid.NewGuid();
        session.AcceptedRideId = rideId;
        var pnrCode = Ride.GeneratePnr(rideId);

        var ride = new Ride
        {
            Id = rideId,
            DriverTripId = activeDriverTrip?.Id,
            PnrCode = pnrCode,
            SeatsBooked = Math.Max(1, session.Request.Seats),
            RouteId = route.Id,
            VehicleId = vehicle?.Id,
            TravelDate = DateOnly.FromDateTime(DateTime.UtcNow),
            ScheduledDepartureTime = TimeOnly.FromDateTime(DateTime.UtcNow),
            Status = RideStatus.Confirmed,
            FareAmount = session.Request.EstimatedFare > 0 ? session.Request.EstimatedFare : 180m,
            DistanceKm = (decimal)currentCandidate.DistanceKm,
            PaymentMethod = string.IsNullOrWhiteSpace(session.Request.PaymentMethod) ? "Cash" : session.Request.PaymentMethod,
            DriverCurrentLat = (decimal)currentCandidate.Latitude,
            DriverCurrentLng = (decimal)currentCandidate.Longitude,
            DriverLastLocationAt = DateTime.UtcNow,
            BoardingOtp = session.BoardingOtp,
            Notes = $"PaymentMethod:{session.Request.PaymentMethod}",
            RideGenderFilter = session.Request.GenderPreference == "FemaleOnly" ? RideSharing.Domain.Enums.GenderPreference.FemaleOnly : session.Request.GenderPreference == "MaleOnly" ? RideSharing.Domain.Enums.GenderPreference.MaleOnly : RideSharing.Domain.Enums.GenderPreference.Any,
            CreatedAt = DateTime.UtcNow,
            ConfirmedAt = DateTime.UtcNow,
            Participants = new List<RideParticipant>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    RideId = rideId,
                    UserId = session.PassengerId,
                    Role = ParticipantRole.Passenger,
                    HasConfirmed = true,
                    SeatCount = Math.Max(1, session.Request.Seats),
                    PickupAddress = session.Request.PickupAddress,
                    DropoffAddress = session.Request.DropoffAddress,
                    PickupLat = session.Request.PickupLat,
                    PickupLng = session.Request.PickupLng,
                    DropoffLat = session.Request.DropoffLat,
                    DropoffLng = session.Request.DropoffLng,
                    AllocatedFare = session.Request.EstimatedFare > 0 ? session.Request.EstimatedFare : 180m,
                    CreatedAt = DateTime.UtcNow
                },
                new() { Id = Guid.NewGuid(), RideId = rideId, UserId = driverId, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = DateTime.UtcNow }
            },
            History = new List<RideHistory>
            {
                new() { Id = Guid.NewGuid(), RideId = rideId, FromStatus = RideStatus.Requested, ToStatus = RideStatus.Confirmed, Note = "Live on-demand offer accepted by driver", ChangedByUserId = driverId, ChangedAt = DateTime.UtcNow, CreatedAt = DateTime.UtcNow }
            }
        };

        db.Rides.Add(ride);
        await db.SaveChangesAsync(ct);

        // Part A: Recalculate shared fares across all active passengers for this driver
        var sharedFareSvc = scope.ServiceProvider.GetService<ISharedFareService>();
        if (sharedFareSvc != null)
        {
            var redist = await sharedFareSvc.RecalculateForDriverActiveRidesAsync(driverId, "PassengerJoined", ct);
            var myAlloc = redist.Allocations.FirstOrDefault(a => a.RideId == rideId);
            if (myAlloc != null) ride.FareAmount = myAlloc.NewFare;
        }

        // Notify passenger via SignalR
        var acceptedPayload = new
        {
            sessionId = session.SessionId,
            rideId = rideId,
            bookingId = rideId,
            pnrCode,
            driverTripId = activeDriverTrip?.Id,
            driver = currentCandidate,
            otp = session.BoardingOtp,
            fare = ride.FareAmount,
            paymentMethod = session.Request.PaymentMethod,
            genderPreference = session.Request.GenderPreference,
            seats = session.Request.Seats,
            pickupAddress = session.Request.PickupAddress,
            dropoffAddress = session.Request.DropoffAddress,
            pickupLat = session.Request.PickupLat,
            pickupLng = session.Request.PickupLng,
            dropoffLat = session.Request.DropoffLat,
            dropoffLng = session.Request.DropoffLng,
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.UserGroup(session.PassengerId)).SendAsync("RideOfferAccepted", acceptedPayload, CancellationToken.None);
        await _hub.Clients.Group(RideHub.PassengerUserGroup(session.PassengerId)).SendAsync("RideOfferAccepted", acceptedPayload, CancellationToken.None);
        await _hub.Clients.Group(RideHub.GroupName(rideId)).SendAsync("RideOfferAccepted", acceptedPayload, CancellationToken.None);
        await _hub.Clients.Group(RideHub.RideGroup(rideId)).SendAsync("RideOfferAccepted", acceptedPayload, CancellationToken.None);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideOfferAccepted", acceptedPayload, CancellationToken.None);
        await _hub.Clients.Group("Admins").SendAsync("RideOfferAccepted", acceptedPayload, CancellationToken.None);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideStatusChanged", new
        {
            rideId,
            bookingId = rideId,
            pnrCode,
            driverTripId = activeDriverTrip?.Id,
            driverId,
            passengerId = session.PassengerId,
            status = "Confirmed",
            timestamp = DateTime.UtcNow
        }, CancellationToken.None);

        // Real-Time Seat Availability & Co-Rider Gender Sync (CHANGE 3 & 4)
        var femaleCount = bookedRidersList.Count(r => r.TryGetValue("gender", out var g) && g?.ToString()?.Equals("Female", StringComparison.OrdinalIgnoreCase) == true);
        var maleCount = bookedRidersList.Count(r => r.TryGetValue("gender", out var g) && g?.ToString()?.Equals("Male", StringComparison.OrdinalIgnoreCase) == true);
        string breakdownText;
        if (bookedRidersList.Count == 0)
        {
            breakdownText = $"All {totalSeats} seats available";
        }
        else
        {
            var parts = new List<string>();
            if (femaleCount > 0) parts.Add($"{femaleCount} Female");
            if (maleCount > 0) parts.Add($"{maleCount} Male");
            breakdownText = $"{string.Join(", ", parts)} seated · {availableSeats} seats left";
        }

        var seatUpdatePayload = new
        {
            driverId = driverId.ToString(),
            totalSeats = totalSeats,
            availableSeats = availableSeats,
            bookedCount = bookedRidersList.Count,
            genderBreakdown = breakdownText,
            selectedViaRouteLabel = viaLabel,
            bookedRiders = bookedRidersList,
            at = DateTime.UtcNow
        };

        await _hub.Clients.All.SendAsync("SeatAvailabilityUpdated", seatUpdatePayload, CancellationToken.None);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SeatAvailabilityUpdated", seatUpdatePayload, CancellationToken.None);

        // Signal TCS to exit cascade loop
        session.StepTcs?.TrySetResult(true);

        return ApiResponse<object>.SuccessResponse(new
        {
            rideId,
            bookingId = rideId,
            pnrCode,
            driverTripId = activeDriverTrip?.Id,
            seatsBooked = Math.Max(1, session.Request.Seats),
            message = "Ride offer accepted successfully."
        });
    }

    public async Task<ApiResponse<object>> DeclineOfferAsync(string sessionId, Guid driverId, CancellationToken ct = default)
    {
        if (!_sessions.TryGetValue(sessionId, out var session))
            return ApiResponse<object>.FailureResponse("Dispatch session not found.");

        var currentCandidate = session.Candidates.ElementAtOrDefault(session.CurrentDriverIndex);
        if (currentCandidate != null && currentCandidate.DriverId == driverId)
        {
            await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("OfferExpired", new { sessionId, reason = "Declined" }, CancellationToken.None);
            // Complete step TCS to immediately trigger next driver in cascade
            session.StepTcs?.TrySetResult(false);
            return ApiResponse<object>.SuccessResponse(new { message = "Offer declined." });
        }

        return ApiResponse<object>.FailureResponse("Offer does not match current candidate.");
    }

    public async Task<ApiResponse<object>> CancelDispatchAsync(string sessionId, Guid passengerId, CancellationToken ct = default)
    {
        if (!_sessions.TryGetValue(sessionId, out var session))
            return ApiResponse<object>.FailureResponse("Dispatch session not found.");

        if (session.PassengerId != passengerId)
            return ApiResponse<object>.FailureResponse("Unauthorized to cancel this session.");

        session.Status = "Cancelled";
        session.Cts?.Cancel();
        session.StepTcs?.TrySetResult(false);

        if (session.AcceptedDriver != null)
        {
            var driverId = session.AcceptedDriver.DriverId;
            using var scope = _serviceProvider.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<RideSharingDbContext>();
            var profile = await db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driverId, ct);
            if (profile != null && !string.IsNullOrWhiteSpace(profile.PreferredCorridor))
            {
                try
                {
                    var doc = System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, object>>(profile.PreferredCorridor);
                    if (doc != null)
                    {
                        var totalSeats = 4;
                        if (doc.TryGetValue("totalSeats", out var ts) && int.TryParse(ts?.ToString(), out var tsi)) totalSeats = tsi;
                        var avSeats = totalSeats;
                        if (doc.TryGetValue("availableSeats", out var asv) && int.TryParse(asv?.ToString(), out var asi)) avSeats = asi;
                        avSeats = Math.Min(totalSeats, avSeats + session.Request.Seats);
                        doc["availableSeats"] = avSeats;
                        doc["seats"] = avSeats;

                        var bookedList = new List<Dictionary<string, object>>();
                        if (doc.TryGetValue("bookedRiders", out var brVal) && brVal is System.Text.Json.JsonElement brElem && brElem.ValueKind == System.Text.Json.JsonValueKind.Array)
                        {
                            foreach (var el in brElem.EnumerateArray())
                            {
                                var rider = System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, object>>(el.GetRawText());
                                if (rider != null && rider.TryGetValue("passengerId", out var pid) && pid?.ToString() == session.PassengerId.ToString())
                                {
                                    continue;
                                }
                                if (rider != null) bookedList.Add(rider);
                            }
                        }
                        doc["bookedRiders"] = bookedList;
                        profile.PreferredCorridor = System.Text.Json.JsonSerializer.Serialize(doc);
                        await db.SaveChangesAsync(ct);

                        var seatUpdatePayload = new
                        {
                            driverId = driverId.ToString(),
                            totalSeats = totalSeats,
                            availableSeats = avSeats,
                            bookedCount = bookedList.Count,
                            bookedRiders = bookedList,
                            at = DateTime.UtcNow
                        };
                        await _hub.Clients.All.SendAsync("SeatAvailabilityUpdated", seatUpdatePayload, CancellationToken.None);
                    }
                }
                catch { }
            }
        }

        var currentCandidate = session.Candidates.ElementAtOrDefault(session.CurrentDriverIndex);
        if (currentCandidate != null)
        {
            await _hub.Clients.Group(RideHub.UserGroup(currentCandidate.DriverId)).SendAsync("OfferExpired", new { sessionId, reason = "Cancelled by passenger" }, CancellationToken.None);
        }

        await _hub.Clients.Group(RideHub.UserGroup(session.PassengerId)).SendAsync("DispatchCancelled", new { sessionId }, CancellationToken.None);

        return ApiResponse<object>.SuccessResponse(new { message = "Dispatch cancelled." });
    }

    public async Task<ApiResponse<List<NearbyVehicleDto>>> GetNearbyVehiclesAsync(double lat, double lng, double radiusKm = 6.0, CancellationToken ct = default)
    {
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RideSharingDbContext>();

        var candidates = await BuildCandidateDriversAsync(db, lat, lng, 0, 0, radiusKm, "Any", 1, Gender.PreferNotToSay, false, ct);
        var vehicles = candidates.Select(c => new NearbyVehicleDto
        {
            DriverId = c.DriverId,
            DriverName = c.DriverName,
            Rating = c.Rating,
            VehicleModel = c.VehicleModel,
            VehicleColor = c.VehicleColor,
            PlateNumber = c.PlateNumber,
            VehicleType = c.VehicleType,
            Lat = c.Latitude,
            Lng = c.Longitude,
            Heading = c.Heading,
            AvailableSeats = c.AvailableSeats,
            EtaMinutes = c.EtaMinutes,
            DistanceKm = c.DistanceKm,
            ProfileImageUrl = c.ProfileImageUrl
        }).ToList();

        return ApiResponse<List<NearbyVehicleDto>>.SuccessResponse(vehicles);
    }

    public IReadOnlyList<LiveRideOfferDto> GetMatchingSearchingSessions(
        IReadOnlyList<GeoPoint> driverPolyline,
        double? driverLat,
        double? driverLng,
        int availableSeats,
        Gender driverGender,
        double searchRadiusKm = 6.0)
    {
        var list = new List<LiveRideOfferDto>();
        if (driverPolyline == null || driverPolyline.Count < 2 || availableSeats <= 0)
            return list;

        foreach (var session in _sessions.Values)
        {
            if (session.Status != "Searching") continue;
            if (session.Request.Seats > availableSeats) continue;

            if (RideSharing.Application.Common.WomenOnlyPolicy.IsWomenOnlyText(session.Request.GenderPreference) &&
                !RideSharing.Application.Common.WomenOnlyPolicy.IsVerifiedFemale(driverGender)) continue;
            if (RideSharing.Application.Common.WomenOnlyPolicy.IsMaleOnlyText(session.Request.GenderPreference) &&
                driverGender != Gender.Male) continue;

            var eval = _corridorMatcher.EvaluateCorridorMatch(
                session.Request.PickupLat,
                session.Request.PickupLng,
                session.Request.DropoffLat,
                session.Request.DropoffLng,
                driverPolyline,
                driverLat,
                driverLng,
                6.0,
                searchRadiusKm > 0 ? searchRadiusKm : 6.0);

            if (!eval.IsMatch) continue;

            list.Add(new LiveRideOfferDto
            {
                SessionId = session.SessionId,
                PassengerId = session.PassengerId,
                PassengerName = session.PassengerName,
                PickupAddress = session.Request.PickupAddress,
                DropoffAddress = session.Request.DropoffAddress,
                PickupLat = session.Request.PickupLat,
                PickupLng = session.Request.PickupLng,
                DropoffLat = session.Request.DropoffLat,
                DropoffLng = session.Request.DropoffLng,
                EstimatedFare = session.Request.EstimatedFare > 0 ? session.Request.EstimatedFare : 185m,
                DistanceKm = eval.DistanceFromDriverKm,
                Seats = session.Request.Seats,
                PaymentMethod = session.Request.PaymentMethod,
                GenderPreference = session.Request.GenderPreference,
                ExpiresAtUtc = DateTime.UtcNow.AddSeconds(session.SecondsRemaining > 0 ? session.SecondsRemaining : 30),
                SecondsRemaining = session.SecondsRemaining
            });
        }

        return list.OrderBy(o => o.DistanceKm).ToList();
    }

    public IReadOnlyList<LiveRideOfferDto> GetAllSearchingSessions(int availableSeats, Gender driverGender)
    {
        var list = new List<LiveRideOfferDto>();
        if (availableSeats <= 0) return list;

        foreach (var session in _sessions.Values)
        {
            if (session.Status != "Searching") continue;
            if (session.Request.Seats > availableSeats) continue;
            if (RideSharing.Application.Common.WomenOnlyPolicy.IsWomenOnlyText(session.Request.GenderPreference) &&
                !RideSharing.Application.Common.WomenOnlyPolicy.IsVerifiedFemale(driverGender)) continue;
            if (RideSharing.Application.Common.WomenOnlyPolicy.IsMaleOnlyText(session.Request.GenderPreference) &&
                driverGender != Gender.Male) continue;

            list.Add(new LiveRideOfferDto
            {
                SessionId = session.SessionId,
                PassengerId = session.PassengerId,
                PassengerName = session.PassengerName,
                PickupAddress = session.Request.PickupAddress,
                DropoffAddress = session.Request.DropoffAddress,
                PickupLat = session.Request.PickupLat,
                PickupLng = session.Request.PickupLng,
                DropoffLat = session.Request.DropoffLat,
                DropoffLng = session.Request.DropoffLng,
                EstimatedFare = session.Request.EstimatedFare > 0 ? session.Request.EstimatedFare : 185m,
                DistanceKm = 0,
                Seats = session.Request.Seats,
                PaymentMethod = session.Request.PaymentMethod,
                GenderPreference = session.Request.GenderPreference,
                ExpiresAtUtc = DateTime.UtcNow.AddSeconds(session.SecondsRemaining > 0 ? session.SecondsRemaining : 30),
                SecondsRemaining = session.SecondsRemaining
            });
        }

        return list;
    }

    public async Task UpdateDriverGpsAsync(Guid driverId, Guid rideId, double lat, double lng, double? heading, double? speedKmh, CancellationToken ct = default)
    {
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RideSharingDbContext>();
        var now = DateTime.UtcNow;

        var activeDriverRides = await db.Rides
            .Include(r => r.Route)
            .Include(r => r.Participants)
            .Where(r => !r.IsDeleted &&
                        (r.Id == rideId ||
                         (r.Status == RideStatus.Confirmed ||
                          r.Status == RideStatus.DriverArriving ||
                          r.Status == RideStatus.DriverArrived ||
                          r.Status == RideStatus.InProgress)) &&
                        r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
            .ToListAsync(ct);

        var activeTrips = await db.DriverTrips
            .Where(t => t.DriverId == driverId && !t.IsDeleted &&
                        (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
            .ToListAsync(ct);
        foreach (var t in activeTrips)
        {
            t.LastKnownLatitude = (decimal)lat;
            t.LastKnownLongitude = (decimal)lng;
            t.UpdatedAt = now;
        }

        foreach (var r in activeDriverRides)
        {
            r.DriverCurrentLat = (decimal)lat;
            r.DriverCurrentLng = (decimal)lng;
            r.DriverLastLocationAt = now;
        }

        if (activeDriverRides.Count > 0 || activeTrips.Count > 0)
        {
            await db.SaveChangesAsync(ct);
        }

        foreach (var r in activeDriverRides)
        {
            var targetLat = r.Status == RideStatus.InProgress ? (double)r.Route.DestinationLatitude : (double)r.Route.SourceLatitude;
            var targetLng = r.Status == RideStatus.InProgress ? (double)r.Route.DestinationLongitude : (double)r.Route.SourceLongitude;
            var distKm = Math.Round(HaversineDistanceKm(lat, lng, targetLat, targetLng), 2);
            var etaMin = (int)Math.Max(1, Math.Round(distKm * 2.8));

            var payload = new DriverLocationUpdatePayload
            {
                RideId = r.Id,
                DriverId = driverId,
                Lat = lat,
                Lng = lng,
                Heading = heading ?? 0,
                SpeedKmh = speedKmh ?? 35.0,
                DistanceToPickupKm = distKm,
                EtaMinutes = etaMin,
                At = now
            };

            await _hub.Clients.Group(RideHub.GroupName(r.Id)).SendAsync("DriverLocationUpdated", payload, ct);
            await _hub.Clients.Group(RideHub.RideGroup(r.Id)).SendAsync("DriverLocationUpdated", payload, ct);
            var passenger = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);
            if (passenger != null)
            {
                await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("DriverLocationUpdated", payload, ct);
            }
        }

        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("DriverLocationUpdated", new
        {
            rideId = rideId,
            driverId = driverId,
            lat,
            lng,
            heading = heading ?? 0,
            speedKmh = speedKmh ?? 35.0,
            at = now
        }, ct);
    }

    public async Task<ApiResponse<object>> UpdatePassengerGpsAsync(Guid passengerId, Guid rideId, double lat, double lng, double? accuracy = null, CancellationToken ct = default)
    {
        if (double.IsNaN(lat) || double.IsNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 || (lat == 0 && lng == 0))
            return ApiResponse<object>.FailureResponse("Invalid GPS coordinates.");

        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RideSharingDbContext>();

        var ride = await db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == rideId && !r.IsDeleted, ct);

        if (ride == null)
            return ApiResponse<object>.FailureResponse("Active ride not found.");

        bool isActiveRide = ride.Status == RideStatus.Confirmed ||
                            ride.Status == RideStatus.DriverArriving ||
                            ride.Status == RideStatus.DriverArrived ||
                            ride.Status == RideStatus.InProgress;
        if (!isActiveRide)
            return ApiResponse<object>.FailureResponse("Location sharing is only available for active rides.");

        var isPassenger = ride.Participants.Any(p => p.UserId == passengerId && p.Role == ParticipantRole.Passenger && !p.IsDeleted);
        if (!isPassenger)
            return ApiResponse<object>.FailureResponse("Unauthorized: only the ride passenger can share location.");

        var now = DateTime.UtcNow;
        ride.PassengerLocationSharingEnabled = true;
        ride.PassengerCurrentLat = (decimal)lat;
        ride.PassengerCurrentLng = (decimal)lng;
        ride.PassengerLocationAccuracy = accuracy;
        ride.PassengerLocationUpdatedAt = now;
        ride.PassengerLocationConsentAt ??= now;
        ride.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted);
        var payload = new
        {
            rideId = rideId.ToString(),
            passengerId = passengerId.ToString(),
            driverId = driverPart?.UserId.ToString(),
            lat,
            lng,
            accuracy,
            sharingEnabled = true,
            at = now
        };

        await _hub.Clients.Group(RideHub.GroupName(rideId)).SendAsync("PassengerLocationUpdated", payload, ct);
        await _hub.Clients.Group(RideHub.RideGroup(rideId)).SendAsync("PassengerLocationUpdated", payload, ct);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("PassengerLocationUpdated", payload, ct);
        if (driverPart != null)
        {
            await _hub.Clients.Group(RideHub.UserGroup(driverPart.UserId)).SendAsync("PassengerLocationUpdated", payload, ct);
            await _hub.Clients.Group(RideHub.DriverUserGroup(driverPart.UserId)).SendAsync("PassengerLocationUpdated", payload, ct);
        }

        return ApiResponse<object>.SuccessResponse(payload, "Passenger location updated.");
    }

    public async Task<ApiResponse<object>> StopPassengerLocationShareAsync(Guid passengerId, Guid rideId, CancellationToken ct = default)
    {
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RideSharingDbContext>();

        var ride = await db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == rideId && !r.IsDeleted, ct);

        if (ride == null)
            return ApiResponse<object>.FailureResponse("Ride not found.");

        var isPassenger = ride.Participants.Any(p => p.UserId == passengerId && p.Role == ParticipantRole.Passenger && !p.IsDeleted);
        if (!isPassenger)
            return ApiResponse<object>.FailureResponse("Unauthorized: only the ride passenger can stop sharing location.");

        var now = DateTime.UtcNow;
        ride.PassengerLocationSharingEnabled = false;
        ride.PassengerCurrentLat = null;
        ride.PassengerCurrentLng = null;
        ride.PassengerLocationAccuracy = null;
        ride.PassengerLocationUpdatedAt = now;
        ride.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted);
        var payload = new
        {
            rideId = rideId.ToString(),
            passengerId = passengerId.ToString(),
            driverId = driverPart?.UserId.ToString(),
            stopped = true,
            sharingEnabled = false,
            at = now
        };

        await _hub.Clients.Group(RideHub.GroupName(rideId)).SendAsync("PassengerLocationStopped", payload, ct);
        await _hub.Clients.Group(RideHub.RideGroup(rideId)).SendAsync("PassengerLocationStopped", payload, ct);
        if (driverPart != null)
        {
            await _hub.Clients.Group(RideHub.UserGroup(driverPart.UserId)).SendAsync("PassengerLocationStopped", payload, ct);
            await _hub.Clients.Group(RideHub.DriverUserGroup(driverPart.UserId)).SendAsync("PassengerLocationStopped", payload, ct);
        }

        return ApiResponse<object>.SuccessResponse(payload, "Passenger location sharing stopped.");
    }

    private async Task RunCascadeLoopAsync(string sessionId)
    {
        if (!_sessions.TryGetValue(sessionId, out var session)) return;

        while (session.Status == "Searching" && session.CurrentDriverIndex < session.Candidates.Count)
        {
            var driver = session.Candidates[session.CurrentDriverIndex];
            session.SecondsRemaining = 30;
            session.StepTcs = new TaskCompletionSource<bool>();

            // 1. Send live offer to this driver exclusively
            var offer = new LiveRideOfferDto
            {
                SessionId = session.SessionId,
                PassengerId = session.PassengerId,
                PassengerName = session.PassengerName,
                PickupAddress = session.Request.PickupAddress,
                DropoffAddress = session.Request.DropoffAddress,
                PickupLat = session.Request.PickupLat,
                PickupLng = session.Request.PickupLng,
                DropoffLat = session.Request.DropoffLat,
                DropoffLng = session.Request.DropoffLng,
                EstimatedFare = session.Request.EstimatedFare,
                DistanceKm = driver.DistanceKm,
                Seats = session.Request.Seats,
                PaymentMethod = session.Request.PaymentMethod,
                GenderPreference = session.Request.GenderPreference,
                ExpiresAtUtc = DateTime.UtcNow.AddSeconds(30),
                SecondsRemaining = 30
            };

            await _hub.Clients.Group(RideHub.UserGroup(driver.DriverId)).SendAsync("IncomingLiveRideOffer", offer, CancellationToken.None);
            await _hub.Clients.Group(RideHub.DriverUserGroup(driver.DriverId)).SendAsync("IncomingLiveRideOffer", offer, CancellationToken.None);
            await _hub.Clients.Group(RideHub.UserGroup(driver.DriverId)).SendAsync("PassengerRequestReceived", offer, CancellationToken.None);
            await _hub.Clients.Group(RideHub.DriverUserGroup(driver.DriverId)).SendAsync("PassengerRequestReceived", offer, CancellationToken.None);
            await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("AdminLiveOfferDispatched", offer, CancellationToken.None);

            // 2. Countdown 30 seconds with 1-second ticks for passenger UI ring/bar
            var stepStartTime = DateTime.UtcNow;
            for (var sec = 30; sec >= 0; sec--)
            {
                if (session.Status != "Searching") break;
                session.SecondsRemaining = sec;

                await _hub.Clients.Group(RideHub.UserGroup(session.PassengerId)).SendAsync("DispatchStatusUpdated", MapStatusDto(session), CancellationToken.None);

                if (sec == 0) break;

                // Wait 1 second or until driver acts
                var delayTask = Task.Delay(1000, session.Cts?.Token ?? CancellationToken.None);
                var finished = await Task.WhenAny(delayTask, session.StepTcs.Task);

                if (finished == session.StepTcs.Task)
                {
                    // Driver accepted or declined early
                    break;
                }
            }

            if (session.Status == "Accepted" || session.Status == "Cancelled")
            {
                return;
            }

            // Time expired for this driver or driver declined
            await _hub.Clients.Group(RideHub.UserGroup(driver.DriverId)).SendAsync("OfferExpired", new { sessionId, reason = "Time expired" }, CancellationToken.None);

            session.CurrentDriverIndex++;
        }

        // All drivers exhausted without acceptance
        if (session.Status == "Searching")
        {
            session.Status = "TimedOut";
            await _hub.Clients.Group(RideHub.UserGroup(session.PassengerId)).SendAsync("DispatchTimedOut", new
            {
                sessionId = session.SessionId,
                message = "No available drivers accepted right now. Please try again."
            }, CancellationToken.None);
        }
    }

    private static DispatchSessionStatusDto MapStatusDto(SessionState session)
    {
        var current = session.Candidates.ElementAtOrDefault(session.CurrentDriverIndex);
        return new DispatchSessionStatusDto
        {
            SessionId = session.SessionId,
            PassengerId = session.PassengerId,
            PassengerName = session.PassengerName,
            PickupAddress = session.Request.PickupAddress,
            DropoffAddress = session.Request.DropoffAddress,
            PickupLat = session.Request.PickupLat,
            PickupLng = session.Request.PickupLng,
            DropoffLat = session.Request.DropoffLat,
            DropoffLng = session.Request.DropoffLng,
            Fare = session.Request.EstimatedFare,
            PaymentMethod = session.Request.PaymentMethod,
            GenderPreference = session.Request.GenderPreference,
            Seats = session.Request.Seats,
            CurrentDriverIndex = session.CurrentDriverIndex,
            TotalDrivers = session.Candidates.Count,
            CurrentDriver = current,
            SecondsRemaining = session.SecondsRemaining,
            Status = session.Status,
            AcceptedRideId = session.AcceptedRideId,
            BoardingOtp = session.BoardingOtp,
            CandidateDrivers = session.Candidates
        };
    }

    private async Task<List<DispatchCandidateDto>> BuildCandidateDriversAsync(
        RideSharingDbContext db,
        double pLat,
        double pLng,
        double dLat,
        double dLng,
        double radiusKm,
        string genderPref,
        int seats,
        Gender passengerGender,
        bool passengerWomenOnlyFlag,
        CancellationToken ct)
    {
        var candidates = new List<DispatchCandidateDto>();

        var onlineProfiles = await db.DriverProfiles
            .AsNoTracking()
            .Include(p => p.User)
                .ThenInclude(u => u.UserRoles)
                    .ThenInclude(ur => ur.Role)
            .Where(p => p.IsAvailable && !p.IsDeleted && p.User.IsActive && !p.User.IsDeleted)
            .OrderByDescending(p => p.UpdatedAt ?? p.CreatedAt)
            .ToListAsync(ct);

        var driverIds = onlineProfiles.Select(p => p.UserId).Distinct().ToList();
        var vehicles = await db.Vehicles
            .AsNoTracking()
            .Include(v => v.VehicleType)
            .Where(v => driverIds.Contains(v.DriverId) && v.IsActive && !v.IsDeleted)
            .ToListAsync(ct);

        var activeTrips = await db.DriverTrips
            .AsNoTracking()
            .Where(t => driverIds.Contains(t.DriverId) && !t.IsDeleted &&
                        (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
            .OrderByDescending(t => t.CreatedAt)
            .ToListAsync(ct);

        var activeRoutes = await db.Routes
            .AsNoTracking()
            .Where(r => driverIds.Contains(r.UserId) && r.IsActive && r.IsDriverRoute && !r.IsDeleted)
            .OrderByDescending(r => r.CreatedAt)
            .ToListAsync(ct);

        var activeRides = await db.Rides
            .AsNoTracking()
            .Include(r => r.Participants)
            .Include(r => r.Route)
            .Where(r => !r.IsDeleted &&
                        (r.Status == RideStatus.Confirmed ||
                         r.Status == RideStatus.DriverArriving ||
                         r.Status == RideStatus.DriverArrived ||
                         r.Status == RideStatus.InProgress))
            .ToListAsync(ct);

        var lockedDriverIds = activeRides
            .Where(r => r.RemainingSeatsLocked)
            .SelectMany(r => r.Participants.Where(p => p.Role == ParticipantRole.Driver && !p.IsDeleted).Select(p => p.UserId))
            .ToHashSet();

        var seenDriverIds = new HashSet<Guid>();
        foreach (var profile in onlineProfiles)
        {
            var driver = profile.User;
            if (!seenDriverIds.Add(driver.Id)) continue;
            if (lockedDriverIds.Contains(driver.Id)) continue;

            var roleNames = driver.UserRoles
                .Where(ur => !ur.IsDeleted && ur.Role != null)
                .Select(ur => ur.Role.Name)
                .ToList();
            if (!roleNames.Contains("Driver", StringComparer.OrdinalIgnoreCase) ||
                roleNames.Contains("Admin", StringComparer.OrdinalIgnoreCase) ||
                driver.AdminLevel != null)
            {
                _logger.LogWarning("[LiveDispatch] Skipping non-driver/admin profile UserId={UserId} ({First} {Last})",
                    driver.Id, driver.FirstName, driver.LastName);
                continue;
            }

            var trip = activeTrips.FirstOrDefault(t => t.DriverId == driver.Id);
            var route = activeRoutes.FirstOrDefault(r => r.UserId == driver.Id);
            var veh = vehicles.FirstOrDefault(v => v.DriverId == driver.Id);

            string? corridorGenderFilter = null;
            string? corridorPolyline = null;
            double? corrOriginLat = null, corrOriginLng = null, corrDestLat = null, corrDestLng = null;
            int totalSeatsFromCorridor = 0;
            if (!string.IsNullOrWhiteSpace(profile.PreferredCorridor))
            {
                try
                {
                    using var doc = JsonDocument.Parse(profile.PreferredCorridor);
                    var root = doc.RootElement;
                    if (root.TryGetProperty("genderFilter", out var gfProp)) corridorGenderFilter = gfProp.GetString();
                    if (root.TryGetProperty("totalSeats", out var tsp) && tsp.GetInt32() > 0) totalSeatsFromCorridor = tsp.GetInt32();
                    if (root.TryGetProperty("routePolyline", out var rpp)) corridorPolyline = rpp.GetString();
                    if (root.TryGetProperty("originLat", out var olat)) corrOriginLat = olat.GetDouble();
                    if (root.TryGetProperty("originLng", out var olng)) corrOriginLng = olng.GetDouble();
                    if (root.TryGetProperty("destLat", out var dlatP)) corrDestLat = dlatP.GetDouble();
                    if (root.TryGetProperty("destLng", out var dlngP)) corrDestLng = dlngP.GetDouble();
                }
                catch { }
            }

            var genderEval = RideSharing.Application.Common.WomenOnlyPolicy.Evaluate(
                passengerGender,
                RideSharing.Application.Common.WomenOnlyPolicy.ParseGenderPreference(genderPref, passengerWomenOnlyFlag),
                passengerWomenOnlyFlag,
                driver.Gender,
                trip?.PassengerGenderPreference ?? PassengerGenderPreference.Anyone,
                profile.AllowedGender,
                driver.WomenOnlyPreference,
                corridorGenderFilter);
            if (!genderEval.IsEligible)
                continue;

            // Compute real remaining seats across Confirmed/InProgress rides
            var driverRides = activeRides
                .Where(r => r.Participants.Any(p => p.UserId == driver.Id && p.Role == ParticipantRole.Driver && !p.IsDeleted)
                         || (r.Route != null && r.Route.UserId == driver.Id))
                .ToList();

            var totalSeats = trip?.TotalSeats > 0
                ? trip.TotalSeats
                : (veh?.SeatingCapacity > 0 ? veh.SeatingCapacity : 4);
            if (totalSeatsFromCorridor > 0) totalSeats = totalSeatsFromCorridor;
            var bookedFromRides = driverRides.Count;

            var availableSeats = Math.Max(0, totalSeats - bookedFromRides);
            if (availableSeats < seats) continue;

            // Current driver GPS: active ride GPS -> active trip LastKnown -> corridor origin -> route origin
            var latestActiveRide = driverRides.OrderByDescending(r => r.CreatedAt).FirstOrDefault();
            var driverLat = (double?)latestActiveRide?.DriverCurrentLat
                ?? (double?)trip?.LastKnownLatitude
                ?? corrOriginLat
                ?? (double?)trip?.SourceLatitude
                ?? (double?)route?.SourceLatitude
                ?? 0;
            var driverLng = (double?)latestActiveRide?.DriverCurrentLng
                ?? (double?)trip?.LastKnownLongitude
                ?? corrOriginLng
                ?? (double?)trip?.SourceLongitude
                ?? (double?)route?.SourceLongitude
                ?? 0;

            var polyJson = !string.IsNullOrWhiteSpace(corridorPolyline)
                ? corridorPolyline
                : trip?.RouteGeometry;

            var startLat = corrOriginLat ?? (double?)trip?.SourceLatitude;
            var startLng = corrOriginLng ?? (double?)trip?.SourceLongitude;
            var endLat = corrDestLat ?? (double?)trip?.DestinationLatitude;
            var endLng = corrDestLng ?? (double?)trip?.DestinationLongitude;

            var polyline = _corridorMatcher.ParsePolyline(polyJson, startLat, startLng, endLat, endLng);

            if (driverLat == 0 && polyline.Count > 0)
            {
                driverLat = polyline[0].Latitude;
                driverLng = polyline[0].Longitude;
            }
            if (driverLat == 0 || driverLng == 0)
            {
                // Default twin-city center for online Open-Mode drivers without GPS fix yet
                driverLat = 33.6625;
                driverLng = 73.0844;
            }

            double distKm;
            if (dLat != 0 && dLng != 0 && polyline.Count >= 2)
            {
                var eval = _corridorMatcher.EvaluateCorridorMatch(
                    pLat, pLng, dLat, dLng, polyline,
                    driverLat, driverLng,
                    maxPerpendicularKm: 6.0,
                    maxSearchRadiusKm: radiusKm);
                if (!eval.IsMatch)
                {
                    _logger.LogDebug("[LiveDispatch] Excluded driver {DriverId}: {Reason}", driver.Id, eval.Reason);
                    continue;
                }
                distKm = eval.DistanceFromDriverKm;
            }
            else
            {
                // Open Mode (no custom route defined) or vehicle radar search
                distKm = Math.Round(HaversineDistanceKm(pLat, pLng, driverLat, driverLng), 2);
                if (polyline.Count >= 2 && distKm > radiusKm) continue;
            }

            var driverDisplayName = $"{driver.FirstName} {driver.LastName}".Trim();
            if (string.IsNullOrWhiteSpace(driverDisplayName) ||
                driverDisplayName.Equals("System Admin", StringComparison.OrdinalIgnoreCase) ||
                driverDisplayName.Equals("Administrator", StringComparison.OrdinalIgnoreCase) ||
                driverDisplayName.Equals("Super Admin", StringComparison.OrdinalIgnoreCase))
            {
                _logger.LogWarning("[LiveDispatch] Missing or invalid display name for DriverId={DriverId}: '{RawName}'", driver.Id, driverDisplayName);
                driverDisplayName = "Driver information unavailable";
            }

            candidates.Add(new DispatchCandidateDto
            {
                DriverId = driver.Id,
                DriverName = driverDisplayName,
                Rating = profile.AverageRating > 0 ? (double)profile.AverageRating : 4.9,
                VehicleModel = veh != null ? $"{veh.Make} {veh.Model}" : "Standard Car",
                VehicleColor = veh?.Color ?? "White",
                PlateNumber = veh?.RegistrationNumber ?? "ICT-2024",
                VehicleType = veh?.VehicleType?.Name ?? "Car",
                Latitude = driverLat,
                Longitude = driverLng,
                Heading = 45.0,
                DistanceKm = Math.Round(distKm, 1),
                EtaMinutes = (int)Math.Max(2, Math.Round(distKm * 2.5)),
                AvailableSeats = availableSeats,
                CarrierName = "RideShare.pk Verified Fleet",
                PhoneNumber = driver.PhoneNumber,
                ProfileImageUrl = driver.ProfileImageUrl
            });
        }

        return candidates.OrderBy(c => c.DistanceKm).ToList();
    }

    private static double HaversineDistanceKm(double lat1, double lon1, double lat2, double lon2)
    {
        var r = 6371.0;
        var dLat = (lat2 - lat1) * Math.PI / 180.0;
        var dLon = (lon2 - lon1) * Math.PI / 180.0;
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(lat1 * Math.PI / 180.0) * Math.Cos(lat2 * Math.PI / 180.0) *
                Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
        var c = 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
        return r * c;
    }
}

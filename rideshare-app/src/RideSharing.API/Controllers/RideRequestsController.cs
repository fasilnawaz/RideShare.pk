using System.Security.Claims;
using System.Text.Json;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Rides;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/ride-requests")]
[Authorize]
public class RideRequestsController : ControllerBase
{
    private readonly IRideRequestService _service;
    private readonly ICityValidationService _cityValidator;
    private readonly RideSharingDbContext _db;
    private readonly IDriverWalletService _walletService;
    private readonly IRideMatchingService _matchingService;
    private readonly IRouteCorridorMatcher _corridorMatcher;
    private readonly IHubContext<RideHub> _hub;
    private readonly ISharedFareService _sharedFare;

    public RideRequestsController(
        IRideRequestService service,
        ICityValidationService cityValidator,
        RideSharingDbContext db,
        IDriverWalletService walletService,
        IRideMatchingService matchingService,
        IRouteCorridorMatcher corridorMatcher,
        IHubContext<RideHub> hub,
        ISharedFareService sharedFare)
    {
        _service = service;
        _cityValidator = cityValidator;
        _db = db;
        _walletService = walletService;
        _matchingService = matchingService;
        _corridorMatcher = corridorMatcher;
        _hub = hub;
        _sharedFare = sharedFare;
    }

    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private bool IsAdmin => User.IsInRole("Admin");

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateRideRequestDto request)
    {
        double? srcLat = request.SourceLat.HasValue ? (double)request.SourceLat.Value : null;
        double? srcLng = request.SourceLng.HasValue ? (double)request.SourceLng.Value : null;
        double? dstLat = request.DestLat.HasValue ? (double)request.DestLat.Value : null;
        double? dstLng = request.DestLng.HasValue ? (double)request.DestLng.Value : null;

        string? srcAddr = null;
        string? dstAddr = null;
        if (!srcLat.HasValue || !srcLng.HasValue || !dstLat.HasValue || !dstLng.HasValue)
        {
            var route = await _db.Routes.AsNoTracking().FirstOrDefaultAsync(r => r.Id == request.RouteId);
            if (route != null)
            {
                srcLat ??= (double)route.SourceLatitude;
                srcLng ??= (double)route.SourceLongitude;
                dstLat ??= (double)route.DestinationLatitude;
                dstLng ??= (double)route.DestinationLongitude;
                srcAddr = route.SourceAddress;
                dstAddr = route.DestinationAddress;
            }
        }

        if (RideSharing.Application.Common.ServiceAreaValidator.IsSameLocation(
                srcLat, srcLng, srcAddr, dstLat, dstLng, dstAddr))
        {
            return BadRequest(new
            {
                success = false,
                error = "same_location",
                message = RideSharing.Application.Common.ServiceAreaValidator.SameLocationMessage
            });
        }

        if (!RideSharing.Application.Common.ServiceAreaValidator.IsWithinPindiIslamabad(srcLat, srcLng, null) ||
            !RideSharing.Application.Common.ServiceAreaValidator.IsWithinPindiIslamabad(dstLat, dstLng, null))
        {
            return BadRequest(new
            {
                success = false,
                error = "outside_service_area",
                message = RideSharing.Application.Common.ServiceAreaValidator.OutOfAreaMessage
            });
        }

        var passengerUser = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == UserId && !u.IsDeleted);
        if (passengerUser?.WomenOnlyPreference == true && request.GenderPreference == GenderPreference.Any)
        {
            request.GenderPreference = GenderPreference.FemaleOnly;
        }
        if (RideSharing.Application.Common.WomenOnlyPolicy.IsWomenOnly(request.GenderPreference) &&
            !RideSharing.Application.Common.WomenOnlyPolicy.IsVerifiedFemale(passengerUser?.Gender))
        {
            return BadRequest(new
            {
                success = false,
                code = "WOMEN_ONLY_RESTRICTION",
                message = "Women Only ride matching is only available for female accounts."
            });
        }

        if (srcAddr != null && dstAddr != null)
        {
            var dupes = await _db.RideRequests
                .Include(r => r.Route)
                .Where(r => r.UserId == UserId && r.Status == RideRequestStatus.Open && !r.IsDeleted &&
                            r.Route != null &&
                            r.Route.SourceAddress == srcAddr &&
                            r.Route.DestinationAddress == dstAddr)
                .ToListAsync();
            foreach (var d in dupes)
            {
                d.Status = RideRequestStatus.Cancelled;
                d.UpdatedAt = DateTime.UtcNow;
            }
            if (dupes.Count > 0) await _db.SaveChangesAsync();
        }

        var result = await _service.CreateAsync(UserId, request);
        if (result.Success && result.Data != null)
        {
            var sysSettings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
            var searchRadius = sysSettings?.SearchRadiusKm > 0 ? sysSettings.SearchRadiusKm : 6.0;
            decimal fare = 180m;
            var notification = new
            {
                id = result.Data.Id,
                passengerId = UserId,
                passengerFirstName = User.FindFirstValue(ClaimTypes.GivenName) ?? "Passenger",
                pickupAddress = result.Data.SourceAddress ?? "Pickup",
                dropoffAddress = result.Data.DestinationAddress ?? "Dropoff",
                pickupLat = (double)result.Data.SourceLatitude,
                pickupLng = (double)result.Data.SourceLongitude,
                dropoffLat = (double)result.Data.DestinationLatitude,
                dropoffLng = (double)result.Data.DestinationLongitude,
                distanceKm = 8.5,
                etaMinutes = 18,
                fare = (double)fare,
                platformFee = (double)Math.Round(fare * 0.05m, 0),
                seats = result.Data.SeatsNeeded > 0 ? result.Data.SeatsNeeded : 1,
                paymentMethod = "Cash",
                requestedTime = DateTime.UtcNow
            };

            // Strictly notify ONLY online drivers whose corridor matches this request + Admin
            var onlineDrivers = await _db.DriverProfiles
                .AsNoTracking()
                .Where(p => p.IsAvailable && !p.IsDeleted && p.UserId != UserId)
                .ToListAsync();

            foreach (var dp in onlineDrivers)
            {
                var dTrip = await _db.DriverTrips.AsNoTracking()
                    .Where(t => t.DriverId == dp.UserId && !t.IsDeleted &&
                                (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
                    .OrderByDescending(t => t.CreatedAt)
                    .FirstOrDefaultAsync();

                var polyline = Array.Empty<RideSharing.Application.DTOs.Geo.GeoPoint>() as IReadOnlyList<RideSharing.Application.DTOs.Geo.GeoPoint>;
                if (!string.IsNullOrWhiteSpace(dp.PreferredCorridor))
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(dp.PreferredCorridor);
                        var r = doc.RootElement;
                        var isCustom = r.TryGetProperty("isCustom", out var ic) && ic.GetBoolean();
                        if (isCustom)
                        {
                            var polyStr = r.TryGetProperty("routePolyline", out var rp) ? rp.GetString() : null;
                            double? oLat = r.TryGetProperty("originLat", out var ol) ? ol.GetDouble() : null;
                            double? oLng = r.TryGetProperty("originLng", out var olg) ? olg.GetDouble() : null;
                            double? dLatP = r.TryGetProperty("destLat", out var dl) ? dl.GetDouble() : null;
                            double? dLngP = r.TryGetProperty("destLng", out var dlg) ? dlg.GetDouble() : null;
                            polyline = _corridorMatcher.ParsePolyline(polyStr, oLat, oLng, dLatP, dLngP);
                        }
                    }
                    catch { }
                }

                if (polyline.Count < 2 && dTrip != null)
                {
                    polyline = _corridorMatcher.ParsePolyline(
                        dTrip.RouteGeometry,
                        (double?)dTrip.SourceLatitude,
                        (double?)dTrip.SourceLongitude,
                        (double?)dTrip.DestinationLatitude,
                        (double?)dTrip.DestinationLongitude);
                }

                var driverVehicle = await _db.Vehicles.AsNoTracking()
                    .FirstOrDefaultAsync(v => v.DriverId == dp.UserId && v.IsActive && !v.IsDeleted);
                var driverTotalSeats = driverVehicle?.SeatingCapacity > 0 ? driverVehicle.SeatingCapacity : 4;
                var driverBookedCount = await _db.Rides.AsNoTracking().CountAsync(x =>
                    !x.IsDeleted &&
                    (x.Status == RideStatus.Confirmed ||
                     x.Status == RideStatus.DriverArriving ||
                     x.Status == RideStatus.DriverArrived ||
                     x.Status == RideStatus.InProgress) &&
                    x.Participants.Any(p => p.UserId == dp.UserId && p.Role == ParticipantRole.Driver && !p.IsDeleted));
                var driverAvailableSeats = Math.Max(0, driverTotalSeats - driverBookedCount);

                if (polyline.Count < 2)
                {
                    var openPayload = new
                    {
                        notification.id,
                        notification.passengerId,
                        notification.passengerFirstName,
                        notification.pickupAddress,
                        notification.dropoffAddress,
                        notification.pickupLat,
                        notification.pickupLng,
                        notification.dropoffLat,
                        notification.dropoffLng,
                        notification.distanceKm,
                        notification.etaMinutes,
                        notification.fare,
                        notification.platformFee,
                        notification.seats,
                        notification.paymentMethod,
                        notification.requestedTime,
                        totalSeats = driverTotalSeats,
                        availableSeats = driverAvailableSeats,
                        isOnActiveRoute = true,
                        showPopup = driverAvailableSeats > 0
                    };
                    // Open / Flexible Route mode: broadcast to online driver immediately
                    await _hub.Clients.Group(RideHub.UserGroup(dp.UserId)).SendAsync("RideRequestReceived", openPayload);
                    await _hub.Clients.Group(RideHub.DriverUserGroup(dp.UserId)).SendAsync("RideRequestReceived", openPayload);
                    await _hub.Clients.Group(RideHub.UserGroup(dp.UserId)).SendAsync("PassengerRequestReceived", openPayload);
                    await _hub.Clients.Group(RideHub.DriverUserGroup(dp.UserId)).SendAsync("PassengerRequestReceived", openPayload);
                    continue;
                }

                var eval = _corridorMatcher.EvaluateCorridorMatch(
                    (double)result.Data.SourceLatitude,
                    (double)result.Data.SourceLongitude,
                    (double)result.Data.DestinationLatitude,
                    (double)result.Data.DestinationLongitude,
                    polyline,
                    (double?)dTrip?.LastKnownLatitude,
                    (double?)dTrip?.LastKnownLongitude,
                    6.0,
                    searchRadius);

                var gatedPayload = new
                {
                    notification.id,
                    notification.passengerId,
                    notification.passengerFirstName,
                    notification.pickupAddress,
                    notification.dropoffAddress,
                    notification.pickupLat,
                    notification.pickupLng,
                    notification.dropoffLat,
                    notification.dropoffLng,
                    notification.distanceKm,
                    notification.etaMinutes,
                    notification.fare,
                    notification.platformFee,
                    notification.seats,
                    notification.paymentMethod,
                    notification.requestedTime,
                    totalSeats = driverTotalSeats,
                    availableSeats = driverAvailableSeats,
                    isOnActiveRoute = eval.IsMatch,
                    showPopup = eval.IsMatch && driverAvailableSeats > 0
                };

                await _hub.Clients.Group(RideHub.UserGroup(dp.UserId)).SendAsync("PassengerRequestReceived", gatedPayload);
                await _hub.Clients.Group(RideHub.DriverUserGroup(dp.UserId)).SendAsync("PassengerRequestReceived", gatedPayload);
                if (eval.IsMatch)
                {
                    await _hub.Clients.Group(RideHub.UserGroup(dp.UserId)).SendAsync("RideRequestReceived", gatedPayload);
                    await _hub.Clients.Group(RideHub.DriverUserGroup(dp.UserId)).SendAsync("RideRequestReceived", gatedPayload);
                }
            }

            await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideRequestReceived", notification);
        }
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet]
    [HttpGet("/api/v1/driver/requests")]
    public async Task<IActionResult> GetAllRequests([FromQuery] string? status = "Pending")
    {
        var query = _db.RideRequests
            .Include(r => r.User)
            .Include(r => r.Route)
            .Where(r => !r.IsDeleted);

        if (!string.IsNullOrWhiteSpace(status))
        {
            if (status.Equals("Pending", StringComparison.OrdinalIgnoreCase) || status.Equals("Open", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(r => r.Status == RideRequestStatus.Open);
            }
            else if (Enum.TryParse<RideRequestStatus>(status, true, out var st))
            {
                query = query.Where(r => r.Status == st);
            }
        }

        var list = await query
            .OrderByDescending(r => r.CreatedAt)
            .Take(100)
            .ToListAsync();

        var minValidDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-1));
        var seenOpenKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        list = list.Where(r =>
        {
            if (r.Status == RideRequestStatus.Open && r.TravelDate != default && r.TravelDate < minValidDate)
                return false;
            var pAddr = r.Route?.SourceAddress ?? "";
            var dAddr = r.Route?.DestinationAddress ?? "";
            var pLat = (double)(r.Route?.SourceLatitude ?? 0);
            var pLng = (double)(r.Route?.SourceLongitude ?? 0);
            var dLat = (double)(r.Route?.DestinationLatitude ?? 0);
            var dLng = (double)(r.Route?.DestinationLongitude ?? 0);
            if (RideSharing.Application.Common.ServiceAreaValidator.IsSameLocation(pLat, pLng, pAddr, dLat, dLng, dAddr))
                return false;
            if (r.Status == RideRequestStatus.Open)
            {
                var key = $"{r.UserId}|{pAddr.Trim()}|{dAddr.Trim()}";
                if (!seenOpenKeys.Add(key)) return false;
            }
            return true;
        }).ToList();

        var openDriverMode = false;
        string activeCorridorLabel = "";
        Dictionary<Guid, (bool isOnRoute, string reason)> gateMap = new();

        // If caller is a Driver (not Admin), tag every nearby request with Open Mode vs Locked Corridor gating
        if (User.IsInRole("Driver") && !IsAdmin)
        {
            var sysSettings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
            var searchRadius = sysSettings?.SearchRadiusKm > 0 ? sysSettings.SearchRadiusKm : 6.0;

            var activeTrip = await _db.DriverTrips
                .AsNoTracking()
                .Where(t => t.DriverId == UserId && !t.IsDeleted &&
                            (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
                .OrderByDescending(t => t.CreatedAt)
                .FirstOrDefaultAsync();

            var profile = await _db.DriverProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == UserId && !p.IsDeleted);
            var driverUser = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == UserId && !u.IsDeleted);
            string? corridorGenderFilter = null;
            if (!string.IsNullOrWhiteSpace(profile?.PreferredCorridor))
            {
                try
                {
                    using var gfDoc = JsonDocument.Parse(profile.PreferredCorridor);
                    if (gfDoc.RootElement.TryGetProperty("genderFilter", out var gfProp))
                        corridorGenderFilter = gfProp.GetString();
                }
                catch { }
            }

            list = list.Where(req =>
                req.UserId != UserId &&
                RideSharing.Application.Common.WomenOnlyPolicy.Evaluate(
                    req.User?.Gender,
                    req.GenderPreference,
                    req.User?.WomenOnlyPreference ?? false,
                    driverUser?.Gender,
                    activeTrip?.PassengerGenderPreference ?? PassengerGenderPreference.Anyone,
                    profile?.AllowedGender ?? GenderPreference.Any,
                    driverUser?.WomenOnlyPreference ?? false,
                    corridorGenderFilter).IsEligible).ToList();

            string? polyJson = activeTrip?.RouteGeometry;
            double? startLat = (double?)activeTrip?.SourceLatitude;
            double? startLng = (double?)activeTrip?.SourceLongitude;
            double? endLat = (double?)activeTrip?.DestinationLatitude;
            double? endLng = (double?)activeTrip?.DestinationLongitude;
            double? curLat = (double?)activeTrip?.LastKnownLatitude;
            double? curLng = (double?)activeTrip?.LastKnownLongitude;

            if (activeTrip != null)
            {
                activeCorridorLabel = $"{activeTrip.SourceAddress} → {activeTrip.DestinationAddress}";
            }
            else if (profile != null && !string.IsNullOrWhiteSpace(profile.PreferredCorridor))
            {
                try
                {
                    using var doc = JsonDocument.Parse(profile.PreferredCorridor);
                    var r = doc.RootElement;
                    var isCustom = r.TryGetProperty("isCustom", out var ic) && ic.GetBoolean();
                    if (isCustom)
                    {
                        if (r.TryGetProperty("routePolyline", out var rp)) polyJson = rp.GetString();
                        if (r.TryGetProperty("originLat", out var ol)) startLat ??= ol.GetDouble();
                        if (r.TryGetProperty("originLng", out var olg)) startLng ??= olg.GetDouble();
                        if (r.TryGetProperty("destLat", out var dl)) endLat ??= dl.GetDouble();
                        if (r.TryGetProperty("destLng", out var dlg)) endLng ??= dlg.GetDouble();
                        var oName = r.TryGetProperty("origin", out var on) ? on.GetString() : "Start";
                        var dName = r.TryGetProperty("destination", out var dn) ? dn.GetString() : "Destination";
                        activeCorridorLabel = $"{oName} → {dName}";
                    }
                }
                catch { }
            }

            var activeRide = await _db.Rides.AsNoTracking()
                .Include(r => r.Participants)
                .Where(r => !r.IsDeleted &&
                            (r.Status == RideStatus.Confirmed || r.Status == RideStatus.DriverArriving ||
                             r.Status == RideStatus.DriverArrived || r.Status == RideStatus.InProgress) &&
                            r.Participants.Any(p => p.UserId == UserId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
                .OrderByDescending(r => r.CreatedAt)
                .FirstOrDefaultAsync();

            curLat = (double?)activeRide?.DriverCurrentLat ?? curLat ?? startLat;
            curLng = (double?)activeRide?.DriverCurrentLng ?? curLng ?? startLng;

            var polyline = _corridorMatcher.ParsePolyline(polyJson, startLat, startLng, endLat, endLng);
            if (activeTrip == null && polyline.Count < 2)
            {
                // Mode 1: Open / Flexible Route mode (no custom route or locked ride yet)
                openDriverMode = true;
                list = list.Where(req => req.UserId != UserId).ToList();
                foreach (var req in list)
                {
                    gateMap[req.Id] = (true, "Open mode — accepting locks your route");
                }
            }
            else
            {
                // Mode 2: Keep ALL nearby requests visible, but strictly gate Accept button on active route
                list = list.Where(req => req.UserId != UserId).ToList();
                foreach (var req in list)
                {
                    var eval = _corridorMatcher.EvaluateCorridorMatch(
                        (double)(req.Route?.SourceLatitude ?? 0),
                        (double)(req.Route?.SourceLongitude ?? 0),
                        (double)(req.Route?.DestinationLatitude ?? 0),
                        (double)(req.Route?.DestinationLongitude ?? 0),
                        polyline,
                        curLat,
                        curLng,
                        6.0,
                        searchRadius);
                    gateMap[req.Id] = eval.IsMatch
                        ? (true, string.IsNullOrWhiteSpace(activeCorridorLabel) ? "On your active route" : $"Along your {activeCorridorLabel} route")
                        : (false, string.IsNullOrWhiteSpace(activeCorridorLabel) ? "Off your selected route" : $"Different corridor from {activeCorridorLabel}");
                }
            }
        }

        var fareSys = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
        var data = list.Select(r =>
        {
            double distKm = r.Route?.DistanceKm ?? 8.5;
            decimal fixedBase = fareSys?.FixedBaseFarePerPersonPkr > 0 ? fareSys.FixedBaseFarePerPersonPkr : 60m;
            decimal perKm = fareSys?.PerKmRatePkr > 0 ? fareSys.PerKmRatePkr : 22m;
            int seatsReq = r.SeatsNeeded > 0 ? r.SeatsNeeded : 1;
            decimal fare = (decimal)Math.Round(fixedBase + ((decimal)distKm * perKm / Math.Max(1, seatsReq)), 0) * seatsReq;
            decimal fee = Math.Round(fare * 0.05m, 0);
            var gate = gateMap.TryGetValue(r.Id, out var g) ? g : (isOnRoute: true, reason: "Open mode");
            return new
            {
                id = r.Id,
                passengerId = r.UserId,
                passengerFirstName = r.User != null ? r.User.FirstName : "Passenger",
                pickupAddress = r.Route?.SourceAddress ?? "Pickup",
                dropoffAddress = r.Route?.DestinationAddress ?? "Dropoff",
                pickupLat = (double)(r.Route?.SourceLatitude ?? 33.6625m),
                pickupLng = (double)(r.Route?.SourceLongitude ?? 73.0844m),
                dropoffLat = (double)(r.Route?.DestinationLatitude ?? 33.6938m),
                dropoffLng = (double)(r.Route?.DestinationLongitude ?? 73.0163m),
                distanceKm = distKm,
                etaMinutes = (int)(r.Route?.DurationMinutes ?? 18),
                fare = (double)fare,
                platformFee = (double)fee,
                seats = r.SeatsNeeded > 0 ? r.SeatsNeeded : 1,
                isOnActiveRoute = gate.isOnRoute,
                canAccept = gate.isOnRoute,
                routeGateReason = gate.reason,
                openMode = openDriverMode,
                paymentMethod = "Cash",
                requestedTime = r.CreatedAt,
                status = r.Status == RideRequestStatus.Open ? "Pending" : r.Status.ToString()
            };
        }).ToList();

        return Ok(ApiResponse<object>.SuccessResponse(data));
    }

    [HttpPost("{id:guid}/accept")]
    public async Task<IActionResult> AcceptRideRequest(Guid id)
    {
        var driverId = UserId;
        var driverProfile = await _db.DriverProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == driverId && !p.IsDeleted);
        var isDriver = User.IsInRole("Driver") || driverProfile != null;
        if (!isDriver && !IsAdmin)
        {
            return StatusCode(403, ApiResponse<object>.FailureResponse("Only registered drivers can accept ride requests."));
        }

        if (driverProfile != null && !driverProfile.IsAvailable)
        {
            return BadRequest(new
            {
                success = false,
                code = "DRIVER_OFFLINE",
                message = "You are currently Offline. Go Online to accept rides."
            });
        }

        // Part B: Enforce active remaining seat lock (authoritative backend check)
        var hasSeatLock = await _db.Rides.AsNoTracking()
            .AnyAsync(r => !r.IsDeleted && r.RemainingSeatsLocked &&
                           (r.Status == RideStatus.Confirmed || r.Status == RideStatus.DriverArriving ||
                            r.Status == RideStatus.DriverArrived || r.Status == RideStatus.InProgress) &&
                           r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted));
        if (hasSeatLock)
        {
            return BadRequest(new
            {
                success = false,
                code = "SEATS_LOCKED",
                message = "Remaining seats are temporarily locked by an active shared-journey agreement."
            });
        }

        var req = await _db.RideRequests
            .Include(r => r.User)
            .Include(r => r.Route)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

        if (req == null)
        {
            return NotFound(ApiResponse<object>.FailureResponse("Ride request not found."));
        }

        if (req.Status != RideRequestStatus.Open)
        {
            return Conflict(new
            {
                success = false,
                code = "RIDE_ALREADY_TAKEN",
                message = "This ride request has already been accepted by another driver or is no longer available."
            });
        }

        // ==========================================
        // PART 4 — Locked Seats & Matching Verification
        // ==========================================
        var activeTrip = await _db.DriverTrips
            .Include(t => t.Driver)
            .Include(t => t.Vehicle)
            .Where(t => t.DriverId == driverId && (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress) && !t.IsDeleted)
            .OrderByDescending(t => t.CreatedAt)
            .FirstOrDefaultAsync();

        var driverUser = activeTrip?.Driver ?? await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == driverId && !u.IsDeleted);
        string? acceptCorridorGenderFilter = null;
        if (!string.IsNullOrWhiteSpace(driverProfile?.PreferredCorridor))
        {
            try
            {
                using var gfDoc = JsonDocument.Parse(driverProfile.PreferredCorridor);
                if (gfDoc.RootElement.TryGetProperty("genderFilter", out var gfProp))
                    acceptCorridorGenderFilter = gfProp.GetString();
            }
            catch { }
        }

        var genderEval = RideSharing.Application.Common.WomenOnlyPolicy.Evaluate(
            req.User?.Gender,
            req.GenderPreference,
            req.User?.WomenOnlyPreference ?? false,
            driverUser?.Gender,
            activeTrip?.PassengerGenderPreference ?? PassengerGenderPreference.Anyone,
            driverProfile?.AllowedGender ?? GenderPreference.Any,
            driverUser?.WomenOnlyPreference ?? false,
            acceptCorridorGenderFilter);

        if (!genderEval.IsEligible)
        {
            return BadRequest(new
            {
                success = false,
                code = "WOMEN_ONLY_RESTRICTION",
                message = genderEval.RejectionReason ?? "This ride request does not satisfy Women Only matching rules."
            });
        }

        if (activeTrip != null)
        {
            var acceptedRidesCount = await _db.Rides
                .Where(r => r.Route.UserId == driverId && (r.Status == RideStatus.Confirmed || r.Status == RideStatus.InProgress) && !r.IsDeleted)
                .CountAsync();
            var availableSeats = Math.Max(0, activeTrip.TotalSeats - acceptedRidesCount);

            if (availableSeats <= 0)
            {
                return Conflict(new
                {
                    success = false,
                    code = "SEATS_FULL",
                    message = "Your seats are full. No more passengers can be accepted for this trip."
                });
            }

            if (req.SeatsNeeded > availableSeats)
            {
                return Conflict(new
                {
                    success = false,
                    code = "SEATS_INSUFFICIENT",
                    message = $"This request requires {req.SeatsNeeded} seats, but you only have {availableSeats} seat(s) available."
                });
            }

            var sysSettings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
            var searchRadius = sysSettings?.SearchRadiusKm > 0 ? sysSettings.SearchRadiusKm : 6.0;
            var polyline = _corridorMatcher.ParsePolyline(
                activeTrip.RouteGeometry,
                (double)activeTrip.SourceLatitude,
                (double)activeTrip.SourceLongitude,
                (double)activeTrip.DestinationLatitude,
                (double)activeTrip.DestinationLongitude);

            var eval = _corridorMatcher.EvaluateCorridorMatch(
                (double)(req.Route?.SourceLatitude ?? 0),
                (double)(req.Route?.SourceLongitude ?? 0),
                (double)(req.Route?.DestinationLatitude ?? 0),
                (double)(req.Route?.DestinationLongitude ?? 0),
                polyline,
                (double?)activeTrip.LastKnownLatitude,
                (double?)activeTrip.LastKnownLongitude,
                6.0,
                searchRadius);

            if (!eval.IsMatch)
            {
                return BadRequest(ApiResponse<object>.FailureResponse($"Ride request does not match your active corridor: {eval.Reason}"));
            }
        }

        double distKm = req.Route?.DistanceKm ?? 8.5;
        decimal fare = (decimal)Math.Round(50 + (distKm * 18), 0);
        if (fare < 120m) fare = 180m;
        decimal requiredCommission = Math.Round(fare * 0.05m, 2);
        var (canAccept, errorCode, errorMsg) = await _walletService.CanDriverAcceptRideAsync(driverId, requiredCommission);
        if (!canAccept)
        {
            return StatusCode(402, new
            {
                success = false,
                code = "WALLET_INSUFFICIENT",
                message = errorMsg ?? "Your wallet balance is too low to accept this ride. Please recharge your wallet."
            });
        }

        req.Status = RideRequestStatus.Matched;
        req.UpdatedAt = DateTime.UtcNow;

        var vehicle = await _db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == driverId && v.IsActive && !v.IsDeleted);
        var route = new Domain.Entities.Route
        {
            Id = Guid.NewGuid(),
            UserId = driverId,
            SourceLatitude = req.Route?.SourceLatitude ?? 33.6625m,
            SourceLongitude = req.Route?.SourceLongitude ?? 73.0844m,
            SourceAddress = req.Route?.SourceAddress ?? "Pickup",
            DestinationLatitude = req.Route?.DestinationLatitude ?? 33.6938m,
            DestinationLongitude = req.Route?.DestinationLongitude ?? 73.0163m,
            DestinationAddress = req.Route?.DestinationAddress ?? "Dropoff",
            DistanceKm = req.Route?.DistanceKm ?? 8.5,
            PreferredDepartureTime = TimeOnly.FromDateTime(DateTime.UtcNow),
            IsDriverRoute = true,
            AvailableSeats = req.SeatsNeeded,
            CreatedAt = DateTime.UtcNow
        };
        _db.Routes.Add(route);

        var rideId = Guid.NewGuid();
        var boardingOtp = new Random().Next(1000, 9999).ToString();
        var ride = new Ride
        {
            Id = rideId,
            RouteId = route.Id,
            VehicleId = vehicle?.Id,
            TravelDate = DateOnly.FromDateTime(DateTime.UtcNow),
            ScheduledDepartureTime = TimeOnly.FromDateTime(DateTime.UtcNow),
            Status = RideStatus.Confirmed,
            FareAmount = fare,
            DistanceKm = (decimal)route.DistanceKm,
            BoardingOtp = boardingOtp,
            Notes = "PaymentMethod:Cash",
            RideGenderFilter = RideSharing.Domain.Enums.GenderPreference.Any,
            CreatedAt = DateTime.UtcNow,
            ConfirmedAt = DateTime.UtcNow,
            Participants = new List<RideParticipant>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    RideId = rideId,
                    UserId = req.UserId,
                    Role = ParticipantRole.Passenger,
                    HasConfirmed = true,
                    SeatCount = Math.Max(1, req.SeatsNeeded),
                    PickupAddress = route.SourceAddress,
                    DropoffAddress = route.DestinationAddress,
                    PickupLat = (double)route.SourceLatitude,
                    PickupLng = (double)route.SourceLongitude,
                    DropoffLat = (double)route.DestinationLatitude,
                    DropoffLng = (double)route.DestinationLongitude,
                    AllocatedFare = fare,
                    CreatedAt = DateTime.UtcNow
                },
                new() { Id = Guid.NewGuid(), RideId = rideId, UserId = driverId, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = DateTime.UtcNow }
            },
            History = new List<RideHistory>
            {
                new() { Id = Guid.NewGuid(), RideId = rideId, FromStatus = RideStatus.Requested, ToStatus = RideStatus.Confirmed, Note = "Ride request accepted by driver", ChangedByUserId = driverId, ChangedAt = DateTime.UtcNow, CreatedAt = DateTime.UtcNow }
            }
        };

        _db.Rides.Add(ride);

        // Automatic Route Lock on First Accept when driver is in Open Mode (no active DriverTrip yet)
        if (activeTrip == null && vehicle != null)
        {
            _db.DriverTrips.Add(new DriverTrip
            {
                Id = Guid.NewGuid(),
                DriverId = driverId,
                VehicleId = vehicle.Id,
                SourceAddress = route.SourceAddress,
                SourceLatitude = route.SourceLatitude,
                SourceLongitude = route.SourceLongitude,
                DestinationAddress = route.DestinationAddress,
                DestinationLatitude = route.DestinationLatitude,
                DestinationLongitude = route.DestinationLongitude,
                DistanceKm = route.DistanceKm ?? 0,
                RouteGeometry = System.Text.Json.JsonSerializer.Serialize(new[]
                {
                    new[] { (double)route.SourceLatitude, (double)route.SourceLongitude },
                    new[] { (double)route.DestinationLatitude, (double)route.DestinationLongitude }
                }),
                TotalSeats = vehicle.SeatingCapacity > 0 ? vehicle.SeatingCapacity : 4,
                DepartureTime = DateTime.UtcNow,
                Status = DriverTripStatus.Active,
                LastKnownLatitude = route.SourceLatitude,
                LastKnownLongitude = route.SourceLongitude,
                CreatedAt = DateTime.UtcNow
            });
        }

        _db.Payments.Add(new Domain.Entities.Payment
        {
            Id = Guid.NewGuid(),
            RideId = ride.Id,
            PayerUserId = req.UserId,
            PayeeUserId = driverId,
            Amount = fare,
            BaseFare = 80m,
            DistanceKm = (decimal)route.DistanceKm,
            DistanceFare = Math.Max(0m, fare - 80m),
            SharedFare = fare,
            Method = PaymentMethodType.Cash,
            Status = PaymentStatus.Pending,
            CreatedAt = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        // Part A: Recalculate shared fares across all active passengers for this driver
        await _sharedFare.RecalculateForDriverActiveRidesAsync(driverId, "PassengerJoined");

        var totalSeats = vehicle?.SeatingCapacity > 0 ? vehicle.SeatingCapacity : 4;
        var activeRidesForDriver = await _db.Rides.AsNoTracking()
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted &&
                        (r.Status == RideStatus.Confirmed || r.Status == RideStatus.DriverArriving ||
                         r.Status == RideStatus.DriverArrived || r.Status == RideStatus.InProgress) &&
                        r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
            .ToListAsync();
        var bookedCount = activeRidesForDriver.Count;
        var availSeats = Math.Max(0, totalSeats - bookedCount);
        var bookedRidersList = activeRidesForDriver
            .Select(r => r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted))
            .Where(p => p != null)
            .Select(p => new
            {
                passengerId = p!.UserId,
                name = p.User != null ? $"{p.User.FirstName} {p.User.LastName}".Trim() : "Passenger",
                gender = p.User?.Gender.ToString() ?? "PreferNotToSay",
                seatsBooked = 1
            }).ToList();

        var seatUpdatePayload = new
        {
            driverId = driverId.ToString(),
            totalSeats,
            availableSeats = availSeats,
            bookedCount,
            bookedRiders = bookedRidersList,
            at = DateTime.UtcNow
        };
        await _hub.Clients.All.SendAsync("SeatAvailabilityUpdated", seatUpdatePayload);

        if (activeTrip == null && vehicle != null)
        {
            var corridorLockPayload = new
            {
                driverId = driverId.ToString(),
                origin = route.SourceAddress,
                destination = route.DestinationAddress,
                originLat = (double)route.SourceLatitude,
                originLng = (double)route.SourceLongitude,
                destLat = (double)route.DestinationLatitude,
                destLng = (double)route.DestinationLongitude,
                isCustom = false,
                routeSource = "AutoFromRide",
                totalSeats,
                availableSeats = availSeats,
                at = DateTime.UtcNow
            };
            await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("DriverCorridorUpdated", corridorLockPayload);
            await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("DriverCorridorUpdated", corridorLockPayload);
            await _hub.Clients.All.SendAsync("DriverCorridorUpdated", corridorLockPayload);
        }

        var acceptedBroadcast = new
        {
            requestId = req.Id,
            rideId = ride.Id,
            driverId = driverId,
            passengerId = req.UserId,
            passengerFirstName = req.User?.FirstName ?? "Passenger",
            fare = fare,
            pickup = route.SourceAddress,
            dropoff = route.DestinationAddress,
            otp = boardingOtp,
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.DriverGroup).SendAsync("RideRequestTaken", new { requestId = req.Id, driverId });
        await _hub.Clients.Group(RideHub.UserGroup(req.UserId)).SendAsync("RideRequestAccepted", acceptedBroadcast);
        await _hub.Clients.Group(RideHub.PassengerUserGroup(req.UserId)).SendAsync("RideRequestAccepted", acceptedBroadcast);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideRequestAccepted", acceptedBroadcast);
        await _hub.Clients.Group(RideHub.UserGroup(req.UserId)).SendAsync("RideHistoryUpdated", new { rideId = ride.Id, status = "Confirmed" });
        await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("RideHistoryUpdated", new { rideId = ride.Id, status = "Confirmed" });
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideHistoryUpdated", new { rideId = ride.Id, status = "Confirmed" });
        await _hub.Clients.All.SendAsync("RideRequestTaken", new { requestId = req.Id });

        return Ok(ApiResponse<object>.SuccessResponse(acceptedBroadcast, "Ride request accepted successfully."));
    }

    [HttpPost("{id:guid}/decline")]
    public IActionResult DeclineRideRequest(Guid id)
    {
        return Ok(ApiResponse<object>.SuccessResponse(new { requestId = id, status = "Declined" }, "Request declined."));
    }

    [HttpGet("my")]
    public async Task<IActionResult> GetMy()
    {
        var result = await _service.GetMyAsync(UserId);
        return Ok(result);
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> GetById(Guid id)
    {
        var result = await _service.GetByIdAsync(id, UserId, IsAdmin);
        if (!result.Success)
            return result.Message.Contains("Not allowed") ? Forbid() : NotFound(result);
        return Ok(result);
    }

    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid id)
    {
        var result = await _service.CancelAsync(id, UserId);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    /// <summary>Run matching engine and return ranked matches.</summary>
    [HttpPost("{id:guid}/match")]
    public async Task<IActionResult> Match(Guid id)
    {
        var result = await _service.RunMatchingAsync(id, UserId);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("{id:guid}/matches")]
    public async Task<IActionResult> GetMatches(Guid id)
    {
        var result = await _service.GetMatchesAsync(id, UserId);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("matches/{matchId:guid}/respond")]
    public async Task<IActionResult> Respond(Guid matchId, [FromBody] RespondMatchRequest body)
    {
        var result = await _service.RespondToMatchAsync(matchId, UserId, body.Accept);
        return result.Success ? Ok(result) : BadRequest(result);
    }
}

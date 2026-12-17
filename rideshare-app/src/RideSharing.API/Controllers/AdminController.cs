using System.Security.Claims;
using System.Text.Json;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Admin;
using RideSharing.Application.DTOs.Wallets;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/admin")]
[Authorize(Roles = "Admin")]
public class AdminController : ControllerBase
{
    private readonly IAdminService _admin;
    private readonly RideSharingDbContext _db;
    private readonly IHubContext<RideHub> _hub;
    private readonly IDriverWalletService _walletService;

    public AdminController(IAdminService admin, RideSharingDbContext db, IHubContext<RideHub> hub, IDriverWalletService walletService)
    {
        _admin = admin;
        _db = db;
        _hub = hub;
        _walletService = walletService;
    }

    private Guid AdminId =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var g) ? g : Guid.Empty;

    // ==========================================
    // 2B. Live Operations Map & Real-Time KPIs
    // ==========================================
    [HttpGet("overview")]
    [HttpGet("dashboard")]
    [HttpGet("operations")]
    [RequireAdminModule("live_operations")]
    public async Task<IActionResult> GetLiveOperations()
    {
        var activeStatuses = new[] { RideStatus.Matched, RideStatus.Confirmed, RideStatus.DriverArriving, RideStatus.DriverArrived, RideStatus.InProgress };
        var activeRidesCount = await _db.Rides
            .CountAsync(r => !r.IsDeleted && activeStatuses.Contains(r.Status));

        var onlineDriversCount = await _db.DriverProfiles
            .CountAsync(d => !d.IsDeleted && d.IsAvailable);

        var activeDriverTripsCount = await _db.DriverTrips
            .CountAsync(t => !t.IsDeleted && (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress));

        var completedRidesCount = await _db.Rides
            .CountAsync(r => !r.IsDeleted && r.Status == RideStatus.Completed);

        var cancelledRidesCount = await _db.Rides
            .CountAsync(r => !r.IsDeleted && r.Status == RideStatus.Cancelled);

        var pendingRequestsCount = await _db.RideRequests
            .CountAsync(rq => !rq.IsDeleted && rq.Status == RideRequestStatus.Open);

        var todayStart = DateTime.UtcNow.Date;
        var todayRevenue = await _db.Rides
            .Where(r => !r.IsDeleted && r.Status == RideStatus.Completed && r.CompletedAt >= todayStart)
            .SumAsync(r => r.FareAmount ?? 0);

        var openSosCount = await _db.SosAlerts
            .CountAsync(s => !s.IsDeleted && (s.Status == "Active" || s.Status == "Acknowledged"));

        var pendingTopUpsCount = await _db.TopUpRequests
            .CountAsync(t => !t.IsDeleted && t.Status == TopUpRequestStatus.Pending);

        var commissionEarned = Math.Round((double)todayRevenue * 0.05, 2);

        // Fetch online drivers with vehicle, location, and corridor
        var drivers = await _db.DriverProfiles
            .Include(d => d.User)
            .Where(d => !d.IsDeleted && d.IsAvailable)
            .ToListAsync();

        var driverUserIds = drivers.Select(d => d.UserId).ToList();
        var vehiclesList = await _db.Vehicles
            .Where(v => driverUserIds.Contains(v.DriverId) && v.IsActive && !v.IsDeleted)
            .ToListAsync();
        var vehicles = vehiclesList
            .GroupBy(v => v.DriverId)
            .ToDictionary(g => g.Key, g => g.First());

        // Fetch active rides across all active statuses
        var activeRides = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted && activeStatuses.Contains(r.Status))
            .OrderByDescending(r => r.CreatedAt)
            .Take(50)
            .ToListAsync();

        var activeRideIds = activeRides.Select(r => r.Id).ToList();
        var activePayments = await _db.Payments.AsNoTracking()
            .Where(p => activeRideIds.Contains(p.RideId) && !p.IsDeleted)
            .ToListAsync();

        var activeRidesByDriver = activeRides
            .Select(r => new { Ride = r, DriverPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted) })
            .Where(x => x.DriverPart != null)
            .GroupBy(x => x.DriverPart!.UserId)
            .ToDictionary(g => g.Key, g => g.Select(x => x.Ride).ToList());

        var activeTripsByDriver = await _db.DriverTrips.AsNoTracking()
            .Where(t => driverUserIds.Contains(t.DriverId) && !t.IsDeleted &&
                        (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
            .OrderByDescending(t => t.CreatedAt)
            .ToListAsync();
        var latestTripByDriver = activeTripsByDriver
            .GroupBy(t => t.DriverId)
            .ToDictionary(g => g.Key, g => g.First());

        var onlineDriversList = drivers.Select(d =>
        {
            vehicles.TryGetValue(d.UserId, out var v);
            latestTripByDriver.TryGetValue(d.UserId, out var trip);
            activeRidesByDriver.TryGetValue(d.UserId, out var driverActiveRides);
            driverActiveRides ??= new List<Ride>();

            string origin = trip?.SourceAddress ?? "Faizabad Interchange";
            string dest = trip?.DestinationAddress ?? "Blue Area";
            string genderFilter = "Any";
            int totalSeats = v?.SeatingCapacity > 0 ? v.SeatingCapacity : (trip?.TotalSeats > 0 ? trip.TotalSeats : 4);
            string selectedViaRoute = trip != null && !string.IsNullOrWhiteSpace(trip.ViaRoads) ? trip.ViaRoads : "Via Islamabad Expressway · Faizabad";
            double lat = (double)(trip?.LastKnownLatitude ?? 33.6625m);
            double lng = (double)(trip?.LastKnownLongitude ?? 73.0844m);
            double? destLat = trip != null ? (double)trip.DestinationLatitude : null;
            double? destLng = trip != null ? (double)trip.DestinationLongitude : null;
            object? routePolyline = null;
            double heading = 45;

            if (!string.IsNullOrWhiteSpace(d.PreferredCorridor))
            {
                try
                {
                    var doc = JsonDocument.Parse(d.PreferredCorridor);
                    if (trip == null && doc.RootElement.TryGetProperty("origin", out var op)) origin = op.GetString() ?? origin;
                    if (trip == null && doc.RootElement.TryGetProperty("destination", out var dp)) dest = dp.GetString() ?? dest;
                    if (doc.RootElement.TryGetProperty("selectedViaRouteLabel", out var vlp)) selectedViaRoute = vlp.GetString() ?? selectedViaRoute;
                    if (doc.RootElement.TryGetProperty("totalSeats", out var tsp) && tsp.GetInt32() > 0 && v == null) totalSeats = tsp.GetInt32();
                    if (doc.RootElement.TryGetProperty("genderFilter", out var gp2)) genderFilter = gp2.GetString() ?? genderFilter;
                    if (trip?.LastKnownLatitude == null && doc.RootElement.TryGetProperty("originLat", out var lp)) lat = lp.GetDouble();
                    if (trip?.LastKnownLongitude == null && doc.RootElement.TryGetProperty("originLng", out var gp)) lng = gp.GetDouble();
                    if (destLat == null && doc.RootElement.TryGetProperty("destinationLat", out var dlp) && dlp.ValueKind == JsonValueKind.Number) destLat = dlp.GetDouble();
                    else if (destLat == null && doc.RootElement.TryGetProperty("destLat", out var dlp2) && dlp2.ValueKind == JsonValueKind.Number) destLat = dlp2.GetDouble();
                    if (destLng == null && doc.RootElement.TryGetProperty("destinationLng", out var dlngp) && dlngp.ValueKind == JsonValueKind.Number) destLng = dlngp.GetDouble();
                    else if (destLng == null && doc.RootElement.TryGetProperty("destLng", out var dlngp2) && dlngp2.ValueKind == JsonValueKind.Number) destLng = dlngp2.GetDouble();
                    if (doc.RootElement.TryGetProperty("routePolyline", out var rpp) && rpp.ValueKind != JsonValueKind.Null)
                        routePolyline = JsonSerializer.Deserialize<object>(rpp.GetRawText());
                }
                catch { }
            }

            var latestGpsRide = driverActiveRides
                .Where(r => r.DriverCurrentLat.HasValue && r.DriverCurrentLng.HasValue)
                .OrderByDescending(r => r.DriverLastLocationAt ?? r.UpdatedAt ?? r.CreatedAt)
                .FirstOrDefault();
            if (latestGpsRide != null)
            {
                lat = (double)latestGpsRide.DriverCurrentLat!.Value;
                lng = (double)latestGpsRide.DriverCurrentLng!.Value;
            }

            int filledSeats = driverActiveRides.Sum(r => Math.Max(1, r.SeatsBooked));
            int availableSeats = Math.Max(0, totalSeats - filledSeats);

            var bookedRiders = driverActiveRides.Select(r =>
            {
                var pPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);
                return (object)new
                {
                    rideId = r.Id,
                    bookingId = r.Id,
                    pnrCode = !string.IsNullOrWhiteSpace(r.PnrCode) ? r.PnrCode : Ride.GeneratePnr(r.Id),
                    passengerId = pPart?.UserId,
                    name = pPart?.User != null ? $"{pPart.User.FirstName} {pPart.User.LastName}".Trim() : "Passenger",
                    phone = pPart?.User?.PhoneNumber ?? "",
                    gender = pPart?.User?.Gender.ToString() ?? "PreferNotToSay",
                    pickupAddress = r.Route?.SourceAddress ?? "Pickup",
                    dropoffAddress = r.Route?.DestinationAddress ?? "Dropoff",
                    pickupLat = (double)(r.Route?.SourceLatitude ?? 0),
                    pickupLng = (double)(r.Route?.SourceLongitude ?? 0),
                    dropoffLat = (double)(r.Route?.DestinationLatitude ?? 0),
                    dropoffLng = (double)(r.Route?.DestinationLongitude ?? 0),
                    seatsBooked = Math.Max(1, r.SeatsBooked),
                    fare = (double)(r.FareAmount ?? 0),
                    status = r.Status.ToString()
                };
            }).ToList();

            return new
            {
                driverId = d.UserId,
                driverTripId = trip?.Id,
                driverName = $"{d.User?.FirstName} {d.User?.LastName}".Trim(),
                phone = d.User?.PhoneNumber ?? "",
                rating = (double)d.AverageRating,
                completedTrips = d.TotalRidesCompleted,
                vehicle = v != null ? $"{v.Color} {v.Make} {v.Model}" : "Vehicle",
                plate = v?.RegistrationNumber ?? "REG-000",
                corridor = $"{origin} → {dest}",
                selectedViaRoute,
                selectedViaRouteLabel = selectedViaRoute,
                totalSeats,
                availableSeats,
                occupiedSeats = filledSeats,
                seatOccupancyText = $"{filledSeats}/{totalSeats} seats filled",
                bookedRiders,
                activePassengerCount = driverActiveRides.Count,
                genderFilter,
                lat,
                lng,
                lastLocationAt = latestGpsRide?.DriverLastLocationAt ?? d.UpdatedAt,
                destLat,
                destLng,
                routePolyline,
                heading,
                isOnline = d.IsAvailable
            };
        }).ToList();

        var activeRidesList = activeRides.Select(r =>
        {
            var pPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);
            var dPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted);
            var pay = activePayments.FirstOrDefault(p => p.RideId == r.Id);
            return new
            {
                id = r.Id,
                bookingId = r.Id,
                pnrCode = !string.IsNullOrWhiteSpace(r.PnrCode) ? r.PnrCode : Ride.GeneratePnr(r.Id),
                driverTripId = r.DriverTripId,
                status = r.Status.ToString(),
                passengerId = pPart?.UserId,
                passengerName = pPart?.User != null ? $"{pPart.User.FirstName} {pPart.User.LastName}".Trim() : "Passenger",
                passengerPhone = pPart?.User?.PhoneNumber ?? "",
                driverId = dPart?.UserId,
                driverName = dPart?.User != null ? $"{dPart.User.FirstName} {dPart.User.LastName}".Trim() : "Driver",
                driverPhone = dPart?.User?.PhoneNumber ?? "",
                vehiclePlate = r.Vehicle?.RegistrationNumber ?? "REG",
                origin = r.Route?.SourceAddress ?? "Origin",
                destination = r.Route?.DestinationAddress ?? "Destination",
                seatsBooked = Math.Max(1, r.SeatsBooked),
                fare = (double)(r.FareAmount ?? 0),
                paymentMethod = !string.IsNullOrWhiteSpace(r.PaymentMethod) ? r.PaymentMethod : (r.Notes?.Contains("Online", StringComparison.OrdinalIgnoreCase) == true ? "OnlinePayment" : "Cash"),
                paymentStatus = pay?.Status.ToString() ?? "Pending",
                pickupLat = (double)(r.Route?.SourceLatitude ?? 33.66m),
                pickupLng = (double)(r.Route?.SourceLongitude ?? 73.08m),
                dropoffLat = (double)(r.Route?.DestinationLatitude ?? 33.69m),
                dropoffLng = (double)(r.Route?.DestinationLongitude ?? 73.01m),
                driverCurrentLat = r.DriverCurrentLat.HasValue ? (double?)r.DriverCurrentLat.Value : null,
                driverCurrentLng = r.DriverCurrentLng.HasValue ? (double?)r.DriverCurrentLng.Value : null,
                driverLastLocationAt = r.DriverLastLocationAt,
                passengerLocationSharingEnabled = r.PassengerLocationSharingEnabled,
                passengerCurrentLat = r.PassengerLocationSharingEnabled && r.PassengerCurrentLat.HasValue ? (double?)r.PassengerCurrentLat.Value : null,
                passengerCurrentLng = r.PassengerLocationSharingEnabled && r.PassengerCurrentLng.HasValue ? (double?)r.PassengerCurrentLng.Value : null,
                stops = r.StopsJson,
                createdAt = r.CreatedAt,
                startedAt = r.StartedAt
            };
        }).ToList();

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            kpis = new
            {
                activeRides = activeRidesCount,
                driverTripsActive = activeDriverTripsCount,
                assignedPassengers = activeRidesCount,
                onlineDrivers = onlineDriversCount,
                completedRides = completedRidesCount,
                cancelledRides = cancelledRidesCount,
                pendingRequests = pendingRequestsCount,
                liveSearches = pendingRequestsCount,
                todayRevenue = (double)todayRevenue,
                todayGrossFare = (double)todayRevenue,
                commissionEarned = commissionEarned,
                platformCommission = commissionEarned,
                pendingTopUps = pendingTopUpsCount,
                openSosAlerts = openSosCount,
                openSos = openSosCount
            },
            onlineDrivers = onlineDriversList,
            activeRides = activeRidesList
        }));
    }

    [HttpGet("live-monitoring")]
    [RequireAdminModule("live_operations")]
    public async Task<IActionResult> GetLiveMonitoring()
    {
        var activeStatuses = new[] { RideStatus.Matched, RideStatus.Confirmed, RideStatus.DriverArriving, RideStatus.DriverArrived, RideStatus.InProgress };

        var allRides = await _db.Rides.AsNoTracking()
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted && activeStatuses.Contains(r.Status))
            .OrderByDescending(r => r.CreatedAt)
            .ToListAsync();

        var rideIds = allRides.Select(r => r.Id).ToList();
        var payments = await _db.Payments.AsNoTracking()
            .Where(p => rideIds.Contains(p.RideId) && !p.IsDeleted)
            .ToListAsync();

        var activeTrips = await _db.DriverTrips.AsNoTracking()
            .Include(t => t.Driver)
            .Include(t => t.Vehicle)
            .Where(t => !t.IsDeleted && (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
            .OrderByDescending(t => t.CreatedAt)
            .ToListAsync();

        var onlineProfiles = await _db.DriverProfiles.AsNoTracking()
            .Include(d => d.User)
            .Where(d => !d.IsDeleted && d.IsAvailable)
            .ToListAsync();

        var driverIdsFromRides = allRides
            .Select(r => r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted)?.UserId ?? Guid.Empty)
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToList();

        var allRelevantDriverIds = activeTrips.Select(t => t.DriverId)
            .Concat(onlineProfiles.Select(d => d.UserId))
            .Concat(driverIdsFromRides)
            .Distinct()
            .ToList();

        var vehicles = await _db.Vehicles.AsNoTracking()
            .Where(v => allRelevantDriverIds.Contains(v.DriverId) && v.IsActive && !v.IsDeleted)
            .ToListAsync();
        var vehicleMap = vehicles.GroupBy(v => v.DriverId).ToDictionary(g => g.Key, g => g.First());

        var driverUsers = await _db.Users.AsNoTracking()
            .Where(u => allRelevantDriverIds.Contains(u.Id) && !u.IsDeleted)
            .ToDictionaryAsync(u => u.Id);

        var driverAssignments = allRelevantDriverIds.Select(dId =>
        {
            driverUsers.TryGetValue(dId, out var dUser);
            vehicleMap.TryGetValue(dId, out var veh);
            var profile = onlineProfiles.FirstOrDefault(p => p.UserId == dId);
            var trip = activeTrips.FirstOrDefault(t => t.DriverId == dId);
            var driverRides = allRides
                .Where(r => r.Participants.Any(p => p.UserId == dId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
                .ToList();

            var latestGpsRide = driverRides
                .Where(r => r.DriverCurrentLat.HasValue && r.DriverCurrentLng.HasValue)
                .OrderByDescending(r => r.DriverLastLocationAt ?? r.UpdatedAt ?? r.CreatedAt)
                .FirstOrDefault();

            var totalSeats = veh?.SeatingCapacity > 0 ? veh.SeatingCapacity : (trip?.TotalSeats > 0 ? trip.TotalSeats : 4);
            var bookedSeats = driverRides.Sum(r => Math.Max(1, r.SeatsBooked));

            return new
            {
                driverId = dId,
                driverTripId = trip?.Id,
                driverName = dUser != null ? $"{dUser.FirstName} {dUser.LastName}".Trim() : "Driver",
                driverPhone = dUser?.PhoneNumber ?? "",
                isOnline = profile?.IsAvailable ?? false,
                tripStatus = trip?.Status.ToString() ?? (driverRides.Any(r => r.Status == RideStatus.InProgress) ? "InProgress" : "Active"),
                vehicle = veh != null ? $"{veh.Color} {veh.Make} {veh.Model}".Trim() : "Vehicle",
                registrationNumber = veh?.RegistrationNumber ?? "N/A",
                routeLabel = trip != null ? $"{trip.SourceAddress} → {trip.DestinationAddress}" : (driverRides.FirstOrDefault()?.Route != null ? $"{driverRides.First().Route.SourceAddress} → {driverRides.First().Route.DestinationAddress}" : "Corridor"),
                routeOriginLat = trip != null ? (double)trip.SourceLatitude : (double?)(driverRides.FirstOrDefault()?.Route?.SourceLatitude),
                routeOriginLng = trip != null ? (double)trip.SourceLongitude : (double?)(driverRides.FirstOrDefault()?.Route?.SourceLongitude),
                routeDestLat = trip != null ? (double)trip.DestinationLatitude : (double?)(driverRides.FirstOrDefault()?.Route?.DestinationLatitude),
                routeDestLng = trip != null ? (double)trip.DestinationLongitude : (double?)(driverRides.FirstOrDefault()?.Route?.DestinationLongitude),
                driverLat = latestGpsRide?.DriverCurrentLat != null ? (double?)latestGpsRide.DriverCurrentLat.Value : (trip?.LastKnownLatitude != null ? (double?)trip.LastKnownLatitude.Value : null),
                driverLng = latestGpsRide?.DriverCurrentLng != null ? (double?)latestGpsRide.DriverCurrentLng.Value : (trip?.LastKnownLongitude != null ? (double?)trip.LastKnownLongitude.Value : null),
                lastLocationAt = latestGpsRide?.DriverLastLocationAt ?? profile?.UpdatedAt,
                totalSeats,
                bookedSeats,
                availableSeats = Math.Max(0, totalSeats - bookedSeats),
                activePassengersCount = driverRides.Count,
                passengers = driverRides.Select(r =>
                {
                    var pPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);
                    var pay = payments.FirstOrDefault(p => p.RideId == r.Id);
                    return new
                    {
                        rideId = r.Id,
                        bookingId = r.Id,
                        pnrCode = !string.IsNullOrWhiteSpace(r.PnrCode) ? r.PnrCode : Ride.GeneratePnr(r.Id),
                        passengerId = pPart?.UserId,
                        passengerName = pPart?.User != null ? $"{pPart.User.FirstName} {pPart.User.LastName}".Trim() : "Passenger",
                        passengerPhone = pPart?.User?.PhoneNumber ?? "",
                        pickupAddress = r.Route?.SourceAddress ?? "Pickup",
                        dropoffAddress = r.Route?.DestinationAddress ?? "Dropoff",
                        pickupLat = (double)(r.Route?.SourceLatitude ?? 0),
                        pickupLng = (double)(r.Route?.SourceLongitude ?? 0),
                        dropoffLat = (double)(r.Route?.DestinationLatitude ?? 0),
                        dropoffLng = (double)(r.Route?.DestinationLongitude ?? 0),
                        seatsBooked = Math.Max(1, r.SeatsBooked),
                        status = r.Status.ToString(),
                        fare = (double)(r.FareAmount ?? 0),
                        paymentMethod = !string.IsNullOrWhiteSpace(r.PaymentMethod) ? r.PaymentMethod : (r.Notes?.Contains("Online", StringComparison.OrdinalIgnoreCase) == true ? "OnlinePayment" : "Cash"),
                        paymentStatus = pay?.Status.ToString() ?? "Pending",
                        startedAt = r.StartedAt,
                        arrivedAt = r.ArrivedAt,
                        passengerLocationSharingEnabled = r.PassengerLocationSharingEnabled,
                        passengerCurrentLat = r.PassengerLocationSharingEnabled && r.PassengerCurrentLat.HasValue ? (double?)r.PassengerCurrentLat.Value : null,
                        passengerCurrentLng = r.PassengerLocationSharingEnabled && r.PassengerCurrentLng.HasValue ? (double?)r.PassengerCurrentLng.Value : null
                    };
                }).ToList()
            };
        }).ToList();

        var pendingRequests = await _db.RideRequests.AsNoTracking()
            .Include(rq => rq.User)
            .Include(rq => rq.Route)
            .Where(rq => !rq.IsDeleted && rq.Status == RideRequestStatus.Open)
            .OrderByDescending(rq => rq.CreatedAt)
            .Take(30)
            .Select(rq => new
            {
                requestId = rq.Id,
                passengerId = rq.UserId,
                passengerName = $"{rq.User.FirstName} {rq.User.LastName}".Trim(),
                pickupAddress = rq.Route.SourceAddress,
                dropoffAddress = rq.Route.DestinationAddress,
                seatsNeeded = rq.SeatsNeeded,
                travelDate = rq.TravelDate,
                createdAt = rq.CreatedAt
            })
            .ToListAsync();

        var completedCount = await _db.Rides.CountAsync(r => !r.IsDeleted && r.Status == RideStatus.Completed);
        var cancelledCount = await _db.Rides.CountAsync(r => !r.IsDeleted && r.Status == RideStatus.Cancelled);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            stats = new
            {
                activeRides = allRides.Count,
                ongoingDriverTrips = activeTrips.Count,
                assignedPassengers = allRides.Count,
                availableDrivers = onlineProfiles.Count,
                completedRides = completedCount,
                cancelledRides = cancelledCount,
                pendingRequests = pendingRequests.Count
            },
            driverAssignments,
            pendingRequests
        }));
    }

    // ==========================================
    // 2C. Rides & Live Dispatch Control
    // ==========================================
    [HttpGet("rides")]
    [RequireAdminModule("rides_dispatch")]
    public async Task<IActionResult> GetAdminRides(
        [FromQuery] string? status = null,
        [FromQuery] string? search = null,
        [FromQuery] string? from = null,
        [FromQuery] string? to = null,
        [FromQuery] Guid? driverId = null,
        [FromQuery] Guid? passengerId = null,
        [FromQuery] string? bookingId = null,
        [FromQuery] string? pnr = null,
        [FromQuery] string? pickup = null,
        [FromQuery] string? destination = null,
        [FromQuery] string? route = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 15)
    {
        var activeStatuses = new[] { RideStatus.Matched, RideStatus.Confirmed, RideStatus.DriverArriving, RideStatus.DriverArrived, RideStatus.InProgress };

        var q = _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted);

        if (!string.IsNullOrWhiteSpace(status))
        {
            if (status.Equals("Active", StringComparison.OrdinalIgnoreCase))
            {
                q = q.Where(r => activeStatuses.Contains(r.Status));
            }
            else if (status.Equals("Pending", StringComparison.OrdinalIgnoreCase) || status.Equals("Searching", StringComparison.OrdinalIgnoreCase))
            {
                q = q.Where(r => r.Status == RideStatus.Requested || r.Status == RideStatus.Matching || r.Status == RideStatus.Matched);
            }
            else if (Enum.TryParse<RideStatus>(status, true, out var st))
            {
                q = q.Where(r => r.Status == st);
            }
        }

        if (driverId.HasValue)
            q = q.Where(r => r.Participants.Any(p => p.UserId == driverId.Value && p.Role == ParticipantRole.Driver && !p.IsDeleted));

        if (passengerId.HasValue)
            q = q.Where(r => r.Participants.Any(p => p.UserId == passengerId.Value && p.Role == ParticipantRole.Passenger && !p.IsDeleted));

        if (!string.IsNullOrWhiteSpace(bookingId))
        {
            var b = bookingId.Trim().ToLower();
            q = q.Where(r => r.Id.ToString().ToLower().Contains(b));
        }

        if (!string.IsNullOrWhiteSpace(pnr))
        {
            var p = pnr.Trim().ToLower();
            q = q.Where(r => (r.PnrCode != null && r.PnrCode.ToLower().Contains(p)) || Ride.GeneratePnr(r.Id).ToLower().Contains(p));
        }

        if (!string.IsNullOrWhiteSpace(pickup))
        {
            var pk = pickup.Trim().ToLower();
            q = q.Where(r => r.Route != null && r.Route.SourceAddress.ToLower().Contains(pk));
        }

        if (!string.IsNullOrWhiteSpace(destination))
        {
            var ds = destination.Trim().ToLower();
            q = q.Where(r => r.Route != null && r.Route.DestinationAddress.ToLower().Contains(ds));
        }

        if (!string.IsNullOrWhiteSpace(route))
        {
            var rt = route.Trim().ToLower();
            q = q.Where(r => (r.Route != null && (r.Route.SourceAddress.ToLower().Contains(rt) || r.Route.DestinationAddress.ToLower().Contains(rt))) ||
                             (r.Notes != null && r.Notes.ToLower().Contains(rt)));
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLower();
            q = q.Where(r =>
                r.Id.ToString().ToLower().Contains(s) ||
                (r.PnrCode != null && r.PnrCode.ToLower().Contains(s)) ||
                Ride.GeneratePnr(r.Id).ToLower().Contains(s) ||
                (r.Route != null && (r.Route.SourceAddress.ToLower().Contains(s) || r.Route.DestinationAddress.ToLower().Contains(s))) ||
                r.Participants.Any(p =>
                    (p.User.FirstName + " " + p.User.LastName).ToLower().Contains(s) ||
                    (p.User.PhoneNumber != null && p.User.PhoneNumber.ToLower().Contains(s))) ||
                (r.Vehicle != null && r.Vehicle.RegistrationNumber.ToLower().Contains(s)));
        }

        if (DateTime.TryParse(from, out var fromDt)) q = q.Where(r => r.CreatedAt >= fromDt);
        if (DateTime.TryParse(to, out var toDt)) q = q.Where(r => r.CreatedAt <= toDt.AddDays(1));

        var totalActive = await _db.Rides.CountAsync(r => !r.IsDeleted && activeStatuses.Contains(r.Status));
        var totalCompleted = await _db.Rides.CountAsync(r => !r.IsDeleted && r.Status == RideStatus.Completed);
        var totalCancelled = await _db.Rides.CountAsync(r => !r.IsDeleted && r.Status == RideStatus.Cancelled);
        var totalAll = await _db.Rides.CountAsync(r => !r.IsDeleted);

        var total = await q.CountAsync();
        var rides = await q.OrderByDescending(r => r.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();
        var pageRideIds = rides.Select(r => r.Id).ToList();
        var pagePayments = await _db.Payments.AsNoTracking().Where(p => pageRideIds.Contains(p.RideId) && !p.IsDeleted).ToListAsync();

        var items = rides.Select(r =>
        {
            var pPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);
            var dPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted);
            var pay = pagePayments.FirstOrDefault(p => p.RideId == r.Id);
            string viaLabel = "Via Islamabad Expressway · Faizabad";
            if (!string.IsNullOrEmpty(r.Notes) && r.Notes.Contains("ViaRoute:"))
            {
                var idx = r.Notes.IndexOf("ViaRoute:") + 9;
                var endIdx = r.Notes.IndexOf('|', idx);
                viaLabel = endIdx > idx ? r.Notes.Substring(idx, endIdx - idx) : r.Notes.Substring(idx);
            }
            var seatsBooked = Math.Max(1, r.SeatsBooked);
            var totalVehSeats = r.Vehicle?.SeatingCapacity > 0 ? r.Vehicle.SeatingCapacity : 4;
            return new
            {
                id = r.Id,
                bookingId = r.Id,
                pnrCode = !string.IsNullOrWhiteSpace(r.PnrCode) ? r.PnrCode : Ride.GeneratePnr(r.Id),
                driverTripId = r.DriverTripId,
                status = r.Status.ToString(),
                passengerId = pPart?.UserId,
                passengerName = pPart?.User != null ? $"{pPart.User.FirstName} {pPart.User.LastName}".Trim() : "Passenger",
                passengerPhone = pPart?.User?.PhoneNumber ?? "",
                driverId = dPart?.UserId,
                driverName = dPart?.User != null ? $"{dPart.User.FirstName} {dPart.User.LastName}".Trim() : "Driver",
                driverPhone = dPart?.User?.PhoneNumber ?? "",
                vehicle = r.Vehicle != null ? $"{r.Vehicle.Make} {r.Vehicle.Model} ({r.Vehicle.RegistrationNumber})" : "Vehicle",
                origin = r.Route?.SourceAddress ?? "Origin",
                destination = r.Route?.DestinationAddress ?? "Destination",
                selectedViaRouteLabel = viaLabel,
                seatsBooked,
                seatOccupancy = $"{seatsBooked}/{totalVehSeats} seats",
                fare = (double)(r.FareAmount ?? 0),
                paymentMethod = !string.IsNullOrWhiteSpace(r.PaymentMethod) ? r.PaymentMethod : (r.Notes?.Contains("Online", StringComparison.OrdinalIgnoreCase) == true ? "OnlinePayment" : "Cash"),
                paymentStatus = pay?.Status.ToString() ?? "Pending",
                genderPreference = r.RideGenderFilter.ToString(),
                completedViaTestSkip = r.CompletedViaTestSkip,
                createdAt = r.CreatedAt,
                startedAt = r.StartedAt,
                completedAt = r.CompletedAt,
                cancelledAt = r.CancelledAt
            };
        });

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            total,
            page,
            pageSize,
            summary = new
            {
                total = totalAll,
                active = totalActive,
                completed = totalCompleted,
                cancelled = totalCancelled
            },
            data = items
        }));
    }

    [HttpGet("rides/{id:guid}")]
    [RequireAdminModule("rides_dispatch")]
    public async Task<IActionResult> GetAdminRideDetail(Guid id)
    {
        var r = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.History)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted);

        if (r == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        var pPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);
        var dPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted);
        var driverProfile = dPart != null ? await _db.DriverProfiles.AsNoTracking().FirstOrDefaultAsync(dp => dp.UserId == dPart.UserId && !dp.IsDeleted) : null;
        var driverTrip = r.DriverTripId.HasValue ? await _db.DriverTrips.AsNoTracking().FirstOrDefaultAsync(t => t.Id == r.DriverTripId.Value && !t.IsDeleted) : null;
        var payment = await _db.Payments.AsNoTracking().FirstOrDefaultAsync(p => p.RideId == r.Id && !p.IsDeleted);

        var activeStatuses = new[] { RideStatus.Matched, RideStatus.Confirmed, RideStatus.DriverArriving, RideStatus.DriverArrived, RideStatus.InProgress };
        var coPassengers = new List<object>();
        if (dPart != null)
        {
            var siblingRides = await _db.Rides.AsNoTracking()
                .Include(x => x.Route)
                .Include(x => x.Participants).ThenInclude(p => p.User)
                .Where(x => x.Id != r.Id && !x.IsDeleted &&
                            ((r.DriverTripId.HasValue && x.DriverTripId == r.DriverTripId) || activeStatuses.Contains(x.Status)) &&
                            x.Participants.Any(p => p.UserId == dPart.UserId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
                .ToListAsync();

            coPassengers = siblingRides.Select(x =>
            {
                var cp = x.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);
                return (object)new
                {
                    rideId = x.Id,
                    bookingId = x.Id,
                    pnrCode = !string.IsNullOrWhiteSpace(x.PnrCode) ? x.PnrCode : Ride.GeneratePnr(x.Id),
                    passengerId = cp?.UserId,
                    passengerName = cp?.User != null ? $"{cp.User.FirstName} {cp.User.LastName}".Trim() : "Passenger",
                    pickupAddress = x.Route?.SourceAddress,
                    dropoffAddress = x.Route?.DestinationAddress,
                    pickupLat = (double)(x.Route?.SourceLatitude ?? 0),
                    pickupLng = (double)(x.Route?.SourceLongitude ?? 0),
                    dropoffLat = (double)(x.Route?.DestinationLatitude ?? 0),
                    dropoffLng = (double)(x.Route?.DestinationLongitude ?? 0),
                    seatsBooked = Math.Max(1, x.SeatsBooked),
                    status = x.Status.ToString()
                };
            }).ToList();
        }

        // Audit sensitive ride-detail & tracking access
        _db.AuditLogs.Add(new AuditLog
        {
            Id = Guid.NewGuid(),
            ActorUserId = AdminId,
            ActorRole = "Admin",
            Action = "InspectRideDetail",
            Module = "rides_dispatch",
            TargetType = "Ride",
            TargetId = r.Id.ToString(),
            TargetLabel = r.PnrCode ?? Ride.GeneratePnr(r.Id),
            Reason = $"Inspected ride {r.Id} (PNR {r.PnrCode ?? Ride.GeneratePnr(r.Id)})",
            CreatedAt = DateTime.UtcNow
        });
        await _db.SaveChangesAsync();

        var seatsBooked = Math.Max(1, r.SeatsBooked);
        var totalVehSeats = r.Vehicle?.SeatingCapacity > 0 ? r.Vehicle.SeatingCapacity : 4;

        var dto = new
        {
            id = r.Id,
            bookingId = r.Id,
            pnrCode = !string.IsNullOrWhiteSpace(r.PnrCode) ? r.PnrCode : Ride.GeneratePnr(r.Id),
            driverTripId = r.DriverTripId,
            seatsBooked,
            status = r.Status.ToString(),
            passenger = new
            {
                id = pPart?.UserId,
                name = pPart?.User != null ? $"{pPart.User.FirstName} {pPart.User.LastName}".Trim() : "Passenger",
                phone = pPart?.User?.PhoneNumber,
                gender = pPart?.User?.Gender.ToString(),
                locationSharingEnabled = r.PassengerLocationSharingEnabled,
                currentLat = r.PassengerLocationSharingEnabled && r.PassengerCurrentLat.HasValue ? (double?)r.PassengerCurrentLat.Value : null,
                currentLng = r.PassengerLocationSharingEnabled && r.PassengerCurrentLng.HasValue ? (double?)r.PassengerCurrentLng.Value : null,
                locationUpdatedAt = r.PassengerLocationUpdatedAt
            },
            driver = new
            {
                id = dPart?.UserId,
                name = dPart?.User != null ? $"{dPart.User.FirstName} {dPart.User.LastName}".Trim() : "Driver",
                phone = dPart?.User?.PhoneNumber,
                gender = dPart?.User?.Gender.ToString(),
                rating = driverProfile != null ? (double)driverProfile.AverageRating : 5.0,
                isOnline = driverProfile?.IsAvailable ?? false,
                currentLat = r.DriverCurrentLat.HasValue ? (double?)r.DriverCurrentLat.Value : (driverTrip?.LastKnownLatitude.HasValue == true ? (double?)driverTrip.LastKnownLatitude.Value : null),
                currentLng = r.DriverCurrentLng.HasValue ? (double?)r.DriverCurrentLng.Value : (driverTrip?.LastKnownLongitude.HasValue == true ? (double?)driverTrip.LastKnownLongitude.Value : null),
                lastLocationAt = r.DriverLastLocationAt
            },
            vehicle = r.Vehicle != null ? new
            {
                id = r.Vehicle.Id,
                make = r.Vehicle.Make,
                model = r.Vehicle.Model,
                color = r.Vehicle.Color,
                plate = r.Vehicle.RegistrationNumber,
                seatingCapacity = totalVehSeats
            } : null,
            route = new
            {
                origin = r.Route?.SourceAddress,
                destination = r.Route?.DestinationAddress,
                originLat = (double)(r.Route?.SourceLatitude ?? 0),
                originLng = (double)(r.Route?.SourceLongitude ?? 0),
                destLat = (double)(r.Route?.DestinationLatitude ?? 0),
                destLng = (double)(r.Route?.DestinationLongitude ?? 0),
                distanceKm = (double)(r.DistanceKm ?? 0),
                durationMinutes = (int)(r.Route?.DurationMinutes ?? 0),
                polyline = r.RoutePolylineJson ?? r.Route?.RoutePolylineJson,
                driverTripOrigin = driverTrip?.SourceAddress,
                driverTripDestination = driverTrip?.DestinationAddress,
                driverTripOriginLat = driverTrip != null ? (double?)driverTrip.SourceLatitude : null,
                driverTripOriginLng = driverTrip != null ? (double?)driverTrip.SourceLongitude : null,
                driverTripDestLat = driverTrip != null ? (double?)driverTrip.DestinationLatitude : null,
                driverTripDestLng = driverTrip != null ? (double?)driverTrip.DestinationLongitude : null,
                driverTripGeometry = driverTrip?.RouteGeometry
            },
            stops = !string.IsNullOrWhiteSpace(r.StopsJson) ? r.StopsJson : (r.Notes?.Contains("Stops:") == true ? r.Notes.Substring(r.Notes.IndexOf("Stops:") + 6) : "[]"),
            selectedViaRouteLabel = (!string.IsNullOrEmpty(r.Notes) && r.Notes.Contains("ViaRoute:"))
                ? r.Notes.Substring(r.Notes.IndexOf("ViaRoute:") + 9).Split('|')[0]
                : "Via Islamabad Expressway · Faizabad",
            seatOccupancy = $"{seatsBooked}/{totalVehSeats} seats",
            genderPreference = r.RideGenderFilter.ToString(),
            paymentMethod = !string.IsNullOrWhiteSpace(r.PaymentMethod) ? r.PaymentMethod : (r.Notes?.Contains("Online", StringComparison.OrdinalIgnoreCase) == true ? "OnlinePayment" : "Cash"),
            paymentStatus = payment?.Status.ToString() ?? "Pending",
            fare = (double)(r.FareAmount ?? 0),
            platformCommission = Math.Round((double)(r.FareAmount ?? 0) * 0.05, 2),
            boardingOtp = r.Status == RideStatus.DriverArrived ? r.BoardingOtp : null,
            otpVerified = r.OtpVerified,
            createdAt = r.CreatedAt,
            confirmedAt = r.ConfirmedAt,
            arrivedAt = r.ArrivedAt,
            startedAt = r.StartedAt,
            completedAt = r.CompletedAt,
            cancelledAt = r.CancelledAt,
            updatedAt = r.UpdatedAt ?? r.CreatedAt,
            cancellationReason = r.CancellationReason,
            cancelledBy = r.History.FirstOrDefault(h => h.ToStatus == RideStatus.Cancelled)?.Note?.Contains("Passenger") == true ? "Passenger" : (r.History.FirstOrDefault(h => h.ToStatus == RideStatus.Cancelled)?.Note?.Contains("Driver") == true ? "Driver" : (r.CancellationReason?.Contains("Driver") == true ? "Driver" : "Passenger")),
            customNote = r.Notes?.Contains("CustomNote:") == true ? r.Notes.Substring(r.Notes.IndexOf("CustomNote:") + 11).Split('|')[0] : null,
            coPassengers,
            history = r.History.OrderByDescending(h => h.CreatedAt).Select(h => new
            {
                from = h.FromStatus.ToString(),
                to = h.ToStatus.ToString(),
                note = h.Note,
                at = h.ChangedAt
            })
        };

        return Ok(ApiResponse<object>.SuccessResponse(dto));
    }

    public class AdminRideOverrideRequest
    {
        public string? Reason { get; set; }
    }

    [HttpPost("rides/{id:guid}/cancel")]
    [RequireAdminModule("rides_dispatch")]
    public async Task<IActionResult> AdminCancelRide(Guid id, [FromBody] AdminRideOverrideRequest req)
    {
        var ride = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        var fromStatus = ride.Status;
        ride.Status = RideStatus.Cancelled;
        ride.CancelledAt = DateTime.UtcNow;
        ride.CancellationReason = $"Cancelled by Admin: {req.Reason ?? "Administrative override"}";

        ride.History.Add(new RideHistory
        {
            Id = Guid.NewGuid(),
            RideId = ride.Id,
            FromStatus = fromStatus,
            ToStatus = RideStatus.Cancelled,
            Note = ride.CancellationReason,
            ChangedByUserId = AdminId,
            ChangedAt = DateTime.UtcNow,
            CreatedAt = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        var payload = new
        {
            rideId = id.ToString(),
            status = "Cancelled",
            reason = ride.CancellationReason,
            cancelledAt = ride.CancelledAt,
            byAdmin = true,
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideStatusChanged", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Ride cancelled by admin."));
    }

    [HttpPost("rides/{id:guid}/complete")]
    [RequireAdminModule("rides_dispatch")]
    public async Task<IActionResult> AdminCompleteRide(Guid id)
    {
        var ride = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        var fromStatus = ride.Status;
        ride.Status = RideStatus.Completed;
        ride.CompletedAt = DateTime.UtcNow;

        ride.History.Add(new RideHistory
        {
            Id = Guid.NewGuid(),
            RideId = ride.Id,
            FromStatus = fromStatus,
            ToStatus = RideStatus.Completed,
            Note = "Marked Completed by Admin override",
            ChangedByUserId = AdminId,
            ChangedAt = DateTime.UtcNow,
            CreatedAt = DateTime.UtcNow
        });

        var payment = await _db.Payments.FirstOrDefaultAsync(p => p.RideId == id && !p.IsDeleted);
        if (payment != null)
        {
            payment.Status = PaymentStatus.Completed;
            payment.CompletedAt = DateTime.UtcNow;
        }

        await _db.SaveChangesAsync();

        var payload = new
        {
            rideId = id.ToString(),
            status = "Completed",
            completedAt = ride.CompletedAt,
            fare = ride.FareAmount ?? 180m,
            byAdmin = true,
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideStatusChanged", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Ride marked completed by admin."));
    }

    // ==========================================
    // 2D. Drivers Management
    // ==========================================
    [HttpGet("drivers")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> GetAdminDrivers(
        [FromQuery] string? search = null,
        [FromQuery] string? verificationStatus = null,
        [FromQuery] bool? isActive = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 15)
    {
        var q = _db.DriverProfiles
            .Include(d => d.User)
            .Where(d => !d.IsDeleted);

        if (!string.IsNullOrWhiteSpace(verificationStatus) && Enum.TryParse<VerificationStatus>(verificationStatus, true, out var vs))
        {
            q = q.Where(d => d.VerificationStatus == vs);
        }

        if (isActive.HasValue)
        {
            q = q.Where(d => d.User.IsActive == isActive.Value);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLower();
            q = q.Where(d => d.User.FirstName.ToLower().Contains(s) || d.User.LastName.ToLower().Contains(s) || (d.User.PhoneNumber != null && d.User.PhoneNumber.Contains(s)) || (d.LicenseNumber != null && d.LicenseNumber.ToLower().Contains(s)));
        }

        var totalAll = await _db.DriverProfiles.CountAsync(d => !d.IsDeleted);
        var totalOnline = await _db.DriverProfiles.CountAsync(d => !d.IsDeleted && d.IsAvailable);
        var totalPending = await _db.DriverProfiles.CountAsync(d => !d.IsDeleted && d.VerificationStatus == VerificationStatus.Pending);
        var totalSuspended = await _db.DriverProfiles.CountAsync(d => !d.IsDeleted && !d.User.IsActive);

        var total = await q.CountAsync();
        var drivers = await q.OrderByDescending(d => d.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();

        var driverUserIds = drivers.Select(d => d.UserId).ToList();
        var vehiclesList = await _db.Vehicles
            .Where(v => driverUserIds.Contains(v.DriverId) && v.IsActive && !v.IsDeleted)
            .ToListAsync();
        var vehicles = vehiclesList
            .GroupBy(v => v.DriverId)
            .ToDictionary(g => g.Key, g => g.First());

        var walletsList = await _db.DriverWallets
            .Where(w => driverUserIds.Contains(w.DriverId) && !w.IsDeleted)
            .ToListAsync();
        var wallets = walletsList
            .GroupBy(w => w.DriverId)
            .ToDictionary(g => g.Key, g => g.First().Balance);

        var items = drivers.Select(d =>
        {
            vehicles.TryGetValue(d.UserId, out var v);
            wallets.TryGetValue(d.UserId, out var bal);
            string origin = "Faizabad Interchange";
            string dest = "Blue Area";
            string genderFilter = "Any";
            int totalSeats = v?.SeatingCapacity ?? 4;
            if (!string.IsNullOrWhiteSpace(d.PreferredCorridor))
            {
                try
                {
                    var doc = JsonDocument.Parse(d.PreferredCorridor);
                    if (doc.RootElement.TryGetProperty("origin", out var op)) origin = op.GetString() ?? origin;
                    if (doc.RootElement.TryGetProperty("destination", out var dp)) dest = dp.GetString() ?? dest;
                    if (doc.RootElement.TryGetProperty("genderFilter", out var gp2)) genderFilter = gp2.GetString() ?? genderFilter;
                    if (doc.RootElement.TryGetProperty("totalSeats", out var tsp)) totalSeats = tsp.GetInt32();
                }
                catch { }
            }

            var commissionPaid = Math.Round((double)d.TotalRidesCompleted * 180 * 0.05, 2);

            return new
            {
                id = d.UserId,
                avatar = d.User?.ProfileImageUrl ?? "",
                name = $"{d.User?.FirstName} {d.User?.LastName}".Trim(),
                gender = d.User?.Gender.ToString() ?? "NotSpecified",
                phone = d.User?.PhoneNumber ?? "",
                address = d.User?.HomeArea ?? "Islamabad",
                city = "Islamabad / Rawalpindi",
                cnic = !string.IsNullOrWhiteSpace(d.User?.CnicLast4) ? $"37405-*******-{d.User.CnicLast4}" : "37405-*******-1",
                licenseNumber = d.LicenseNumber ?? "N/A",
                licenseExpiry = d.LicenseExpiryDate?.ToString("yyyy-MM-dd") ?? "2027-12-31",
                verificationStatus = d.VerificationStatus.ToString(),
                isOnline = d.IsAvailable,
                isActive = d.User?.IsActive ?? true,
                rating = (double)d.AverageRating,
                totalRides = d.TotalRidesCompleted,
                completedRides = d.TotalRidesCompleted,
                cancelledRides = 0,
                commissionPaid,
                completionRate = 96,
                chainOfRequests = true,
                walletBalance = (double)bal,
                vehicleId = v?.Id,
                vehicle = v != null ? $"{v.Color} {v.Make} {v.Model}" : "No vehicle",
                vehicleMake = v?.Make ?? "",
                vehicleModel = v?.Model ?? "",
                vehicleColor = v?.Color ?? "",
                plate = v?.RegistrationNumber ?? "N/A",
                seats = totalSeats,
                seatingCapacity = totalSeats,
                corridor = $"{origin} → {dest}",
                selectedViaRoute = d.PreferredCorridor,
                genderFilter,
                kycPreviews = new[]
                {
                    new { label = "Driving License", status = d.VerificationStatus.ToString(), url = "" },
                    new { label = "CNIC Front & Back", status = d.VerificationStatus.ToString(), url = "" },
                    new { label = "Vehicle Registration Book", status = "Verified", url = "" }
                },
                createdAt = d.CreatedAt
            };
        });

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            total,
            page,
            pageSize,
            summary = new
            {
                total = totalAll,
                online = totalOnline,
                pending = totalPending,
                suspended = totalSuspended
            },
            data = items
        }));
    }

    public class UpdateDriverStatusDto
    {
        public string? VerificationStatus { get; set; }
        public bool? IsActive { get; set; }
    }

    [HttpPut("drivers/{id:guid}/status")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> UpdateDriverStatus(Guid id, [FromBody] UpdateDriverStatusDto body)
    {
        var profile = await _db.DriverProfiles.Include(d => d.User).FirstOrDefaultAsync(d => d.UserId == id);
        if (profile == null) return NotFound(ApiResponse<object>.FailureResponse("Driver not found."));

        if (!string.IsNullOrWhiteSpace(body.VerificationStatus) && Enum.TryParse<VerificationStatus>(body.VerificationStatus, true, out var vs))
        {
            profile.VerificationStatus = vs;
            if (vs == VerificationStatus.Verified && profile.User != null)
            {
                profile.User.IsVerified = true;
            }
        }

        if (body.IsActive.HasValue && profile.User != null)
        {
            profile.User.IsActive = body.IsActive.Value;
            if (!body.IsActive.Value)
            {
                profile.IsAvailable = false;
                await _hub.Clients.Group(RideHub.DriverUserGroup(id)).SendAsync("DriverAvailabilityChanged", new { isAvailable = false, reason = "Account suspended by Admin" });
                await _hub.Clients.Group(RideHub.UserGroup(id)).SendAsync("DriverAvailabilityChanged", new { isAvailable = false, reason = "Account suspended by Admin" });
            }
        }

        await _db.SaveChangesAsync();

        var payload = new
        {
            id,
            verificationStatus = profile.VerificationStatus.ToString(),
            isActive = profile.User?.IsActive ?? true,
            isOnline = profile.IsAvailable
        };

        await _hub.Clients.Group(RideHub.DriverUserGroup(id)).SendAsync("DriverStatusUpdated", payload);
        await _hub.Clients.Group(RideHub.UserGroup(id)).SendAsync("DriverStatusUpdated", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("DriverStatusUpdated", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Driver status updated successfully."));
    }

    // ==========================================
    // 2D. Passengers Management
    // ==========================================
    [HttpGet("passengers")]
    [RequireAdminModule("passengers")]
    public async Task<IActionResult> GetAdminPassengers(
        [FromQuery] string? q = null,
        [FromQuery] string? search = null,
        [FromQuery] string? status = null,
        [FromQuery] bool? isActive = null,
        [FromQuery] string? city = null,
        [FromQuery] string? gender = null,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null,
        [FromQuery] bool? hasRides = null,
        [FromQuery] bool? highCancellations = null,
        [FromQuery] string? sort = "newest",
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 15)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var term = !string.IsNullOrWhiteSpace(q) ? q : search;

        var query = _db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .Where(u => !u.IsDeleted && u.UserRoles.Any(ur => ur.Role.Name == "Passenger"));

        if (isActive.HasValue) query = query.Where(u => u.IsActive == isActive.Value);
        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            if (status.Equals("Active", StringComparison.OrdinalIgnoreCase))
                query = query.Where(u => u.IsActive && u.ModerationStatus != "Banned" && u.ModerationStatus != "Suspended");
            else if (status.Equals("Suspended", StringComparison.OrdinalIgnoreCase))
                query = query.Where(u => u.ModerationStatus == "Suspended" || (!u.IsActive && u.ModerationStatus != "Banned"));
            else if (status.Equals("Banned", StringComparison.OrdinalIgnoreCase))
                query = query.Where(u => u.ModerationStatus == "Banned");
        }
        if (!string.IsNullOrWhiteSpace(city) && !city.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            var c = city.Trim().ToLower();
            query = query.Where(u => (u.City != null && u.City.ToLower().Contains(c)) || (u.HomeArea != null && u.HomeArea.ToLower().Contains(c)));
        }
        if (!string.IsNullOrWhiteSpace(gender) && Enum.TryParse<Gender>(gender, true, out var gVal))
            query = query.Where(u => u.Gender == gVal);
        if (from.HasValue) query = query.Where(u => u.CreatedAt >= from.Value);
        if (to.HasValue) query = query.Where(u => u.CreatedAt <= to.Value.Date.AddDays(1));

        if (!string.IsNullOrWhiteSpace(term))
        {
            var s = term.Trim().ToLower();
            query = query.Where(u => (u.FirstName + " " + u.LastName).ToLower().Contains(s)
                || u.Email.ToLower().Contains(s)
                || (u.PhoneNumber != null && u.PhoneNumber.Contains(s)));
        }

        var totalAll = await _db.Users.CountAsync(u => !u.IsDeleted && u.UserRoles.Any(ur => ur.Role.Name == "Passenger"));
        var totalActive = await _db.Users.CountAsync(u => !u.IsDeleted && u.IsActive && u.ModerationStatus != "Banned" && u.UserRoles.Any(ur => ur.Role.Name == "Passenger"));
        var totalSuspended = await _db.Users.CountAsync(u => !u.IsDeleted && (!u.IsActive || u.ModerationStatus == "Suspended" || u.ModerationStatus == "Banned") && u.UserRoles.Any(ur => ur.Role.Name == "Passenger"));

        var allFiltered = await query.ToListAsync();
        var allIds = allFiltered.Select(u => u.Id).ToList();

        var participantRides = await _db.RideParticipants
            .Include(p => p.Ride).ThenInclude(r => r!.Route)
            .Where(p => allIds.Contains(p.UserId) && p.Role == ParticipantRole.Passenger && !p.IsDeleted)
            .ToListAsync();

        var ratings = await _db.Ratings
            .Where(r => allIds.Contains(r.ToUserId) && !r.IsDeleted)
            .GroupBy(r => r.ToUserId)
            .Select(g => new { UserId = g.Key, AvgRating = g.Average(r => (double)r.Stars), Count = g.Count() })
            .ToDictionaryAsync(g => g.UserId, g => g);

        var mapped = allFiltered.Select(u =>
        {
            var rides = participantRides.Where(p => p.UserId == u.Id && p.Ride != null && !p.Ride.IsDeleted).Select(p => p.Ride!).OrderByDescending(r => r.CreatedAt).ToList();
            var completed = rides.Count(r => r.Status == RideStatus.Completed);
            var cancelled = rides.Count(r => r.Status == RideStatus.Cancelled);
            var totalSpent = rides.Where(r => r.Status == RideStatus.Completed).Sum(r => (double)(r.FareAmount ?? 0m));
            var avgRating = ratings.TryGetValue(u.Id, out var rInfo) ? Math.Round(rInfo.AvgRating, 1) : 5.0;

            var recentRides = rides.Take(5).Select(r => new
            {
                id = r.Id,
                origin = r.Route?.SourceAddress ?? "Faizabad Interchange",
                destination = r.Route?.DestinationAddress ?? "Blue Area, Islamabad",
                fare = (double)(r.FareAmount ?? 180),
                status = r.Status.ToString(),
                date = r.CreatedAt.ToString("MMM dd, yyyy")
            }).ToList();

            var homeArea = !string.IsNullOrWhiteSpace(u.HomeArea) ? u.HomeArea : "Islamabad / Rawalpindi";
            var workArea = !string.IsNullOrWhiteSpace(u.WorkArea) ? u.WorkArea : "Blue Area, Islamabad";
            var resolvedStatus = u.ModerationStatus == "Banned" ? "Banned" : (!u.IsActive || u.ModerationStatus == "Suspended" ? "Suspended" : "Active");

            return new
            {
                id = u.Id,
                avatar = u.ProfileImageUrl ?? "",
                name = $"{u.FirstName} {u.LastName}".Trim(),
                email = u.Email,
                phone = u.PhoneNumber ?? "",
                city = !string.IsNullOrWhiteSpace(u.City) ? u.City : homeArea,
                gender = u.Gender.ToString(),
                homeAddress = homeArea,
                workAddress = workArea,
                savedLocations = new[] { homeArea, workArea, "Faizabad Interchange" },
                status = resolvedStatus,
                isActive = u.IsActive,
                isVerified = u.IsVerified,
                suspendedUntil = u.SuspendedUntil,
                lastActiveAt = u.LastActiveAt ?? rides.FirstOrDefault()?.CreatedAt ?? u.CreatedAt,
                totalSpent,
                rating = avgRating,
                ratingCount = ratings.TryGetValue(u.Id, out var rInfo2) ? rInfo2.Count : 0,
                totalRides = rides.Count,
                completedRides = completed,
                cancelledRides = cancelled,
                joinedDate = u.CreatedAt.ToString("MMM dd, yyyy"),
                createdAt = u.CreatedAt,
                recentRides
            };
        }).AsEnumerable();

        if (hasRides == true) mapped = mapped.Where(x => x.totalRides > 0);
        if (highCancellations == true) mapped = mapped.Where(x => x.cancelledRides >= 2);

        mapped = sort switch
        {
            "name" => mapped.OrderBy(x => x.name),
            "spent" => mapped.OrderByDescending(x => x.totalSpent),
            "rides" => mapped.OrderByDescending(x => x.completedRides),
            "oldest" => mapped.OrderBy(x => x.createdAt),
            _ => mapped.OrderByDescending(x => x.createdAt)
        };

        var list = mapped.ToList();
        var total = list.Count;
        var paged = list.Skip((page - 1) * pageSize).Take(pageSize).ToList();

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            total,
            page,
            pageSize,
            summary = new
            {
                total = totalAll,
                active = totalActive,
                suspended = totalSuspended
            },
            items = paged,
            data = paged
        }));
    }

    public class UpdatePassengerStatusDto
    {
        public bool IsActive { get; set; }
    }

    [HttpPut("passengers/{id:guid}/status")]
    [RequireAdminModule("passengers")]
    public async Task<IActionResult> UpdatePassengerStatus(Guid id, [FromBody] UpdatePassengerStatusDto body)
    {
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted);
        if (user == null) return NotFound(ApiResponse<object>.FailureResponse("Passenger not found."));

        user.IsActive = body.IsActive;
        await _db.SaveChangesAsync();

        return Ok(ApiResponse<object>.SuccessResponse(new { id, isActive = user.IsActive }, "Passenger status updated."));
    }

    // ==========================================
    // 2E. Payments & Financial Ledger
    // ==========================================
    [HttpGet("payments")]
    [RequireAdminModule("payments_commission")]
    public async Task<IActionResult> GetAdminPayments(
        [FromQuery] string? method = null,
        [FromQuery] string? status = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 15)
    {
        var completedRides = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted && r.Status == RideStatus.Completed)
            .OrderByDescending(r => r.CreatedAt)
            .ToListAsync();

        var totalVolume = completedRides.Sum(r => r.FareAmount ?? 0);
        var onlineVolume = completedRides.Where(r => r.Notes?.Contains("PaymentMethod:OnlinePayment") == true).Sum(r => r.FareAmount ?? 0);
        var cashVolume = totalVolume - onlineVolume;

        var monthStart = new DateTime(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1);
        var thisMonthVolume = completedRides.Where(r => r.CompletedAt >= monthStart).Sum(r => r.FareAmount ?? 0);

        var list = completedRides.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(method))
        {
            var isOnline = method.ToLower().Contains("online");
            list = list.Where(r => isOnline ? (r.Notes?.Contains("PaymentMethod:OnlinePayment") == true) : (r.Notes?.Contains("PaymentMethod:OnlinePayment") != true));
        }

        var filtered = list.ToList();
        var total = filtered.Count;
        var pageItems = filtered.Skip((page - 1) * pageSize).Take(pageSize).Select(r =>
        {
            var pPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger);
            var dPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver);
            var isOnline = r.Notes?.Contains("PaymentMethod:OnlinePayment") == true;
            return new
            {
                id = r.Id,
                rideId = r.Id,
                amount = (double)(r.FareAmount ?? 0),
                method = isOnline ? "Online payment" : "Cash",
                status = "Completed",
                passengerName = pPart != null ? $"{pPart.User.FirstName} {pPart.User.LastName}".Trim() : "Passenger",
                driverName = dPart != null ? $"{dPart.User.FirstName} {dPart.User.LastName}".Trim() : "Driver",
                origin = r.Route?.SourceAddress ?? "Origin",
                destination = r.Route?.DestinationAddress ?? "Destination",
                date = (r.CompletedAt ?? r.CreatedAt).ToString("o")
            };
        });

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            metrics = new
            {
                totalVolume = (double)totalVolume,
                cashVolume = (double)cashVolume,
                onlineVolume = (double)onlineVolume,
                thisMonthVolume = (double)thisMonthVolume,
                totalTransactions = completedRides.Count
            },
            total,
            page,
            pageSize,
            data = pageItems
        }));
    }

    // ==========================================
    // 2F. SOS Command Center
    // ==========================================
    [HttpGet("sos")]
    [RequireAdminModule("sos_command")]
    public async Task<IActionResult> GetAdminSosAlerts([FromQuery] string? status = null)
    {
        var q = _db.SosAlerts.Where(s => !s.IsDeleted);
        if (!string.IsNullOrWhiteSpace(status)) q = q.Where(s => s.Status == status);

        var alerts = await q.OrderByDescending(s => s.TriggeredAt).ToListAsync();
        var rideIds = alerts.Where(a => a.RideId.HasValue).Select(a => a.RideId!.Value).Distinct().ToList();
        var rides = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => rideIds.Contains(r.Id))
            .ToDictionaryAsync(r => r.Id, r => r);

        var enriched = alerts.Select(a =>
        {
            Ride? r = null;
            if (a.RideId.HasValue) rides.TryGetValue(a.RideId.Value, out r);

            var driverParticipant = r?.Participants?.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted);
            var vehiclePlate = r?.Vehicle?.RegistrationNumber ?? "N/A";
            var driverName = driverParticipant?.User != null ? $"{driverParticipant.User.FirstName} {driverParticipant.User.LastName}".Trim() : "Assigned Driver";
            var coPassengers = r?.Participants?.Where(p => p.Role == ParticipantRole.Passenger && p.UserId != a.UserId && !p.IsDeleted)
                .Select(p => $"{p.User?.FirstName} {p.User?.LastName}".Trim())
                .ToList() ?? new List<string>();

            return new
            {
                id = a.Id,
                userId = a.UserId,
                userName = a.UserName,
                userPhone = a.UserPhone,
                userRole = a.UserRole,
                rideId = a.RideId,
                latitude = a.InitialLatitude != 0 ? a.InitialLatitude : 33.6844,
                longitude = a.InitialLongitude != 0 ? a.InitialLongitude : 73.0479,
                accuracyMeters = a.AccuracyMeters,
                status = a.Status,
                triggeredAt = a.TriggeredAt,
                acknowledgedAt = a.AcknowledgedAt,
                resolvedAt = a.ResolvedAt,
                resolutionNotes = a.ResolutionNotes,
                vehiclePlate,
                driverName,
                coPassengers,
                routeDescription = r?.Route != null ? $"{r.Route.SourceAddress} → {r.Route.DestinationAddress}" : "Faizabad Interchange → Blue Area corridor"
            };
        });

        return Ok(ApiResponse<object>.SuccessResponse(enriched));
    }

    public class SosActionDto
    {
        public string? Notes { get; set; }
    }

    [HttpPost("sos/{id:guid}/acknowledge")]
    [RequireAdminModule("sos_command")]
    public async Task<IActionResult> AcknowledgeSos(Guid id, [FromBody] SosActionDto req)
    {
        var alert = await _db.SosAlerts.FirstOrDefaultAsync(s => s.Id == id && !s.IsDeleted);
        if (alert == null) return NotFound(ApiResponse<object>.FailureResponse("SOS alert not found."));

        alert.Status = "Acknowledged";
        alert.AcknowledgedAt = DateTime.UtcNow;
        alert.AcknowledgedByAdminId = AdminId;
        alert.ResolutionNotes = req.Notes ?? "Emergency dispatch acknowledged by admin.";
        await _db.SaveChangesAsync();

        var payload = new
        {
            id = alert.Id,
            status = alert.Status,
            acknowledgedAt = alert.AcknowledgedAt,
            notes = alert.ResolutionNotes,
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SosStatusChanged", payload);
        await _hub.Clients.Group("Admins").SendAsync("SosStatusChanged", payload);
        await _hub.Clients.All.SendAsync("SosStatusChanged", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "SOS acknowledged and dispatch initiated."));
    }

    [HttpPost("sos/{id:guid}/resolve")]
    [RequireAdminModule("sos_command")]
    public async Task<IActionResult> ResolveSos(Guid id, [FromBody] SosActionDto req)
    {
        var alert = await _db.SosAlerts.FirstOrDefaultAsync(s => s.Id == id && !s.IsDeleted);
        if (alert == null) return NotFound(ApiResponse<object>.FailureResponse("SOS alert not found."));

        alert.Status = "Resolved";
        alert.ResolvedAt = DateTime.UtcNow;
        alert.ResolvedByAdminId = AdminId;
        alert.ResolutionNotes = req.Notes ?? "Resolved by safety dispatch team.";
        await _db.SaveChangesAsync();

        var payload = new
        {
            id = alert.Id,
            status = alert.Status,
            resolvedAt = alert.ResolvedAt,
            notes = alert.ResolutionNotes,
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SosStatusChanged", payload);
        await _hub.Clients.Group("Admins").SendAsync("SosStatusChanged", payload);
        await _hub.Clients.All.SendAsync("SosStatusChanged", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "SOS alert resolved."));
    }

    // ==========================================
    // 2G. Support Tickets & Dynamic FAQ Manager
    // ==========================================
    [HttpGet("support/tickets")]
    [RequireAdminModule("support_faq")]
    public async Task<IActionResult> GetSupportTickets([FromQuery] string? status = null)
    {
        var q = _db.SupportMessages.Where(m => !m.IsDeleted);
        if (!string.IsNullOrWhiteSpace(status)) q = q.Where(m => m.Status == status);

        var list = await q.OrderByDescending(m => m.CreatedAt).ToListAsync();
        return Ok(ApiResponse<object>.SuccessResponse(list));
    }

    public class SupportReplyDto
    {
        public string Reply { get; set; } = string.Empty;
        public string Status { get; set; } = "Resolved";
    }

    [HttpPost("support/tickets/{id:guid}/reply")]
    [RequireAdminModule("support_faq")]
    public async Task<IActionResult> ReplySupportTicket(Guid id, [FromBody] SupportReplyDto req)
    {
        var ticket = await _db.SupportMessages.FirstOrDefaultAsync(t => t.Id == id && !t.IsDeleted);
        if (ticket == null) return NotFound(ApiResponse<object>.FailureResponse("Ticket not found."));

        ticket.AdminNotes = req.Reply;
        ticket.Status = req.Status;
        if (req.Status == "Resolved")
        {
            ticket.ResolvedAt = DateTime.UtcNow;
            ticket.ResolvedByAdminId = AdminId;
        }
        await _db.SaveChangesAsync();

        var payload = new
        {
            ticketId = id,
            status = ticket.Status,
            reply = ticket.AdminNotes,
            updatedAt = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.UserGroup(ticket.UserId)).SendAsync("SupportTicketUpdated", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SupportTicketUpdated", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Support ticket updated."));
    }

    [HttpGet("faq")]
    [RequireAdminModule("support_faq")]
    public async Task<IActionResult> GetFaqItems()
    {
        var items = await _db.FaqItems
            .Where(f => !f.IsDeleted)
            .OrderBy(f => f.DisplayOrder)
            .ToListAsync();
        return Ok(ApiResponse<object>.SuccessResponse(items));
    }

    public class FaqItemDto
    {
        public string Question { get; set; } = string.Empty;
        public string Answer { get; set; } = string.Empty;
        public string Category { get; set; } = "General";
        public int DisplayOrder { get; set; } = 0;
        public bool IsActive { get; set; } = true;
        public bool Highlight { get; set; } = false;
    }

    [HttpPost("faq")]
    [RequireAdminModule("support_faq")]
    public async Task<IActionResult> CreateFaqItem([FromBody] FaqItemDto body)
    {
        var item = new FaqItem
        {
            Id = Guid.NewGuid(),
            Question = body.Question,
            Answer = body.Answer,
            Category = body.Category,
            DisplayOrder = body.DisplayOrder,
            IsActive = body.IsActive,
            Highlight = body.Highlight,
            CreatedAt = DateTime.UtcNow
        };
        _db.FaqItems.Add(item);
        await _db.SaveChangesAsync();
        return Ok(ApiResponse<object>.SuccessResponse(item, "FAQ item created."));
    }

    [HttpPut("faq/{id:guid}")]
    [RequireAdminModule("support_faq")]
    public async Task<IActionResult> UpdateFaqItem(Guid id, [FromBody] FaqItemDto body)
    {
        var item = await _db.FaqItems.FirstOrDefaultAsync(f => f.Id == id && !f.IsDeleted);
        if (item == null) return NotFound(ApiResponse<object>.FailureResponse("FAQ item not found."));

        item.Question = body.Question;
        item.Answer = body.Answer;
        item.Category = body.Category;
        item.DisplayOrder = body.DisplayOrder;
        item.IsActive = body.IsActive;
        item.Highlight = body.Highlight;
        await _db.SaveChangesAsync();

        return Ok(ApiResponse<object>.SuccessResponse(item, "FAQ item updated."));
    }

    [HttpDelete("faq/{id:guid}")]
    [RequireAdminModule("support_faq")]
    public async Task<IActionResult> DeleteFaqItem(Guid id)
    {
        var item = await _db.FaqItems.FirstOrDefaultAsync(f => f.Id == id && !f.IsDeleted);
        if (item == null) return NotFound(ApiResponse<object>.FailureResponse("FAQ item not found."));

        item.IsDeleted = true;
        await _db.SaveChangesAsync();

        return Ok(ApiResponse<object>.SuccessResponse(new { id }, "FAQ item deleted."));
    }

    // ==========================================
    // 2H. System Controls
    // ==========================================
    [HttpGet("settings")]
    [RequireAdminModule("system_settings")]
    public async Task<IActionResult> GetSystemSettings()
    {
        var s = await _db.SystemSettings.FirstOrDefaultAsync();
        if (s == null)
        {
            s = new SystemSettings
            {
                SearchRadiusKm = 6.0,
                DriverOfferTimeoutSeconds = 30,
                WalletEnabled = true,
                WalletEnabledForPassengers = false,
                AdvanceBookingEnabled = false,
                AdminEasyPaisaNumber = "0300-1234567",
                AdminEasyPaisaAccountTitle = "RideShare.pk Administration",
                DriverCommissionPercent = 5.0m,
                InitialDriverWalletBalancePkr = 200.0m,
                PerKmRatePkr = 22.0m,
                BaseFarePkr = 80.0m,
                FixedBaseFarePerPersonPkr = 80.0m,
                MinimumFarePkr = 80.0m,
                GoogleMapsApiKey = "AIzaSyC8erWeMNLxxTIitHytWTcO9O2xsuxm5IA",
                PreferGoogleMaps = true,
                CreatedAt = DateTime.UtcNow
            };
            _db.SystemSettings.Add(s);
            await _db.SaveChangesAsync();
        }
        return Ok(ApiResponse<object>.SuccessResponse(s));
    }

    public class UpdateSystemSettingsDto
    {
        public double SearchRadiusKm { get; set; } = 6.0;
        public int DriverOfferTimeoutSeconds { get; set; } = 30;
        public bool WalletEnabled { get; set; } = true;
        public bool WalletEnabledForPassengers { get; set; } = false;
        public bool AdvanceBookingEnabled { get; set; } = false;
        public bool TestingModeEnabled { get; set; } = true;
        public string? AdminEasyPaisaNumber { get; set; } = "0300-1234567";
        public string? AdminEasyPaisaAccountTitle { get; set; } = "RideShare.pk Administration";
        public decimal DriverCommissionPercent { get; set; } = 5.0m;
        public decimal InitialDriverWalletBalancePkr { get; set; } = 200.0m;
        public decimal PerKmRatePkr { get; set; } = 22.0m;
        public decimal BaseFarePkr { get; set; } = 80.0m;
        public decimal FixedBaseFarePerPersonPkr { get; set; } = 80.0m;
        public decimal MinimumFarePkr { get; set; } = 80.0m;
        public string? GoogleMapsApiKey { get; set; }
        public bool? PreferGoogleMaps { get; set; }
        public string? SosAudioPreset { get; set; }
        public string? CustomSosAudioUrl { get; set; }
    }

    [HttpPut("settings")]
    [RequireAdminModule("system_settings")]
    public async Task<IActionResult> UpdateSystemSettings([FromBody] UpdateSystemSettingsDto req)
    {
        var s = await _db.SystemSettings.FirstOrDefaultAsync();
        if (s == null)
        {
            s = new SystemSettings { CreatedAt = DateTime.UtcNow };
            _db.SystemSettings.Add(s);
        }

        s.SearchRadiusKm = req.SearchRadiusKm;
        s.DriverOfferTimeoutSeconds = req.DriverOfferTimeoutSeconds;
        s.WalletEnabled = req.WalletEnabled;
        s.WalletEnabledForPassengers = req.WalletEnabledForPassengers;
        s.AdvanceBookingEnabled = req.AdvanceBookingEnabled;
        s.TestingModeEnabled = req.TestingModeEnabled;
        if (!string.IsNullOrWhiteSpace(req.AdminEasyPaisaNumber))
            s.AdminEasyPaisaNumber = req.AdminEasyPaisaNumber.Trim();
        if (!string.IsNullOrWhiteSpace(req.AdminEasyPaisaAccountTitle))
            s.AdminEasyPaisaAccountTitle = req.AdminEasyPaisaAccountTitle.Trim();
        if (req.DriverCommissionPercent > 0)
            s.DriverCommissionPercent = req.DriverCommissionPercent;
        if (req.InitialDriverWalletBalancePkr > 0)
            s.InitialDriverWalletBalancePkr = req.InitialDriverWalletBalancePkr;
        if (req.PerKmRatePkr > 0)
            s.PerKmRatePkr = req.PerKmRatePkr;
        if (req.BaseFarePkr >= 0)
            s.BaseFarePkr = req.BaseFarePkr;
        if (req.FixedBaseFarePerPersonPkr > 0)
            s.FixedBaseFarePerPersonPkr = req.FixedBaseFarePerPersonPkr;
        if (req.MinimumFarePkr > 0)
            s.MinimumFarePkr = req.MinimumFarePkr;
        if (req.GoogleMapsApiKey != null)
            s.GoogleMapsApiKey = req.GoogleMapsApiKey.Trim();
        if (req.PreferGoogleMaps.HasValue)
            s.PreferGoogleMaps = req.PreferGoogleMaps.Value;
        if (!string.IsNullOrWhiteSpace(req.SosAudioPreset))
            s.SosAudioPreset = req.SosAudioPreset.Trim();
        if (req.CustomSosAudioUrl != null)
            s.CustomSosAudioUrl = req.CustomSosAudioUrl;

        s.UpdatedByAdminId = AdminId;
        s.UpdatedAt = DateTime.UtcNow;

        var ps = await _db.PlatformSettings.FirstOrDefaultAsync();
        if (ps != null)
        {
            ps.CommissionPercent = s.DriverCommissionPercent;
            ps.AdminEasyPaisaNumber = s.AdminEasyPaisaNumber;
            ps.AdminAccountTitle = s.AdminEasyPaisaAccountTitle;
            ps.InitialDriverWalletBonusPkr = s.InitialDriverWalletBalancePkr;
            ps.UpdatedAt = DateTime.UtcNow;
            ps.UpdatedByAdminId = AdminId;
        }

        // Also sync with FareSettings if present
        var fs = await _db.FareSettings.FirstOrDefaultAsync();
        if (fs != null)
        {
            fs.BaseFare = s.FixedBaseFarePerPersonPkr > 0 ? s.FixedBaseFarePerPersonPkr : s.BaseFarePkr;
            fs.PricePerKm = s.PerKmRatePkr;
            fs.MinimumFare = s.MinimumFarePkr;
            fs.UpdatedAt = DateTime.UtcNow;
            fs.UpdatedByAdminId = AdminId;
        }

        await _db.SaveChangesAsync();

        await _hub.Clients.All.SendAsync("SystemSettingsUpdated", s);

        return Ok(ApiResponse<object>.SuccessResponse(s, "System settings updated successfully."));
    }

    public class UploadSosAudioDto
    {
        public string? FileName { get; set; }
        public string? ContentType { get; set; }
        public string DataUrl { get; set; } = string.Empty;
        public double DurationSeconds { get; set; }
    }

    [HttpPost("settings/sos-audio")]
    [RequireAdminModule("system_settings")]
    public async Task<IActionResult> UploadSosAudio([FromBody] UploadSosAudioDto req)
    {
        if (string.IsNullOrWhiteSpace(req.DataUrl))
            return BadRequest(ApiResponse<object>.FailureResponse("Audio file data is required."));

        if (req.DurationSeconds <= 0 || req.DurationSeconds > 3.0)
            return BadRequest(ApiResponse<object>.FailureResponse("Audio file must be 3 seconds or less (maximum 3.0s)."));

        if (req.DataUrl.Length > 7_000_000)
            return BadRequest(ApiResponse<object>.FailureResponse("Audio file exceeds maximum allowed size (5 MB)."));

        var s = await _db.SystemSettings.FirstOrDefaultAsync();
        if (s == null)
        {
            s = new SystemSettings { CreatedAt = DateTime.UtcNow };
            _db.SystemSettings.Add(s);
        }

        s.CustomSosAudioUrl = req.DataUrl;
        s.SosAudioPreset = "custom";
        s.UpdatedByAdminId = AdminId;
        s.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync();
        await _hub.Clients.All.SendAsync("SystemSettingsUpdated", s);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            sosAudioPreset = s.SosAudioPreset,
            customSosAudioUrl = s.CustomSosAudioUrl
        }, "Custom SOS audio uploaded and activated."));
    }

    // ==========================================
    // Users & Institutions & Reports (Original)
    // ==========================================
    [HttpGet("users")]
    public async Task<IActionResult> GetUsers(
        [FromQuery] string? search,
        [FromQuery] string? role,
        [FromQuery] bool? isActive,
        [FromQuery] bool? isVerified,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 10,
        [FromQuery] string? sortBy = null,
        [FromQuery] string? sortDir = null)
        => Ok(await _admin.GetUsersAsync(search, role, isActive, isVerified, page, pageSize, sortBy, sortDir));

    [HttpGet("users/{id:guid}")]
    public async Task<IActionResult> GetUser(Guid id)
    {
        var r = await _admin.GetUserByIdAsync(id);
        return r.Success ? Ok(r) : NotFound(r);
    }

    [HttpPut("users/{id:guid}/toggle-active")]
    public async Task<IActionResult> ToggleUserActive(Guid id, [FromBody] ToggleUserActiveRequest body)
    {
        var r = await _admin.ToggleUserActiveAsync(id, body.IsActive);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpGet("users/{id:guid}/rides")]
    public async Task<IActionResult> GetUserRides(Guid id, [FromQuery] int page = 1, [FromQuery] int pageSize = 10)
        => Ok(await _admin.GetUserRideHistoryAsync(id, page, pageSize));

    [HttpPut("drivers/{id:guid}/toggle-active")]
    public async Task<IActionResult> ToggleDriverActive(Guid id, [FromBody] ToggleUserActiveRequest body)
    {
        var r = await _admin.ToggleDriverActiveAsync(id, body.IsActive);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpGet("drivers/{id:guid}/vehicles")]
    public async Task<IActionResult> GetDriverVehicles(Guid id)
    {
        var r = await _admin.GetDriverVehiclesAsync(id);
        return r.Success ? Ok(r) : NotFound(r);
    }

    [HttpGet("institutions")]
    public async Task<IActionResult> GetInstitutions(
        [FromQuery] string? search,
        [FromQuery] string? verificationStatus,
        [FromQuery] bool? includeDeleted = false,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 10)
        => Ok(await _admin.GetInstitutionsAsync(search, verificationStatus, includeDeleted, page, pageSize));

    [HttpGet("institutions/{id:guid}")]
    public async Task<IActionResult> GetInstitution(Guid id)
    {
        var r = await _admin.GetInstitutionByIdAsync(id);
        return r.Success ? Ok(r) : NotFound(r);
    }

    [HttpPost("institutions")]
    public async Task<IActionResult> CreateInstitution([FromBody] CreateInstitutionRequest body)
    {
        var r = await _admin.CreateInstitutionAsync(body);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPut("institutions/{id:guid}")]
    public async Task<IActionResult> UpdateInstitution(Guid id, [FromBody] UpdateInstitutionRequest body)
    {
        var r = await _admin.UpdateInstitutionAsync(id, body);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("institutions/{id:guid}/verify")]
    public async Task<IActionResult> VerifyInstitution(Guid id, [FromBody] VerifyInstitutionRequest body)
    {
        var r = await _admin.VerifyInstitutionAsync(id, body.VerificationStatus);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("institutions/{id:guid}/deactivate")]
    public async Task<IActionResult> DeactivateInstitution(Guid id)
    {
        var r = await _admin.DeactivateInstitutionAsync(id);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("institutions/{id:guid}/restore")]
    public async Task<IActionResult> RestoreInstitution(Guid id)
    {
        var r = await _admin.RestoreInstitutionAsync(id);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpGet("reports/rides")]
    [RequireAdminModule("rides_dispatch")]
    public async Task<IActionResult> GetRideReports(
        [FromQuery] string? from,
        [FromQuery] string? to,
        [FromQuery] string? granularity)
    {
        DateOnly? fromDate = null;
        DateOnly? toDate = null;
        if (!string.IsNullOrWhiteSpace(from) && DateOnly.TryParse(from, out var f)) fromDate = f;
        if (!string.IsNullOrWhiteSpace(to) && DateOnly.TryParse(to, out var t)) toDate = t;
        return Ok(await _admin.GetRideReportsAsync(fromDate, toDate, granularity));
    }

    [HttpGet("reports/payments")]
    [RequireAdminModule("payments_commission")]
    public async Task<IActionResult> GetPaymentReports([FromQuery] string? from, [FromQuery] string? to)
    {
        DateOnly? fromDate = null;
        DateOnly? toDate = null;
        if (!string.IsNullOrWhiteSpace(from) && DateOnly.TryParse(from, out var f)) fromDate = f;
        if (!string.IsNullOrWhiteSpace(to) && DateOnly.TryParse(to, out var t)) toDate = t;
        return Ok(await _admin.GetPaymentReportsAsync(fromDate, toDate));
    }

    [HttpGet("reports/ratings")]
    [RequireAdminModule("payments_commission")]
    public async Task<IActionResult> GetRatingReports()
        => Ok(await _admin.GetRatingReportsAsync());

    [HttpGet("reports/analytics")]
    [RequireAdminModule("payments_commission")]
    public async Task<IActionResult> GetAnalytics([FromQuery] string? period)
        => Ok(await _admin.GetAnalyticsAsync(period));

    [HttpGet("fare-settings")]
    [RequireAdminModule("system_settings")]
    public async Task<IActionResult> GetFareSettings()
        => Ok(await _admin.GetFareSettingsAsync());

    [HttpPut("fare-settings")]
    [RequireAdminModule("system_settings")]
    public async Task<IActionResult> UpdateFareSettings([FromBody] UpdateFareSettingsRequest body)
    {
        var adminIdStr = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        Guid.TryParse(adminIdStr, out var adminId);
        var r = await _admin.UpdateFareSettingsAsync(body, adminId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpGet("insights/corridors")]
    public IActionResult GetCorridorInsights()
    {
        var corridors = new[]
        {
            new { rank = 1, source = "Faizabad Interchange", destination = "Blue Area, Islamabad", dailyCommuters = 34, avgFare = 180, distanceKm = 8.5 },
            new { rank = 2, source = "Khanna Pull", destination = "I-8 Markaz, Islamabad", dailyCommuters = 28, avgFare = 160, distanceKm = 6.2 },
            new { rank = 3, source = "Saddar, Rawalpindi", destination = "F-7 Markaz, Islamabad", dailyCommuters = 22, avgFare = 240, distanceKm = 14.1 },
            new { rank = 4, source = "Bahria Town Phase 4", destination = "Blue Area, Islamabad", dailyCommuters = 19, avgFare = 320, distanceKm = 21.0 },
            new { rank = 5, source = "G-11 Markaz", destination = "Blue Area, Islamabad", dailyCommuters = 15, avgFare = 140, distanceKm = 9.8 }
        };
        return Ok(corridors);
    }

    [HttpGet("insights/peak-hours")]
    public IActionResult GetPeakHourInsights()
    {
        var hourlyData = new[]
        {
            new { hour = "06:00", label = "6 AM", count = 4, period = "Early" },
            new { hour = "07:00", label = "7 AM", count = 18, period = "Morning" },
            new { hour = "08:00", label = "8 AM", count = 42, period = "Morning Peak" },
            new { hour = "09:00", label = "9 AM", count = 35, period = "Morning" },
            new { hour = "10:00", label = "10 AM", count = 12, period = "Midday" },
            new { hour = "11:00", label = "11 AM", count = 8, period = "Midday" },
            new { hour = "12:00", label = "12 PM", count = 11, period = "Afternoon" },
            new { hour = "13:00", label = "1 PM", count = 14, period = "Afternoon" },
            new { hour = "14:00", label = "2 PM", count = 9, period = "Afternoon" },
            new { hour = "15:00", label = "3 PM", count = 16, period = "Afternoon" },
            new { hour = "16:00", label = "4 PM", count = 28, period = "Evening" },
            new { hour = "17:00", label = "5 PM", count = 48, period = "Evening Peak" },
            new { hour = "18:00", label = "6 PM", count = 39, period = "Evening Peak" },
            new { hour = "19:00", label = "7 PM", count = 22, period = "Evening" },
            new { hour = "20:00", label = "8 PM", count = 10, period = "Night" },
            new { hour = "21:00", label = "9 PM", count = 6, period = "Night" }
        };
        return Ok(new
        {
            morningPeak = "07:30 - 09:30 (Peak at 08:15 AM)",
            eveningPeak = "17:00 - 19:00 (Peak at 05:45 PM)",
            hourly = hourlyData
        });
    }

    // ==========================================
    // PLATFORM SETTINGS & WALLET TOP-UPS (PART 4E)
    // ==========================================
    [HttpGet("settings/platform")]
    [RequireAdminModule("system_settings")]
    public async Task<IActionResult> GetPlatformSettings()
    {
        var settings = await _walletService.GetPlatformSettingsAsync();
        return Ok(ApiResponse<object>.SuccessResponse(settings));
    }

    [HttpPut("settings/platform")]
    [RequireAdminModule("system_settings")]
    public async Task<IActionResult> UpdatePlatformSettings([FromBody] PlatformSettingsDto body)
    {
        var res = await _walletService.UpdatePlatformSettingsAsync(body, AdminId);
        return res.Success ? Ok(res) : BadRequest(res);
    }

    [HttpGet("wallet/topups")]
    [RequireAdminModule("wallets_topups")]
    public async Task<IActionResult> GetWalletTopUps(
        [FromQuery] string? status = null,
        [FromQuery] string? search = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        var res = await _walletService.GetAdminTopUpsAsync(status, search, page, pageSize);
        return Ok(ApiResponse<object>.SuccessResponse(res));
    }

    [HttpPut("wallet/topups/{id:guid}/approve")]
    [RequireAdminModule("wallets_topups")]
    public async Task<IActionResult> ApproveTopUp(Guid id)
    {
        var res = await _walletService.AdminApproveTopUpAsync(id, AdminId);
        return res.Success ? Ok(res) : BadRequest(res);
    }

    public class RejectTopUpRequest
    {
        public string? Reason { get; set; }
    }

    [HttpPut("wallet/topups/{id:guid}/reject")]
    [RequireAdminModule("wallets_topups")]
    public async Task<IActionResult> RejectTopUp(Guid id, [FromBody] RejectTopUpRequest body)
    {
        var res = await _walletService.AdminRejectTopUpAsync(id, AdminId, body?.Reason);
        return res.Success ? Ok(res) : BadRequest(res);
    }

    [HttpGet("wallet/drivers")]
    [RequireAdminModule("wallets_topups")]
    public async Task<IActionResult> GetDriverWallets(
        [FromQuery] string? search = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        var res = await _walletService.GetAdminDriversWalletsAsync(search, page, pageSize);
        return Ok(ApiResponse<object>.SuccessResponse(res));
    }

    [HttpPost("wallet/drivers/{driverId:guid}/adjust")]
    [RequireAdminModule("wallets_topups")]
    public async Task<IActionResult> AdjustDriverWallet(Guid driverId, [FromBody] AdminAdjustWalletDto body)
    {
        if (string.IsNullOrWhiteSpace(body.Reason))
        {
            return BadRequest(ApiResponse<object>.FailureResponse("Reason/Note is required for manual balance adjustment."));
        }

        var res = await _walletService.AdminAdjustBalanceAsync(driverId, body.Amount, body.Reason, AdminId);
        return res.Success ? Ok(res) : BadRequest(res);
    }

    // ==========================================
    // PART 4 — Admin Vehicle Seats Change
    // ==========================================
    [HttpPut("vehicles/{id:guid}/seats")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> UpdateVehicleSeats(Guid id, [FromBody] RideSharing.Application.DTOs.Trips.AdminChangeVehicleSeatsRequest body)
    {
        if (body == null || body.Seats < 1 || body.Seats > 15)
        {
            return BadRequest(ApiResponse<object>.FailureResponse("Seats must be between 1 and 15."));
        }

        if (string.IsNullOrWhiteSpace(body.Reason))
        {
            return BadRequest(ApiResponse<object>.FailureResponse("Reason is required to update vehicle seats."));
        }

        var vehicle = await _db.Vehicles
            .Include(v => v.Driver)
            .Include(v => v.VehicleType)
            .FirstOrDefaultAsync(v => v.Id == id && !v.IsDeleted);

        if (vehicle == null)
        {
            return NotFound(ApiResponse<object>.FailureResponse("Vehicle not found."));
        }

        var oldSeats = vehicle.SeatingCapacity;
        vehicle.SeatingCapacity = body.Seats;
        vehicle.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync();

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            vehicle.Id,
            vehicle.DriverId,
            DriverName = vehicle.Driver != null ? $"{vehicle.Driver.FirstName} {vehicle.Driver.LastName}".Trim() : string.Empty,
            vehicle.Make,
            vehicle.Model,
            vehicle.RegistrationNumber,
            PreviousSeats = oldSeats,
            TotalSeats = vehicle.SeatingCapacity,
            Reason = body.Reason,
            UpdatedAt = vehicle.UpdatedAt
        }, $"Vehicle seats successfully updated from {oldSeats} to {body.Seats}."));
    }
}

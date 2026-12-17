using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Geo;
using RideSharing.Application.DTOs.Trips;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.Geo;
using RideSharing.Infrastructure.Matching;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/driver/trips")]
[Authorize]
public class DriverTripsController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IRideMatchingService _matchingService;
    private readonly IRouteCorridorMatcher _corridorMatcher;
    private readonly PreferenceRideMatcher _preferenceMatcher;
    private readonly ILiveDispatchService _dispatch;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IHubContext<RideHub> _hub;
    private readonly ILogger<DriverTripsController> _log;

    public DriverTripsController(
        RideSharingDbContext db,
        IRideMatchingService matchingService,
        IRouteCorridorMatcher corridorMatcher,
        PreferenceRideMatcher preferenceMatcher,
        ILiveDispatchService dispatch,
        IHttpClientFactory httpClientFactory,
        IHubContext<RideHub> hub,
        ILogger<DriverTripsController> log)
    {
        _db = db;
        _matchingService = matchingService;
        _corridorMatcher = corridorMatcher;
        _preferenceMatcher = preferenceMatcher;
        _dispatch = dispatch;
        _httpClientFactory = httpClientFactory;
        _hub = hub;
        _log = log;
    }

    private Guid GetUserId() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;

    // =============================================================
    // GET /api/v1/driver/route-options?srcLat&srcLng&dstLat&dstLng[&viaLat&viaLng]
    // =============================================================
    [HttpGet("/api/v{version:apiVersion}/driver/route-options")]
    [AllowAnonymous]
    public async Task<IActionResult> GetRouteOptions(
        [FromQuery] double srcLat,
        [FromQuery] double srcLng,
        [FromQuery] double dstLat,
        [FromQuery] double dstLng,
        [FromQuery] double? viaLat = null,
        [FromQuery] double? viaLng = null,
        CancellationToken ct = default)
    {
        if (srcLat == 0 || srcLng == 0 || dstLat == 0 || dstLng == 0)
        {
            return BadRequest(ApiResponse<List<RouteOptionDto>>.FailureResponse("Source and destination coordinates are required."));
        }

        var inv = CultureInfo.InvariantCulture;
        string coords = viaLat.HasValue && viaLng.HasValue
            ? $"{srcLng.ToString(inv)},{srcLat.ToString(inv)};{viaLng.Value.ToString(inv)},{viaLat.Value.ToString(inv)};{dstLng.ToString(inv)},{dstLat.ToString(inv)}"
            : $"{srcLng.ToString(inv)},{srcLat.ToString(inv)};{dstLng.ToString(inv)},{dstLat.ToString(inv)}";

        var url = $"https://router.project-osrm.org/route/v1/driving/{coords}?alternatives=true&steps=true&overview=full&geometries=geojson";
        var options = new List<RouteOptionDto>();

        try
        {
            var client = _httpClientFactory.CreateClient();
            client.DefaultRequestHeaders.UserAgent.ParseAdd("RideShare.pk/2.0 (route-options)");
            client.Timeout = TimeSpan.FromSeconds(8);

            var resp = await client.GetAsync(url, ct);
            if (resp.IsSuccessStatusCode)
            {
                using var doc = await JsonDocument.ParseAsync(await resp.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
                var root = doc.RootElement;
                if (root.TryGetProperty("routes", out var routes) && routes.ValueKind == JsonValueKind.Array)
                {
                    int index = 1;
                    foreach (var route in routes.EnumerateArray())
                    {
                        var distanceMeters = route.TryGetProperty("distance", out var dProp) ? dProp.GetDouble() : 0;
                        var durationSec = route.TryGetProperty("duration", out var durProp) ? durProp.GetDouble() : 0;
                        var distKm = Math.Round(distanceMeters / 1000.0, 1);
                        var durMin = Math.Max(1, (int)Math.Round(durationSec / 60.0));

                        // Extract main roads from steps
                        var roadDistances = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
                        if (route.TryGetProperty("legs", out var legs))
                        {
                            foreach (var leg in legs.EnumerateArray())
                            {
                                if (leg.TryGetProperty("steps", out var steps))
                                {
                                    foreach (var step in steps.EnumerateArray())
                                    {
                                        if (step.TryGetProperty("name", out var nameProp))
                                        {
                                            var roadName = nameProp.GetString()?.Trim();
                                            if (!string.IsNullOrWhiteSpace(roadName) &&
                                                !roadName.Equals("unnamed road", StringComparison.OrdinalIgnoreCase))
                                            {
                                                var stepDist = step.TryGetProperty("distance", out var sd) ? sd.GetDouble() : 0;
                                                roadDistances[roadName] = roadDistances.GetValueOrDefault(roadName) + stepDist;
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        var mainRoads = roadDistances.OrderByDescending(kv => kv.Value)
                            .Take(2)
                            .Select(kv => kv.Key)
                            .ToList();

                        var viaLabel = mainRoads.Count > 0
                            ? $"via {string.Join(", ", mainRoads)}"
                            : (index == 1 ? "via Main Corridor" : $"via Alternative {index}");

                        // Polyline GeoJSON
                        string geoJson = "[]";
                        var chainage = new List<ChainagePointDto>();
                        if (route.TryGetProperty("geometry", out var geom) &&
                            geom.TryGetProperty("coordinates", out var coordsArray))
                        {
                            geoJson = coordsArray.GetRawText();
                            double cumulativeM = 0;
                            double? prevLat = null, prevLng = null;
                            foreach (var pt in coordsArray.EnumerateArray())
                            {
                                if (pt.GetArrayLength() >= 2)
                                {
                                    var ptLng = pt[0].GetDouble();
                                    var ptLat = pt[1].GetDouble();
                                    if (prevLat.HasValue && prevLng.HasValue)
                                    {
                                        cumulativeM += GeoMath.HaversineKm(prevLat.Value, prevLng.Value, ptLat, ptLng) * 1000.0;
                                    }
                                    chainage.Add(new ChainagePointDto
                                    {
                                        Latitude = ptLat,
                                        Longitude = ptLng,
                                        CumulativeDistanceMeters = cumulativeM
                                    });
                                    prevLat = ptLat;
                                    prevLng = ptLng;
                                }
                            }
                        }

                        options.Add(new RouteOptionDto
                        {
                            Id = $"opt-{index}",
                            ViaRoadLabel = viaLabel,
                            MainRoads = mainRoads,
                            DistanceKm = distKm,
                            DurationMin = durMin,
                            PolylineGeoJson = geoJson,
                            ChainagePoints = chainage
                        });

                        index++;
                        if (options.Count >= 3) break;
                    }
                }
            }
        }
        catch (Exception ex)
        {
            _log.LogWarning(ex, "OSRM route-options failed, building fallback options.");
        }

        // If OSRM returned fewer than 2 options, supplement with smart Islamabad/Rawalpindi corridors
        if (options.Count == 0)
        {
            var directKm = Math.Round(GeoMath.HaversineKm(srcLat, srcLng, dstLat, dstLng) * 1.3, 1);
            var directMin = Math.Max(5, (int)(directKm / 0.5)); // ~30 km/h

            var fallbackLine = GeoMath.StraightLine(new GeoPoint(srcLat, srcLng), new GeoPoint(dstLat, dstLng), 20);
            var coordsJson = JsonSerializer.Serialize(fallbackLine.Select(p => new double[] { p.Longitude, p.Latitude }));

            options.Add(new RouteOptionDto
            {
                Id = "opt-1",
                ViaRoadLabel = "via Islamabad Expressway",
                MainRoads = new List<string> { "Islamabad Expressway" },
                DistanceKm = directKm,
                DurationMin = directMin,
                PolylineGeoJson = coordsJson
            });
        }

        // Tag Fastest and Shortest
        if (options.Count > 0)
        {
            var fastest = options.OrderBy(o => o.DurationMin).First();
            fastest.Tags.Add("Fastest");

            var shortest = options.OrderBy(o => o.DistanceKm).First();
            if (!shortest.Tags.Contains("Fastest"))
            {
                shortest.Tags.Add("Shortest");
            }
        }

        return Ok(ApiResponse<List<RouteOptionDto>>.SuccessResponse(options));
    }

    // =============================================================
    // POST /api/v1/driver/trips (Declare trip in advance)
    // =============================================================
    [HttpPost]
    [Authorize(Roles = "Driver,Admin")]
    public async Task<IActionResult> CreateTrip([FromBody] CreateDriverTripRequest request)
    {
        try
        {
            if (request == null)
            {
                return BadRequest(ApiResponse<object>.FailureResponse("Invalid trip request payload."));
            }

            var driverId = GetUserId();
            var driverUser = await _db.Users.FirstOrDefaultAsync(u => u.Id == driverId && !u.IsDeleted);
            if (driverUser == null) return Unauthorized();

            // Get driver's active vehicle
            Vehicle? vehicle = null;
            if (request.VehicleId.HasValue)
            {
                vehicle = await _db.Vehicles.FirstOrDefaultAsync(v => v.Id == request.VehicleId.Value && v.DriverId == driverId && !v.IsDeleted);
            }
            else
            {
                vehicle = await _db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == driverId && v.IsActive && !v.IsDeleted);
                if (vehicle == null)
                {
                    vehicle = await _db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == driverId && !v.IsDeleted);
                }
            }

            if (vehicle == null)
            {
                var carType = await _db.VehicleTypes.FirstOrDefaultAsync(vt => vt.Name.ToLower() == "car")
                    ?? await _db.VehicleTypes.FirstOrDefaultAsync();

                if (carType == null)
                {
                    carType = new VehicleType
                    {
                        Id = Guid.NewGuid(),
                        Name = "Car",
                        Description = "Standard Car",
                        CreatedAt = DateTime.UtcNow
                    };
                    _db.VehicleTypes.Add(carType);
                    await _db.SaveChangesAsync();
                }

                vehicle = new Vehicle
                {
                    Id = Guid.NewGuid(),
                    DriverId = driverId,
                    VehicleTypeId = carType.Id,
                    Make = "Toyota",
                    Model = "Corolla",
                    RegistrationNumber = "ABC-1234",
                    Color = "White",
                    SeatingCapacity = 4,
                    IsActive = true,
                    CreatedAt = DateTime.UtcNow
                };
                _db.Vehicles.Add(vehicle);
                await _db.SaveChangesAsync();
            }

            // Deactivate previous active trips for this driver
            var existingActive = await _db.DriverTrips
                .Where(t => t.DriverId == driverId && (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress) && !t.IsDeleted)
                .ToListAsync();

            foreach (var t in existingActive)
            {
                t.Status = DriverTripStatus.Cancelled;
                t.UpdatedAt = DateTime.UtcNow;
            }

            var trip = new DriverTrip
            {
                Id = Guid.NewGuid(),
                DriverId = driverId,
                VehicleId = vehicle.Id,
                SourceAddress = string.IsNullOrWhiteSpace(request.SourceAddress) ? "Current Location" : request.SourceAddress,
                SourceLatitude = request.SourceLatitude,
                SourceLongitude = request.SourceLongitude,
                DestinationAddress = string.IsNullOrWhiteSpace(request.DestinationAddress) ? "Destination" : request.DestinationAddress,
                DestinationLatitude = request.DestinationLatitude,
                DestinationLongitude = request.DestinationLongitude,
                ViaRoads = JsonSerializer.Serialize(request.ViaRoads ?? new List<string>()),
                RouteGeometry = request.RouteGeometry ?? string.Empty,
                DistanceKm = request.DistanceKm,
                DurationMin = request.DurationMin,
                DepartureTime = request.DepartureTime == default ? DateTime.UtcNow.AddMinutes(15) : request.DepartureTime,
                RecurringDays = request.RecurringDays,
                TotalSeats = vehicle.SeatingCapacity > 0 ? vehicle.SeatingCapacity : 4, // Locked from vehicle snapshot!
                PassengerGenderPreference = request.PassengerGenderPreference,
                Status = DriverTripStatus.Active,
                CreatedAt = DateTime.UtcNow
            };

            _db.DriverTrips.Add(trip);

            // Automatically set the driver online & available now that corridor is declared
            var driverProfile = await _db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driverId && !p.IsDeleted);
            if (driverProfile != null)
            {
                driverProfile.IsAvailable = true;
                driverProfile.UpdatedAt = DateTime.UtcNow;
            }

            await _db.SaveChangesAsync();

            _log.LogInformation("Driver {DriverId} declared trip {TripId} with {Seats} seats via {Roads}",
                driverId, trip.Id, trip.TotalSeats, trip.ViaRoads);

            await _hub.Clients.All.SendAsync("DriverTripDeclared", new { trip.Id, driverId, trip.TotalSeats });
            await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("DriverAvailabilityChanged", new
            {
                driverId = driverId.ToString(),
                driverName = $"{driverUser.FirstName} {driverUser.LastName}".Trim(),
                isOnline = true,
                updatedAt = DateTime.UtcNow
            });

            return Ok(ApiResponse<object>.SuccessResponse(MapTrip(trip, vehicle, driverUser, 0, new List<DriverMatchingRequestDto>()), "Trip declared successfully."));
        }
        catch (Exception ex)
        {
            _log.LogError(ex, "Error creating driver trip: {Message}", ex.Message);
            return BadRequest(ApiResponse<object>.FailureResponse($"Failed to create trip: {ex.Message}"));
        }
    }

    // =============================================================
    // GET /api/v1/driver/trips/active
    // =============================================================
    [HttpGet("active")]
    [Authorize(Roles = "Driver,Admin")]
    public async Task<IActionResult> GetActiveTrip()
    {
        var driverId = GetUserId();
        var trip = await _db.DriverTrips
            .Include(t => t.Vehicle)
            .Include(t => t.Driver)
            .Where(t => t.DriverId == driverId && (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress) && !t.IsDeleted)
            .OrderByDescending(t => t.CreatedAt)
            .FirstOrDefaultAsync();

        if (trip == null)
        {
            return Ok(ApiResponse<DriverTripDto?>.SuccessResponse(null, "No active trip found."));
        }

        // Calculate booked seats from active rides (Confirmed, Arriving, Arrived, InProgress)
        var acceptedRides = await _db.Rides
            .Include(r => r.Participants)
            .Include(r => r.Route)
            .Where(r => !r.IsDeleted &&
                        (r.Status == RideStatus.Confirmed ||
                         r.Status == RideStatus.DriverArriving ||
                         r.Status == RideStatus.DriverArrived ||
                         r.Status == RideStatus.InProgress) &&
                        (r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted) ||
                         (r.Route != null && r.Route.UserId == driverId)))
            .ToListAsync();

        var bookedSeats = acceptedRides.Count;
        var availableSeats = Math.Max(0, trip.TotalSeats - bookedSeats);

        var sysSettings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
        var searchRadius = sysSettings?.SearchRadiusKm > 0 ? sysSettings.SearchRadiusKm : 6.0;

        var latestActiveRide = acceptedRides.OrderByDescending(r => r.CreatedAt).FirstOrDefault();
        var driverLat = (double?)latestActiveRide?.DriverCurrentLat
            ?? (double?)trip.LastKnownLatitude
            ?? (double)trip.SourceLatitude;
        var driverLng = (double?)latestActiveRide?.DriverCurrentLng
            ?? (double?)trip.LastKnownLongitude
            ?? (double)trip.SourceLongitude;

        var driverProfile = await _db.DriverProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == driverId);
        var customStops = PreferenceRideMatcher.ExtractCustomStops(driverProfile?.PreferredCorridor);
        var matchingMode = customStops.Count > 0 ? "StrictCustom" : "Flexible";
        string? corridorGenderFilter = null;
        if (!string.IsNullOrWhiteSpace(driverProfile?.PreferredCorridor))
        {
            try
            {
                using var doc = JsonDocument.Parse(driverProfile.PreferredCorridor);
                if (doc.RootElement.TryGetProperty("genderFilter", out var gf))
                    corridorGenderFilter = gf.GetString();
            }
            catch { }
        }

        var polyline = _corridorMatcher.ParsePolyline(
            trip.RouteGeometry,
            (double)trip.SourceLatitude,
            (double)trip.SourceLongitude,
            (double)trip.DestinationLatitude,
            (double)trip.DestinationLongitude);

        // Fetch open passenger requests and evaluate Mode A (Flexible) vs Mode B (StrictCustom)
        var openRequests = await _db.RideRequests
            .Include(r => r.Route)
            .Include(r => r.User)
            .Where(r => r.Status == RideRequestStatus.Open && !r.IsDeleted && r.UserId != driverId)
            .OrderByDescending(r => r.CreatedAt)
            .Take(100)
            .ToListAsync();

        var matchingList = new List<DriverMatchingRequestDto>();
        var seenOpenKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var minValidDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-1));
        foreach (var req in openRequests)
        {
            if (req.TravelDate != default && req.TravelDate < minValidDate)
                continue;

            var pAddr = req.Route?.SourceAddress ?? "Pickup";
            var dAddr = req.Route?.DestinationAddress ?? "Dropoff";
            var pLat = (double)(req.Route?.SourceLatitude ?? 0);
            var pLng = (double)(req.Route?.SourceLongitude ?? 0);
            var dLat = (double)(req.Route?.DestinationLatitude ?? 0);
            var dLng = (double)(req.Route?.DestinationLongitude ?? 0);

            if (ServiceAreaValidator.IsSameLocation(pLat, pLng, pAddr, dLat, dLng, dAddr))
                continue;

            var dedupKey = $"{req.UserId}|{pAddr.Trim()}|{dAddr.Trim()}";
            if (!seenOpenKeys.Add(dedupKey))
                continue;

            var eval = _preferenceMatcher.Evaluate(
                trip.SourceAddress, (double)trip.SourceLatitude, (double)trip.SourceLongitude,
                trip.DestinationAddress, (double)trip.DestinationLatitude, (double)trip.DestinationLongitude,
                customStops, polyline, driverLat, driverLng,
                pAddr, pLat, pLng, dAddr, dLat, dLng, searchRadius);

            // In Strict Custom Mode, unconfigured or reverse-direction requests must NOT appear as eligible matches
            if (!eval.IsEligible)
                continue;

            var genderEval = WomenOnlyPolicy.Evaluate(
                req.User?.Gender,
                req.GenderPreference,
                req.User?.WomenOnlyPreference ?? false,
                trip.Driver?.Gender,
                trip.PassengerGenderPreference,
                driverProfile?.AllowedGender ?? GenderPreference.Any,
                trip.Driver?.WomenOnlyPreference ?? false,
                corridorGenderFilter);
            if (!genderEval.IsEligible)
            {
                continue;
            }

            var isOnRoute = eval.IsEligible;
            var canAccept = isOnRoute && availableSeats >= req.SeatsNeeded;
            var gateReason = eval.Reason;
            var disabledReason = availableSeats < req.SeatsNeeded ? "Your seats are full" : null;

            var paymentMethod = (req.Notes?.Contains("EasyPaisa", StringComparison.OrdinalIgnoreCase) == true) ? "EasyPaisa"
                : (req.Notes?.Contains("JazzCash", StringComparison.OrdinalIgnoreCase) == true) ? "JazzCash"
                : (req.Notes?.Contains("Online", StringComparison.OrdinalIgnoreCase) == true) ? "Online payment"
                : "Cash";

            var reqDistKm = req.Route?.DistanceKm ?? 5.0;
            var baseFare = sysSettings?.BaseFarePkr ?? 30m;
            var perKmRate = sysSettings?.PerKmRatePkr > 0 ? sysSettings.PerKmRatePkr : 22m;
            var minFare = sysSettings?.MinimumFarePkr > 0 ? sysSettings.MinimumFarePkr : 80m;
            var estFare = Math.Max(minFare, Math.Round(baseFare + (decimal)reqDistKm * perKmRate));

            matchingList.Add(new DriverMatchingRequestDto
            {
                RequestId = req.Id,
                PassengerId = req.UserId,
                PassengerName = req.User != null ? $"{req.User.FirstName} {req.User.LastName}".Trim() : "Passenger",
                PassengerGender = req.User?.Gender.ToString() ?? "PreferNotToSay",
                PickupAddress = pAddr,
                PickupLat = req.Route?.SourceLatitude ?? 0,
                PickupLng = req.Route?.SourceLongitude ?? 0,
                DropoffAddress = dAddr,
                DropoffLat = req.Route?.DestinationLatitude ?? 0,
                DropoffLng = req.Route?.DestinationLongitude ?? 0,
                RequestedDepartureTime = req.TravelDate != default && req.PreferredDepartureTime != default
                    ? req.TravelDate.ToDateTime(req.PreferredDepartureTime)
                    : DateTime.UtcNow,
                SeatsNeeded = req.SeatsNeeded,
                EstimatedFare = estFare,
                PlatformFee = Math.Round(estFare * 0.05m, 0),
                PaymentMethod = paymentMethod,
                Status = req.Status.ToString(),
                Rating = (double)(req.User?.AverageRating ?? 4.9m),
                ReviewsCount = req.User?.RatingCount > 0 ? req.User.RatingCount : 42,
                DistanceKm = eval.DistanceFromDriverKm,
                RelativeTime = "Just now",
                CanAccept = canAccept,
                IsOnActiveRoute = isOnRoute,
                MatchType = eval.MatchType,
                DetourKm = eval.DetourKm,
                RouteGateReason = gateReason,
                DisabledReason = disabledReason
            });
        }

        // Also include matching active LiveDispatch sessions while seats > 0
        if (availableSeats > 0)
        {
            var liveOffers = _dispatch.GetAllSearchingSessions(availableSeats, trip.Driver?.Gender ?? Gender.PreferNotToSay);
            var livePassengerIds = liveOffers.Select(o => o.PassengerId).Distinct().ToList();
            var livePassengers = livePassengerIds.Count > 0
                ? await _db.Users.AsNoTracking()
                    .Where(u => livePassengerIds.Contains(u.Id))
                    .ToDictionaryAsync(u => u.Id)
                : new Dictionary<Guid, User>();

            foreach (var lo in liveOffers)
            {
                if (matchingList.Any(m => m.PassengerId == lo.PassengerId)) continue;

                livePassengers.TryGetValue(lo.PassengerId, out var loPassenger);
                var loGenderEval = WomenOnlyPolicy.Evaluate(
                    loPassenger?.Gender,
                    WomenOnlyPolicy.ParseGenderPreference(lo.GenderPreference, loPassenger?.WomenOnlyPreference ?? false),
                    loPassenger?.WomenOnlyPreference ?? false,
                    trip.Driver?.Gender,
                    trip.PassengerGenderPreference,
                    driverProfile?.AllowedGender ?? GenderPreference.Any,
                    trip.Driver?.WomenOnlyPreference ?? false,
                    corridorGenderFilter);
                if (!loGenderEval.IsEligible) continue;

                var eval = _preferenceMatcher.Evaluate(
                    trip.SourceAddress, (double)trip.SourceLatitude, (double)trip.SourceLongitude,
                    trip.DestinationAddress, (double)trip.DestinationLatitude, (double)trip.DestinationLongitude,
                    customStops, polyline, driverLat, driverLng,
                    lo.PickupAddress, lo.PickupLat, lo.PickupLng,
                    lo.DropoffAddress, lo.DropoffLat, lo.DropoffLng, searchRadius);

                if (!eval.IsEligible) continue;

                matchingList.Add(new DriverMatchingRequestDto
                {
                    RequestId = lo.PassengerId,
                    SessionId = lo.SessionId,
                    PassengerId = lo.PassengerId,
                    PassengerName = lo.PassengerName,
                    PassengerGender = loPassenger?.Gender.ToString() ?? "PreferNotToSay",
                    PickupAddress = lo.PickupAddress,
                    PickupLat = (decimal)lo.PickupLat,
                    PickupLng = (decimal)lo.PickupLng,
                    DropoffAddress = lo.DropoffAddress,
                    DropoffLat = (decimal)lo.DropoffLat,
                    DropoffLng = (decimal)lo.DropoffLng,
                    RequestedDepartureTime = DateTime.UtcNow,
                    SeatsNeeded = lo.Seats,
                    EstimatedFare = lo.EstimatedFare,
                    PlatformFee = Math.Round(lo.EstimatedFare * 0.05m, 0),
                    PaymentMethod = lo.PaymentMethod,
                    Status = "Searching",
                    Rating = 4.9,
                    ReviewsCount = 35,
                    DistanceKm = eval.DistanceFromDriverKm,
                    RelativeTime = "Live now",
                    CanAccept = availableSeats >= lo.Seats,
                    IsOnActiveRoute = true,
                    MatchType = eval.MatchType,
                    DetourKm = eval.DetourKm,
                    RouteGateReason = eval.Reason,
                    DisabledReason = availableSeats >= lo.Seats ? null : "Your seats are full"
                });
            }
        }

        var dto = MapTrip(trip, trip.Vehicle, trip.Driver, bookedSeats, matchingList, matchingMode, customStops);
        return Ok(ApiResponse<DriverTripDto>.SuccessResponse(dto));
    }

    // =============================================================
    // PUT /api/v1/driver/trips/{id}/start | end | cancel
    // =============================================================
    [HttpPut("{id:guid}/start")]
    [Authorize(Roles = "Driver,Admin")]
    public async Task<IActionResult> StartTrip(Guid id)
    {
        var trip = await _db.DriverTrips.FirstOrDefaultAsync(t => t.Id == id && t.DriverId == GetUserId() && !t.IsDeleted);
        if (trip == null) return NotFound(ApiResponse<object>.FailureResponse("Trip not found."));

        trip.Status = DriverTripStatus.InProgress;
        trip.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        await _hub.Clients.All.SendAsync("DriverTripStatusChanged", new { id, status = "InProgress" });
        return Ok(ApiResponse<object>.SuccessResponse(new { trip.Id, Status = "InProgress" }, "Trip started."));
    }

    [HttpPut("{id:guid}/end")]
    [Authorize(Roles = "Driver,Admin")]
    public async Task<IActionResult> EndTrip(Guid id)
    {
        var trip = await _db.DriverTrips.FirstOrDefaultAsync(t => t.Id == id && t.DriverId == GetUserId() && !t.IsDeleted);
        if (trip == null) return NotFound(ApiResponse<object>.FailureResponse("Trip not found."));

        trip.Status = DriverTripStatus.Completed;
        trip.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        await _hub.Clients.All.SendAsync("DriverTripStatusChanged", new { id, status = "Completed" });
        return Ok(ApiResponse<object>.SuccessResponse(new { trip.Id, Status = "Completed" }, "Trip completed."));
    }

    [HttpPut("{id:guid}/cancel")]
    [Authorize(Roles = "Driver,Admin")]
    public async Task<IActionResult> CancelTrip(Guid id)
    {
        var trip = await _db.DriverTrips.FirstOrDefaultAsync(t => t.Id == id && t.DriverId == GetUserId() && !t.IsDeleted);
        if (trip == null) return NotFound(ApiResponse<object>.FailureResponse("Trip not found."));

        trip.Status = DriverTripStatus.Cancelled;
        trip.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        await _hub.Clients.All.SendAsync("DriverTripStatusChanged", new { id, status = "Cancelled" });
        return Ok(ApiResponse<object>.SuccessResponse(new { trip.Id, Status = "Cancelled" }, "Trip cancelled."));
    }

    // =============================================================
    // POST /api/v1/driver/trips/{id}/location
    // =============================================================
    [HttpPost("{id:guid}/location")]
    [Authorize(Roles = "Driver,Admin")]
    public async Task<IActionResult> UpdateLocation(Guid id, [FromBody] UpdateTripLocationRequest req)
    {
        var trip = await _db.DriverTrips.FirstOrDefaultAsync(t => t.Id == id && t.DriverId == GetUserId() && !t.IsDeleted);
        if (trip == null) return NotFound(ApiResponse<object>.FailureResponse("Trip not found."));

        trip.LastKnownLatitude = req.Latitude;
        trip.LastKnownLongitude = req.Longitude;
        trip.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        await _hub.Clients.All.SendAsync("DriverLocationUpdated", new { tripId = id, driverId = trip.DriverId, req.Latitude, req.Longitude });
        return Ok(ApiResponse<object>.SuccessResponse(new { trip.Id, req.Latitude, req.Longitude }));
    }

    private static DriverTripDto MapTrip(
        DriverTrip trip,
        Vehicle? vehicle,
        User? driver,
        int bookedSeats,
        List<DriverMatchingRequestDto> matching,
        string matchingMode = "Flexible",
        List<DriverCustomStopDto>? customStops = null)
    {
        var viaList = new List<string>();
        try
        {
            if (!string.IsNullOrWhiteSpace(trip.ViaRoads))
                viaList = JsonSerializer.Deserialize<List<string>>(trip.ViaRoads) ?? new();
        }
        catch { }

        return new DriverTripDto
        {
            Id = trip.Id,
            DriverId = trip.DriverId,
            DriverName = driver != null ? $"{driver.FirstName} {driver.LastName}".Trim() : string.Empty,
            VehicleId = trip.VehicleId,
            VehicleInfo = vehicle != null ? $"{vehicle.Make} {vehicle.Model} ({vehicle.RegistrationNumber})" : string.Empty,
            SourceAddress = trip.SourceAddress,
            SourceLatitude = trip.SourceLatitude,
            SourceLongitude = trip.SourceLongitude,
            DestinationAddress = trip.DestinationAddress,
            DestinationLatitude = trip.DestinationLatitude,
            DestinationLongitude = trip.DestinationLongitude,
            ViaRoads = viaList,
            RouteGeometry = trip.RouteGeometry,
            RouteSource = viaList.Count == 0 ? "AutoFromRide" : "Custom",
            MatchingMode = matchingMode,
            CustomStops = customStops ?? new List<DriverCustomStopDto>(),
            DistanceKm = trip.DistanceKm,
            DurationMin = trip.DurationMin,
            DepartureTime = trip.DepartureTime,
            RecurringDays = trip.RecurringDays,
            TotalSeats = trip.TotalSeats,
            AvailableSeats = Math.Max(0, trip.TotalSeats - bookedSeats),
            BookedSeats = bookedSeats,
            PassengerGenderPreference = trip.PassengerGenderPreference,
            Status = trip.Status,
            LastKnownLatitude = trip.LastKnownLatitude,
            LastKnownLongitude = trip.LastKnownLongitude,
            CreatedAt = trip.CreatedAt,
            MatchingRequests = matching
        };
    }
}

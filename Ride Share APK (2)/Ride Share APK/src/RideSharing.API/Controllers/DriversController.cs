using System.Security.Claims;
using System.Text.Json;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Drivers;
using RideSharing.Application.DTOs.Wallets;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/driver")]
[Route("api/v{version:apiVersion}/drivers")]
[Authorize(Roles = "Driver,Admin")]
public class DriversController : ControllerBase
{
    private readonly IDriverService _driverService;
    private readonly RideSharingDbContext _db;
    private readonly IHubContext<RideHub> _hub;
    private readonly IDriverWalletService _walletService;

    public DriversController(IDriverService driverService, RideSharingDbContext db, IHubContext<RideHub> hub, IDriverWalletService walletService)
    {
        _driverService = driverService;
        _db = db;
        _hub = hub;
        _walletService = walletService;
    }

    private Guid GetUserId() =>
        Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    // ==========================================
    // Profile & Availability
    // ==========================================
    [HttpGet("me")]
    [HttpGet("profile")]
    public async Task<IActionResult> GetMyDriverProfile()
    {
        var result = await _driverService.GetMyDriverProfileAsync(GetUserId());
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("me")]
    [HttpPut("profile")]
    [HttpPatch("me")]
    [HttpPatch("profile")]
    public async Task<IActionResult> UpdateMyDriverProfile([FromBody] UpdateDriverProfileRequest request)
    {
        var result = await _driverService.UpsertMyDriverProfileAsync(GetUserId(), request);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    public class UpdateDriverGenderPreferenceDto
    {
        public string? AllowedGender { get; set; }
        public bool? WomenOnly { get; set; }
        public bool? WomenOnlyPreference { get; set; }
    }

    [HttpPut("me/preferences")]
    [HttpPut("me/women-only")]
    public async Task<IActionResult> UpdateDriverGenderPreference([FromBody] UpdateDriverGenderPreferenceDto body)
    {
        var driverId = GetUserId();
        var profile = await _db.DriverProfiles
            .Include(p => p.User)
            .FirstOrDefaultAsync(p => p.UserId == driverId && !p.IsDeleted);
        if (profile == null || profile.User == null)
            return NotFound(ApiResponse<object>.FailureResponse("Driver profile not found."));

        bool wantsWomenOnly = (body.WomenOnly == true || body.WomenOnlyPreference == true ||
                               RideSharing.Application.Common.WomenOnlyPolicy.IsWomenOnlyText(body.AllowedGender));

        if (wantsWomenOnly && !RideSharing.Application.Common.WomenOnlyPolicy.IsVerifiedFemale(profile.User.Gender))
        {
            return BadRequest(ApiResponse<object>.FailureResponse(
                "Only registered female driver accounts can enable Women Only matching."));
        }

        var nextAllowed = RideSharing.Application.Common.WomenOnlyPolicy.ParseGenderPreference(
            body.AllowedGender, wantsWomenOnly);
        var nextTripPref = RideSharing.Application.Common.WomenOnlyPolicy.ParseDriverPassengerPreference(
            body.AllowedGender, wantsWomenOnly);
        var genderLabel = nextAllowed switch
        {
            GenderPreference.FemaleOnly or GenderPreference.WomenOnly => "WomenOnly",
            GenderPreference.MaleOnly => "MenOnly",
            _ => "Anyone"
        };

        profile.AllowedGender = nextAllowed;
        profile.User.WomenOnlyPreference = wantsWomenOnly;
        profile.UpdatedAt = DateTime.UtcNow;

        if (!string.IsNullOrWhiteSpace(profile.PreferredCorridor))
        {
            try
            {
                var dict = JsonSerializer.Deserialize<Dictionary<string, object>>(profile.PreferredCorridor)
                           ?? new Dictionary<string, object>();
                dict["genderFilter"] = genderLabel;
                dict["womenOnly"] = wantsWomenOnly;
                dict["updatedAt"] = DateTime.UtcNow;
                profile.PreferredCorridor = JsonSerializer.Serialize(dict);
            }
            catch { }
        }

        var activeTrips = await _db.DriverTrips
            .Where(t => t.DriverId == driverId && !t.IsDeleted &&
                        (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
            .ToListAsync();
        foreach (var t in activeTrips)
        {
            t.PassengerGenderPreference = nextTripPref;
            t.UpdatedAt = DateTime.UtcNow;
        }

        var driverRoutes = await _db.Routes
            .Where(r => r.UserId == driverId && r.IsDriverRoute && r.IsActive && !r.IsDeleted)
            .ToListAsync();
        foreach (var r in driverRoutes)
        {
            r.AllowedGender = nextAllowed;
            r.UpdatedAt = DateTime.UtcNow;
        }

        await _db.SaveChangesAsync();

        await _hub.Clients.All.SendAsync("DriverPreferencesUpdated", new
        {
            driverId = driverId.ToString(),
            allowedGender = genderLabel,
            womenOnly = wantsWomenOnly,
            at = DateTime.UtcNow
        });

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            allowedGender = genderLabel,
            womenOnlyPreference = wantsWomenOnly
        }, "Driver matching preference updated."));
    }

    [HttpPut("me/availability")]
    [HttpPost("me/availability")]
    [HttpPost("toggle-online")]
    public async Task<IActionResult> ToggleOnlineAvailability([FromBody] SetDriverAvailabilityRequest request)
    {
        var driverId = GetUserId();

        if (!request.IsAvailable)
        {
            var hasActiveRide = await _db.Rides.AnyAsync(r =>
                !r.IsDeleted &&
                (r.Status == RideStatus.Confirmed ||
                 r.Status == RideStatus.DriverArriving ||
                 r.Status == RideStatus.DriverArrived ||
                 r.Status == RideStatus.InProgress) &&
                r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted));

            if (hasActiveRide)
            {
                return BadRequest(new
                {
                    success = false,
                    code = "ACTIVE_RIDE_IN_PROGRESS",
                    message = "You cannot go offline while you have an active ride. Complete or cancel the ride first."
                });
            }
        }

        // Online rules: wallet balance must be > 0 (custom route is optional; Open Mode is supported)
        if (request.IsAvailable)
        {
            var wallet = await _walletService.GetWalletSummaryAsync(driverId);
            if (wallet.Balance <= 0)
            {
                return StatusCode(402, new
                {
                    success = false,
                    code = "WALLET_INSUFFICIENT",
                    message = "Wallet balance is insufficient. Please recharge via EasyPaisa to continue taking rides."
                });
            }
        }

        var result = await _driverService.SetAvailabilityAsync(driverId, request.IsAvailable);

        var profile = await _db.DriverProfiles.Include(p => p.User).FirstOrDefaultAsync(p => p.UserId == driverId);
        var broadcast = new
        {
            driverId = driverId.ToString(),
            driverName = profile?.User != null ? $"{profile.User.FirstName} {profile.User.LastName}".Trim() : "Driver",
            isOnline = request.IsAvailable,
            updatedAt = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("DriverAvailabilityChanged", broadcast);
        await _hub.Clients.Group("Admins").SendAsync("DriverAvailabilityChanged", broadcast);

        return result.Success ? Ok(result) : BadRequest(result);
    }

    // ==========================================
    // Live Corridor Route & Availability (CHANGE 1 & 4)
    // ==========================================
    public class DriverCorridorRequest
    {
        public string OriginAddress { get; set; } = string.Empty;
        public string DestinationAddress { get; set; } = string.Empty;
        public double OriginLat { get; set; }
        public double OriginLng { get; set; }
        public double DestLat { get; set; }
        public double DestLng { get; set; }
        public double? DestinationLat { get; set; }
        public double? DestinationLng { get; set; }
        public string SelectedViaRouteLabel { get; set; } = string.Empty;
        public string? ViaRoadLabel { get; set; }
        public string? CustomViaWaypoint { get; set; }
        public List<RideSharing.Application.DTOs.Trips.DriverCustomStopDto>? CustomStops { get; set; }
        public string RoutePolyline { get; set; } = string.Empty;
        public int TotalSeats { get; set; } = 4;
        public int AvailableSeats { get; set; } = 4;
        public bool IsOnline { get; set; } = true;
        public string GenderFilter { get; set; } = "Any";
    }

    [HttpGet("vehicle-capacity")]
    public async Task<IActionResult> GetVehicleCapacity()
    {
        var driverId = GetUserId();
        var vehicle = await _db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == driverId && v.IsActive && !v.IsDeleted);
        var totalSeats = vehicle?.SeatingCapacity > 0 ? vehicle.SeatingCapacity : 4;
        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            totalSeats,
            model = vehicle != null ? $"{vehicle.Make} {vehicle.Model}" : "Suzuki Alto",
            color = vehicle?.Color ?? "White",
            plate = vehicle?.RegistrationNumber ?? "BRV050"
        }));
    }

    [HttpGet("route-alternatives")]
    public IActionResult GetRouteAlternatives(
        [FromQuery] double originLat = 33.6625,
        [FromQuery] double originLng = 73.0844,
        [FromQuery] double destLat = 33.6938,
        [FromQuery] double destLng = 73.0163,
        [FromQuery] string? origin = null,
        [FromQuery] string? destination = null)
    {
        var originName = origin ?? "Faizabad Interchange, Islamabad";
        var destName = destination ?? "F-10 Markaz, Islamabad";

        // Calculate direct distance
        var dLat = (destLat - originLat) * Math.PI / 180.0;
        var dLng = (destLng - originLng) * Math.PI / 180.0;
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(originLat * Math.PI / 180.0) * Math.Cos(destLat * Math.PI / 180.0) *
                Math.Sin(dLng / 2) * Math.Sin(dLng / 2);
        var directKm = 6371.0 * 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
        if (directKm < 1.0) directKm = 8.5;

        string r1Label, r1Landmark, r1Desc;
        string r2Label, r2Landmark, r2Desc;
        string r3Label, r3Landmark, r3Desc;

        var lowerO = originName.ToLowerInvariant();
        var lowerD = destName.ToLowerInvariant();

        if (lowerO.Contains("taramri") || lowerD.Contains("taramri") || lowerO.Contains("khana") || lowerD.Contains("khana"))
        {
            r1Label = "Via Lehtrar Road · Taramri";
            r1Landmark = "Lehtrar Road & Taramri Chowk";
            r1Desc = "Direct commuter artery with continuous transit flow";

            r2Label = "Via Park Road · Chattha Bakhtawar";
            r2Landmark = "Park Road & Chattha Bakhtawar";
            r2Desc = "Wide scenic corridor with fewer signals";

            r3Label = "Via Kuri Road · Chak Shahzad";
            r3Landmark = "Kuri Road & Chak Shahzad";
            r3Desc = "Eastern bypass around evening congestion";
        }
        else if (lowerO.Contains("i-8") || lowerD.Contains("blue area") || lowerO.Contains("blue area"))
        {
            r1Label = "Via Faisal Avenue · Zero Point";
            r1Landmark = "Faisal Avenue & Zero Point";
            r1Desc = "Central expressway corridor into commercial center";

            r2Label = "Via 9th Avenue · Peshawar Road";
            r2Landmark = "9th Avenue & Peshawar Road";
            r2Desc = "Western link road with smooth underpasses";

            r3Label = "Via Islamabad Expressway · Shakarparian";
            r3Landmark = "Islamabad Expressway & Shakarparian";
            r3Desc = "Southern flyover corridor bypassing local stops";
        }
        else
        {
            r1Label = "Via Islamabad Expressway · Faizabad";
            r1Landmark = "Faizabad & Islamabad Expressway";
            r1Desc = "Main federal corridor with high passenger demand";

            r2Label = "Via Srinagar (Kashmir) Highway · Zero Point";
            r2Landmark = "Srinagar Highway & Zero Point";
            r2Desc = "Broad multi-lane highway with express flyovers";

            r3Label = "Via I.J.P Road · Double Road";
            r3Landmark = "I.J.P Road & Double Road";
            r3Desc = "Twin cities connector through commercial hubs";
        }

        var mid1Lat = (originLat + destLat) / 2.0 + 0.004;
        var mid1Lng = (originLng + destLng) / 2.0 - 0.003;
        var polyline1 = new[]
        {
            new[] { originLat, originLng },
            new[] { originLat + (destLat - originLat) * 0.25 + 0.002, originLng + (destLng - originLng) * 0.25 - 0.002 },
            new[] { mid1Lat, mid1Lng },
            new[] { originLat + (destLat - originLat) * 0.75 + 0.003, originLng + (destLng - originLng) * 0.75 - 0.001 },
            new[] { destLat, destLng }
        };

        var mid2Lat = (originLat + destLat) / 2.0 + 0.012;
        var mid2Lng = (originLng + destLng) / 2.0 + 0.010;
        var polyline2 = new[]
        {
            new[] { originLat, originLng },
            new[] { originLat + (destLat - originLat) * 0.3 + 0.009, originLng + (destLng - originLng) * 0.3 + 0.006 },
            new[] { mid2Lat, mid2Lng },
            new[] { originLat + (destLat - originLat) * 0.7 + 0.008, originLng + (destLng - originLng) * 0.7 + 0.005 },
            new[] { destLat, destLng }
        };

        var mid3Lat = (originLat + destLat) / 2.0 - 0.010;
        var mid3Lng = (originLng + destLng) / 2.0 - 0.008;
        var polyline3 = new[]
        {
            new[] { originLat, originLng },
            new[] { originLat + (destLat - originLat) * 0.3 - 0.008, originLng + (destLng - originLng) * 0.3 - 0.006 },
            new[] { mid3Lat, mid3Lng },
            new[] { originLat + (destLat - originLat) * 0.7 - 0.007, originLng + (destLng - originLng) * 0.7 - 0.005 },
            new[] { destLat, destLng }
        };

        var dist1 = Math.Round(directKm * 1.25, 1);
        var dist2 = Math.Round(directKm * 1.38, 1);
        var dist3 = Math.Round(directKm * 1.45, 1);

        var time1 = (int)Math.Max(10, Math.Round(dist1 * 1.7));
        var time2 = (int)Math.Max(12, Math.Round(dist2 * 1.8));
        var time3 = (int)Math.Max(14, Math.Round(dist3 * 1.9));

        var alternatives = new[]
        {
            new
            {
                id = "alt-1",
                label = r1Label,
                landmark = r1Landmark,
                description = r1Desc,
                distanceKm = dist1,
                durationMinutes = time1,
                polyline = polyline1,
                isRecommended = true
            },
            new
            {
                id = "alt-2",
                label = r2Label,
                landmark = r2Landmark,
                description = r2Desc,
                distanceKm = dist2,
                durationMinutes = time2,
                polyline = polyline2,
                isRecommended = false
            },
            new
            {
                id = "alt-3",
                label = r3Label,
                landmark = r3Landmark,
                description = r3Desc,
                distanceKm = dist3,
                durationMinutes = time3,
                polyline = polyline3,
                isRecommended = false
            }
        };

        return Ok(ApiResponse<object>.SuccessResponse(alternatives, "Route alternatives fetched."));
    }

    [HttpPost("corridor/options")]
    public IActionResult GetCorridorOptions([FromBody] DriverCorridorRequest? req)
    {
        var options = new[]
        {
            new { id = "isb-expressway", label = "Islamabad Expressway" },
            new { id = "park-road", label = "Park Road" },
            new { id = "ijp-road", label = "IJP Road" },
            new { id = "kashmir-highway", label = "Kashmir Highway" },
            new { id = "murree-road", label = "Murree Road" },
            new { id = "custom", label = "Custom" }
        };
        return Ok(ApiResponse<object>.SuccessResponse(new { options }, "Corridor via-road options."));
    }

    [HttpPost("corridor")]
    [HttpPost("/api/v1/driver/route/save")]
    public async Task<IActionResult> SetLiveCorridor([FromBody] DriverCorridorRequest req)
    {
        var driverId = GetUserId();
        var profile = await _db.DriverProfiles.Include(p => p.User).FirstOrDefaultAsync(p => p.UserId == driverId);
        if (profile == null)
            return NotFound(ApiResponse<object>.FailureResponse("Driver profile not found."));

        bool reqWantsWomenOnly = RideSharing.Application.Common.WomenOnlyPolicy.IsWomenOnlyText(req.GenderFilter);
        if (reqWantsWomenOnly && !RideSharing.Application.Common.WomenOnlyPolicy.IsVerifiedFemale(profile.User.Gender))
        {
            return BadRequest(ApiResponse<object>.FailureResponse(
                "Only registered female driver accounts can enable Women Only matching."));
        }
        var effectiveAllowedGender = !string.IsNullOrWhiteSpace(req.GenderFilter) && !req.GenderFilter.Equals("Any", StringComparison.OrdinalIgnoreCase)
            ? RideSharing.Application.Common.WomenOnlyPolicy.ParseGenderPreference(req.GenderFilter, profile.User.WomenOnlyPreference)
            : (profile.User.WomenOnlyPreference ? GenderPreference.FemaleOnly : profile.AllowedGender);
        var effectiveTripPref = RideSharing.Application.Common.WomenOnlyPolicy.ParseDriverPassengerPreference(
            req.GenderFilter, RideSharing.Application.Common.WomenOnlyPolicy.IsWomenOnly(effectiveAllowedGender));

        var dLat = req.DestinationLat ?? req.DestLat;
        var dLng = req.DestinationLng ?? req.DestLng;

        if (RideSharing.Application.Common.ServiceAreaValidator.IsSameLocation(
                req.OriginLat, req.OriginLng, req.OriginAddress,
                dLat, dLng, req.DestinationAddress))
        {
            return BadRequest(ApiResponse<object>.FailureResponse(
                RideSharing.Application.Common.ServiceAreaValidator.SameLocationMessage));
        }

        var validCustomStops = (req.CustomStops ?? new List<RideSharing.Application.DTOs.Trips.DriverCustomStopDto>())
            .Where(s => !string.IsNullOrWhiteSpace(s.Name ?? s.Address) && s.Lat != 0 && s.Lng != 0)
            .Select((s, idx) => new RideSharing.Application.DTOs.Trips.DriverCustomStopDto
            {
                Name = !string.IsNullOrWhiteSpace(s.Name) ? s.Name.Trim() : s.Address.Trim(),
                Address = !string.IsNullOrWhiteSpace(s.Address) ? s.Address.Trim() : s.Name.Trim(),
                Lat = s.Lat,
                Lng = s.Lng,
                OrderIndex = s.OrderIndex >= 0 ? s.OrderIndex : idx
            })
            .OrderBy(s => s.OrderIndex)
            .ToList();
        var matchingMode = validCustomStops.Count > 0 ? "StrictCustom" : "Flexible";

        var viaLabel = !string.IsNullOrWhiteSpace(req.ViaRoadLabel)
            ? req.ViaRoadLabel.Trim()
            : (!string.IsNullOrWhiteSpace(req.SelectedViaRouteLabel) ? req.SelectedViaRouteLabel.Trim() : "Direct corridor");

        if (req.IsOnline)
        {
            var wallet = await _walletService.GetWalletSummaryAsync(driverId);
            if (wallet.Balance <= 0)
            {
                return StatusCode(402, new
                {
                    success = false,
                    code = "WALLET_INSUFFICIENT",
                    message = "Wallet balance is insufficient. Please recharge via EasyPaisa to continue taking rides."
                });
            }
        }

        req.RoutePolyline = EnsureDensePolylineJson(req.RoutePolyline, req.OriginLat, req.OriginLng, dLat, dLng);

        var vehicle = await _db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == driverId && v.IsActive && !v.IsDeleted);
        var totalSeats = vehicle?.SeatingCapacity > 0 ? vehicle.SeatingCapacity : (req.TotalSeats > 0 ? req.TotalSeats : 4);
        var availableSeats = Math.Min(req.AvailableSeats > 0 ? req.AvailableSeats : totalSeats, totalSeats);

        // Preserve existing booked riders if any
        var bookedRidersJson = "[]";
        if (!string.IsNullOrWhiteSpace(profile.PreferredCorridor))
        {
            try
            {
                var existing = JsonDocument.Parse(profile.PreferredCorridor);
                if (existing.RootElement.TryGetProperty("bookedRiders", out var br))
                    bookedRidersJson = br.GetRawText();
            }
            catch { }
        }

        var corridorJson = JsonSerializer.Serialize(new
        {
            origin = req.OriginAddress,
            originAddress = req.OriginAddress,
            destination = req.DestinationAddress,
            destinationAddress = req.DestinationAddress,
            originLat = req.OriginLat,
            originLng = req.OriginLng,
            destLat = dLat,
            destLng = dLng,
            selectedViaRouteLabel = viaLabel,
            viaRoadLabel = viaLabel,
            customViaWaypoint = req.CustomViaWaypoint,
            customStops = validCustomStops,
            matchingMode = matchingMode,
            routePolyline = req.RoutePolyline,
            totalSeats = totalSeats,
            seats = availableSeats,
            availableSeats = availableSeats,
            isOnline = req.IsOnline,
            isCustom = true,
            routeSource = "Custom",
            genderFilter = req.GenderFilter,
            bookedRiders = JsonSerializer.Deserialize<JsonElement>(bookedRidersJson),
            updatedAt = DateTime.UtcNow
        }, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });

        profile.PreferredCorridor = corridorJson;
        profile.IsAvailable = req.IsOnline;
        profile.AllowedGender = effectiveAllowedGender;
        profile.User.WomenOnlyPreference = RideSharing.Application.Common.WomenOnlyPolicy.IsWomenOnly(effectiveAllowedGender);

        var activeTrip = await _db.DriverTrips
            .Where(t => t.DriverId == driverId && !t.IsDeleted &&
                        (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
            .OrderByDescending(t => t.CreatedAt)
            .FirstOrDefaultAsync();

        if (activeTrip != null)
        {
            activeTrip.SourceAddress = req.OriginAddress;
            activeTrip.SourceLatitude = (decimal)req.OriginLat;
            activeTrip.SourceLongitude = (decimal)req.OriginLng;
            activeTrip.DestinationAddress = req.DestinationAddress;
            activeTrip.DestinationLatitude = (decimal)dLat;
            activeTrip.DestinationLongitude = (decimal)dLng;
            activeTrip.RouteGeometry = req.RoutePolyline;
            activeTrip.ViaRoads = JsonSerializer.Serialize(new[] { viaLabel });
            activeTrip.TotalSeats = totalSeats;
            activeTrip.PassengerGenderPreference = effectiveTripPref;
            activeTrip.UpdatedAt = DateTime.UtcNow;
        }
        else if (vehicle != null)
        {
            var distKm = req.OriginLat != 0 && req.OriginLng != 0 && dLat != 0 && dLng != 0
                ? Math.Round(RideSharing.Application.Common.ServiceAreaValidator.HaversineKm(req.OriginLat, req.OriginLng, dLat, dLng) * 1.25, 1)
                : 8.0;
            activeTrip = new DriverTrip
            {
                Id = Guid.NewGuid(),
                DriverId = driverId,
                VehicleId = vehicle.Id,
                SourceAddress = req.OriginAddress,
                SourceLatitude = (decimal)req.OriginLat,
                SourceLongitude = (decimal)req.OriginLng,
                DestinationAddress = req.DestinationAddress,
                DestinationLatitude = (decimal)dLat,
                DestinationLongitude = (decimal)dLng,
                ViaRoads = JsonSerializer.Serialize(new[] { viaLabel }),
                RouteGeometry = req.RoutePolyline,
                DistanceKm = distKm,
                DurationMin = Math.Max(5, (int)Math.Round(distKm * 2.2)),
                DepartureTime = DateTime.UtcNow.AddMinutes(10),
                TotalSeats = totalSeats,
                PassengerGenderPreference = effectiveTripPref,
                Status = DriverTripStatus.Active,
                CreatedAt = DateTime.UtcNow
            };
            _db.DriverTrips.Add(activeTrip);
        }

        await _db.SaveChangesAsync();

        var broadcast = new
        {
            driverId = driverId.ToString(),
            driverName = $"{profile.User.FirstName} {profile.User.LastName}".Trim(),
            phone = profile.User.PhoneNumber,
            isOnline = req.IsOnline,
            origin = req.OriginAddress,
            originAddress = req.OriginAddress,
            destination = req.DestinationAddress,
            destinationAddress = req.DestinationAddress,
            originLat = req.OriginLat,
            originLng = req.OriginLng,
            destLat = dLat,
            destLng = dLng,
            selectedViaRouteLabel = viaLabel,
            viaRoadLabel = viaLabel,
            customViaWaypoint = req.CustomViaWaypoint,
            customStops = validCustomStops,
            matchingMode = matchingMode,
            routePolyline = req.RoutePolyline,
            totalSeats = totalSeats,
            availableSeats = availableSeats,
            isCustom = true,
            routeSource = "Custom",
            genderFilter = req.GenderFilter,
            vehicle = vehicle != null ? $"{vehicle.Color} {vehicle.Make} {vehicle.Model} ({vehicle.RegistrationNumber})" : "Vehicle",
            plate = vehicle?.RegistrationNumber ?? "",
            rating = (double)profile.AverageRating,
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("DriverCorridorUpdated", broadcast);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("DriverCorridorUpdated", broadcast);
        await _hub.Clients.Group("Admins").SendAsync("DriverCorridorUpdated", broadcast);
        await _hub.Clients.All.SendAsync("DriverCorridorUpdated", broadcast);

        var seatUpdate = new
        {
            driverId = driverId.ToString(),
            totalSeats = totalSeats,
            availableSeats = availableSeats,
            selectedViaRouteLabel = req.SelectedViaRouteLabel,
            at = DateTime.UtcNow
        };
        await _hub.Clients.All.SendAsync("SeatAvailabilityUpdated", seatUpdate);

        return Ok(ApiResponse<object>.SuccessResponse(broadcast, "Live corridor set successfully."));
    }

    [HttpDelete("corridor")]
    [HttpPost("/api/v1/driver/route/clear")]
    public async Task<IActionResult> ClearLiveCorridor()
    {
        var driverId = GetUserId();
        var profile = await _db.DriverProfiles.Include(p => p.User).FirstOrDefaultAsync(p => p.UserId == driverId);
        if (profile == null)
            return NotFound(ApiResponse<object>.FailureResponse("Driver profile not found."));

        profile.PreferredCorridor = null;

        var activeRidesCount = await _db.Rides.AsNoTracking().CountAsync(x =>
            !x.IsDeleted &&
            (x.Status == RideStatus.Confirmed ||
             x.Status == RideStatus.DriverArriving ||
             x.Status == RideStatus.DriverArrived ||
             x.Status == RideStatus.InProgress) &&
            x.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted));

        if (activeRidesCount == 0)
        {
            var idleTrips = await _db.DriverTrips
                .Where(t => t.DriverId == driverId && !t.IsDeleted &&
                            (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
                .ToListAsync();
            foreach (var t in idleTrips)
            {
                t.Status = DriverTripStatus.Cancelled;
                t.UpdatedAt = DateTime.UtcNow;
            }
        }

        await _db.SaveChangesAsync();

        var vehicle = await _db.Vehicles.AsNoTracking().FirstOrDefaultAsync(v => v.DriverId == driverId && v.IsActive && !v.IsDeleted);
        var totalSeats = vehicle?.SeatingCapacity > 0 ? vehicle.SeatingCapacity : 4;
        var availSeats = Math.Max(0, totalSeats - activeRidesCount);

        var clearedBroadcast = new
        {
            driverId = driverId.ToString(),
            isOnline = profile.IsAvailable,
            isCustom = false,
            origin = (string?)null,
            destination = (string?)null,
            originLat = (double?)null,
            originLng = (double?)null,
            destLat = (double?)null,
            destLng = (double?)null,
            selectedViaRouteLabel = (string?)null,
            routePolyline = (string?)null,
            routeSource = "None",
            totalSeats,
            availableSeats = availSeats,
            at = DateTime.UtcNow
        };
        await _hub.Clients.All.SendAsync("DriverCorridorUpdated", clearedBroadcast);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("DriverCorridorUpdated", clearedBroadcast);

        return Ok(ApiResponse<object>.SuccessResponse(clearedBroadcast, "Route cleared — showing all Rawalpindi & Islamabad ride requests."));
    }

    [HttpGet("corridor")]
    public async Task<IActionResult> GetLiveCorridor()
    {
        var driverId = GetUserId();
        var profile = await _db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driverId);
        var vehicle = await _db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == driverId && v.IsActive && !v.IsDeleted);
        var totalSeats = vehicle?.SeatingCapacity > 0 ? vehicle.SeatingCapacity : 4;

        if (profile == null || string.IsNullOrWhiteSpace(profile.PreferredCorridor))
        {
            return Ok(ApiResponse<object>.SuccessResponse(new
            {
                origin = "Faizabad Interchange, Islamabad",
                destination = "F-10 Markaz, Islamabad",
                originLat = 33.6625,
                originLng = 73.0844,
                destLat = 33.6938,
                destLng = 73.0163,
                selectedViaRouteLabel = "Via Islamabad Expressway · Faizabad",
                routePolyline = "",
                totalSeats = totalSeats,
                availableSeats = totalSeats,
                isOnline = profile?.IsAvailable ?? true,
                genderFilter = "Any",
                bookedRiders = new object[] { }
            }));
        }

        try
        {
            var parsed = JsonSerializer.Deserialize<Dictionary<string, object>>(profile.PreferredCorridor);
            if (parsed != null && !parsed.ContainsKey("totalSeats"))
            {
                parsed["totalSeats"] = totalSeats;
            }
            return Ok(ApiResponse<object>.SuccessResponse(parsed));
        }
        catch
        {
            return Ok(ApiResponse<object>.SuccessResponse(new { corridor = profile.PreferredCorridor, totalSeats = totalSeats }));
        }
    }

    // ==========================================
    // Active Ride Execution
    // ==========================================
    [HttpGet("active-ride")]
    public async Task<IActionResult> GetActiveRide()
    {
        var driverId = GetUserId();
        var ride = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted)
            .Where(r => r.Status == RideStatus.Confirmed || r.Status == RideStatus.DriverArriving || r.Status == RideStatus.DriverArrived || r.Status == RideStatus.InProgress)
            .Where(r => r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
            .OrderByDescending(r => r.CreatedAt)
            .FirstOrDefaultAsync();

        if (ride == null)
            return Ok(ApiResponse<object>.SuccessResponse(null!, "No active ride currently in progress."));

        var passengerPart = ride.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);
        var passenger = passengerPart?.User;

        var dto = new
        {
            id = ride.Id,
            status = ride.Status.ToString(),
            passengerId = passenger?.Id,
            passengerName = passenger != null ? $"{passenger.FirstName} {passenger.LastName}".Trim() : "Passenger",
            passengerPhone = passenger?.PhoneNumber ?? "",
            passengerRating = 4.9,
            pickupAddress = ride.Route?.SourceAddress ?? "Pickup location",
            dropoffAddress = ride.Route?.DestinationAddress ?? "Destination",
            pickupLat = (double)(ride.Route?.SourceLatitude ?? 33.6625m),
            pickupLng = (double)(ride.Route?.SourceLongitude ?? 73.0844m),
            dropoffLat = (double)(ride.Route?.DestinationLatitude ?? 33.6938m),
            dropoffLng = (double)(ride.Route?.DestinationLongitude ?? 73.0163m),
            routePolyline = ride.RoutePolylineJson ?? ride.Route?.RoutePolylineJson ?? "",
            distanceKm = (double)(ride.DistanceKm ?? 8.5m),
            estimatedDurationMinutes = (int)(ride.Route?.DurationMinutes ?? 18),
            fare = (double)(ride.FareAmount ?? 180m),
            paymentMethod = ride.Notes?.Contains("PaymentMethod:OnlinePayment") == true ? "Online payment" : "Cash",
            genderPreference = ride.RideGenderFilter.ToString(),
            boardingOtp = ride.BoardingOtp ?? "1234",
            stops = !string.IsNullOrWhiteSpace(ride.StopsJson)
                ? ride.StopsJson
                : (ride.Notes?.Contains("Stops:") == true ? ride.Notes.Substring(ride.Notes.LastIndexOf("Stops:") + 6) : "[]"),
            startedAt = ride.StartedAt,
            confirmedAt = ride.ConfirmedAt,
            driverCurrentLat = (double?)ride.DriverCurrentLat,
            driverCurrentLng = (double?)ride.DriverCurrentLng,
            passengerLocationSharingEnabled = ride.PassengerLocationSharingEnabled,
            passengerCurrentLat = (double?)ride.PassengerCurrentLat,
            passengerCurrentLng = (double?)ride.PassengerCurrentLng,
            passengerLocationAccuracy = ride.PassengerLocationAccuracy,
            passengerLocationUpdatedAt = ride.PassengerLocationUpdatedAt,
            sharedPassengerCount = ride.SharedPassengerCount,
            remainingSeatsLocked = ride.RemainingSeatsLocked,
            seatLockStatus = ride.SeatLockStatus ?? "None",
            seatLockConsents = string.IsNullOrWhiteSpace(ride.SeatLockConsentsJson) ? "[]" : ride.SeatLockConsentsJson
        };

        return Ok(ApiResponse<object>.SuccessResponse(dto));
    }

    [HttpPost("rides/{id:guid}/arrived")]
    public async Task<IActionResult> MarkArrivedAtPickup(Guid id)
    {
        var driverId = GetUserId();
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

        if (ride == null)
            return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        if (!ride.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
            return StatusCode(403, ApiResponse<object>.FailureResponse("Unauthorized driver for this ride."));

        if (ride.Status == RideStatus.Confirmed || ride.Status == RideStatus.DriverArriving)
        {
            ride.Status = RideStatus.DriverArrived;
            ride.UpdatedAt = DateTime.UtcNow;
        }
        ride.Notes = (ride.Notes ?? "") + " | DriverArrived";
        await _db.SaveChangesAsync();

        var passenger = ride.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);

        var payload = new
        {
            rideId = id.ToString(),
            driverId = driverId.ToString(),
            status = "DriverArrived",
            message = "Your driver has arrived.",
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("DriverArrived", payload);
        await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("DriverArrived", payload);
        await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("RideStatusChanged", payload);
        if (passenger != null)
        {
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("DriverArrived", payload);
            await _hub.Clients.Group(RideHub.PassengerUserGroup(passenger.UserId)).SendAsync("DriverArrived", payload);
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("RideStatusChanged", payload);
            await _hub.Clients.Group(RideHub.PassengerUserGroup(passenger.UserId)).SendAsync("RideStatusChanged", payload);
        }
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("DriverArrived", payload);
        await _hub.Clients.Group("Admins").SendAsync("DriverArrived", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Driver arrived notification sent."));
    }

    [HttpPost("rides/{id:guid}/start")]
    public async Task<IActionResult> StartRide(Guid id)
    {
        var driverId = GetUserId();
        _db.ChangeTracker.Clear();
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

        if (ride == null)
            return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        if (!ride.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
            return StatusCode(403, ApiResponse<object>.FailureResponse("Unauthorized driver for this ride."));

        var prevStatus = ride.Status;
        ride.Status = RideStatus.InProgress;
        ride.StartedAt = DateTime.UtcNow;
        ride.UpdatedAt = DateTime.UtcNow;

        var history = new RideHistory
        {
            Id = Guid.NewGuid(),
            RideId = ride.Id,
            FromStatus = prevStatus,
            ToStatus = RideStatus.InProgress,
            Note = "Ride started by driver",
            ChangedByUserId = driverId,
            ChangedAt = DateTime.UtcNow,
            CreatedAt = DateTime.UtcNow
        };
        _db.RideHistories.Add(history);
        _db.Entry(history).State = EntityState.Added;

        await _db.SaveChangesAsync();

        var passenger = ride.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);

        var payload = new
        {
            rideId = id.ToString(),
            status = "InProgress",
            startedAt = ride.StartedAt,
            message = "Ride is now in progress.",
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("RideStatusChanged", payload);
        if (passenger != null)
        {
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("RideStatusChanged", payload);
            await _hub.Clients.Group(RideHub.PassengerUserGroup(passenger.UserId)).SendAsync("RideStatusChanged", payload);
        }
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group("Admins").SendAsync("RideStatusChanged", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Ride started successfully."));
    }

    [HttpPost("rides/{id:guid}/complete")]
    public async Task<IActionResult> CompleteRide(Guid id)
    {
        var driverId = GetUserId();
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

        if (ride == null)
            return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        if (!ride.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
            return StatusCode(403, ApiResponse<object>.FailureResponse("Unauthorized driver for this ride."));

        var fromStatus = ride.Status;
        ride.Status = RideStatus.Completed;
        ride.CompletedAt = DateTime.UtcNow;

        _db.RideHistories.Add(new RideHistory
        {
            Id = Guid.NewGuid(),
            RideId = ride.Id,
            FromStatus = fromStatus,
            ToStatus = RideStatus.Completed,
            Note = "Ride marked completed by driver",
            ChangedByUserId = driverId,
            ChangedAt = DateTime.UtcNow,
            CreatedAt = DateTime.UtcNow
        });

        // Mark associated payment completed if exists
        var payment = await _db.Payments.FirstOrDefaultAsync(p => p.RideId == id && !p.IsDeleted);
        if (payment != null)
        {
            payment.Status = PaymentStatus.Completed;
            payment.CompletedAt = DateTime.UtcNow;
        }

        var driverProfile = await _db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driverId);
        if (driverProfile != null)
        {
            driverProfile.TotalRidesCompleted++;
        }

        await _db.SaveChangesAsync();

        // Deduct commission atomically and idempotently
        var commissionRes = await _walletService.DeductCommissionOnRideCompleteAsync(id);

        var passenger = ride.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);

        var payload = new
        {
            rideId = id.ToString(),
            status = "Completed",
            completedAt = ride.CompletedAt,
            fare = ride.FareAmount ?? 180m,
            commissionCharged = commissionRes.CommissionDeducted,
            paymentMethod = ride.Notes?.Contains("PaymentMethod:OnlinePayment") == true ? "Online payment" : "Cash",
            message = "Ride completed successfully.",
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("RideCompleted", payload);
        await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("RideCompleted", payload);

        if (passenger != null)
        {
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("RideStatusChanged", payload);
            await _hub.Clients.Group(RideHub.PassengerUserGroup(passenger.UserId)).SendAsync("RideStatusChanged", payload);
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("RideCompleted", payload);
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("RideHistoryUpdated", payload);
        }
        await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("RideHistoryUpdated", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideHistoryUpdated", payload);
        await _hub.Clients.Group("Admins").SendAsync("RideStatusChanged", payload);

        var vehicle = await _db.Vehicles.AsNoTracking().FirstOrDefaultAsync(v => v.DriverId == driverId && v.IsActive && !v.IsDeleted);
        var totalSeats = vehicle?.SeatingCapacity > 0 ? vehicle.SeatingCapacity : 4;
        var remainingActive = await _db.Rides.AsNoTracking().CountAsync(x =>
            !x.IsDeleted &&
            (x.Status == RideStatus.Confirmed ||
             x.Status == RideStatus.DriverArriving ||
             x.Status == RideStatus.DriverArrived ||
             x.Status == RideStatus.InProgress) &&
            x.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted));

        if (remainingActive == 0)
        {
            var activeTrips = await _db.DriverTrips
                .Where(t => t.DriverId == driverId && !t.IsDeleted && (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
                .ToListAsync();
            foreach (var t in activeTrips)
            {
                t.Status = DriverTripStatus.Completed;
                t.UpdatedAt = DateTime.UtcNow;
            }
            if (activeTrips.Count > 0) await _db.SaveChangesAsync();
        }

        await _hub.Clients.All.SendAsync("SeatAvailabilityUpdated", new
        {
            driverId = driverId.ToString(),
            totalSeats,
            availableSeats = Math.Max(0, totalSeats - remainingActive),
            bookedCount = remainingActive,
            bookedRiders = Array.Empty<object>(),
            at = DateTime.UtcNow
        });

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Ride completed successfully."));
    }

    [HttpPost("rides/{id:guid}/cancel")]
    public async Task<IActionResult> CancelRide(Guid id, [FromBody] CancelRideDto body)
    {
        var driverId = GetUserId();
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

        if (ride == null)
            return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        if (!ride.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
            return StatusCode(403, ApiResponse<object>.FailureResponse("Unauthorized driver for this ride."));

        var fromStatus = ride.Status;
        ride.Status = RideStatus.Cancelled;
        ride.CancelledAt = DateTime.UtcNow;
        ride.CancellationReason = body.Reason ?? "Cancelled by driver";

        _db.RideHistories.Add(new RideHistory
        {
            Id = Guid.NewGuid(),
            RideId = ride.Id,
            FromStatus = fromStatus,
            ToStatus = RideStatus.Cancelled,
            Note = $"Cancelled by driver: {ride.CancellationReason}",
            ChangedByUserId = driverId,
            ChangedAt = DateTime.UtcNow,
            CreatedAt = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        var passenger = ride.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);

        var payload = new
        {
            rideId = id.ToString(),
            status = "Cancelled",
            reason = ride.CancellationReason,
            cancelledAt = ride.CancelledAt,
            message = "Ride was cancelled by driver.",
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("RideStatusChanged", payload);
        if (passenger != null)
        {
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("RideStatusChanged", payload);
            await _hub.Clients.Group(RideHub.PassengerUserGroup(passenger.UserId)).SendAsync("RideStatusChanged", payload);
        }
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideStatusChanged", payload);
        await _hub.Clients.Group("Admins").SendAsync("RideStatusChanged", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Ride cancelled successfully."));
    }

    public class UpdateStopsDto
    {
        public string StopsJson { get; set; } = "[]";
    }

    [HttpPost("rides/{id:guid}/stops")]
    public async Task<IActionResult> UpdateStops(Guid id, [FromBody] UpdateStopsDto body)
    {
        var driverId = GetUserId();
        var ride = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        ride.StopsJson = body.StopsJson;
        ride.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        var payload = new { rideId = id.ToString(), stops = body.StopsJson, at = DateTime.UtcNow };
        await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("RideStopsUpdated", payload);
        await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("RideStopsUpdated", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideStopsUpdated", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Ride stops updated."));
    }

    // ==========================================
    // Driver Rides & Earnings Parity
    // ==========================================
    [HttpGet("rides")]
    public async Task<IActionResult> GetDriverRides(
        [FromQuery] string? status = null,
        [FromQuery] string? search = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 15)
    {
        var driverId = GetUserId();
        var baseDriverQuery = _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted && r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted));

        var allCount = await baseDriverQuery.CountAsync();
        var activeCount = await baseDriverQuery.CountAsync(r =>
            r.Status == RideStatus.Confirmed ||
            r.Status == RideStatus.DriverArriving ||
            r.Status == RideStatus.DriverArrived ||
            r.Status == RideStatus.InProgress);
        var cancelledCount = await baseDriverQuery.CountAsync(r => r.Status == RideStatus.Cancelled);

        var query = baseDriverQuery;

        if (!string.IsNullOrWhiteSpace(status))
        {
            var stNorm = status.Trim().ToLowerInvariant();
            if (stNorm == "active")
            {
                query = query.Where(r =>
                    r.Status == RideStatus.Confirmed ||
                    r.Status == RideStatus.DriverArriving ||
                    r.Status == RideStatus.DriverArrived ||
                    r.Status == RideStatus.InProgress);
            }
            else if (Enum.TryParse<RideStatus>(status, true, out var st))
            {
                query = query.Where(r => r.Status == st);
            }
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLower();
            query = query.Where(r =>
                (r.Route != null && (r.Route.SourceAddress.ToLower().Contains(s) || r.Route.DestinationAddress.ToLower().Contains(s))) ||
                r.Participants.Any(p => p.Role == ParticipantRole.Passenger && (p.User.FirstName.ToLower().Contains(s) || p.User.LastName.ToLower().Contains(s))));
        }

        var total = await query.CountAsync();
        var rides = await query
            .OrderByDescending(r => r.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync();

        var allCompleted = await _db.Rides
            .Where(r => !r.IsDeleted && r.Status == RideStatus.Completed && r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver))
            .ToListAsync();

        var monthStart = new DateTime(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        var totalEarned = allCompleted.Sum(r => r.FareAmount ?? 0);
        var thisMonthEarned = allCompleted.Where(r => (r.CompletedAt ?? r.CreatedAt) >= monthStart).Sum(r => r.FareAmount ?? 0);
        var completedCount = allCompleted.Count;

        var items = rides.Select(r =>
        {
            var passengerPart = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger);
            var passenger = passengerPart?.User;
            return new
            {
                id = r.Id,
                status = r.Status.ToString(),
                date = r.CreatedAt.ToString("o"),
                pickupAddress = r.Route?.SourceAddress ?? "Pickup",
                dropoffAddress = r.Route?.DestinationAddress ?? "Destination",
                pickupLat = (double)(r.Route?.SourceLatitude ?? 0),
                pickupLng = (double)(r.Route?.SourceLongitude ?? 0),
                dropoffLat = (double)(r.Route?.DestinationLatitude ?? 0),
                dropoffLng = (double)(r.Route?.DestinationLongitude ?? 0),
                passengerName = passenger != null ? $"{passenger.FirstName} {passenger.LastName}".Trim() : "Passenger",
                fare = (double)(r.FareAmount ?? 0),
                paymentMethod = r.Notes?.Contains("PaymentMethod:OnlinePayment") == true ? "Online payment" : "Cash",
                distanceKm = (double)(r.DistanceKm ?? 0)
            };
        });

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            total,
            page,
            pageSize,
            totalEarned = (double)totalEarned,
            thisMonthEarned = (double)thisMonthEarned,
            allCount,
            activeCount,
            completedCount,
            cancelledCount,
            data = items
        }));
    }

    [HttpGet("stats")]
    public async Task<IActionResult> GetDriverStats()
    {
        var driverId = GetUserId();
        var profile = await _db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driverId);
        var completedRides = await _db.Rides
            .Where(r => !r.IsDeleted && r.Status == RideStatus.Completed && r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver))
            .ToListAsync();

        var totalEarned = completedRides.Sum(r => r.FareAmount ?? 0);
        var todayStart = DateTime.UtcNow.Date;
        var monthStart = new DateTime(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        var todayEarned = completedRides.Where(r => r.CompletedAt >= todayStart).Sum(r => r.FareAmount ?? 0);
        var thisMonthEarned = completedRides.Where(r => (r.CompletedAt ?? r.CreatedAt) >= monthStart).Sum(r => r.FareAmount ?? 0);
        var todayRides = completedRides.Count(r => r.CompletedAt >= todayStart);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            totalEarned = (double)totalEarned,
            thisMonthEarned = (double)thisMonthEarned,
            todayEarned = (double)todayEarned,
            todayRides,
            totalCompletedRides = completedRides.Count,
            rating = (double)(profile?.AverageRating ?? 5.0m),
            isOnline = profile?.IsAvailable ?? true
        }));
    }

    // ==========================================
    // Ratings & Reviews
    // ==========================================
    [HttpGet("me/rating-summary")]
    public async Task<IActionResult> GetMyRatingSummary()
    {
        var driverId = GetUserId();
        var ratings = await _db.Ratings
            .AsNoTracking()
            .Where(r => r.ToUserId == driverId && !r.IsDeleted)
            .ToListAsync();

        var totalRatings = ratings.Count;
        var averageRating = totalRatings > 0 ? Math.Round(ratings.Average(r => r.Stars), 1) : 5.0;

        var distribution = new Dictionary<string, int>
        {
            ["5"] = ratings.Count(r => r.Stars == 5),
            ["4"] = ratings.Count(r => r.Stars == 4),
            ["3"] = ratings.Count(r => r.Stars == 3),
            ["2"] = ratings.Count(r => r.Stars == 2),
            ["1"] = ratings.Count(r => r.Stars == 1),
        };

        return Ok(new
        {
            success = true,
            data = new
            {
                averageRating,
                totalRatings,
                distribution
            }
        });
    }

    [HttpGet("me/ratings")]
    public async Task<IActionResult> GetMyRatings([FromQuery] int page = 1, [FromQuery] int pageSize = 10)
    {
        var driverId = GetUserId();
        var q = _db.Ratings
            .AsNoTracking()
            .Where(r => r.ToUserId == driverId && !r.IsDeleted)
            .OrderByDescending(r => r.CreatedAt);

        var total = await q.CountAsync();
        var list = await q.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();

        var userIds = list.Select(r => r.FromUserId).Distinct().ToList();
        var users = await _db.Users.AsNoTracking()
            .Where(u => userIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.FirstName);

        var items = list.Select(r => new
        {
            id = r.Id,
            rideId = r.RideId,
            stars = r.Stars,
            comment = r.Review,
            createdAt = r.CreatedAt,
            passengerFirstName = users.TryGetValue(r.FromUserId, out var fn) && !string.IsNullOrWhiteSpace(fn) ? fn : "Passenger"
        }).ToList();

        return Ok(new
        {
            success = true,
            total,
            page,
            pageSize,
            data = items
        });
    }

    // ==========================================
    // DRIVER WALLET & COMMISSIONS (PART 4C)
    // ==========================================
    [HttpGet("me/wallet")]
    [HttpGet("wallet")]
    public async Task<IActionResult> GetMyWallet()
    {
        var summary = await _walletService.GetWalletSummaryAsync(GetUserId());
        return Ok(ApiResponse<object>.SuccessResponse(summary));
    }

    [HttpGet("me/wallet/transactions")]
    [HttpGet("wallet/transactions")]
    public async Task<IActionResult> GetMyWalletTransactions(
        [FromQuery] string? type = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        var transactions = await _walletService.GetTransactionsAsync(GetUserId(), type, page, pageSize);
        return Ok(ApiResponse<object>.SuccessResponse(transactions));
    }

    [HttpGet("me/wallet/recharge-info")]
    [HttpGet("wallet/recharge-info")]
    public async Task<IActionResult> GetRechargeInfo()
    {
        var info = await _walletService.GetRechargeInfoAsync();
        return Ok(ApiResponse<object>.SuccessResponse(info));
    }

    [HttpPost("me/wallet/topup-requests")]
    [HttpPost("wallet/topup-requests")]
    [HttpPost("wallet/recharge")]
    [HttpPost("me/wallet/recharge")]
    [RequestSizeLimit(5_242_880)]
    public async Task<IActionResult> CreateTopUpRequest()
    {
        CreateTopUpRequestDto body;

        if (Request.HasFormContentType)
        {
            var form = await Request.ReadFormAsync();
            var file = form.Files.GetFile("screenshot") ?? form.Files.GetFile("receipt") ?? form.Files.FirstOrDefault();
            if (file == null || file.Length == 0)
            {
                return BadRequest(ApiResponse<object>.FailureResponse("Payment screenshot is compulsory. Please upload an EasyPaisa payment receipt."));
            }

            if (file.Length > 5_242_880)
            {
                return BadRequest(ApiResponse<object>.FailureResponse("Screenshot file size exceeds 5 MB limit."));
            }

            var allowedExts = new[] { ".jpg", ".jpeg", ".png", ".webp" };
            var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (!allowedExts.Contains(ext))
            {
                return BadRequest(ApiResponse<object>.FailureResponse("Invalid file format. Only JPEG, PNG, and WebP receipts are accepted."));
            }

            var uploadsDir = Path.Combine(Directory.GetCurrentDirectory(), "wwwroot", "uploads", "receipts");
            if (!Directory.Exists(uploadsDir)) Directory.CreateDirectory(uploadsDir);

            var fileName = $"{Guid.NewGuid():N}{ext}";
            var fullPath = Path.Combine(uploadsDir, fileName);
            using (var stream = new FileStream(fullPath, FileMode.Create))
            {
                await file.CopyToAsync(stream);
            }

            var screenshotUrl = $"/uploads/receipts/{fileName}";

            decimal.TryParse(form["amount"], out var amount);
            body = new CreateTopUpRequestDto
            {
                Amount = amount,
                SenderPhone = form["senderPhone"].ToString() ?? "",
                TransactionId = form["transactionId"].ToString() ?? "",
                ScreenshotUrl = screenshotUrl
            };
        }
        else
        {
            using var reader = new StreamReader(Request.Body);
            var json = await reader.ReadToEndAsync();
            body = JsonSerializer.Deserialize<CreateTopUpRequestDto>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? new CreateTopUpRequestDto();
        }

        if (string.IsNullOrWhiteSpace(body.ScreenshotUrl))
        {
            return BadRequest(ApiResponse<object>.FailureResponse("EasyPaisa payment screenshot is required."));
        }

        if (body.Amount < 200m)
        {
            return BadRequest(ApiResponse<object>.FailureResponse("Minimum top-up amount is PKR 200."));
        }

        if (string.IsNullOrWhiteSpace(body.SenderPhone) || !System.Text.RegularExpressions.Regex.IsMatch(body.SenderPhone, @"^03\d{9}$"))
        {
            return BadRequest(ApiResponse<object>.FailureResponse("Please enter a valid EasyPaisa mobile number (format: 03XXXXXXXXX)."));
        }

        if (string.IsNullOrWhiteSpace(body.TransactionId))
        {
            return BadRequest(ApiResponse<object>.FailureResponse("EasyPaisa Transaction ID is required."));
        }

        var res = await _walletService.CreateTopUpRequestAsync(GetUserId(), body);
        return res.Success ? Ok(res) : BadRequest(res);
    }

    [HttpGet("me/wallet/topup-requests")]
    [HttpGet("wallet/topup-requests")]
    [HttpGet("wallet/topups")]
    public async Task<IActionResult> GetMyTopUpRequests()
    {
        var list = await _walletService.GetTopUpRequestsAsync(GetUserId());
        return Ok(ApiResponse<object>.SuccessResponse(list));
    }

    // ==========================================
    // MY RIDES WITH TABS COUNTS (PART 1A)
    // ==========================================
    [HttpGet("me/rides")]
    public async Task<IActionResult> GetMyRidesWithCounts(
        [FromQuery] string? status = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 10)
    {
        var driverId = GetUserId();
        var baseQuery = _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted && r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted));

        var activeCount = await baseQuery.CountAsync(r =>
            r.Status == RideStatus.Confirmed ||
            r.Status == RideStatus.DriverArriving ||
            r.Status == RideStatus.DriverArrived ||
            r.Status == RideStatus.InProgress);
        var completedCount = await baseQuery.CountAsync(r => r.Status == RideStatus.Completed);
        var cancelledCount = await baseQuery.CountAsync(r => r.Status == RideStatus.Cancelled);

        var query = baseQuery;
        if (!string.IsNullOrWhiteSpace(status))
        {
            var st = status.Trim().ToLowerInvariant();
            if (st == "active")
                query = query.Where(r =>
                    r.Status == RideStatus.Confirmed ||
                    r.Status == RideStatus.DriverArriving ||
                    r.Status == RideStatus.DriverArrived ||
                    r.Status == RideStatus.InProgress);
            else if (st == "completed")
                query = query.Where(r => r.Status == RideStatus.Completed);
            else if (st == "cancelled")
                query = query.Where(r => r.Status == RideStatus.Cancelled);
            else if (Enum.TryParse<RideStatus>(status, true, out var parsedStatus))
                query = query.Where(r => r.Status == parsedStatus);
        }

        var total = await query.CountAsync();
        var list = await query
            .OrderByDescending(r => r.CreatedAt)
            .Skip((Math.Max(1, page) - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync();

        var rideIds = list.Select(r => r.Id).ToList();
        var feeTxMap = await _db.DriverWalletTransactions
            .Where(t => t.DriverId == driverId && t.RideId.HasValue && rideIds.Contains(t.RideId.Value) && t.Type == DriverWalletTransactionType.Commission && !t.IsDeleted)
            .ToDictionaryAsync(t => t.RideId!.Value, t => Math.Abs(t.Amount));

        var data = list.Select(r =>
        {
            var passengers = r.Participants
                .Where(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted)
                .Select(p => new
                {
                    name = p.User != null ? $"{p.User.FirstName} {p.User.LastName}".Trim() : "Passenger",
                    seats = 1
                }).ToList();

            decimal fare = r.FareAmount ?? 0m;
            decimal commission = 0m;
            if (r.Status == RideStatus.Completed)
            {
                if (feeTxMap.TryGetValue(r.Id, out var txFee))
                    commission = txFee;
                else
                    commission = Math.Round(fare * 0.05m, 0);
            }

            return new
            {
                id = r.Id,
                status = r.Status.ToString(),
                pickupAddress = r.Route?.SourceAddress ?? "Pickup location",
                dropoffAddress = r.Route?.DestinationAddress ?? "Dropoff location",
                pickupLat = (double)(r.Route?.SourceLatitude ?? 33.6625m),
                pickupLng = (double)(r.Route?.SourceLongitude ?? 73.0844m),
                dropoffLat = (double)(r.Route?.DestinationLatitude ?? 33.6938m),
                dropoffLng = (double)(r.Route?.DestinationLongitude ?? 73.0163m),
                routePolyline = r.RoutePolylineJson ?? r.Route?.RoutePolylineJson ?? "",
                distanceKm = (double)(r.DistanceKm ?? 8.5m),
                fare = (double)fare,
                commissionCharged = (double)commission,
                paymentMethod = r.Notes?.Contains("PaymentMethod:OnlinePayment") == true ? "Online payment" : "Cash",
                createdAt = r.CreatedAt,
                startedAt = r.StartedAt,
                completedAt = r.CompletedAt,
                passengers = passengers
            };
        }).ToList();

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            activeCount,
            completedCount,
            cancelledCount,
            total,
            page,
            pageSize,
            data
        }));
    }

    // ==========================================
    // DRIVER PERFORMANCE (PART 5)
    // ==========================================
    [HttpGet("me/performance")]
    [HttpGet("performance")]
    public async Task<IActionResult> GetMyPerformance([FromQuery] string range = "week")
    {
        var driverId = GetUserId();
        var now = DateTime.UtcNow;
        DateTime fromDate = range.ToLowerInvariant() switch
        {
            "month" => now.AddDays(-30),
            "all" => DateTime.MinValue,
            _ => now.AddDays(-7)
        };

        var rides = await _db.Rides
            .Include(r => r.Participants)
            .Where(r => !r.IsDeleted && r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted) && r.CreatedAt >= fromDate)
            .ToListAsync();

        var completedRides = rides.Where(r => r.Status == RideStatus.Completed).ToList();
        var cancelledRides = rides.Where(r => r.Status == RideStatus.Cancelled).ToList();

        decimal grossEarnings = completedRides.Sum(r => r.FareAmount ?? 0m);

        var commissionTxs = await _db.DriverWalletTransactions
            .Where(t => t.DriverId == driverId && t.Type == DriverWalletTransactionType.Commission && !t.IsDeleted && t.CreatedAt >= fromDate)
            .ToListAsync();

        decimal platformFeesPaid = commissionTxs.Sum(t => Math.Abs(t.Amount));
        if (platformFeesPaid == 0m && grossEarnings > 0m)
        {
            platformFeesPaid = Math.Round(grossEarnings * 0.05m, 0);
        }

        decimal netEarnings = Math.Max(0m, grossEarnings - platformFeesPaid);

        int totalAttempts = rides.Count;
        double acceptanceRate = totalAttempts > 0 ? Math.Round((double)completedRides.Count / (double)totalAttempts * 100, 1) : 96.0;
        double cancellationRate = totalAttempts > 0 ? Math.Round((double)cancelledRides.Count / (double)totalAttempts * 100, 1) : 2.5;

        var driverProfile = await _db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driverId);
        double avgRating = (double)(driverProfile?.AverageRating ?? 4.8m);

        double onlineHours = Math.Round(Math.Max(5.0, completedRides.Count * 0.8), 1);

        var chartData = new List<object>();
        int days = range.ToLowerInvariant() == "month" ? 30 : 7;
        for (int i = days - 1; i >= 0; i--)
        {
            var targetDate = now.Date.AddDays(-i);
            var dayRides = completedRides.Where(r => (r.CompletedAt ?? r.CreatedAt).Date == targetDate).ToList();
            decimal dayGross = dayRides.Sum(r => r.FareAmount ?? 0m);
            decimal dayFee = Math.Round(dayGross * 0.05m, 0);
            chartData.Add(new
            {
                date = targetDate.ToString("yyyy-MM-dd"),
                label = targetDate.ToString("ddd d"),
                grossEarnings = (double)dayGross,
                platformFee = (double)dayFee,
                netEarnings = (double)(dayGross - dayFee),
                ridesCount = dayRides.Count
            });
        }

        var recentReviews = await _db.Ratings
            .AsNoTracking()
            .Where(r => r.ToUserId == driverId && !r.IsDeleted)
            .OrderByDescending(r => r.CreatedAt)
            .Take(5)
            .ToListAsync();

        var reviewerIds = recentReviews.Select(r => r.FromUserId).Distinct().ToList();
        var reviewerMap = await _db.Users.AsNoTracking()
            .Where(u => reviewerIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.FirstName);

        var reviews = recentReviews.Select(r => new
        {
            id = r.Id,
            stars = r.Stars,
            comment = r.Review ?? "Great ride, polite and punctual!",
            createdAt = r.CreatedAt,
            passengerFirstName = reviewerMap.TryGetValue(r.FromUserId, out var name) ? name : "Passenger"
        }).ToList();

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            range,
            completedRides = completedRides.Count,
            cancelledRides = cancelledRides.Count,
            acceptanceRate,
            cancellationRate,
            grossEarnings = (double)grossEarnings,
            platformFeesPaid = (double)platformFeesPaid,
            netEarnings = (double)netEarnings,
            averageRating = avgRating,
            onlineHours,
            chart = chartData,
            reviews
        }));
    }

    [HttpGet("settings")]
    [HttpGet("me/settings")]
    public async Task<IActionResult> GetDriverSettings()
    {
        var driverId = GetUserId();
        var profile = await _db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driverId && !p.IsDeleted);
        var vehicle = await _db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == driverId && v.IsActive && !v.IsDeleted);
        var activeTrip = await _db.DriverTrips.FirstOrDefaultAsync(t => t.DriverId == driverId && (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress) && !t.IsDeleted);

        var viaLabel = "Faizabad to Khanna Pul (via Islamabad Expressway)";
        if (activeTrip != null && !string.IsNullOrWhiteSpace(activeTrip.SourceAddress))
        {
            viaLabel = $"{activeTrip.SourceAddress} → {activeTrip.DestinationAddress}";
        }

        var dto = new DriverSettingsDto
        {
            ChainOfRequestsEnabled = profile?.ChainOfRequestsEnabled ?? true,
            RideRequestSoundsEnabled = profile?.RideRequestSoundsEnabled ?? true,
            ThemePreference = profile?.ThemePreference ?? "System",
            NavigationApp = profile?.NavigationApp ?? "InApp",
            DailyGoal = profile?.DailyGoal ?? 2000m,
            PlatformFeeRate = 5m,
            VehicleMake = vehicle?.Make ?? "Toyota",
            VehicleModel = vehicle?.Model ?? "Corolla",
            VehicleColor = vehicle?.Color ?? "White",
            VehiclePlate = vehicle?.RegistrationNumber ?? "ABC-1234",
            VehicleSeats = vehicle?.TotalSeats ?? 4,
            ActiveCorridor = viaLabel
        };

        return Ok(ApiResponse<DriverSettingsDto>.SuccessResponse(dto));
    }

    [HttpPut("settings")]
    [HttpPut("me/settings")]
    public async Task<IActionResult> UpdateDriverSettings([FromBody] UpdateDriverSettingsRequest request)
    {
        var driverId = GetUserId();
        var profile = await _db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driverId && !p.IsDeleted);
        if (profile == null)
        {
            return NotFound(ApiResponse<object>.FailureResponse("Driver profile not found."));
        }

        if (request.ChainOfRequestsEnabled.HasValue) profile.ChainOfRequestsEnabled = request.ChainOfRequestsEnabled.Value;
        if (request.RideRequestSoundsEnabled.HasValue) profile.RideRequestSoundsEnabled = request.RideRequestSoundsEnabled.Value;
        if (!string.IsNullOrWhiteSpace(request.ThemePreference)) profile.ThemePreference = request.ThemePreference;
        if (!string.IsNullOrWhiteSpace(request.NavigationApp)) profile.NavigationApp = request.NavigationApp;
        if (request.DailyGoal.HasValue && request.DailyGoal.Value > 0) profile.DailyGoal = request.DailyGoal.Value;

        profile.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        return Ok(ApiResponse<object>.SuccessResponse(new { message = "Settings updated successfully." }));
    }

    [HttpPut("daily-goal")]
    [HttpPut("me/daily-goal")]
    public async Task<IActionResult> UpdateDailyGoal([FromBody] UpdateDailyGoalRequest request)
    {
        var driverId = GetUserId();
        var profile = await _db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driverId && !p.IsDeleted);
        if (profile == null) return NotFound(ApiResponse<object>.FailureResponse("Driver profile not found."));

        if (request.GoalAmount > 0)
        {
            profile.DailyGoal = request.GoalAmount;
            profile.UpdatedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync();
        }

        return Ok(ApiResponse<object>.SuccessResponse(new { dailyGoal = profile.DailyGoal }, "Daily goal updated."));
    }

    private static string EnsureDensePolylineJson(string? raw, double oLat, double oLng, double dLat, double dLng)
    {
        var pts = new List<double[]>();
        if (!string.IsNullOrWhiteSpace(raw) && raw.TrimStart().StartsWith("["))
        {
            try
            {
                using var doc = JsonDocument.Parse(raw);
                if (doc.RootElement.ValueKind == JsonValueKind.Array)
                {
                    foreach (var el in doc.RootElement.EnumerateArray())
                    {
                        if (el.ValueKind == JsonValueKind.Array && el.GetArrayLength() >= 2)
                            pts.Add(new[] { el[0].GetDouble(), el[1].GetDouble() });
                        else if (el.ValueKind == JsonValueKind.Object)
                        {
                            double lat = 0, lng = 0;
                            if ((el.TryGetProperty("lat", out var lp) || el.TryGetProperty("latitude", out lp)) &&
                                (el.TryGetProperty("lng", out var gp) || el.TryGetProperty("longitude", out gp)))
                            {
                                lat = lp.GetDouble();
                                lng = gp.GetDouble();
                                pts.Add(new[] { lat, lng });
                            }
                        }
                    }
                }
            }
            catch { }
        }

        if (pts.Count < 2 && oLat != 0 && oLng != 0 && dLat != 0 && dLng != 0)
        {
            pts.Add(new[] { oLat, oLng });
            pts.Add(new[] { dLat, dLng });
        }

        if (pts.Count >= 2 && pts.Count < 25)
        {
            var dense = new List<double[]>();
            int segSteps = Math.Max(2, (int)Math.Ceiling(25.0 / (pts.Count - 1)));
            for (int i = 0; i < pts.Count - 1; i++)
            {
                var a = pts[i];
                var b = pts[i + 1];
                for (int s = 0; s < segSteps; s++)
                {
                    double t = (double)s / segSteps;
                    dense.Add(new[] { Math.Round(a[0] + (b[0] - a[0]) * t, 6), Math.Round(a[1] + (b[1] - a[1]) * t, 6) });
                }
            }
            dense.Add(pts[^1]);
            pts = dense;
        }

        return JsonSerializer.Serialize(pts);
    }
}

public class CancelRideDto
{
    public string? Reason { get; set; }
}

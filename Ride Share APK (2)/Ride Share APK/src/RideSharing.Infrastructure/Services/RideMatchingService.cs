using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using RideSharing.Application.DTOs.Geo;
using RideSharing.Application.DTOs.Rides;
using RideSharing.Application.Interfaces;
using RideSharing.Application.Options;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.Geo;
using RideSharing.Infrastructure.Matching;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class RideMatchingService : IRideMatchingService
{
    public const double MatchCorridorMeters = 400.0;
    public const double MinRideMeters = 500.0;
    public const double TimeToleranceMinutes = 15.0;
    public const double AverageCitySpeedMetersPerMinute = 500.0; // ~30 km/h
    public const double MinOverlapPercentage = 85.0;

    private readonly RideSharingDbContext? _db;
    private readonly IRoutingService? _routing;
    private readonly MatchingOptions? _opt;
    private readonly ILogger<RideMatchingService>? _log;

    public RideMatchingService(
        RideSharingDbContext? db = null,
        IRoutingService? routing = null,
        IOptions<MatchingOptions>? opt = null,
        ILogger<RideMatchingService>? log = null)
    {
        _db = db;
        _routing = routing;
        _opt = opt?.Value;
        _log = log;
    }

    /// <summary>
    /// Evaluates all 8 server-enforced rules for a candidate request against a driver trip.
    /// </summary>
    public RideMatchResult EvaluateMatch(
        DriverTrip trip,
        RideRequest request,
        int availableSeats = -1,
        double? driverCurrentChainageMeters = null)
    {
        if (trip == null) throw new ArgumentNullException(nameof(trip));
        if (request == null) throw new ArgumentNullException(nameof(request));

        var points = ParsePolyline(trip);
        if (points.Count < 2)
        {
            points = new List<GeoPoint>
            {
                new((double)trip.SourceLatitude, (double)trip.SourceLongitude),
                new((double)trip.DestinationLatitude, (double)trip.DestinationLongitude)
            };
        }

        var cumulativeMeters = ComputeCumulativeDistances(points);
        var totalLengthMeters = cumulativeMeters[^1];

        // Passenger pickup and dropoff coordinates
        var pickupLat = (double)(request.Route?.SourceLatitude ?? 0);
        var pickupLng = (double)(request.Route?.SourceLongitude ?? 0);
        var dropoffLat = (double)(request.Route?.DestinationLatitude ?? 0);
        var dropoffLng = (double)(request.Route?.DestinationLongitude ?? 0);

        var pickupPt = new GeoPoint(pickupLat, pickupLng);
        var dropoffPt = new GeoPoint(dropoffLat, dropoffLng);

        // Project pickup and dropoff onto polyline
        var (pickupDistMeters, pickupChainage, pickupRawT, pickupSegIdx) =
            ProjectPoint(pickupPt, points, cumulativeMeters);
        var (dropoffDistMeters, dropoffChainage, dropoffRawT, dropoffSegIdx) =
            ProjectPoint(dropoffPt, points, cumulativeMeters);

        // Estimated arrival at pickup: trip.DepartureTime + (chainage / speed)
        var travelMinutes = pickupChainage / AverageCitySpeedMetersPerMinute;
        var estimatedArrival = trip.DepartureTime.AddMinutes(travelMinutes);

        // -------------------------------------------------------------
        // RULE 1: Pickup corridor (<= 400 m perpendicular distance)
        // -------------------------------------------------------------
        if (pickupDistMeters > MatchCorridorMeters)
        {
            return Fail(1, $"Pickup is outside the trip corridor ({pickupDistMeters:F0}m > {MatchCorridorMeters:F0}m)",
                pickupChainage, dropoffChainage, 0, estimatedArrival);
        }

        // -------------------------------------------------------------
        // RULE 2: Drop-off corridor (<= 400 m perpendicular distance)
        // -------------------------------------------------------------
        if (dropoffDistMeters > MatchCorridorMeters)
        {
            return Fail(2, $"Drop-off is outside the trip corridor ({dropoffDistMeters:F0}m > {MatchCorridorMeters:F0}m)",
                pickupChainage, dropoffChainage, 0, estimatedArrival);
        }

        // -------------------------------------------------------------
        // RULE 3: Direction & Min Ride (pickup chainage before drop-off by >= 500 m)
        // -------------------------------------------------------------
        var rideDistanceAlongTrip = dropoffChainage - pickupChainage;
        if (rideDistanceAlongTrip < MinRideMeters)
        {
            return Fail(3, $"Ride direction invalid or ride too short ({rideDistanceAlongTrip:F0}m < {MinRideMeters:F0}m)",
                pickupChainage, dropoffChainage, 0, estimatedArrival);
        }

        // -------------------------------------------------------------
        // RULE 4: End of trip bounds (cannot backtrack before start or go past destination)
        // -------------------------------------------------------------
        if (pickupSegIdx == 0 && pickupRawT < -0.05)
        {
            return Fail(4, "Pickup is behind the trip origin (backtracking required)",
                pickupChainage, dropoffChainage, 0, estimatedArrival);
        }

        if (dropoffSegIdx == points.Count - 2 && dropoffRawT > 1.05)
        {
            return Fail(4, "Drop-off is beyond the driver's final destination",
                pickupChainage, dropoffChainage, 0, estimatedArrival);
        }

        if (dropoffChainage > totalLengthMeters + 50.0)
        {
            return Fail(4, "Drop-off is beyond the driver's final destination",
                pickupChainage, dropoffChainage, 0, estimatedArrival);
        }

        // -------------------------------------------------------------
        // RULE 5: InProgress position (pickup chainage must be ahead of driver)
        // -------------------------------------------------------------
        if (trip.Status == DriverTripStatus.InProgress)
        {
            double driverPos = 0;
            if (driverCurrentChainageMeters.HasValue)
            {
                driverPos = driverCurrentChainageMeters.Value;
            }
            else if (trip.LastKnownLatitude.HasValue && trip.LastKnownLongitude.HasValue)
            {
                var driverPt = new GeoPoint((double)trip.LastKnownLatitude.Value, (double)trip.LastKnownLongitude.Value);
                var (_, dChain, _, _) = ProjectPoint(driverPt, points, cumulativeMeters);
                driverPos = dChain;
            }

            if (pickupChainage <= driverPos + 50.0)
            {
                return Fail(5, "Driver has already passed this pickup location",
                    pickupChainage, dropoffChainage, 0, estimatedArrival);
            }
        }

        // -------------------------------------------------------------
        // RULE 6: Path overlap (>= 85% of sample points along passenger route within 400m)
        // Rejects parallel roads!
        // -------------------------------------------------------------
        var passengerPoints = ParsePassengerPath(request, pickupPt, dropoffPt);
        var overlapPct = CalculatePathOverlap(passengerPoints, points);
        if (overlapPct < MinOverlapPercentage)
        {
            return Fail(6, $"Route diverges onto a parallel road (overlap: {overlapPct:F1}% < {MinOverlapPercentage:F0}%)",
                pickupChainage, dropoffChainage, overlapPct, estimatedArrival);
        }

        // -------------------------------------------------------------
        // RULE 7: Departure time window ([-15 min, +15 min])
        // -------------------------------------------------------------
        DateTime passengerTime;
        if (request.TravelDate != default && request.PreferredDepartureTime != default)
        {
            passengerTime = request.TravelDate.ToDateTime(request.PreferredDepartureTime);
        }
        else
        {
            passengerTime = trip.DepartureTime;
        }

        var timeDiff = Math.Abs((passengerTime - estimatedArrival).TotalMinutes);
        if (timeDiff > TimeToleranceMinutes)
        {
            // Check time-of-day tolerance if both are scheduled on the same calendar date or daily commute
            var todDiff = Math.Abs((passengerTime.TimeOfDay - estimatedArrival.TimeOfDay).TotalMinutes);
            if (todDiff <= TimeToleranceMinutes)
            {
                timeDiff = todDiff;
            }
        }

        if (timeDiff > TimeToleranceMinutes)
        {
            return Fail(7, $"Requested departure time is outside the {TimeToleranceMinutes:F0}-minute window (diff: {timeDiff:F1} min)",
                pickupChainage, dropoffChainage, overlapPct, estimatedArrival);
        }

        // -------------------------------------------------------------
        // RULE 8: Gender & Seats
        // -------------------------------------------------------------
        var seatsAvailable = availableSeats >= 0 ? availableSeats : trip.TotalSeats;
        if (request.SeatsNeeded > seatsAvailable)
        {
            return Fail(8, seatsAvailable == 0 ? "Seats are full (0 available)" : $"Not enough seats available ({request.SeatsNeeded} needed, {seatsAvailable} open)",
                pickupChainage, dropoffChainage, overlapPct, estimatedArrival);
        }

        var driverGender = trip.Driver?.Gender ?? Gender.PreferNotToSay;
        var passengerGender = request.User?.Gender ?? Gender.PreferNotToSay;

        // Bi-directional gender matching
        if (!IsDriverSatisfied(trip.PassengerGenderPreference, passengerGender) ||
            !IsPassengerSatisfied(request.GenderPreference, driverGender))
        {
            return Fail(8, "Gender preference mismatch between driver and passenger",
                pickupChainage, dropoffChainage, overlapPct, estimatedArrival);
        }

        return new RideMatchResult
        {
            IsMatch = true,
            FailedRuleNumber = 0,
            Reason = "All 8 matching rules passed",
            PickupChainageMeters = pickupChainage,
            DropoffChainageMeters = dropoffChainage,
            OverlapPercentage = overlapPct,
            EstimatedPickupArrival = estimatedArrival
        };
    }

    public bool IsMatch(DriverTrip trip, RideRequest request)
    {
        return EvaluateMatch(trip, request).IsMatch;
    }

    // -------------------------------------------------------------
    // GENDER MATCHING HELPERS
    // -------------------------------------------------------------
    public static bool IsDriverSatisfied(PassengerGenderPreference preference, Gender passengerGender)
    {
        return preference switch
        {
            PassengerGenderPreference.Anyone => true,
            PassengerGenderPreference.MenOnly => passengerGender == Gender.Male,
            PassengerGenderPreference.WomenOnly => RideSharing.Application.Common.WomenOnlyPolicy.IsVerifiedFemale(passengerGender),
            _ => true
        };
    }

    public static bool IsPassengerSatisfied(GenderPreference preference, Gender driverGender)
    {
        return preference switch
        {
            GenderPreference.Any => true,
            GenderPreference.MaleOnly => driverGender == Gender.Male,
            GenderPreference.FemaleOnly => RideSharing.Application.Common.WomenOnlyPolicy.IsVerifiedFemale(driverGender),
            GenderPreference.WomenOnly => RideSharing.Application.Common.WomenOnlyPolicy.IsVerifiedFemale(driverGender),
            _ => true
        };
    }

    // -------------------------------------------------------------
    // GEOMETRIC HELPERS
    // -------------------------------------------------------------
    private static RideMatchResult Fail(
        int ruleNum,
        string reason,
        double pChain,
        double dChain,
        double overlap,
        DateTime arrival) =>
        new()
        {
            IsMatch = false,
            FailedRuleNumber = ruleNum,
            Reason = reason,
            PickupChainageMeters = pChain,
            DropoffChainageMeters = dChain,
            OverlapPercentage = overlap,
            EstimatedPickupArrival = arrival
        };

    private static List<GeoPoint> ParsePolyline(DriverTrip trip)
    {
        var result = new List<GeoPoint>();
        if (string.IsNullOrWhiteSpace(trip.RouteGeometry)) return result;

        try
        {
            using var doc = JsonDocument.Parse(trip.RouteGeometry);
            var root = doc.RootElement;
            if (root.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in root.EnumerateArray())
                {
                    if (item.ValueKind == JsonValueKind.Array && item.GetArrayLength() >= 2)
                    {
                        var lng = item[0].GetDouble();
                        var lat = item[1].GetDouble();
                        result.Add(new GeoPoint(lat, lng));
                    }
                    else if (item.ValueKind == JsonValueKind.Object &&
                             item.TryGetProperty("latitude", out var latProp) &&
                             item.TryGetProperty("longitude", out var lngProp))
                    {
                        result.Add(new GeoPoint(latProp.GetDouble(), lngProp.GetDouble()));
                    }
                }
            }
        }
        catch
        {
            // Fallback
        }

        return result;
    }

    private static List<double> ComputeCumulativeDistances(List<GeoPoint> points)
    {
        var cumulative = new List<double>(points.Count) { 0.0 };
        for (int i = 1; i < points.Count; i++)
        {
            var segmentMeters = GeoMath.HaversineKm(
                points[i - 1].Latitude, points[i - 1].Longitude,
                points[i].Latitude, points[i].Longitude) * 1000.0;
            cumulative.Add(cumulative[i - 1] + segmentMeters);
        }
        return cumulative;
    }

    private static (double MinDistMeters, double ChainageMeters, double RawT, int BestSegIdx)
        ProjectPoint(GeoPoint pt, List<GeoPoint> points, List<double> cumulative)
    {
        double bestDist = double.MaxValue;
        double bestChainage = 0.0;
        double bestRawT = 0.0;
        int bestIdx = 0;

        for (int i = 0; i < points.Count - 1; i++)
        {
            var a = points[i];
            var b = points[i + 1];

            var latRad = Math.PI * a.Latitude / 180.0;
            const double R = 6371000.0; // meters

            var xP = (pt.Longitude - a.Longitude) * Math.PI / 180.0 * Math.Cos(latRad) * R;
            var yP = (pt.Latitude - a.Latitude) * Math.PI / 180.0 * R;

            var xB = (b.Longitude - a.Longitude) * Math.PI / 180.0 * Math.Cos(latRad) * R;
            var yB = (b.Latitude - a.Latitude) * Math.PI / 180.0 * R;

            var len2 = xB * xB + yB * yB;
            double rawT = 0.0;
            if (len2 > 1e-6)
            {
                rawT = (xP * xB + yP * yB) / len2;
            }

            var t = Math.Clamp(rawT, 0.0, 1.0);
            var dx = xP - t * xB;
            var dy = yP - t * yB;
            var dist = Math.Sqrt(dx * dx + dy * dy);

            if (dist < bestDist)
            {
                bestDist = dist;
                var segLength = cumulative[i + 1] - cumulative[i];
                bestChainage = cumulative[i] + t * segLength;
                bestRawT = rawT;
                bestIdx = i;
            }
        }

        return (bestDist, bestChainage, bestRawT, bestIdx);
    }

    private static List<GeoPoint> ParsePassengerPath(RideRequest request, GeoPoint pickup, GeoPoint dropoff)
    {
        var list = new List<GeoPoint>();
        var json = request.Route?.RoutePolylineJson;
        if (!string.IsNullOrWhiteSpace(json))
        {
            try
            {
                using var doc = JsonDocument.Parse(json);
                if (doc.RootElement.ValueKind == JsonValueKind.Array)
                {
                    foreach (var item in doc.RootElement.EnumerateArray())
                    {
                        if (item.ValueKind == JsonValueKind.Array && item.GetArrayLength() >= 2)
                        {
                            list.Add(new GeoPoint(item[1].GetDouble(), item[0].GetDouble()));
                        }
                    }
                }
            }
            catch { }
        }

        if (list.Count < 2)
        {
            // Sample straight line every ~200 meters
            var totalDist = GeoMath.HaversineKm(pickup.Latitude, pickup.Longitude, dropoff.Latitude, dropoff.Longitude) * 1000.0;
            int samples = Math.Max(5, (int)(totalDist / 200.0));
            list = GeoMath.StraightLine(pickup, dropoff, samples).ToList();
        }

        return list;
    }

    private static double CalculatePathOverlap(List<GeoPoint> passengerPoints, List<GeoPoint> driverPoints)
    {
        if (passengerPoints.Count == 0) return 0.0;

        int matched = 0;
        foreach (var pt in passengerPoints)
        {
            var distKm = GeoMath.DistancePointToPolylineKm(pt, driverPoints);
            if (distKm * 1000.0 <= MatchCorridorMeters)
            {
                matched++;
            }
        }

        return (matched / (double)passengerPoints.Count) * 100.0;
    }

    // -------------------------------------------------------------
    // LEGACY INTERFACE SUPPORT (for compatibility with existing callers)
    // -------------------------------------------------------------
    public async Task<IReadOnlyList<CorridorMatchDto>> FindMatchesAsync(RideRequest request, CancellationToken ct = default)
    {
        if (_db == null || _routing == null || _opt == null)
            return Array.Empty<CorridorMatchDto>();

        var fallbackService = new CorridorRideMatchingService(_db, _routing, Options.Create(_opt), Microsoft.Extensions.Logging.Abstractions.NullLogger<CorridorRideMatchingService>.Instance);
        return await fallbackService.FindMatchesAsync(request, ct);
    }

    public async Task<IReadOnlyList<CorridorMatchDto>> FindMatchingPassengersAsync(
        Guid driverUserId, Guid driverRouteId, DateOnly travelDate, TimeOnly departureTime, int availableSeats,
        CancellationToken ct = default)
    {
        if (_db == null || _routing == null || _opt == null)
            return Array.Empty<CorridorMatchDto>();

        var fallbackService = new CorridorRideMatchingService(_db, _routing, Options.Create(_opt), Microsoft.Extensions.Logging.Abstractions.NullLogger<CorridorRideMatchingService>.Instance);
        return await fallbackService.FindMatchingPassengersAsync(driverUserId, driverRouteId, travelDate, departureTime, availableSeats, ct);
    }
}

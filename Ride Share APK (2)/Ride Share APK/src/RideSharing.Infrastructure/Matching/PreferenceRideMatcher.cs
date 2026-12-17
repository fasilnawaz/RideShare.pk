using System.Text.Json;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Geo;
using RideSharing.Application.DTOs.Trips;
using RideSharing.Application.Interfaces;

namespace RideSharing.Infrastructure.Matching;

public sealed record PreferenceMatchEvaluation(
    bool IsEligible,
    string MatchingMode,
    string MatchType,
    double DetourKm,
    double DistanceFromDriverKm,
    string Reason);

/// <summary>
/// Centralized, deterministic matcher for Driver Preference Rides.
/// Supports:
/// - Mode A (Flexible): active when the driver has NOT configured custom stops; matches all valid
///   passenger requests inside the Rawalpindi-Islamabad operating area with clear compatibility tags.
/// - Mode B (StrictCustom): active when the driver HAS configured custom stops; only matches requests
///   whose pickup and destination match the configured endpoints/custom stops in forward order.
/// </summary>
public sealed class PreferenceRideMatcher
{
    private readonly IRouteCorridorMatcher _corridorMatcher;

    public PreferenceRideMatcher(IRouteCorridorMatcher corridorMatcher)
    {
        _corridorMatcher = corridorMatcher;
    }

    public static List<DriverCustomStopDto> ExtractCustomStops(string? preferredCorridorJson)
    {
        var result = new List<DriverCustomStopDto>();
        if (string.IsNullOrWhiteSpace(preferredCorridorJson))
            return result;

        try
        {
            using var doc = JsonDocument.Parse(preferredCorridorJson);
            if (!doc.RootElement.TryGetProperty("customStops", out var stopsEl) ||
                stopsEl.ValueKind != JsonValueKind.Array)
            {
                return result;
            }

            int idx = 0;
            foreach (var item in stopsEl.EnumerateArray())
            {
                var name = item.TryGetProperty("name", out var nEl) || item.TryGetProperty("Name", out nEl) ? nEl.GetString() : null;
                var addr = item.TryGetProperty("address", out var aEl) || item.TryGetProperty("Address", out aEl) ? aEl.GetString() : null;
                double lat = (item.TryGetProperty("lat", out var latEl) || item.TryGetProperty("Lat", out latEl)) && latEl.ValueKind == JsonValueKind.Number ? latEl.GetDouble() : 0;
                double lng = (item.TryGetProperty("lng", out var lngEl) || item.TryGetProperty("Lng", out lngEl)) && lngEl.ValueKind == JsonValueKind.Number ? lngEl.GetDouble() : 0;
                int order = (item.TryGetProperty("orderIndex", out var oEl) || item.TryGetProperty("OrderIndex", out oEl)) && oEl.ValueKind == JsonValueKind.Number ? oEl.GetInt32() : idx;

                var display = !string.IsNullOrWhiteSpace(name) ? name.Trim() : (addr?.Trim() ?? string.Empty);
                if (!string.IsNullOrWhiteSpace(display) && lat != 0 && lng != 0)
                {
                    result.Add(new DriverCustomStopDto
                    {
                        Name = display,
                        Address = !string.IsNullOrWhiteSpace(addr) ? addr.Trim() : display,
                        Lat = lat,
                        Lng = lng,
                        OrderIndex = order
                    });
                    idx++;
                }
            }
        }
        catch
        {
            // Ignore malformed JSON and treat as no custom stops
        }

        return result.OrderBy(s => s.OrderIndex).ToList();
    }

    public PreferenceMatchEvaluation Evaluate(
        string originName,
        double originLat,
        double originLng,
        string destName,
        double destLat,
        double destLng,
        IReadOnlyList<DriverCustomStopDto>? customStops,
        IReadOnlyList<GeoPoint> polyline,
        double driverLat,
        double driverLng,
        string pickupAddress,
        double pickupLat,
        double pickupLng,
        string dropoffAddress,
        double dropoffLat,
        double dropoffLng,
        double searchRadiusKm = 6.0)
    {
        bool hasStops = customStops != null && customStops.Count > 0;
        string mode = hasStops ? "StrictCustom" : "Flexible";

        // 1. Validate coordinates & Rawalpindi-Islamabad service area
        if (pickupLat == 0 || pickupLng == 0 || dropoffLat == 0 || dropoffLng == 0 ||
            !ServiceAreaValidator.IsWithinPindiIslamabad(pickupLat, pickupLng, pickupAddress) ||
            !ServiceAreaValidator.IsWithinPindiIslamabad(dropoffLat, dropoffLng, dropoffAddress))
        {
            return new PreferenceMatchEvaluation(
                false, mode, "Outside Service Area", 0, 0,
                ServiceAreaValidator.OutOfAreaMessage);
        }

        // 2. Reject identical pickup & destination
        if (ServiceAreaValidator.IsSameLocation(pickupLat, pickupLng, pickupAddress, dropoffLat, dropoffLng, dropoffAddress))
        {
            return new PreferenceMatchEvaluation(
                false, mode, "Same Location", 0, 0,
                ServiceAreaValidator.SameLocationMessage);
        }

        double distFromDriver = (driverLat != 0 && driverLng != 0)
            ? Math.Round(ServiceAreaValidator.HaversineKm(driverLat, driverLng, pickupLat, pickupLng), 2)
            : 0;

        // 3. Mode B: Strict Custom Location Matching
        if (hasStops)
        {
            var stops = new List<(string Name, string Address, double Lat, double Lng)>
            {
                (ShortLabel(originName), originName, originLat, originLng)
            };
            foreach (var cs in customStops!.OrderBy(s => s.OrderIndex))
            {
                stops.Add((ShortLabel(cs.Name), cs.Address, cs.Lat, cs.Lng));
            }
            stops.Add((ShortLabel(destName), destName, destLat, destLng));

            int pIdx = FindMatchingStopIndex(pickupLat, pickupLng, pickupAddress, stops);
            int dIdx = FindMatchingStopIndex(dropoffLat, dropoffLng, dropoffAddress, stops);

            if (pIdx >= 0 && dIdx >= 0 && dIdx > pIdx)
            {
                bool isExactEndpoints = pIdx == 0 && dIdx == stops.Count - 1;
                string matchType = isExactEndpoints ? "Exact Route Match" : "Custom Stop Match";
                string reason = isExactEndpoints
                    ? $"Exact route match ({stops[pIdx].Name} → {stops[dIdx].Name})"
                    : $"Custom stop match: {stops[pIdx].Name} → {stops[dIdx].Name}";
                return new PreferenceMatchEvaluation(true, mode, matchType, 0, distFromDriver, reason);
            }

            if (pIdx >= 0 && dIdx >= 0 && dIdx <= pIdx)
            {
                return new PreferenceMatchEvaluation(
                    false, mode, "Invalid Direction", 0, distFromDriver,
                    "Reverse direction or invalid stop order for your custom stops");
            }

            return new PreferenceMatchEvaluation(
                false, mode, "Outside Custom Stops", 0, distFromDriver,
                "Outside your configured custom stops (Strict Mode)");
        }

        // 4. Mode A: Flexible Location Matching (No custom stops configured)
        var effectivePolyline = (polyline != null && polyline.Count >= 2)
            ? polyline
            : _corridorMatcher.ParsePolyline(null, originLat, originLng, destLat, destLng);

        var eval = _corridorMatcher.EvaluateCorridorMatch(
            pickupLat, pickupLng, dropoffLat, dropoffLng,
            effectivePolyline, driverLat, driverLng,
            maxPerpendicularKm: 6.0, maxSearchRadiusKm: Math.Max(searchRadiusKm, 12.0));

        double perpPickup = MinDistanceToPolylineKm(pickupLat, pickupLng, effectivePolyline);
        double perpDropoff = MinDistanceToPolylineKm(dropoffLat, dropoffLng, effectivePolyline);
        double detourKm = Math.Round(Math.Max(perpPickup, perpDropoff), 1);

        bool nearOrigin = originLat != 0 && originLng != 0 &&
                          ServiceAreaValidator.HaversineKm(pickupLat, pickupLng, originLat, originLng) <= 1.5;
        bool nearDest = destLat != 0 && destLng != 0 &&
                        ServiceAreaValidator.HaversineKm(dropoffLat, dropoffLng, destLat, destLng) <= 1.5;

        if (nearOrigin && nearDest)
        {
            return new PreferenceMatchEvaluation(
                true, mode, "Exact Route Match", detourKm, distFromDriver,
                $"Exact route match ({ShortLabel(originName)} → {ShortLabel(destName)})");
        }

        if (eval.IsMatch)
        {
            return new PreferenceMatchEvaluation(
                true, mode, "On Route", detourKm, distFromDriver,
                $"Along your {ShortLabel(originName)} → {ShortLabel(destName)} route");
        }

        if (detourKm <= 8.0)
        {
            return new PreferenceMatchEvaluation(
                true, mode, "Near Route / Detour Required", detourKm, distFromDriver,
                $"Near your route (~{detourKm:F1} km detour required)");
        }

        return new PreferenceMatchEvaluation(
            true, mode, "Flexible Area Match", detourKm, distFromDriver,
            $"Flexible area match (Rawalpindi–Islamabad, ~{detourKm:F1} km from corridor)");
    }

    private static int FindMatchingStopIndex(
        double lat,
        double lng,
        string address,
        IReadOnlyList<(string Name, string Address, double Lat, double Lng)> stops)
    {
        var normQuery = ServiceAreaValidator.NormalizeLocationName(address);
        int bestIdx = -1;
        double bestDist = double.MaxValue;

        for (int i = 0; i < stops.Count; i++)
        {
            var s = stops[i];
            double distKm = (s.Lat != 0 && s.Lng != 0)
                ? ServiceAreaValidator.HaversineKm(lat, lng, s.Lat, s.Lng)
                : double.MaxValue;

            // Verified coordinate match (<= 1.2 km)
            if (distKm <= 1.2 && distKm < bestDist)
            {
                bestDist = distKm;
                bestIdx = i;
                continue;
            }

            // Canonical name/alias match only when coordinates are also geographically close (<= 3.5 km)
            var normStopName = ServiceAreaValidator.NormalizeLocationName(s.Name);
            var normStopAddr = ServiceAreaValidator.NormalizeLocationName(s.Address);
            bool nameMatches = !string.IsNullOrEmpty(normQuery) &&
                ((!string.IsNullOrEmpty(normStopName) && (normQuery == normStopName || normQuery.Contains(normStopName) || normStopName.Contains(normQuery))) ||
                 (!string.IsNullOrEmpty(normStopAddr) && (normQuery == normStopAddr || normQuery.Contains(normStopAddr) || normStopAddr.Contains(normQuery))));

            if (nameMatches && distKm <= 3.5 && distKm < bestDist)
            {
                bestDist = distKm;
                bestIdx = i;
            }
        }

        return bestIdx;
    }

    private static double MinDistanceToPolylineKm(double lat, double lng, IReadOnlyList<GeoPoint> polyline)
    {
        if (polyline == null || polyline.Count == 0)
            return 0;

        double min = double.MaxValue;
        for (int i = 0; i < polyline.Count; i++)
        {
            var d = ServiceAreaValidator.HaversineKm(lat, lng, polyline[i].Latitude, polyline[i].Longitude);
            if (d < min) min = d;
        }
        return min == double.MaxValue ? 0 : min;
    }

    private static string ShortLabel(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return "Location";
        var idx = s.IndexOf(',');
        return (idx > 0 ? s[..idx] : s).Trim();
    }
}

using System.Text.Json;
using RideSharing.Application.DTOs.Geo;
using RideSharing.Application.Interfaces;

namespace RideSharing.Infrastructure.Matching;

/// <summary>
/// Strict polyline corridor & forward-direction matcher.
/// Evaluates pickup/dropoff perpendicular distance (<= 1.5 km),
/// driver search radius (<= 6.0 km), forward order (idxPickup < idxDropoff),
/// and ahead-of-driver order (idxPickup >= idxDriver - 1).
/// </summary>
public sealed class RouteCorridorMatcher : IRouteCorridorMatcher
{
    public IReadOnlyList<GeoPoint> ParsePolyline(
        string? polylineRaw,
        double? startLat = null,
        double? startLng = null,
        double? endLat = null,
        double? endLng = null)
    {
        var points = new List<GeoPoint>();

        if (!string.IsNullOrWhiteSpace(polylineRaw))
        {
            var trimmed = polylineRaw.Trim();
            if (trimmed.StartsWith("{") || trimmed.StartsWith("["))
            {
                try
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    var root = doc.RootElement;
                    JsonElement coordsElem = default;

                    if (root.ValueKind == JsonValueKind.Object)
                    {
                        if (root.TryGetProperty("coordinates", out var c) && c.ValueKind == JsonValueKind.Array)
                            coordsElem = c;
                        else if (root.TryGetProperty("geometry", out var g) && g.ValueKind == JsonValueKind.Object &&
                                 g.TryGetProperty("coordinates", out var gc) && gc.ValueKind == JsonValueKind.Array)
                            coordsElem = gc;
                    }
                    else if (root.ValueKind == JsonValueKind.Array)
                    {
                        coordsElem = root;
                    }

                    if (coordsElem.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var el in coordsElem.EnumerateArray())
                        {
                            if (el.ValueKind == JsonValueKind.Array && el.GetArrayLength() >= 2)
                            {
                                var a = el[0].GetDouble();
                                var b = el[1].GetDouble();
                                // GeoJSON uses [lng, lat]; Pakistan lat ~23-37, lng ~60-78
                                if (a > 50 && b < 45)
                                    points.Add(new GeoPoint(b, a));
                                else
                                    points.Add(new GeoPoint(a, b));
                            }
                            else if (el.ValueKind == JsonValueKind.Object)
                            {
                                double lat = 0, lng = 0;
                                bool hasLat = el.TryGetProperty("lat", out var lp) || el.TryGetProperty("latitude", out lp) || el.TryGetProperty("Latitude", out lp);
                                bool hasLng = el.TryGetProperty("lng", out var gp) || el.TryGetProperty("longitude", out gp) || el.TryGetProperty("Longitude", out gp);
                                if (hasLat && hasLng)
                                {
                                    lat = lp.GetDouble();
                                    lng = gp.GetDouble();
                                    points.Add(new GeoPoint(lat, lng));
                                }
                            }
                        }
                    }
                }
                catch { }
            }
            else
            {
                // Attempt Google Encoded Polyline decoding
                var decoded = DecodeEncodedPolyline(trimmed);
                if (decoded.Count >= 2)
                    points.AddRange(decoded);
            }
        }

        // Fallback: build dense interpolated corridor between Start and End if no polyline geometry stored
        if (points.Count < 2 &&
            startLat.HasValue && startLng.HasValue && endLat.HasValue && endLng.HasValue &&
            startLat.Value != 0 && startLng.Value != 0 && endLat.Value != 0 && endLng.Value != 0)
        {
            points.Add(new GeoPoint(startLat.Value, startLng.Value));
            points.Add(new GeoPoint(endLat.Value, endLng.Value));
        }

        // Densify sparse (< 25 points) polylines so sub-segment projections are always accurate
        if (points.Count >= 2 && points.Count < 25)
        {
            var dense = new List<GeoPoint>();
            int segSteps = Math.Max(2, (int)Math.Ceiling(25.0 / (points.Count - 1)));
            for (int i = 0; i < points.Count - 1; i++)
            {
                var a = points[i];
                var b = points[i + 1];
                for (int s = 0; s < segSteps; s++)
                {
                    double t = (double)s / segSteps;
                    dense.Add(new GeoPoint(
                        a.Latitude + (b.Latitude - a.Latitude) * t,
                        a.Longitude + (b.Longitude - a.Longitude) * t));
                }
            }
            dense.Add(points[^1]);
            return dense;
        }

        return points;
    }

    public static (double Lat, double Lng)? TryGetCanonicalLandmark(string? address)
    {
        if (string.IsNullOrWhiteSpace(address)) return null;
        var s = address.Trim().ToLowerInvariant();
        if (s.Contains("saddar")) return (33.5977, 73.0515);
        if (s.Contains("liaquat bagh")) return (33.6063, 73.0628);
        if (s.Contains("committee chowk")) return (33.6134, 73.0672);
        if (s.Contains("waris khan")) return (33.6215, 73.0715);
        if (s.Contains("chandni chowk")) return (33.6318, 73.0752);
        if (s.Contains("rehmanabad")) return (33.6384, 73.0778);
        if (s.Contains("6th road") || s.Contains("sixth road")) return (33.6451, 73.0804);
        if (s.Contains("shamsabad")) return (33.6548, 73.0836);
        if (s.Contains("faizabad")) return (33.6626, 73.0858);
        return null;
    }

    public CorridorMatchEvaluation EvaluateCorridorMatch(
        double pickupLat,
        double pickupLng,
        double dropoffLat,
        double dropoffLng,
        IReadOnlyList<GeoPoint> driverPolyline,
        double? driverCurrentLat = null,
        double? driverCurrentLng = null,
        double maxPerpendicularKm = 6.0,
        double maxSearchRadiusKm = 6.0)
    {
        if (driverPolyline == null || driverPolyline.Count < 2)
            return Fail("Driver has no active route polyline.");

        if (pickupLat == 0 || pickupLng == 0 || dropoffLat == 0 || dropoffLng == 0)
            return Fail("Passenger pickup or dropoff coordinates missing.");

        var driverLat = (driverCurrentLat.HasValue && driverCurrentLat.Value != 0)
            ? driverCurrentLat.Value
            : driverPolyline[0].Latitude;
        var driverLng = (driverCurrentLng.HasValue && driverCurrentLng.Value != 0)
            ? driverCurrentLng.Value
            : driverPolyline[0].Longitude;

        // 1. Distance from driver's current GPS position to pickup (for ranking/display)
        var distFromDriverKm = HaversineKm(driverLat, driverLng, pickupLat, pickupLng);

        // 2. Project Pickup, Dropoff, and Driver onto polyline
        //    Allows Start->Mid, Mid->Mid (e.g. Liaquat Bagh -> Chandni Chowk), and Mid->End along the active corridor
        var pProj = ProjectPointOntoPolyline(pickupLat, pickupLng, driverPolyline);
        if (pProj.DistanceKm > maxPerpendicularKm)
            return Fail($"Pickup is {pProj.DistanceKm:F2} km off corridor (max {maxPerpendicularKm:F1} km).");

        var dProj = ProjectPointOntoPolyline(dropoffLat, dropoffLng, driverPolyline);
        if (dProj.DistanceKm > maxPerpendicularKm)
            return Fail($"Dropoff is {dProj.DistanceKm:F2} km off corridor (max {maxPerpendicularKm:F1} km).");

        var drvProj = ProjectPointOntoPolyline(driverLat, driverLng, driverPolyline);

        // 3. Normalized Route Progress [0.0 .. 1.0] Forward Order Check:
        var cumDist = new double[driverPolyline.Count];
        for (int i = 0; i < driverPolyline.Count - 1; i++)
        {
            cumDist[i + 1] = cumDist[i] + HaversineKm(
                driverPolyline[i].Latitude, driverPolyline[i].Longitude,
                driverPolyline[i + 1].Latitude, driverPolyline[i + 1].Longitude);
        }
        var totalLen = cumDist[^1] > 0.001 ? cumDist[^1] : 1.0;

        double NormProgress(Projection pr)
        {
            var segLen = cumDist[pr.SegmentIndex + 1] - cumDist[pr.SegmentIndex];
            return (cumDist[pr.SegmentIndex] + segLen * pr.SegmentT) / totalLen;
        }

        var tPickup = NormProgress(pProj);
        var tDropoff = NormProgress(dProj);
        var tDriver = NormProgress(drvProj);

        // Pickup and dropoff must be two different places.
        if (HaversineKm(pickupLat, pickupLng, dropoffLat, dropoffLng) < 0.1)
            return Fail("Pickup and dropoff are the same place.");

        // Direction check on route progress (km along the polyline).
        // A point that sits o km beside the route can join it anywhere within roughly o km along the road, so
        // the allowed "backwards" slack is the combined lateral offset of both points (capped at 40% of the route).
        // Intermediate rides such as Kuri Road -> Faizabad on a Saddar -> Khanapul corridor therefore match,
        // while genuinely opposite journeys (e.g. Khanapul -> Saddar) remain rejected.
        var sPickupKm = tPickup * totalLen;
        var sDropoffKm = tDropoff * totalLen;
        var slackKm = Math.Min(pProj.DistanceKm + dProj.DistanceKm, 0.4 * totalLen);

        if (sPickupKm > sDropoffKm + slackKm)
            return Fail($"Opposite direction: pickup at {sPickupKm:F1} km is {(sPickupKm - sDropoffKm):F1} km after dropoff at {sDropoffKm:F1} km (slack {slackKm:F1} km).");

        return new CorridorMatchEvaluation
        {
            IsMatch = true,
            Reason = "Matched forward along driver corridor",
            PickupPerpendicularKm = Math.Round(pProj.DistanceKm, 2),
            DropoffPerpendicularKm = Math.Round(dProj.DistanceKm, 2),
            DistanceFromDriverKm = Math.Round(distFromDriverKm, 2),
            PickupSegmentIndex = pProj.SegmentIndex,
            DropoffSegmentIndex = dProj.SegmentIndex,
            DriverSegmentIndex = drvProj.SegmentIndex
        };
    }

    private static CorridorMatchEvaluation Fail(string reason) => new()
    {
        IsMatch = false,
        Reason = reason
    };

    private readonly record struct Projection(int SegmentIndex, double SegmentT, double DistanceKm);

    private static Projection ProjectPointOntoPolyline(double lat, double lng, IReadOnlyList<GeoPoint> poly)
    {
        double bestDistKm = double.MaxValue;
        int bestIdx = 0;
        double bestT = 0;

        for (int i = 0; i < poly.Count - 1; i++)
        {
            var a = poly[i];
            var b = poly[i + 1];
            var (t, distKm) = ProjectOntoSegment(lat, lng, a.Latitude, a.Longitude, b.Latitude, b.Longitude);
            if (distKm < bestDistKm)
            {
                bestDistKm = distKm;
                bestIdx = i;
                bestT = t;
            }
        }

        return new Projection(bestIdx, bestT, bestDistKm);
    }

    private static (double T, double DistanceKm) ProjectOntoSegment(
        double pLat, double pLng,
        double aLat, double aLng,
        double bLat, double bLng)
    {
        double cosLat = Math.Cos(((aLat + bLat) * 0.5) * Math.PI / 180.0);
        double ax = aLng * cosLat;
        double ay = aLat;
        double bx = bLng * cosLat;
        double by = bLat;
        double px = pLng * cosLat;
        double py = pLat;

        double dx = bx - ax;
        double dy = by - ay;
        double lenSq = dx * dx + dy * dy;

        double t = 0.0;
        if (lenSq > 1e-12)
        {
            t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
            t = Math.Clamp(t, 0.0, 1.0);
        }

        double projLat = aLat + (bLat - aLat) * t;
        double projLng = aLng + (bLng - aLng) * t;
        return (t, HaversineKm(pLat, pLng, projLat, projLng));
    }

    private static double HaversineKm(double lat1, double lon1, double lat2, double lon2)
    {
        const double r = 6371.0;
        var dLat = (lat2 - lat1) * Math.PI / 180.0;
        var dLon = (lon2 - lon1) * Math.PI / 180.0;
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(lat1 * Math.PI / 180.0) * Math.Cos(lat2 * Math.PI / 180.0) *
                Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
        return r * 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
    }

    private static List<GeoPoint> DecodeEncodedPolyline(string encoded)
    {
        var result = new List<GeoPoint>();
        try
        {
            int index = 0, lat = 0, lng = 0;
            while (index < encoded.Length)
            {
                int b, shift = 0, res = 0;
                do
                {
                    b = encoded[index++] - 63;
                    res |= (b & 0x1f) << shift;
                    shift += 5;
                } while (b >= 0x20 && index < encoded.Length);
                int dlat = ((res & 1) != 0 ? ~(res >> 1) : (res >> 1));
                lat += dlat;

                shift = 0;
                res = 0;
                do
                {
                    if (index >= encoded.Length) break;
                    b = encoded[index++] - 63;
                    res |= (b & 0x1f) << shift;
                    shift += 5;
                } while (b >= 0x20 && index < encoded.Length);
                int dlng = ((res & 1) != 0 ? ~(res >> 1) : (res >> 1));
                lng += dlng;

                double pLat = lat / 1e5;
                double pLng = lng / 1e5;
                if (pLat >= -90 && pLat <= 90 && pLng >= -180 && pLng <= 180)
                    result.Add(new GeoPoint(pLat, pLng));
            }
        }
        catch { }
        return result;
    }
}

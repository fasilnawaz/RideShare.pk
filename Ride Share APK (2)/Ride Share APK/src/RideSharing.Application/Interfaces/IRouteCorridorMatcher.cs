using RideSharing.Application.DTOs.Geo;

namespace RideSharing.Application.Interfaces;

public sealed class CorridorMatchEvaluation
{
    public bool IsMatch { get; init; }
    public string Reason { get; init; } = string.Empty;
    public double PickupPerpendicularKm { get; init; }
    public double DropoffPerpendicularKm { get; init; }
    public double DistanceFromDriverKm { get; init; }
    public int PickupSegmentIndex { get; init; }
    public int DropoffSegmentIndex { get; init; }
    public int DriverSegmentIndex { get; init; }
}

public interface IRouteCorridorMatcher
{
    IReadOnlyList<GeoPoint> ParsePolyline(
        string? polylineRaw,
        double? startLat = null,
        double? startLng = null,
        double? endLat = null,
        double? endLng = null);

    CorridorMatchEvaluation EvaluateCorridorMatch(
        double pickupLat,
        double pickupLng,
        double dropoffLat,
        double dropoffLng,
        IReadOnlyList<GeoPoint> driverPolyline,
        double? driverCurrentLat = null,
        double? driverCurrentLng = null,
        double maxPerpendicularKm = 6.0,
        double maxSearchRadiusKm = 6.0);
}

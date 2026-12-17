using RideSharing.Application.DTOs.Rides;
using RideSharing.Application.DTOs.Trips;
using RideSharing.Domain.Entities;

namespace RideSharing.Application.Interfaces;

public class RideMatchResult
{
    public bool IsMatch { get; set; }
    public string? Reason { get; set; }
    public int FailedRuleNumber { get; set; }
    public double PickupChainageMeters { get; set; }
    public double DropoffChainageMeters { get; set; }
    public double OverlapPercentage { get; set; }
    public DateTime EstimatedPickupArrival { get; set; }
}

public interface IRideMatchingService
{
    RideMatchResult EvaluateMatch(
        DriverTrip trip,
        RideRequest request,
        int availableSeats = -1,
        double? driverCurrentChainageMeters = null);

    bool IsMatch(DriverTrip trip, RideRequest request);

    Task<IReadOnlyList<CorridorMatchDto>> FindMatchesAsync(RideRequest request, CancellationToken ct = default);

    Task<IReadOnlyList<CorridorMatchDto>> FindMatchingPassengersAsync(
        Guid driverUserId, Guid driverRouteId, DateOnly travelDate, TimeOnly departureTime, int availableSeats,
        CancellationToken ct = default);
}

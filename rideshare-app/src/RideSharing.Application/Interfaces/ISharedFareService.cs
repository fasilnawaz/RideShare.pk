namespace RideSharing.Application.Interfaces;

public interface ISharedFareService
{
    Task<SharedFareRedistributionResult> RecalculateForDriverActiveRidesAsync(Guid driverId, string reason = "PassengerJoined", CancellationToken ct = default);
    Task<SharedFareRedistributionResult> RecalculateRideAsync(Guid rideId, string reason = "PassengerJoined", CancellationToken ct = default);
    SharedFarePoolResult ComputePoolShares(decimal totalPool, IReadOnlyList<SharedSegmentInput> passengers);
}

public class SharedSegmentInput
{
    public Guid Id { get; set; }
    public double StartT { get; set; } = 0.0;
    public double EndT { get; set; } = 1.0;
    public int Seats { get; set; } = 1;
}

public class SharedFarePoolResult
{
    public decimal TotalPool { get; set; }
    public Dictionary<Guid, decimal> Allocations { get; set; } = new();
}

public class SharedFareRedistributionResult
{
    public bool Success { get; set; }
    public int SharedPassengerCount { get; set; }
    public decimal TotalPool { get; set; }
    public List<PassengerFareAllocationDto> Allocations { get; set; } = new();
}

public class PassengerFareAllocationDto
{
    public Guid RideId { get; set; }
    public Guid PassengerId { get; set; }
    public decimal PreviousFare { get; set; }
    public decimal NewFare { get; set; }
    public int SharedPassengerCount { get; set; }
}

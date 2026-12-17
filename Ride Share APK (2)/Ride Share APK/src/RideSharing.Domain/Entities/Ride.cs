using RideSharing.Domain.Common;
using RideSharing.Domain.Enums;
namespace RideSharing.Domain.Entities;
public class Ride : BaseEntity
{
    public Guid? RideRequestId { get; set; }
    public RideRequest? RideRequest { get; set; }
    public Guid? RideMatchId { get; set; }
    public RideMatch? RideMatch { get; set; }
    public Guid? DriverTripId { get; set; }
    public DriverTrip? DriverTrip { get; set; }
    public string? PnrCode { get; set; }
    public int SeatsBooked { get; set; } = 1;
    public Guid RouteId { get; set; }
    public Route Route { get; set; } = null!;
    public Guid? VehicleId { get; set; }
    public Vehicle? Vehicle { get; set; }
    public DateOnly TravelDate { get; set; }
    public TimeOnly ScheduledDepartureTime { get; set; }
    public RideStatus Status { get; set; } = RideStatus.Matched;
    public DateTime? ConfirmedAt { get; set; }
    public DateTime? ArrivedAt { get; set; }
    public DateTime? StartedAt { get; set; }
    public DateTime? CompletedAt { get; set; }
    public DateTime? CancelledAt { get; set; }
    public string? CancellationReason { get; set; }
    public decimal? FareAmount { get; set; }
    public decimal? DistanceKm { get; set; }
    public string? PaymentMethod { get; set; }
    public string? RoutePolylineJson { get; set; }
    public string? StopsJson { get; set; }
    public string? FareHistoryJson { get; set; }
    public int SharedPassengerCount { get; set; } = 1;
    public bool RemainingSeatsLocked { get; set; } = false;
    public string SeatLockStatus { get; set; } = "None";
    public Guid? SeatLockRequestedByUserId { get; set; }
    public string? SeatLockConsentsJson { get; set; }
    public DateTime? SeatLockActivatedAt { get; set; }
    public DateTime? SeatLockReleasedAt { get; set; }
    public decimal? DriverCurrentLat { get; set; }
    public decimal? DriverCurrentLng { get; set; }
    public DateTime? DriverLastLocationAt { get; set; }
    public bool PassengerLocationSharingEnabled { get; set; } = false;
    public decimal? PassengerCurrentLat { get; set; }
    public decimal? PassengerCurrentLng { get; set; }
    public double? PassengerLocationAccuracy { get; set; }
    public DateTime? PassengerLocationUpdatedAt { get; set; }
    public DateTime? PassengerLocationConsentAt { get; set; }
    public string? Notes { get; set; }
    public string? BoardingOtp { get; set; }
    public bool OtpVerified { get; set; } = false;
    public bool CompletedViaTestSkip { get; set; } = false;
    public RideSharing.Domain.Enums.GenderPreference RideGenderFilter { get; set; } = RideSharing.Domain.Enums.GenderPreference.Any;
    public ICollection<RideParticipant> Participants { get; set; } = new List<RideParticipant>();
    public ICollection<RideHistory> History { get; set; } = new List<RideHistory>();

    public static string GeneratePnr(Guid rideId)
        => $"CE-{rideId.ToString("N")[..6].ToUpperInvariant()}";
}

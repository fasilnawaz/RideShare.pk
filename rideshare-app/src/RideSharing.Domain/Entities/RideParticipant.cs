using RideSharing.Domain.Common;
using RideSharing.Domain.Enums;
namespace RideSharing.Domain.Entities;
public class RideParticipant : BaseEntity
{
    public Guid RideId { get; set; }
    public Ride Ride { get; set; } = null!;
    public Guid UserId { get; set; }
    public User User { get; set; } = null!;
    public ParticipantRole Role { get; set; }
    public bool HasConfirmed { get; set; }
    public DateTime? ConfirmedAt { get; set; }
    public decimal? AllocatedFare { get; set; }
    public int SeatCount { get; set; } = 1;
    public string? PickupAddress { get; set; }
    public string? DropoffAddress { get; set; }
    public double? PickupLat { get; set; }
    public double? PickupLng { get; set; }
    public double? DropoffLat { get; set; }
    public double? DropoffLng { get; set; }
    public bool FareLocked { get; set; } = false;
}

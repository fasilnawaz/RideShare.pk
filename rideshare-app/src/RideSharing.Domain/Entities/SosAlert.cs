using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class SosAlert : BaseEntity
{
    public Guid UserId { get; set; }
    public string UserName { get; set; } = string.Empty;
    public string UserPhone { get; set; } = string.Empty;
    public string UserRole { get; set; } = "Passenger";
    public Guid? RideId { get; set; }
    public double InitialLatitude { get; set; }
    public double InitialLongitude { get; set; }
    public double? AccuracyMeters { get; set; }
    public string Status { get; set; } = "Active"; // Active, Acknowledged, Resolved, CancelledByUser
    public DateTime TriggeredAt { get; set; } = DateTime.UtcNow;
    public DateTime? AcknowledgedAt { get; set; }
    public Guid? AcknowledgedByAdminId { get; set; }
    public DateTime? ResolvedAt { get; set; }
    public DateTime? CancelledAtUtc { get; set; }
    public Guid? ResolvedByAdminId { get; set; }
    public string? ResolutionNotes { get; set; }
    public string? ResolutionNote { get; set; }
}

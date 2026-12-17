using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class Report : BaseEntity
{
    public Guid ReporterUserId { get; set; }
    public string TargetType { get; set; } = "User"; // User, Ride
    public Guid TargetId { get; set; }
    public Guid? RideId { get; set; }
    public string Category { get; set; } = "Misconduct";
    public string Description { get; set; } = string.Empty;
    public string Status { get; set; } = "New"; // New, InProgress, Resolved, Dismissed
    public Guid? AssignedAdminId { get; set; }
    public string? ResolutionNote { get; set; }
}

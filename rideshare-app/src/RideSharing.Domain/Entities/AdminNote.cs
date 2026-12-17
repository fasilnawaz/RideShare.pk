using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class AdminNote : BaseEntity
{
    public string TargetType { get; set; } = string.Empty; // Passenger, Driver, Ride, Support, Report
    public Guid TargetId { get; set; }
    public Guid AuthorAdminId { get; set; }
    public string AuthorName { get; set; } = string.Empty;
    public string Content { get; set; } = string.Empty;
}

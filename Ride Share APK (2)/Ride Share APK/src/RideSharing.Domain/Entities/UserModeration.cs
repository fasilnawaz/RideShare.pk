using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class UserModeration : BaseEntity
{
    public Guid UserId { get; set; }
    public string Status { get; set; } = "Active"; // Active, Suspended, Banned
    public string Reason { get; set; } = string.Empty;
    public DateTime? SuspendedUntil { get; set; }
    public Guid AdminId { get; set; }
    public string AdminName { get; set; } = string.Empty;
}

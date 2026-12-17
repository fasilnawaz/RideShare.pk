using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class Broadcast : BaseEntity
{
    public Guid SenderAdminId { get; set; }
    public string SenderName { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public string TargetSegment { get; set; } = "AllPassengers"; // AllPassengers, AllDrivers, City, LowBalanceDrivers, SingleUser
    public string? TargetFilterValue { get; set; }
    public int RecipientCount { get; set; }
}

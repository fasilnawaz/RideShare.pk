using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public enum TopUpRequestStatus
{
    Pending = 0,
    Approved = 1,
    Rejected = 2
}

public class TopUpRequest : BaseEntity
{
    public Guid DriverId { get; set; }
    public decimal Amount { get; set; }
    public string SenderPhone { get; set; } = string.Empty;
    public string TransactionId { get; set; } = string.Empty; // EasyPaisa TID
    public string? ScreenshotUrl { get; set; }
    public TopUpRequestStatus Status { get; set; } = TopUpRequestStatus.Pending;
    public string? AdminNote { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public Guid? ReviewedByAdminId { get; set; }
}

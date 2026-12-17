using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class AccountAppeal : BaseEntity
{
    public string ReferenceNumber { get; set; } = string.Empty;
    public Guid UserId { get; set; }
    public User User { get; set; } = null!;
    public Guid? VerificationRequestId { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string? SupportingInfo { get; set; }
    public string Status { get; set; } = "Submitted"; // Submitted, UnderReview, Approved, Rejected, Closed
    public string? AdminDecisionNote { get; set; }
    public Guid? ReviewedByAdminId { get; set; }
    public DateTime? ReviewedAt { get; set; }
}

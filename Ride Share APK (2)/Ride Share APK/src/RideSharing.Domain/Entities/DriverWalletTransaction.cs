using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public enum DriverWalletTransactionType
{
    Commission = 1,
    TopUp = 2,
    Adjustment = 3
}

public class DriverWalletTransaction : BaseEntity
{
    public Guid DriverWalletId { get; set; }
    public DriverWallet DriverWallet { get; set; } = null!;
    public Guid DriverId { get; set; }
    public DriverWalletTransactionType Type { get; set; }
    public decimal Amount { get; set; } // Negative for commission deduction, positive for top-up / credit
    public decimal BalanceAfter { get; set; }
    public Guid? RideId { get; set; }
    public string? Reference { get; set; }
    public string? Description { get; set; }
}

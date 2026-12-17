using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class DriverWallet : BaseEntity
{
    public Guid DriverId { get; set; }
    public decimal Balance { get; set; } = 200m;
    public decimal TotalCommissionPaid { get; set; } = 0m;
    public string Currency { get; set; } = "PKR";
    public bool IsActive { get; set; } = true;
    public string? ConcurrencyToken { get; set; } = Guid.NewGuid().ToString();

    public ICollection<DriverWalletTransaction> Transactions { get; set; } = new List<DriverWalletTransaction>();
}

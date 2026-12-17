using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class PlatformSettings : BaseEntity
{
    public decimal CommissionPercent { get; set; } = 5.0m;
    public decimal LowBalanceThreshold { get; set; } = 200.0m;
    public decimal MinTopUpAmount { get; set; } = 200.0m;
    public decimal InitialDriverWalletBonusPkr { get; set; } = 200.0m;
    public string AdminEasyPaisaNumber { get; set; } = "0300-1234567";
    public string AdminAccountTitle { get; set; } = "RideShare.pk Admin";
    public string RechargeInstructions { get; set; } = "Send the amount to this number via EasyPaisa, then enter the details below.";
    public Guid? UpdatedByAdminId { get; set; }
}

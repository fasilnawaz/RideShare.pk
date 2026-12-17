using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class SystemSettings : BaseEntity
{
    public double SearchRadiusKm { get; set; } = 6.0;
    public int DriverOfferTimeoutSeconds { get; set; } = 30;
    public bool WalletEnabled { get; set; } = true;
    public bool WalletEnabledForPassengers { get; set; } = false;
    public bool AdvanceBookingEnabled { get; set; } = false;
    public bool TestingModeEnabled { get; set; } = true;
    public string AdminEasyPaisaNumber { get; set; } = "0300-1234567";
    public string AdminEasyPaisaAccountTitle { get; set; } = "RideShare.pk Administration";
    public decimal DriverCommissionPercent { get; set; } = 5.0m;
    public decimal InitialDriverWalletBalancePkr { get; set; } = 200.0m;
    public decimal PerKmRatePkr { get; set; } = 22.0m;
    public decimal BaseFarePkr { get; set; } = 80.0m;
    public decimal FixedBaseFarePerPersonPkr { get; set; } = 80.0m;
    public decimal MinimumFarePkr { get; set; } = 80.0m;
    public string GoogleMapsApiKey { get; set; } = "AIzaSyC8erWeMNLxxTIitHytWTcO9O2xsuxm5IA";
    public bool PreferGoogleMaps { get; set; } = true;
    public string SosAudioPreset { get; set; } = "voice1";
    public string? CustomSosAudioUrl { get; set; }
    public Guid? UpdatedByAdminId { get; set; }
}

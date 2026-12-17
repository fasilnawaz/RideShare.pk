using RideSharing.Domain.Common;
using RideSharing.Domain.Enums;

namespace RideSharing.Domain.Entities;

/// <summary>
/// Extended profile for users with the Driver role.
/// </summary>
public class DriverProfile : BaseEntity
{
    public Guid UserId { get; set; }
    public User User { get; set; } = null!;

    public string? LicenseNumber { get; set; }
    public DateOnly? LicenseExpiryDate { get; set; }
    public int YearsOfExperience { get; set; }
    public VerificationStatus VerificationStatus { get; set; } = VerificationStatus.Pending;
    public bool IsAvailable { get; set; } = true;  // accepting rides
    public string? Notes { get; set; }

    public string? Bio { get; set; }
    public string? PreferredCorridor { get; set; }
    public GenderPreference AllowedGender { get; set; } = GenderPreference.Any;
    public decimal AverageRating { get; set; } = 0;
    public int TotalRidesCompleted { get; set; } = 0;

    // Driver Settings & Preferences
    public bool ChainOfRequestsEnabled { get; set; } = true;
    public bool RideRequestSoundsEnabled { get; set; } = true;
    public string ThemePreference { get; set; } = "System"; // Off | On | System
    public string NavigationApp { get; set; } = "InApp"; // InApp | GoogleMaps
    public decimal DailyGoal { get; set; } = 2000m;
}

namespace RideSharing.Application.DTOs.Drivers;

public class DriverProfileDto
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string? LicenseNumber { get; set; }
    public DateOnly? LicenseExpiryDate { get; set; }
    public int YearsOfExperience { get; set; }
    public string VerificationStatus { get; set; } = string.Empty;
    public bool IsAvailable { get; set; }
    public string? Notes { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? PhoneNumber { get; set; }
    public string? ProfileImageUrl { get; set; }
    public string? Gender { get; set; }
    public string? Bio { get; set; }
    public string? PreferredCorridor { get; set; }
    public decimal AverageRating { get; set; }
    public int TotalRidesCompleted { get; set; }
    public string? VehicleType { get; set; }
    public string? VehicleRegistrationNumber { get; set; }
    public bool IsVerified { get; set; }
    public bool WomenOnlyPreference { get; set; }
    public string AllowedGender { get; set; } = "Any";
    public bool ChainOfRequestsEnabled { get; set; } = true;
    public bool RideRequestSoundsEnabled { get; set; } = true;
    public string ThemePreference { get; set; } = "System";
    public string NavigationApp { get; set; } = "InApp";
    public decimal DailyGoal { get; set; } = 2000m;
    public DateTime CreatedAt { get; set; }
}

public class DriverSettingsDto
{
    public bool ChainOfRequestsEnabled { get; set; } = true;
    public bool RideRequestSoundsEnabled { get; set; } = true;
    public string ThemePreference { get; set; } = "System";
    public string NavigationApp { get; set; } = "InApp";
    public decimal DailyGoal { get; set; } = 2000m;
    public decimal PlatformFeeRate { get; set; } = 5m;
    public string? VehicleMake { get; set; }
    public string? VehicleModel { get; set; }
    public string? VehicleColor { get; set; }
    public string? VehiclePlate { get; set; }
    public int VehicleSeats { get; set; } = 4;
    public string? ActiveCorridor { get; set; }
}

public class UpdateDriverSettingsRequest
{
    public bool? ChainOfRequestsEnabled { get; set; }
    public bool? RideRequestSoundsEnabled { get; set; }
    public string? ThemePreference { get; set; }
    public string? NavigationApp { get; set; }
    public decimal? DailyGoal { get; set; }
}

public record UpdateDailyGoalRequest(decimal GoalAmount);

public class UpdateDriverProfileRequest
{
    public string? FirstName { get; set; }
    public string? LastName { get; set; }
    public string? Email { get; set; }
    public string? Gender { get; set; }
    public string? LicenseNumber { get; set; }
    public DateOnly? LicenseExpiryDate { get; set; }
    public int YearsOfExperience { get; set; }
    public bool IsAvailable { get; set; } = true;
    public string? Notes { get; set; }
    public string? Bio { get; set; }
    public string? PreferredCorridor { get; set; }
    public string? AllowedGender { get; set; }
    public bool? WomenOnlyPreference { get; set; }
}

public record SetDriverAvailabilityRequest(bool IsAvailable);

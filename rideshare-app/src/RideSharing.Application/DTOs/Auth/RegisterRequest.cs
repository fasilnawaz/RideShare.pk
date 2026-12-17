using RideSharing.Domain.Enums;

namespace RideSharing.Application.DTOs.Auth;

public class RegisterRequest
{
    // Personal Info (Both Passenger & Driver)
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string? WhatsAppNumber { get; set; }
    public string Password { get; set; } = string.Empty;
    public string ConfirmPassword { get; set; } = string.Empty;
    public Gender Gender { get; set; } = Gender.PreferNotToSay;
    public string Role { get; set; } = "Passenger"; // Passenger | Driver

    // Driver Specific: Vehicle Information
    public string? VehicleType { get; set; } // Bike | Rickshaw | Car | Van | Mini Bus | Bus
    public string? VehicleRegistrationNumber { get; set; }
    public string? VehiclePermitNumber { get; set; }

    // Driver Specific: Location
    public string? City { get; set; }
    public string? FullAddress { get; set; }

    // Driver Specific: Identity & Licensing
    public string? CnicNumber { get; set; }
    public string? DrivingLicenseNumber { get; set; }

    // Driver Specific: KYC Document Pictures (< 5 MB each)
    public string? CnicImageBase64 { get; set; }
    public string? CnicFileName { get; set; }
    public string? LicenseImageBase64 { get; set; }
    public string? LicenseFileName { get; set; }
    public string? VehicleDocImageBase64 { get; set; }
    public string? VehicleDocFileName { get; set; }

    // Mobile OTP
    public string? OtpCode { get; set; }
}

public class SendOtpRequest
{
    public string PhoneNumber { get; set; } = string.Empty;
}

public class VerifyOtpRequest
{
    public string PhoneNumber { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
}

public class GoogleAuthRequest
{
    public string IdToken { get; set; } = string.Empty;
}

public class SetupPhoneRequest
{
    public string PhoneNumber { get; set; } = string.Empty;
}

public class VerifyPhoneRequest
{
    public string PhoneNumber { get; set; } = string.Empty;
    public string Otp { get; set; } = string.Empty;
    public string? GoogleId { get; set; }
    public string? Email { get; set; }
    public string? FirstName { get; set; }
    public string? LastName { get; set; }
    public string? Role { get; set; } = "Passenger";
}

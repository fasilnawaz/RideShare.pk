using FluentValidation;
using RideSharing.Application.DTOs.Auth;

namespace RideSharing.Application.Validators;

public class RegisterRequestValidator : AbstractValidator<RegisterRequest>
{
    public RegisterRequestValidator()
    {
        // Personal Info
        RuleFor(x => x.FirstName).NotEmpty().WithMessage("First name is required").MaximumLength(100);
        RuleFor(x => x.LastName).NotEmpty().WithMessage("Last name is required").MaximumLength(100);
        RuleFor(x => x.Email).NotEmpty().WithMessage("Email is required").EmailAddress().WithMessage("A valid email is required");
        
        RuleFor(x => x.PhoneNumber)
            .NotEmpty().WithMessage("Phone number is required")
            .Matches(@"^((\+92)|(0092)|(0))?3[0-9]{9}$").WithMessage("Enter a valid Pakistani mobile number starting with 03 (11 digits total).");

        When(x => !string.IsNullOrEmpty(x.WhatsAppNumber), () =>
        {
            RuleFor(x => x.WhatsAppNumber)
                .Matches(@"^((\+92)|(0092)|(0))?3[0-9]{9}$")
                .WithMessage("WhatsApp number must follow format: 03XXXXXXXXX (11 digits)");
        });

        RuleFor(x => x.Password)
            .NotEmpty().WithMessage("Password is required")
            .MinimumLength(8).WithMessage("Password must be at least 8 characters")
            .Matches("[0-9]").WithMessage("Password must contain at least one number");

        RuleFor(x => x.ConfirmPassword)
            .NotEmpty().WithMessage("Please confirm your password")
            .Equal(x => x.Password).WithMessage("Passwords do not match");

        RuleFor(x => x.Role)
            .Must(r => r is "Passenger" or "Driver")
            .WithMessage("Role must be Passenger or Driver");

        // Driver-specific validation
        When(x => x.Role == "Driver", () =>
        {
            RuleFor(x => x.VehicleType)
                .NotEmpty().WithMessage("Vehicle type is required for drivers");

            RuleFor(x => x.VehicleRegistrationNumber)
                .NotEmpty().WithMessage("Vehicle registration number is required (e.g. ABC-1234)");

            RuleFor(x => x.VehiclePermitNumber)
                .NotEmpty().WithMessage("Vehicle permit number is required");

            RuleFor(x => x.City)
                .NotEmpty().WithMessage("City is required");

            RuleFor(x => x.FullAddress)
                .NotEmpty().WithMessage("Full address is required");

            RuleFor(x => x.CnicNumber)
                .NotEmpty().WithMessage("CNIC number is required")
                .Matches(@"^\d{5}-\d{7}-\d{1}$").WithMessage("CNIC must follow format: XXXXX-XXXXXXX-X");

            RuleFor(x => x.DrivingLicenseNumber)
                .NotEmpty().WithMessage("Driving license number is required");

            RuleFor(x => x.CnicImageBase64)
                .NotEmpty().WithMessage("CNIC picture is required for drivers")
                .Must(BeValidUnder5MbImage).WithMessage("CNIC picture must be a valid image under 5 MB.");

            RuleFor(x => x.LicenseImageBase64)
                .NotEmpty().WithMessage("Driving license picture is required for drivers")
                .Must(BeValidUnder5MbImage).WithMessage("Driving license picture must be a valid image under 5 MB.");

            RuleFor(x => x.VehicleDocImageBase64)
                .NotEmpty().WithMessage("Vehicle document picture is required for drivers")
                .Must(BeValidUnder5MbImage).WithMessage("Vehicle document picture must be a valid image under 5 MB.");
        });
    }

    private static bool BeValidUnder5MbImage(string? dataUrl)
    {
        if (string.IsNullOrWhiteSpace(dataUrl)) return false;
        var base64 = dataUrl;
        var commaIdx = dataUrl.IndexOf(',');
        if (dataUrl.StartsWith("data:", StringComparison.OrdinalIgnoreCase) && commaIdx > 0)
        {
            var header = dataUrl[..commaIdx].ToLowerInvariant();
            if (!header.Contains("image/jpeg") && !header.Contains("image/jpg") &&
                !header.Contains("image/png") && !header.Contains("image/webp"))
                return false;
            base64 = dataUrl[(commaIdx + 1)..];
        }
        try
        {
            var bytes = Convert.FromBase64String(base64);
            return bytes.Length > 0 && bytes.Length < 5 * 1024 * 1024;
        }
        catch
        {
            return false;
        }
    }
}

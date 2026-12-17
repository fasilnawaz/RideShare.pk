using System.Net.Mail;
using System.Text.RegularExpressions;
using FluentValidation;
using RideSharing.Application.DTOs.Auth;

namespace RideSharing.Application.Validators;

public class LoginRequestValidator : AbstractValidator<LoginRequest>
{
    public LoginRequestValidator()
    {
        RuleFor(x => x.Email)
            .NotEmpty().WithMessage("Email or phone number is required.")
            .Must(BeValidEmailOrPhone).WithMessage("Enter a valid email address or mobile number (e.g. 03001234567).");
        RuleFor(x => x.Password).NotEmpty().WithMessage("Password is required.");
    }

    private static bool BeValidEmailOrPhone(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return false;
        var trimmed = value.Trim();
        if (trimmed.Contains('@'))
        {
            return MailAddress.TryCreate(trimmed, out _);
        }

        var digits = Regex.Replace(trimmed, @"[^\d]", "");
        return Regex.IsMatch(digits, @"^(0092|92|0)?3\d{9}$") || Regex.IsMatch(digits, @"^\d{10,15}$");
    }
}

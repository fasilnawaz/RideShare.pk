using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;

namespace RideSharing.Infrastructure.Authentication;

/// <summary>
/// In-memory secure OTP store for mobile registration verification.
/// Stored with SHA-256 hash, expires after 5 minutes.
/// </summary>
public sealed class RegistrationOtpStore
{
    private sealed class OtpEntry
    {
        public required string Phone { get; init; }
        public required string OtpHash { get; init; }
        public required DateTime ExpiresAtUtc { get; init; }
        public int Attempts { get; set; }
    }

    private readonly ConcurrentDictionary<string, OtpEntry> _otpsByPhone = new();
    private const int MaxAttempts = 5;
    private static readonly TimeSpan Ttl = TimeSpan.FromMinutes(5);

    public string GenerateOtp(string phoneNumber, out string plainOtp)
    {
        var normalized = NormalizePhone(phoneNumber);
        plainOtp = RandomNumberGenerator.GetInt32(100000, 1000000).ToString("D6");
        var hash = Hash(normalized, plainOtp);
        _otpsByPhone[normalized] = new OtpEntry
        {
            Phone = normalized,
            OtpHash = hash,
            ExpiresAtUtc = DateTime.UtcNow.Add(Ttl),
            Attempts = 0
        };
        return plainOtp;
    }

    public (bool Ok, string? Error) VerifyOtp(string phoneNumber, string code)
    {
        var normalized = NormalizePhone(phoneNumber);
        if (!_otpsByPhone.TryGetValue(normalized, out var entry))
        {
            return (false, "OTP has expired or was not requested. Please tap Resend OTP.");
        }

        if (DateTime.UtcNow > entry.ExpiresAtUtc)
        {
            _otpsByPhone.TryRemove(normalized, out _);
            return (false, "OTP has expired. Please tap Resend OTP.");
        }

        if (entry.Attempts >= MaxAttempts)
        {
            _otpsByPhone.TryRemove(normalized, out _);
            return (false, "Too many failed attempts. Please request a new OTP.");
        }

        var incoming = (code ?? string.Empty).Trim();
        var hash = Hash(normalized, incoming);

        if (!CryptographicOperations.FixedTimeEquals(
                Encoding.UTF8.GetBytes(hash),
                Encoding.UTF8.GetBytes(entry.OtpHash)))
        {
            entry.Attempts++;
            var remaining = MaxAttempts - entry.Attempts;
            if (remaining <= 0)
            {
                _otpsByPhone.TryRemove(normalized, out _);
                return (false, "Too many failed attempts. Please request a new OTP.");
            }
            return (false, $"Invalid OTP. {remaining} attempt(s) remaining.");
        }

        _otpsByPhone.TryRemove(normalized, out _);
        return (true, null);
    }

    private static string NormalizePhone(string phone)
    {
        var digits = new string((phone ?? string.Empty).Where(char.IsDigit).ToArray());
        if (digits.StartsWith("92") && digits.Length == 12)
        {
            digits = "0" + digits.Substring(2);
        }
        return digits;
    }

    private static string Hash(string phone, string otp)
    {
        var raw = $"{phone}:{otp.Trim()}";
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(raw));
        return Convert.ToHexString(bytes);
    }
}

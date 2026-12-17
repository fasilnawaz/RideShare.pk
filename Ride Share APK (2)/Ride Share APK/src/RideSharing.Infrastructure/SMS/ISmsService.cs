namespace RideSharing.Infrastructure.SMS;

/// <summary>
/// Abstraction for SMS and OTP sending. Supports Mock vs Real SMS gateways.
/// </summary>
public interface ISmsService
{
    Task<bool> SendSmsAsync(string phoneNumber, string message, CancellationToken cancellationToken = default);
    Task<bool> SendOtpAsync(string phoneNumber, string otp, CancellationToken cancellationToken = default);
    bool IsMock { get; }
}

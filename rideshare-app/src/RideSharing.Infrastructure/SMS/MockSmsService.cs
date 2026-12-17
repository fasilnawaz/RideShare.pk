using Microsoft.Extensions.Logging;

namespace RideSharing.Infrastructure.SMS;

public class MockSmsService : ISmsService
{
    private readonly ILogger<MockSmsService> _logger;

    public MockSmsService(ILogger<MockSmsService> logger)
    {
        _logger = logger;
    }

    public bool IsMock => true;

    public Task<bool> SendSmsAsync(string phoneNumber, string message, CancellationToken cancellationToken = default)
    {
        _logger.LogInformation("[Mock SMS] To: {PhoneNumber} | Message: {Message}", phoneNumber, message);
        return Task.FromResult(true);
    }

    public Task<bool> SendOtpAsync(string phoneNumber, string otp, CancellationToken cancellationToken = default)
    {
        var message = $"Your RideShare.pk verification code is: {otp}. Valid for 5 minutes.";
        _logger.LogInformation("[Mock SMS OTP] >>> To: {PhoneNumber} | Code: {Otp} | Message: {Message} <<<", phoneNumber, otp, message);
        return Task.FromResult(true);
    }
}

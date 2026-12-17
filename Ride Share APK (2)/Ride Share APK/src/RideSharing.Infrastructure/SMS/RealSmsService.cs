using System.Net.Http.Headers;
using System.Text;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace RideSharing.Infrastructure.SMS;

public class RealSmsService : ISmsService
{
    private readonly HttpClient _httpClient;
    private readonly SmsSettings _settings;
    private readonly ILogger<RealSmsService> _logger;

    public RealSmsService(
        HttpClient httpClient,
        IOptions<SmsSettings> settings,
        ILogger<RealSmsService> logger)
    {
        _httpClient = httpClient;
        _settings = settings.Value;
        _logger = logger;
    }

    public bool IsMock => false;

    public async Task<bool> SendSmsAsync(string phoneNumber, string message, CancellationToken cancellationToken = default)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(_settings.AccountSid) || string.IsNullOrWhiteSpace(_settings.AuthToken))
            {
                _logger.LogWarning("[Real SMS] Missing Twilio credentials. Falling back to log-only.");
                _logger.LogInformation("[Real SMS Simulated] To: {PhoneNumber} | Message: {Message}", phoneNumber, message);
                return true;
            }

            var requestUri = $"https://api.twilio.com/2010-04-01/Accounts/{_settings.AccountSid}/Messages.json";
            var authBytes = Encoding.ASCII.GetBytes($"{_settings.AccountSid}:{_settings.AuthToken}");
            var basicAuth = Convert.ToBase64String(authBytes);

            using var request = new HttpRequestMessage(HttpMethod.Post, requestUri);
            request.Headers.Authorization = new AuthenticationHeaderValue("Basic", basicAuth);

            var formContent = new FormUrlEncodedContent(new[]
            {
                new KeyValuePair<string, string>("To", phoneNumber),
                new KeyValuePair<string, string>("From", _settings.FromNumber),
                new KeyValuePair<string, string>("Body", message)
            });
            request.Content = formContent;

            var response = await _httpClient.SendAsync(request, cancellationToken);
            if (response.IsSuccessStatusCode)
            {
                _logger.LogInformation("[Real SMS] Successfully sent SMS to {PhoneNumber}", phoneNumber);
                return true;
            }

            var errorBody = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogError("[Real SMS] Failed to send SMS to {PhoneNumber}. Status: {Status}, Error: {Error}",
                phoneNumber, response.StatusCode, errorBody);
            return false;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "[Real SMS] Exception occurred while sending SMS to {PhoneNumber}", phoneNumber);
            return false;
        }
    }

    public async Task<bool> SendOtpAsync(string phoneNumber, string otp, CancellationToken cancellationToken = default)
    {
        var message = $"Your RideShare.pk verification code is: {otp}. Valid for 5 minutes.";
        return await SendSmsAsync(phoneNumber, message, cancellationToken);
    }
}

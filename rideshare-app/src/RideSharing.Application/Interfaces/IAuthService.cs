using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Auth;

namespace RideSharing.Application.Interfaces;

public interface IAuthService
{
    Task<ApiResponse<AuthResponse>> RegisterAsync(RegisterRequest request, string? ipAddress = null);
    Task<ApiResponse<AuthResponse>> LoginAsync(LoginRequest request, string? ipAddress = null);
    Task<ApiResponse<AuthResponse>> RefreshTokenAsync(RefreshTokenRequest request, string? ipAddress = null);
    Task<ApiResponse> RevokeTokenAsync(string refreshToken, string? ipAddress = null);
    Task<ApiResponse<string>> SendRegistrationOtpAsync(string phoneNumber);
    Task<ApiResponse<bool>> VerifyRegistrationOtpAsync(string phoneNumber, string code);
    Task<ApiResponse<object>> GoogleAuthAsync(GoogleAuthRequest request, string? ipAddress = null);
    Task<ApiResponse<string>> SetupPhoneAsync(string phoneNumber);
    Task<ApiResponse<AuthResponse>> VerifyPhoneAsync(VerifyPhoneRequest request, string? ipAddress = null);
    Task<ApiResponse<string>> SendPasswordResetOtpAsync(string identifier);
    Task<ApiResponse> ResetPasswordAsync(string identifier, string otpCode, string newPassword);
}

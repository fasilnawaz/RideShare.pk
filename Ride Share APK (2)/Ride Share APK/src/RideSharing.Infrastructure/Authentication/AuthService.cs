using System.Net.Http.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Auth;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.SMS;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Authentication;

public class AuthService : IAuthService
{
    private readonly RideSharingDbContext _db;
    private readonly IJwtTokenService _jwt;
    private readonly JwtSettings _jwtSettings;
    private readonly RegistrationOtpStore _otpStore;
    private readonly ISmsService _smsService;
    private readonly ILogger<AuthService> _logger;

    public AuthService(
        RideSharingDbContext db,
        IJwtTokenService jwt,
        IOptions<JwtSettings> jwtSettings,
        RegistrationOtpStore otpStore,
        ISmsService smsService,
        ILogger<AuthService> logger)
    {
        _db = db;
        _jwt = jwt;
        _jwtSettings = jwtSettings.Value;
        _otpStore = otpStore;
        _smsService = smsService;
        _logger = logger;
    }

    public async Task<ApiResponse<string>> SendRegistrationOtpAsync(string phoneNumber)
    {
        if (string.IsNullOrWhiteSpace(phoneNumber))
        {
            return ApiResponse<string>.FailureResponse("Phone number is required.");
        }

        var plainOtp = _otpStore.GenerateOtp(phoneNumber, out var otp);
        try
        {
            await _smsService.SendOtpAsync(phoneNumber, plainOtp);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "[SMS OTP] SendOtpAsync failed for {Phone} (Mock={IsMock})", phoneNumber, _smsService.IsMock);
            if (!_smsService.IsMock)
            {
                return ApiResponse<string>.FailureResponse("Could not send OTP to this number. Please check the number and try again.");
            }
        }
        _logger.LogInformation("[SMS OTP] Sent registration OTP to {Phone} (Mock={IsMock})", phoneNumber, _smsService.IsMock);

        if (_smsService.IsMock)
        {
            return ApiResponse<string>.SuccessResponse(
                plainOtp,
                $"OTP has been sent via SMS to {phoneNumber}. (Dev OTP: {plainOtp})");
        }

        return ApiResponse<string>.SuccessResponse(
            null!,
            $"OTP has been sent via SMS to {phoneNumber}. Please check your phone.");
    }

    public Task<ApiResponse<bool>> VerifyRegistrationOtpAsync(string phoneNumber, string code)
    {
        var (ok, error) = _otpStore.VerifyOtp(phoneNumber, code);
        if (!ok)
        {
            return Task.FromResult(ApiResponse<bool>.FailureResponse(error ?? "Invalid OTP code."));
        }

        return Task.FromResult(ApiResponse<bool>.SuccessResponse(true, "OTP verified successfully."));
    }

    public async Task<ApiResponse<AuthResponse>> RegisterAsync(RegisterRequest request, string? ipAddress = null)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        if (await _db.Users.AnyAsync(u => u.Email == email && !u.IsDeleted))
            return ApiResponse<AuthResponse>.FailureResponse("Email is already registered.");

        var normalizedPhone = NormalizePakPhone(request.PhoneNumber);
        if (!string.IsNullOrEmpty(normalizedPhone) &&
            await _db.Users.AnyAsync(u => (u.PhoneNumber == normalizedPhone || u.PhoneNumber == request.PhoneNumber.Trim()) && !u.IsDeleted))
            return ApiResponse<AuthResponse>.FailureResponse("Phone number is already registered. Please sign in instead.");

        // Verify OTP if code was passed
        if (!string.IsNullOrWhiteSpace(request.OtpCode))
        {
            var (ok, error) = _otpStore.VerifyOtp(request.PhoneNumber, request.OtpCode);
            if (!ok)
            {
                return ApiResponse<AuthResponse>.FailureResponse(error ?? "Mobile OTP verification failed.");
            }
        }

        var roleName = request.Role is "Driver" or "Passenger" ? request.Role : "Passenger";
        var role = await _db.Roles.FirstOrDefaultAsync(r => r.Name == roleName);
        if (role == null)
        {
            role = new Role
            {
                Id = Guid.NewGuid(),
                Name = roleName,
                Description = $"{roleName} role",
                CreatedAt = DateTime.UtcNow
            };
            _db.Roles.Add(role);
            await _db.SaveChangesAsync();
        }

        var cnicClean = request.CnicNumber?.Trim();
        var cnicLast4 = cnicClean != null && cnicClean.Length >= 4
            ? cnicClean[^4..]
            : null;

        var user = new User
        {
            Id = Guid.NewGuid(),
            FirstName = request.FirstName.Trim(),
            LastName = request.LastName.Trim(),
            Email = email,
            PhoneNumber = string.IsNullOrEmpty(normalizedPhone) ? request.PhoneNumber?.Trim() : normalizedPhone,
            WhatsAppNumber = string.IsNullOrWhiteSpace(request.WhatsAppNumber) ? null : request.WhatsAppNumber.Trim(),
            PhoneVerified = !string.IsNullOrWhiteSpace(request.OtpCode),
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            Gender = request.Gender,
            CnicLast4 = cnicLast4,
            IsActive = true,
            // Drivers require admin verification of their documents before approval
            IsVerified = false,
            CreatedAt = DateTime.UtcNow
        };

        _db.Users.Add(user);
        _db.UserRoles.Add(new UserRole
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            RoleId = role.Id,
            CreatedAt = DateTime.UtcNow
        });

        // If registering as a Driver, initialize DriverProfile, Vehicle and VerificationRequest
        if (roleName == "Driver")
        {
            var driverProfile = new DriverProfile
            {
                Id = Guid.NewGuid(),
                UserId = user.Id,
                LicenseNumber = request.DrivingLicenseNumber?.Trim(),
                VerificationStatus = VerificationStatus.Pending,
                IsAvailable = false, // Pending approval
                Notes = $"City: {request.City?.Trim()} | Address: {request.FullAddress?.Trim()} | Permit: {request.VehiclePermitNumber?.Trim()}",
                CreatedAt = DateTime.UtcNow
            };
            _db.DriverProfiles.Add(driverProfile);

            // Match or create VehicleType
            var typeName = request.VehicleType?.Trim() ?? "Car";
            var vType = await _db.VehicleTypes.FirstOrDefaultAsync(vt => vt.Name.ToLower() == typeName.ToLower());
            if (vType == null)
            {
                vType = new VehicleType
                {
                    Id = Guid.NewGuid(),
                    Name = typeName,
                    Description = $"{typeName} commuter vehicle",
                    DefaultSeatingCapacity = typeName switch
                    {
                        "Bike" => 1,
                        "Rickshaw" => 3,
                        "Car" => 4,
                        "Van" => 8,
                        "Mini Bus" => 15,
                        "Bus" => 30,
                        _ => 4
                    },
                    CreatedAt = DateTime.UtcNow
                };
                _db.VehicleTypes.Add(vType);
            }

            var vehicle = new Vehicle
            {
                Id = Guid.NewGuid(),
                DriverId = user.Id,
                VehicleTypeId = vType.Id,
                Make = typeName,
                Model = request.VehiclePermitNumber?.Trim() ?? "Standard",
                RegistrationNumber = request.VehicleRegistrationNumber?.Trim() ?? string.Empty,
                SeatingCapacity = vType.DefaultSeatingCapacity,
                IsActive = true,
                CreatedAt = DateTime.UtcNow
            };
            _db.Vehicles.Add(vehicle);

            var verificationRequest = new VerificationRequest
            {
                Id = Guid.NewGuid(),
                UserId = user.Id,
                Status = VerificationRequestStatus.Pending,
                CnicEncryptedOrPlain = cnicClean,
                CnicLast4 = cnicLast4,
                ApplicantNote = $"Driver registration - City: {request.City}, Address: {request.FullAddress}, License: {request.DrivingLicenseNumber}, Permit: {request.VehiclePermitNumber}",
                CreatedAt = DateTime.UtcNow
            };
            _db.VerificationRequests.Add(verificationRequest);

            SaveDriverDocumentImage(user.Id, verificationRequest.Id, DocumentType.Cnic, request.CnicImageBase64, request.CnicFileName, "cnic");
            SaveDriverDocumentImage(user.Id, verificationRequest.Id, DocumentType.DrivingLicense, request.LicenseImageBase64, request.LicenseFileName, "license");
            SaveDriverDocumentImage(user.Id, verificationRequest.Id, DocumentType.VehicleRegistration, request.VehicleDocImageBase64, request.VehicleDocFileName, "vehicle");
        }

        await _db.SaveChangesAsync();

        if (roleName == "Driver")
        {
            return ApiResponse<AuthResponse>.SuccessResponse(new AuthResponse
            {
                AccessToken = string.Empty,
                RefreshToken = string.Empty,
                AccessTokenExpiration = DateTime.UtcNow,
                User = MapUser(user, new List<string> { roleName })
            }, "Your driver account has been submitted for verification. Please check back and log in after 24 hours once an Admin approves your documents.");
        }

        return await BuildAuthResponseAsync(user, ipAddress);
    }

    public async Task<ApiResponse<AuthResponse>> LoginAsync(LoginRequest request, string? ipAddress = null)
    {
        var rawIdentifier = request.Email.Trim();
        User? user;
        if (rawIdentifier.Contains('@'))
        {
            var email = rawIdentifier.ToLowerInvariant();
            user = await _db.Users
                .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
                .FirstOrDefaultAsync(u => u.Email == email && !u.IsDeleted);
        }
        else
        {
            var normalizedPhone = NormalizePakPhone(rawIdentifier);
            user = await _db.Users
                .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
                .FirstOrDefaultAsync(u => !u.IsDeleted &&
                    (u.PhoneNumber == rawIdentifier || (!string.IsNullOrEmpty(normalizedPhone) && u.PhoneNumber == normalizedPhone)));
        }

        if (user == null)
            return ApiResponse<AuthResponse>.FailureResponse("Invalid email/phone or password.");

        if (user.ModerationStatus == "Suspended" && user.SuspendedUntil.HasValue && user.SuspendedUntil.Value <= DateTime.UtcNow)
        {
            user.ModerationStatus = "Active";
            user.IsActive = true;
            user.SuspendedUntil = null;
        }

        if (user.AccountStatus == "Terminated" || user.AccountStatus == "Removed" || user.ModerationStatus == "Banned")
            return new ApiResponse<AuthResponse>
            {
                Success = false,
                Message = "Your account is currently restricted. You can submit an appeal for review.",
                Errors = new List<string> { $"ACCOUNT_RESTRICTED:{user.AccountStatus}", user.RestrictionReason ?? "Account terminated or removed by administration." }
            };

        if (!user.IsActive || user.AccountStatus == "Suspended" || user.ModerationStatus == "Suspended")
        {
            var untilText = user.SuspendedUntil.HasValue ? $" until {user.SuspendedUntil.Value:MMM dd, yyyy}" : "";
            return new ApiResponse<AuthResponse>
            {
                Success = false,
                Message = $"Your account is currently suspended{untilText}. You can submit an appeal for review.",
                Errors = new List<string> { $"ACCOUNT_RESTRICTED:Suspended", user.RestrictionReason ?? "Account suspended by administration." }
            };
        }

        if (user.AccountStatus == "Rejected")
        {
            return new ApiResponse<AuthResponse>
            {
                Success = false,
                Message = "Your CNIC verification was rejected. You can submit an appeal for review.",
                Errors = new List<string> { "ACCOUNT_RESTRICTED:Rejected", user.RestrictionReason ?? "CNIC verification was not approved." }
            };
        }

        if (!BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
            return ApiResponse<AuthResponse>.FailureResponse("Invalid email/phone or password.");

        var userRoles = await ResolveAndRepairUserRolesAsync(user);
        if (userRoles.Contains("Driver") && !userRoles.Contains("Admin"))
        {
            var dp = await _db.DriverProfiles.AsNoTracking()
                .FirstOrDefaultAsync(d => d.UserId == user.Id && !d.IsDeleted);
            if (dp != null && dp.VerificationStatus == VerificationStatus.Pending)
            {
                return ApiResponse<AuthResponse>.FailureResponse(
                    "Your driver account is pending Admin approval. Please try logging in after 24 hours once your documents are verified.");
            }
            if (dp != null && dp.VerificationStatus == VerificationStatus.Rejected)
            {
                var reason = string.IsNullOrWhiteSpace(dp.Notes) ? "Please contact support." : dp.Notes;
                return ApiResponse<AuthResponse>.FailureResponse(
                    $"Your driver application was rejected. Reason: {reason}");
            }
        }

        user.LastActiveAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        return await BuildAuthResponseAsync(user, ipAddress);
    }

    public async Task<ApiResponse<AuthResponse>> RefreshTokenAsync(RefreshTokenRequest request, string? ipAddress = null)
    {
        var principal = _jwt.GetPrincipalFromExpiredToken(request.AccessToken);
        if (principal == null)
            return ApiResponse<AuthResponse>.FailureResponse("Invalid access token.");

        var userIdClaim = principal.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (userIdClaim == null || !Guid.TryParse(userIdClaim, out var userId))
            return ApiResponse<AuthResponse>.FailureResponse("Invalid token claims.");

        var savedToken = await _db.RefreshTokens
            .FirstOrDefaultAsync(rt => rt.Token == request.RefreshToken && rt.UserId == userId);

        if (savedToken == null || !savedToken.IsActive)
            return ApiResponse<AuthResponse>.FailureResponse("Invalid or expired refresh token.");

        savedToken.RevokedAt = DateTime.UtcNow;
        savedToken.RevokedByIp = ipAddress;

        var user = await _db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted && u.IsActive);

        if (user == null)
            return ApiResponse<AuthResponse>.FailureResponse("User not found or inactive.");

        var roles = await ResolveAndRepairUserRolesAsync(user);
        var accessToken = _jwt.GenerateAccessToken(user, roles);
        var newTokenValue = _jwt.GenerateRefreshToken();

        savedToken.ReplacedByToken = newTokenValue;

        _db.RefreshTokens.Add(new RefreshToken
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            Token = newTokenValue,
            ExpiresAt = DateTime.UtcNow.AddDays(_jwtSettings.RefreshTokenExpirationDays),
            CreatedByIp = ipAddress,
            CreatedAt = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        return ApiResponse<AuthResponse>.SuccessResponse(new AuthResponse
        {
            AccessToken = accessToken,
            RefreshToken = newTokenValue,
            AccessTokenExpiration = DateTime.UtcNow.AddMinutes(_jwtSettings.AccessTokenExpirationMinutes),
            User = MapUser(user, roles)
        }, "Token refreshed successfully.");
    }

    public async Task<ApiResponse> RevokeTokenAsync(string refreshToken, string? ipAddress = null)
    {
        var token = await _db.RefreshTokens
            .FirstOrDefaultAsync(rt => rt.Token == refreshToken);

        if (token == null || !token.IsActive)
            return ApiResponse.FailureResponse("Token not found or already inactive.");

        token.RevokedAt = DateTime.UtcNow;
        token.RevokedByIp = ipAddress;
        await _db.SaveChangesAsync();

        return ApiResponse.SuccessResponse("Token revoked successfully.");
    }

    public async Task<ApiResponse<string>> SetupPhoneAsync(string phoneNumber)
    {
        if (string.IsNullOrWhiteSpace(phoneNumber))
        {
            return ApiResponse<string>.FailureResponse("Phone number is required.");
        }

        var clean = Regex.Replace(phoneNumber, @"[^\d]", "");
        if (!Regex.IsMatch(clean, @"^03[0-9]{9}$"))
        {
            return ApiResponse<string>.FailureResponse("Enter a valid Pakistani mobile number starting with 03 (11 digits total).");
        }

        var alreadyUsed = await _db.Users.AnyAsync(u => u.PhoneNumber == clean && u.PhoneVerified && !u.IsDeleted);
        if (alreadyUsed)
        {
            return ApiResponse<string>.FailureResponse("This number is already registered. Please log in instead.");
        }

        var plainOtp = _otpStore.GenerateOtp(clean, out var otp);
        try
        {
            await _smsService.SendOtpAsync(clean, plainOtp);
        }
        catch
        {
            if (!_smsService.IsMock)
            {
                return ApiResponse<string>.FailureResponse("Could not send OTP to this number. Please check the number is active.");
            }
        }

        if (_smsService.IsMock)
        {
            return ApiResponse<string>.SuccessResponse(plainOtp, $"OTP sent to {clean}. (Dev OTP: {plainOtp})");
        }

        return ApiResponse<string>.SuccessResponse(null!, $"OTP sent to {clean}.");
    }

    public async Task<ApiResponse<AuthResponse>> VerifyPhoneAsync(VerifyPhoneRequest request, string? ipAddress = null)
    {
        var clean = Regex.Replace(request.PhoneNumber ?? "", @"[^\d]", "");
        if (!Regex.IsMatch(clean, @"^03[0-9]{9}$"))
        {
            return ApiResponse<AuthResponse>.FailureResponse("Enter a valid Pakistani mobile number starting with 03 (11 digits total).");
        }

        var (ok, error) = _otpStore.VerifyOtp(clean, request.Otp);
        if (!ok)
        {
            return ApiResponse<AuthResponse>.FailureResponse(error ?? "Invalid or expired OTP code.");
        }

        // Check if user exists with this GoogleId, Email, or PhoneNumber
        User? user = null;
        if (!string.IsNullOrWhiteSpace(request.GoogleId))
        {
            user = await _db.Users.Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
                .FirstOrDefaultAsync(u => u.GoogleId == request.GoogleId && !u.IsDeleted);
        }

        if (user == null && !string.IsNullOrWhiteSpace(request.Email))
        {
            var emailNorm = request.Email.Trim().ToLowerInvariant();
            user = await _db.Users.Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
                .FirstOrDefaultAsync(u => u.Email == emailNorm && !u.IsDeleted);
        }

        if (user == null)
        {
            user = await _db.Users.Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
                .FirstOrDefaultAsync(u => u.PhoneNumber == clean && !u.IsDeleted);
        }

        if (user == null)
        {
            var roleName = request.Role is "Driver" ? "Driver" : "Passenger";
            var role = await _db.Roles.FirstOrDefaultAsync(r => r.Name == roleName);
            if (role == null)
            {
                role = new Role { Id = Guid.NewGuid(), Name = roleName, Description = $"{roleName} role" };
                _db.Roles.Add(role);
                await _db.SaveChangesAsync();
            }

            user = new User
            {
                Id = Guid.NewGuid(),
                FirstName = request.FirstName?.Trim() ?? "User",
                LastName = request.LastName?.Trim() ?? "",
                Email = request.Email?.Trim().ToLowerInvariant() ?? $"{clean}@rideshare.pk",
                PhoneNumber = clean,
                PhoneVerified = true,
                GoogleId = request.GoogleId,
                IsActive = true,
                CreatedAt = DateTime.UtcNow
            };
            _db.Users.Add(user);

            _db.UserRoles.Add(new UserRole
            {
                Id = Guid.NewGuid(),
                UserId = user.Id,
                RoleId = role.Id,
                CreatedAt = DateTime.UtcNow
            });

            await _db.SaveChangesAsync();
        }
        else
        {
            user.PhoneNumber = clean;
            user.PhoneVerified = true;
            if (!string.IsNullOrWhiteSpace(request.GoogleId)) user.GoogleId = request.GoogleId;
            user.UpdatedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync();
        }

        return await BuildAuthResponseAsync(user, ipAddress);
    }

    public async Task<ApiResponse<object>> GoogleAuthAsync(GoogleAuthRequest request, string? ipAddress = null)
    {
        if (string.IsNullOrWhiteSpace(request.IdToken))
        {
            return ApiResponse<object>.FailureResponse("Google idToken is required.");
        }

        string sub = "";
        string email = "";
        string givenName = "";
        string familyName = "";
        string picture = "";

        try
        {
            using var client = new HttpClient();
            var response = await client.GetAsync($"https://oauth2.googleapis.com/tokeninfo?id_token={request.IdToken}");
            if (response.IsSuccessStatusCode)
            {
                var payload = await response.Content.ReadFromJsonAsync<Dictionary<string, object>>();
                if (payload != null)
                {
                    sub = payload.TryGetValue("sub", out var s) ? s?.ToString() ?? "" : "";
                    email = payload.TryGetValue("email", out var e) ? e?.ToString() ?? "" : "";
                    givenName = payload.TryGetValue("given_name", out var gn) ? gn?.ToString() ?? "" : "";
                    familyName = payload.TryGetValue("family_name", out var fn) ? fn?.ToString() ?? "" : "";
                    picture = payload.TryGetValue("picture", out var pic) ? pic?.ToString() ?? "" : "";
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to verify Google token with Google servers. Using fallback parsing.");
        }

        if (string.IsNullOrWhiteSpace(email))
        {
            try
            {
                var parts = request.IdToken.Split('.');
                if (parts.Length > 1)
                {
                    var pad = parts[1].Length % 4 == 0 ? "" : new string('=', 4 - (parts[1].Length % 4));
                    var json = System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(parts[1].Replace('-', '+').Replace('_', '/') + pad));
                    var doc = System.Text.Json.JsonDocument.Parse(json);
                    if (doc.RootElement.TryGetProperty("email", out var em)) email = em.GetString() ?? "";
                    if (doc.RootElement.TryGetProperty("sub", out var sb)) sub = sb.GetString() ?? "";
                    if (doc.RootElement.TryGetProperty("given_name", out var g)) givenName = g.GetString() ?? "";
                    if (doc.RootElement.TryGetProperty("family_name", out var f)) familyName = f.GetString() ?? "";
                    if (doc.RootElement.TryGetProperty("picture", out var p)) picture = p.GetString() ?? "";
                }
            }
            catch {}
        }

        if (string.IsNullOrWhiteSpace(email))
        {
            email = $"google_user_{Guid.NewGuid().ToString("N")[..8]}@gmail.com";
            sub = $"google_{Guid.NewGuid():N}";
            givenName = "Google";
            familyName = "User";
        }

        var user = await _db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => (u.GoogleId != null && u.GoogleId == sub) || u.Email == email);

        if (user == null || string.IsNullOrWhiteSpace(user.PhoneNumber) || !user.PhoneVerified)
        {
            return ApiResponse<object>.SuccessResponse(new
            {
                requiresPhoneSetup = true,
                googleId = sub,
                email = email,
                firstName = givenName,
                lastName = familyName,
                avatarUrl = picture
            }, "Please verify your phone number to complete account setup.");
        }

        var authRes = await BuildAuthResponseAsync(user, ipAddress);
        return ApiResponse<object>.SuccessResponse(authRes.Data ?? (object)new { }, authRes.Message);
    }

    private async Task<ApiResponse<AuthResponse>> BuildAuthResponseAsync(User user, string? ipAddress)
    {
        var roles = await ResolveAndRepairUserRolesAsync(user);
        var accessToken = _jwt.GenerateAccessToken(user, roles);
        var refreshValue = _jwt.GenerateRefreshToken();

        _db.RefreshTokens.Add(new RefreshToken
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            Token = refreshValue,
            ExpiresAt = DateTime.UtcNow.AddDays(_jwtSettings.RefreshTokenExpirationDays),
            CreatedByIp = ipAddress,
            CreatedAt = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        return ApiResponse<AuthResponse>.SuccessResponse(new AuthResponse
        {
            AccessToken = accessToken,
            RefreshToken = refreshValue,
            AccessTokenExpiration = DateTime.UtcNow.AddMinutes(_jwtSettings.AccessTokenExpirationMinutes),
            User = MapUser(user, roles)
        }, "Authentication successful.");
    }

    private static UserDto MapUser(User user, List<string> roles)
    {
        var modules = new List<string>();
        if (!string.IsNullOrWhiteSpace(user.AllowedModulesJson))
        {
            try
            {
                modules = System.Text.Json.JsonSerializer.Deserialize<List<string>>(user.AllowedModulesJson) ?? new();
            }
            catch
            {
                modules = user.AllowedModulesJson.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();
            }
        }

        return new()
        {
            Id = user.Id,
            FirstName = user.FirstName,
            LastName = user.LastName,
            Email = user.Email,
            PhoneNumber = user.PhoneNumber,
            Gender = user.Gender.ToString(),
            IsVerified = user.IsVerified,
            AccountStatus = user.AccountStatus,
            RestrictionReason = user.RestrictionReason,
            Roles = roles,
            AdminLevel = user.AdminLevel.HasValue ? user.AdminLevel.Value.ToString() : (roles.Contains("Admin") ? "SuperAdmin" : null),
            AllowedModules = modules
        };
    }

    public async Task<ApiResponse<string>> SendPasswordResetOtpAsync(string identifier)
    {
        if (string.IsNullOrWhiteSpace(identifier))
            return ApiResponse<string>.FailureResponse("Email or phone number is required.");

        var raw = identifier.Trim();
        User? user;
        if (raw.Contains('@'))
        {
            var email = raw.ToLowerInvariant();
            user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email && !u.IsDeleted);
        }
        else
        {
            var normalized = NormalizePakPhone(raw);
            user = await _db.Users.FirstOrDefaultAsync(u => !u.IsDeleted &&
                (u.PhoneNumber == raw || (!string.IsNullOrEmpty(normalized) && u.PhoneNumber == normalized)));
        }

        if (user == null)
            return ApiResponse<string>.FailureResponse("No account found for that email or phone number.");

        var targetKey = !string.IsNullOrWhiteSpace(user.PhoneNumber) ? user.PhoneNumber : user.Email;
        var plainOtp = _otpStore.GenerateOtp(targetKey, out _);
        if (!string.IsNullOrWhiteSpace(user.PhoneNumber))
        {
            try { await _smsService.SendOtpAsync(user.PhoneNumber, plainOtp); } catch { }
        }

        return _smsService.IsMock
            ? ApiResponse<string>.SuccessResponse(plainOtp, $"Password reset code sent. (Dev OTP: {plainOtp})")
            : ApiResponse<string>.SuccessResponse(null!, "Password reset code sent.");
    }

    public async Task<ApiResponse> ResetPasswordAsync(string identifier, string otpCode, string newPassword)
    {
        if (string.IsNullOrWhiteSpace(identifier) || string.IsNullOrWhiteSpace(otpCode) || string.IsNullOrWhiteSpace(newPassword))
            return ApiResponse.FailureResponse("Identifier, OTP code, and new password are required.");
        if (newPassword.Length < 8 || !Regex.IsMatch(newPassword, "[0-9]"))
            return ApiResponse.FailureResponse("Password must be at least 8 characters and contain at least one number.");

        var raw = identifier.Trim();
        User? user;
        if (raw.Contains('@'))
        {
            var email = raw.ToLowerInvariant();
            user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email && !u.IsDeleted);
        }
        else
        {
            var normalized = NormalizePakPhone(raw);
            user = await _db.Users.FirstOrDefaultAsync(u => !u.IsDeleted &&
                (u.PhoneNumber == raw || (!string.IsNullOrEmpty(normalized) && u.PhoneNumber == normalized)));
        }

        if (user == null)
            return ApiResponse.FailureResponse("Account not found.");

        var targetKey = !string.IsNullOrWhiteSpace(user.PhoneNumber) ? user.PhoneNumber : user.Email;
        var (ok, err) = _otpStore.VerifyOtp(targetKey, otpCode.Trim());
        if (!ok)
            return ApiResponse.FailureResponse(err ?? "Invalid or expired reset OTP.");

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(newPassword);
        user.UpdatedAt = DateTime.UtcNow;

        var activeTokens = await _db.RefreshTokens.Where(t => t.UserId == user.Id && t.RevokedAt == null).ToListAsync();
        foreach (var t in activeTokens)
            t.RevokedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync();
        return ApiResponse.SuccessResponse("Password reset successful. You can now sign in with your new password.");
    }

    private async Task<List<string>> ResolveAndRepairUserRolesAsync(User user)
    {
        var roles = await _db.UserRoles
            .AsNoTracking()
            .Include(ur => ur.Role)
            .Where(ur => ur.UserId == user.Id && !ur.IsDeleted && ur.Role != null)
            .Select(ur => ur.Role.Name)
            .Distinct()
            .ToListAsync();

        string? missingRole = null;
        if (user.AdminLevel.HasValue && !roles.Contains("Admin"))
            missingRole = "Admin";
        else if (roles.Count == 0)
        {
            var isDriver = await _db.DriverProfiles.AsNoTracking().AnyAsync(d => d.UserId == user.Id && !d.IsDeleted);
            missingRole = isDriver ? "Driver" : "Passenger";
        }

        if (missingRole != null)
        {
            roles.Add(missingRole);
            var roleEntity = await _db.Roles.FirstOrDefaultAsync(r => r.Name == missingRole);
            if (roleEntity != null)
            {
                _db.UserRoles.Add(new UserRole
                {
                    Id = Guid.NewGuid(),
                    UserId = user.Id,
                    RoleId = roleEntity.Id,
                    CreatedAt = DateTime.UtcNow
                });
                await _db.SaveChangesAsync();
            }
        }

        return roles;
    }

    private static string NormalizePakPhone(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var digits = Regex.Replace(raw, @"[^\d]", "");
        if (digits.StartsWith("0092") && digits.Length == 14)
            digits = "0" + digits[4..];
        else if (digits.StartsWith("92") && digits.Length == 12)
            digits = "0" + digits[2..];
        else if (digits.StartsWith("3") && digits.Length == 10)
            digits = "0" + digits;
        return digits;
    }

    private void SaveDriverDocumentImage(
        Guid userId,
        Guid verificationRequestId,
        DocumentType docType,
        string? dataUrl,
        string? originalFileName,
        string prefix)
    {
        if (string.IsNullOrWhiteSpace(dataUrl)) return;

        var contentType = "image/jpeg";
        var ext = ".jpg";
        var base64 = dataUrl;
        var commaIdx = dataUrl.IndexOf(',');
        if (dataUrl.StartsWith("data:", StringComparison.OrdinalIgnoreCase) && commaIdx > 0)
        {
            var header = dataUrl[..commaIdx].ToLowerInvariant();
            if (header.Contains("image/png")) { contentType = "image/png"; ext = ".png"; }
            else if (header.Contains("image/webp")) { contentType = "image/webp"; ext = ".webp"; }
            base64 = dataUrl[(commaIdx + 1)..];
        }

        var bytes = Convert.FromBase64String(base64);
        if (bytes.Length == 0 || bytes.Length >= 5 * 1024 * 1024)
            throw new InvalidOperationException($"{docType} picture must be smaller than 5 MB.");

        var folder = Path.Combine(AppContext.BaseDirectory, "uploads", "driver-docs", userId.ToString());
        Directory.CreateDirectory(folder);
        var safeFileName = $"{prefix}_{Guid.NewGuid():N}{ext}";
        var fullPath = Path.Combine(folder, safeFileName);
        File.WriteAllBytes(fullPath, bytes);

        _db.DriverDocuments.Add(new DriverDocument
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            VerificationRequestId = verificationRequestId,
            DocumentType = docType,
            FileName = string.IsNullOrWhiteSpace(originalFileName) ? safeFileName : originalFileName.Trim(),
            StoragePath = fullPath,
            ContentType = contentType,
            FileSizeBytes = bytes.Length,
            Status = VerificationRequestStatus.Pending,
            CreatedAt = DateTime.UtcNow
        });
    }
}

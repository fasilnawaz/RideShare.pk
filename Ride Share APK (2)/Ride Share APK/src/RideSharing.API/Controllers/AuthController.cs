using System.Security.Cryptography;
using System.Text;
using Asp.Versioning;
using FluentValidation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Auth;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/[controller]")]
public class AuthController : ControllerBase
{
    private readonly IAuthService _authService;
    private readonly IValidator<RegisterRequest> _registerValidator;
    private readonly IValidator<LoginRequest> _loginValidator;
    private readonly RideSharingDbContext _db;
    private readonly IWebHostEnvironment _env;

    public AuthController(
        IAuthService authService,
        IValidator<RegisterRequest> registerValidator,
        IValidator<LoginRequest> loginValidator,
        RideSharingDbContext db,
        IWebHostEnvironment env)
    {
        _authService = authService;
        _registerValidator = registerValidator;
        _loginValidator = loginValidator;
        _db = db;
        _env = env;
    }

    [HttpPost("register")]
    [AllowAnonymous]
    public async Task<IActionResult> Register([FromBody] RegisterRequest request)
    {
        if (string.Equals(request.Role, "Passenger", StringComparison.OrdinalIgnoreCase) || string.IsNullOrWhiteSpace(request.Role))
            return BadRequest(ApiResponse<AuthResponse>.FailureResponse("CNIC image upload is required for passenger registration."));

        var validation = await _registerValidator.ValidateAsync(request);
        if (!validation.IsValid)
            return BadRequest(ApiResponse<AuthResponse>.FailureResponse(
                "Validation failed.", validation.Errors.Select(e => e.ErrorMessage).ToList()));

        var result = await _authService.RegisterAsync(request, HttpContext.Connection.RemoteIpAddress?.ToString());
        return result.Success ? Ok(result) : BadRequest(result);
    }

    public class PassengerCnicRegisterForm
    {
        public string FirstName { get; set; } = string.Empty;
        public string LastName { get; set; } = string.Empty;
        public string Email { get; set; } = string.Empty;
        public string? PhoneNumber { get; set; }
        public string Password { get; set; } = string.Empty;
        public string? ConfirmPassword { get; set; }
        public string Gender { get; set; } = "PreferNotToSay";
        public string? CnicNumber { get; set; }
        public IFormFile? CnicFrontImage { get; set; }
        public IFormFile? CnicBackImage { get; set; }
    }

    private static bool IsValidImageMagic(byte[] bytes)
    {
        if (bytes.Length < 12) return false;
        // JPEG
        if (bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF) return true;
        // PNG
        if (bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47) return true;
        // WEBP (RIFF....WEBP)
        if (bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46 &&
            bytes[8] == 0x57 && bytes[9] == 0x45 && bytes[10] == 0x42 && bytes[11] == 0x50) return true;
        return false;
    }

    [HttpPost("register-passenger")]
    [AllowAnonymous]
    [RequestSizeLimit(12_000_000)]
    public async Task<IActionResult> RegisterPassenger([FromForm] PassengerCnicRegisterForm form)
    {
        if (form.CnicFrontImage == null || form.CnicFrontImage.Length == 0)
            return BadRequest(ApiResponse<AuthResponse>.FailureResponse("Please upload a clear photo of your CNIC for account verification."));

        var allowedExt = new[] { ".jpg", ".jpeg", ".png", ".webp" };
        var ext = Path.GetExtension(form.CnicFrontImage.FileName).ToLowerInvariant();
        if (!allowedExt.Contains(ext))
            return BadRequest(ApiResponse<AuthResponse>.FailureResponse("Invalid CNIC file type. Only JPG, PNG, and WEBP images are supported."));
        if (form.CnicFrontImage.Length > 5 * 1024 * 1024)
            return BadRequest(ApiResponse<AuthResponse>.FailureResponse("CNIC image exceeds maximum size of 5 MB."));

        byte[] frontBytes;
        using (var ms = new MemoryStream())
        {
            await form.CnicFrontImage.CopyToAsync(ms);
            frontBytes = ms.ToArray();
        }
        if (!IsValidImageMagic(frontBytes))
            return BadRequest(ApiResponse<AuthResponse>.FailureResponse("Uploaded CNIC file is not a valid readable image."));

        byte[]? backBytes = null;
        string? backExt = null;
        if (form.CnicBackImage != null && form.CnicBackImage.Length > 0)
        {
            backExt = Path.GetExtension(form.CnicBackImage.FileName).ToLowerInvariant();
            if (!allowedExt.Contains(backExt))
                return BadRequest(ApiResponse<AuthResponse>.FailureResponse("Invalid CNIC back image type."));
            if (form.CnicBackImage.Length > 5 * 1024 * 1024)
                return BadRequest(ApiResponse<AuthResponse>.FailureResponse("CNIC back image exceeds 5 MB."));
            using var msb = new MemoryStream();
            await form.CnicBackImage.CopyToAsync(msb);
            backBytes = msb.ToArray();
            if (!IsValidImageMagic(backBytes))
                return BadRequest(ApiResponse<AuthResponse>.FailureResponse("Uploaded CNIC back file is not a valid image."));
        }

        // Compute protected CNIC hash (from normalized CNIC number if provided, or front image SHA-256)
        string cnicHash;
        string? cnicLast4 = null;
        var normCnic = new string((form.CnicNumber ?? "").Where(char.IsDigit).ToArray());
        if (normCnic.Length >= 4)
        {
            cnicLast4 = normCnic[^4..];
            cnicHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(normCnic)));
        }
        else
        {
            cnicHash = Convert.ToHexString(SHA256.HashData(frontBytes));
        }

        var restrictedDup = await _db.Users.AsNoTracking()
            .AnyAsync(u => !u.IsDeleted && u.CnicHash == cnicHash &&
                           (u.AccountStatus == "Suspended" || u.AccountStatus == "Terminated" || u.AccountStatus == "Removed" || u.ModerationStatus == "Banned"));
        if (restrictedDup)
            return BadRequest(ApiResponse<AuthResponse>.FailureResponse("This CNIC is associated with a restricted or terminated account and cannot be used to register a new account."));

        var regReq = new RegisterRequest
        {
            FirstName = form.FirstName,
            LastName = form.LastName,
            Email = form.Email,
            PhoneNumber = form.PhoneNumber,
            Password = form.Password,
            ConfirmPassword = string.IsNullOrEmpty(form.ConfirmPassword) ? form.Password : form.ConfirmPassword,
            Gender = Enum.TryParse<Gender>(form.Gender, true, out var g) ? g : Gender.PreferNotToSay,
            Role = "Passenger"
        };

        var validation = await _registerValidator.ValidateAsync(regReq);
        if (!validation.IsValid)
            return BadRequest(ApiResponse<AuthResponse>.FailureResponse(
                "Validation failed.", validation.Errors.Select(e => e.ErrorMessage).ToList()));

        var result = await _authService.RegisterAsync(regReq, HttpContext.Connection.RemoteIpAddress?.ToString());
        if (!result.Success || result.Data?.User == null)
            return BadRequest(result);

        var uid = result.Data.User.Id;
        var privateDir = Path.Combine(_env.ContentRootPath, "App_Data", "PrivateCnic", uid.ToString());
        Directory.CreateDirectory(privateDir);

        var frontPath = Path.Combine(privateDir, $"cnic_front{ext}");
        await System.IO.File.WriteAllBytesAsync(frontPath, frontBytes);

        string? backPath = null;
        if (backBytes != null && backExt != null)
        {
            backPath = Path.Combine(privateDir, $"cnic_back{backExt}");
            await System.IO.File.WriteAllBytesAsync(backPath, backBytes);
        }

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == uid);
        if (user != null)
        {
            user.AccountStatus = "PendingVerification";
            user.IsVerified = false;
            user.CnicHash = cnicHash;
            user.CnicLast4 = cnicLast4 ?? user.CnicLast4;
            user.CnicDocumentPath = frontPath;
            user.CnicBackDocumentPath = backPath;
            user.UpdatedAt = DateTime.UtcNow;

            _db.VerificationRequests.Add(new VerificationRequest
            {
                Id = Guid.NewGuid(),
                UserId = uid,
                Status = VerificationRequestStatus.Pending,
                CnicLast4 = cnicLast4,
                ApplicantNote = "Passenger CNIC uploaded at registration",
                CreatedAt = DateTime.UtcNow
            });
            await _db.SaveChangesAsync();

            result.Data.User.AccountStatus = "PendingVerification";
            result.Data.User.IsVerified = false;
        }

        result.Message = "Account created! Your CNIC has been submitted for Admin verification.";
        return Ok(result);
    }

    [HttpPost("send-otp")]
    [AllowAnonymous]
    public async Task<IActionResult> SendOtp([FromBody] SendOtpRequest request)
    {
        var result = await _authService.SendRegistrationOtpAsync(request.PhoneNumber);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("verify-otp")]
    [AllowAnonymous]
    public async Task<IActionResult> VerifyOtp([FromBody] VerifyOtpRequest request)
    {
        var result = await _authService.VerifyRegistrationOtpAsync(request.PhoneNumber, request.Code);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("google")]
    [AllowAnonymous]
    public async Task<IActionResult> GoogleAuth([FromBody] GoogleAuthRequest request)
    {
        var result = await _authService.GoogleAuthAsync(request, HttpContext.Connection.RemoteIpAddress?.ToString());
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("setup-phone")]
    [AllowAnonymous]
    public async Task<IActionResult> SetupPhone([FromBody] SetupPhoneRequest request)
    {
        var result = await _authService.SetupPhoneAsync(request.PhoneNumber);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("verify-phone")]
    [AllowAnonymous]
    public async Task<IActionResult> VerifyPhone([FromBody] VerifyPhoneRequest request)
    {
        var result = await _authService.VerifyPhoneAsync(request, HttpContext.Connection.RemoteIpAddress?.ToString());
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("login")]
    [AllowAnonymous]
    public async Task<IActionResult> Login([FromBody] LoginRequest request)
    {
        var validation = await _loginValidator.ValidateAsync(request);
        if (!validation.IsValid)
            return BadRequest(ApiResponse<AuthResponse>.FailureResponse(
                "Validation failed.", validation.Errors.Select(e => e.ErrorMessage).ToList()));

        var result = await _authService.LoginAsync(request, HttpContext.Connection.RemoteIpAddress?.ToString());
        return result.Success ? Ok(result) : Unauthorized(result);
    }

    [HttpPost("refresh")]
    [AllowAnonymous]
    public async Task<IActionResult> Refresh([FromBody] RefreshTokenRequest request)
    {
        var result = await _authService.RefreshTokenAsync(request, HttpContext.Connection.RemoteIpAddress?.ToString());
        return result.Success ? Ok(result) : Unauthorized(result);
    }

    [HttpPost("revoke")]
    [Authorize]
    public async Task<IActionResult> Revoke([FromBody] RefreshTokenRequest request)
    {
        var result = await _authService.RevokeTokenAsync(request.RefreshToken, HttpContext.Connection.RemoteIpAddress?.ToString());
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("me")]
    [Authorize]
    public IActionResult Me()
    {
        var userId = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        var email = User.FindFirst(System.Security.Claims.ClaimTypes.Email)?.Value;
        var roles = User.FindAll(System.Security.Claims.ClaimTypes.Role).Select(c => c.Value).ToList();
        return Ok(ApiResponse<object>.SuccessResponse(new { UserId = userId, Email = email, Roles = roles }));
    }

    [HttpPost("forgot-password")]
    [AllowAnonymous]
    public async Task<IActionResult> ForgotPassword([FromBody] ForgotPasswordDto body)
    {
        var res = await _authService.SendPasswordResetOtpAsync(body.EmailOrPhone);
        return res.Success ? Ok(res) : BadRequest(res);
    }

    [HttpPost("reset-password")]
    [AllowAnonymous]
    public async Task<IActionResult> ResetPassword([FromBody] ResetPasswordDto body)
    {
        var res = await _authService.ResetPasswordAsync(body.EmailOrPhone, body.OtpCode, body.NewPassword);
        return res.Success ? Ok(res) : BadRequest(res);
    }

    public record ForgotPasswordDto(string EmailOrPhone);
    public record ResetPasswordDto(string EmailOrPhone, string OtpCode, string NewPassword);
}

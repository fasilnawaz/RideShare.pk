using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Domain.Entities;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/appeals")]
public class AppealsController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    public AppealsController(RideSharingDbContext db) => _db = db;

    public class SubmitAppealDto
    {
        public string Email { get; set; } = string.Empty;
        public string Password { get; set; } = string.Empty;
        public string Reason { get; set; } = string.Empty;
        public string? SupportingInfo { get; set; }
    }

    [HttpPost]
    [AllowAnonymous]
    public async Task<IActionResult> Submit([FromBody] SubmitAppealDto body)
    {
        if (string.IsNullOrWhiteSpace(body.Email) || string.IsNullOrWhiteSpace(body.Password) || string.IsNullOrWhiteSpace(body.Reason))
            return BadRequest(ApiResponse<object>.FailureResponse("Email, password, and appeal reason are required."));

        var email = body.Email.Trim().ToLowerInvariant();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email && !u.IsDeleted);
        if (user == null || !BCrypt.Net.BCrypt.Verify(body.Password, user.PasswordHash))
            return Unauthorized(ApiResponse<object>.FailureResponse("Invalid credentials for appeal verification."));

        if (user.AccountStatus == "Active" && user.IsActive && user.ModerationStatus == "Active")
            return BadRequest(ApiResponse<object>.FailureResponse("Your account is already active and does not require an appeal."));

        var vr = await _db.VerificationRequests
            .Where(v => v.UserId == user.Id && !v.IsDeleted)
            .OrderByDescending(v => v.CreatedAt)
            .FirstOrDefaultAsync();

        var refNum = $"APL-{DateTime.UtcNow:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}";
        var appeal = new AccountAppeal
        {
            Id = Guid.NewGuid(),
            ReferenceNumber = refNum,
            UserId = user.Id,
            VerificationRequestId = vr?.Id,
            Reason = body.Reason.Trim(),
            SupportingInfo = body.SupportingInfo?.Trim(),
            Status = "Submitted",
            CreatedAt = DateTime.UtcNow
        };
        _db.AccountAppeals.Add(appeal);
        await _db.SaveChangesAsync();

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            appealId = appeal.Id,
            referenceNumber = appeal.ReferenceNumber,
            status = appeal.Status,
            accountStatus = user.AccountStatus,
            createdAt = appeal.CreatedAt
        }, "Appeal submitted. Your account remains restricted until an Admin reviews your appeal."));
    }

    [HttpGet("status")]
    [AllowAnonymous]
    public async Task<IActionResult> GetStatus([FromQuery] string referenceNumber, [FromQuery] string email)
    {
        if (string.IsNullOrWhiteSpace(referenceNumber) || string.IsNullOrWhiteSpace(email))
            return BadRequest(ApiResponse<object>.FailureResponse("Reference number and email are required."));

        var normEmail = email.Trim().ToLowerInvariant();
        var normRef = referenceNumber.Trim().ToUpperInvariant();
        var appeal = await _db.AccountAppeals
            .Include(a => a.User)
            .Where(a => !a.IsDeleted && a.ReferenceNumber.ToUpper() == normRef && a.User.Email == normEmail)
            .FirstOrDefaultAsync();

        if (appeal == null)
            return NotFound(ApiResponse<object>.FailureResponse("Appeal not found."));

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            referenceNumber = appeal.ReferenceNumber,
            status = appeal.Status,
            accountStatus = appeal.User.AccountStatus,
            adminDecisionNote = appeal.AdminDecisionNote,
            reviewedAt = appeal.ReviewedAt,
            createdAt = appeal.CreatedAt
        }));
    }
}

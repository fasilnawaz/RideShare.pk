using System.Security.Claims;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/admin")]
[Authorize(Roles = "Admin")]
public class AdminPassengerVerificationController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IAuditLogService _audit;
    public AdminPassengerVerificationController(RideSharingDbContext db, IAuditLogService audit)
    {
        _db = db;
        _audit = audit;
    }

    private Guid AdminId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet("passenger-verifications")]
    public async Task<IActionResult> GetPassengerVerifications([FromQuery] string? status = null)
    {
        var passengers = await _db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .Where(u => !u.IsDeleted && u.UserRoles.Any(ur => ur.Role.Name == "Passenger" && !ur.IsDeleted))
            .OrderByDescending(u => u.CreatedAt)
            .ToListAsync();

        if (!string.IsNullOrWhiteSpace(status) && !string.Equals(status, "all", StringComparison.OrdinalIgnoreCase))
            passengers = passengers.Where(u => string.Equals(u.AccountStatus, status, StringComparison.OrdinalIgnoreCase)).ToList();

        var userIds = passengers.Select(p => p.Id).ToList();
        var appeals = await _db.AccountAppeals
            .Where(a => userIds.Contains(a.UserId) && !a.IsDeleted)
            .ToListAsync();

        var list = passengers.Select(p => new
        {
            userId = p.Id,
            fullName = $"{p.FirstName} {p.LastName}".Trim(),
            email = p.Email,
            phoneNumber = p.PhoneNumber,
            registeredAt = p.CreatedAt,
            accountStatus = p.AccountStatus,
            isVerified = p.IsVerified,
            isActive = p.IsActive,
            hasCnicImage = !string.IsNullOrWhiteSpace(p.CnicDocumentPath),
            cnicLast4 = p.CnicLast4,
            restrictionReason = p.RestrictionReason,
            restrictedAt = p.RestrictedAt,
            appealsCount = appeals.Count(a => a.UserId == p.Id)
        }).ToList();

        return Ok(ApiResponse<object>.SuccessResponse(list));
    }

    [HttpGet("passenger-verifications/{userId:guid}/cnic")]
    public async Task<IActionResult> GetCnicImage(Guid userId, [FromQuery] string side = "front")
    {
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);
        if (user == null) return NotFound();

        var path = string.Equals(side, "back", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(user.CnicBackDocumentPath)
            ? user.CnicBackDocumentPath
            : user.CnicDocumentPath;

        if (string.IsNullOrWhiteSpace(path) || !System.IO.File.Exists(path))
            return NotFound(ApiResponse<object>.FailureResponse("CNIC image not found."));

        await _audit.LogAsync(AdminId, "Admin", "ViewedPassengerCnic", "User", userId.ToString(), $"Viewed {side} CNIC image");

        var ext = Path.GetExtension(path).ToLowerInvariant();
        var contentType = ext switch
        {
            ".png" => "image/png",
            ".webp" => "image/webp",
            _ => "image/jpeg"
        };
        var bytes = await System.IO.File.ReadAllBytesAsync(path);
        return File(bytes, contentType);
    }

    public class VerificationDecisionDto
    {
        public string? Reason { get; set; }
    }

    [HttpPost("passenger-verifications/{userId:guid}/approve")]
    public async Task<IActionResult> Approve(Guid userId, [FromBody] VerificationDecisionDto? body = null)
    {
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);
        if (user == null) return NotFound(ApiResponse<object>.FailureResponse("Passenger not found."));

        user.AccountStatus = "Active";
        user.ModerationStatus = "Active";
        user.IsVerified = true;
        user.IsActive = true;
        user.RestrictionReason = null;
        user.RestrictedAt = null;
        user.UpdatedAt = DateTime.UtcNow;

        var vr = await _db.VerificationRequests.Where(v => v.UserId == userId && !v.IsDeleted).OrderByDescending(v => v.CreatedAt).FirstOrDefaultAsync();
        if (vr != null)
        {
            vr.Status = VerificationRequestStatus.Approved;
            vr.ReviewedByAdminId = AdminId;
            vr.ReviewedAt = DateTime.UtcNow;
            vr.AdminNote = body?.Reason ?? "Approved by Admin";
        }

        await _db.SaveChangesAsync();
        await _audit.LogAsync(AdminId, "Admin", "ApprovedPassengerCnic", "User", userId.ToString(), body?.Reason ?? "Approved CNIC verification");
        return Ok(ApiResponse<object>.SuccessResponse(new { userId, accountStatus = user.AccountStatus }, "Passenger CNIC approved and account activated."));
    }

    [HttpPost("passenger-verifications/{userId:guid}/reject")]
    public async Task<IActionResult> Reject(Guid userId, [FromBody] VerificationDecisionDto body)
    {
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);
        if (user == null) return NotFound(ApiResponse<object>.FailureResponse("Passenger not found."));

        user.AccountStatus = "Rejected";
        user.IsVerified = false;
        user.RestrictionReason = string.IsNullOrWhiteSpace(body?.Reason) ? "CNIC image could not be verified." : body.Reason.Trim();
        user.RestrictedAt = DateTime.UtcNow;
        user.TokenVersion += 1;
        user.UpdatedAt = DateTime.UtcNow;

        var vr = await _db.VerificationRequests.Where(v => v.UserId == userId && !v.IsDeleted).OrderByDescending(v => v.CreatedAt).FirstOrDefaultAsync();
        if (vr != null)
        {
            vr.Status = VerificationRequestStatus.Rejected;
            vr.ReviewedByAdminId = AdminId;
            vr.ReviewedAt = DateTime.UtcNow;
            vr.AdminNote = user.RestrictionReason;
        }

        await _db.SaveChangesAsync();
        await _audit.LogAsync(AdminId, "Admin", "RejectedPassengerCnic", "User", userId.ToString(), user.RestrictionReason);
        return Ok(ApiResponse<object>.SuccessResponse(new { userId, accountStatus = user.AccountStatus }, "Passenger CNIC rejected."));
    }

    public class AccountStatusActionDto
    {
        public string Action { get; set; } = string.Empty; // Suspend, Terminate, Remove, Reinstate
        public string? Reason { get; set; }
    }

    [HttpPost("passengers/{userId:guid}/status-action")]
    public async Task<IActionResult> ChangeAccountStatus(Guid userId, [FromBody] AccountStatusActionDto body)
    {
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);
        if (user == null) return NotFound(ApiResponse<object>.FailureResponse("Passenger not found."));

        var act = (body.Action ?? "").Trim();
        var now = DateTime.UtcNow;

        switch (act.ToLowerInvariant())
        {
            case "suspend":
                user.AccountStatus = "Suspended";
                user.ModerationStatus = "Suspended";
                user.IsActive = false;
                user.RestrictionReason = string.IsNullOrWhiteSpace(body.Reason) ? "Suspended by administrator." : body.Reason.Trim();
                user.RestrictedAt = now;
                user.TokenVersion += 1;
                break;
            case "terminate":
                user.AccountStatus = "Terminated";
                user.ModerationStatus = "Banned";
                user.IsActive = false;
                user.RestrictionReason = string.IsNullOrWhiteSpace(body.Reason) ? "Terminated by administrator." : body.Reason.Trim();
                user.RestrictedAt = now;
                user.TokenVersion += 1;
                break;
            case "remove":
            case "deactivate":
                user.AccountStatus = "Removed";
                user.ModerationStatus = "Banned";
                user.IsActive = false;
                user.RestrictionReason = string.IsNullOrWhiteSpace(body.Reason) ? "Account removed/deactivated by administrator." : body.Reason.Trim();
                user.RestrictedAt = now;
                user.TokenVersion += 1;
                break;
            case "reinstate":
                user.AccountStatus = "Active";
                user.ModerationStatus = "Active";
                user.IsActive = true;
                user.IsVerified = true;
                user.RestrictionReason = null;
                user.RestrictedAt = null;
                user.SuspendedUntil = null;
                user.TokenVersion += 1;
                break;
            default:
                return BadRequest(ApiResponse<object>.FailureResponse("Invalid action. Use Suspend, Terminate, Remove, or Reinstate."));
        }

        user.UpdatedAt = now;

        // Revoke all refresh tokens when restricting
        if (user.AccountStatus != "Active")
        {
            var rts = await _db.RefreshTokens.Where(t => t.UserId == userId && t.RevokedAt == null).ToListAsync();
            foreach (var rt in rts)
                rt.RevokedAt = now;
        }

        await _db.SaveChangesAsync();
        await _audit.LogAsync(AdminId, "Admin", $"PassengerStatus_{act}", "User", userId.ToString(), body.Reason ?? user.AccountStatus);

        return Ok(ApiResponse<object>.SuccessResponse(new { userId, accountStatus = user.AccountStatus, isActive = user.IsActive },
            $"Passenger account updated to {user.AccountStatus}."));
    }

    [HttpGet("appeals")]
    public async Task<IActionResult> GetAppeals([FromQuery] string? status = null)
    {
        var q = _db.AccountAppeals
            .Include(a => a.User)
            .Where(a => !a.IsDeleted);
        if (!string.IsNullOrWhiteSpace(status) && !string.Equals(status, "all", StringComparison.OrdinalIgnoreCase))
            q = q.Where(a => a.Status == status);

        var items = await q.OrderByDescending(a => a.CreatedAt)
            .Select(a => new
            {
                id = a.Id,
                referenceNumber = a.ReferenceNumber,
                userId = a.UserId,
                passengerName = $"{a.User.FirstName} {a.User.LastName}".Trim(),
                email = a.User.Email,
                accountStatus = a.User.AccountStatus,
                reason = a.Reason,
                supportingInfo = a.SupportingInfo,
                status = a.Status,
                adminDecisionNote = a.AdminDecisionNote,
                reviewedAt = a.ReviewedAt,
                createdAt = a.CreatedAt
            })
            .ToListAsync();

        return Ok(ApiResponse<object>.SuccessResponse(items));
    }

    public class ReviewAppealDto
    {
        public string Decision { get; set; } = string.Empty; // Approved, Rejected, UnderReview, Closed
        public string? AdminNote { get; set; }
        public bool ReinstateAccount { get; set; } = false;
    }

    [HttpPost("appeals/{id:guid}/review")]
    public async Task<IActionResult> ReviewAppeal(Guid id, [FromBody] ReviewAppealDto body)
    {
        var appeal = await _db.AccountAppeals
            .Include(a => a.User)
            .FirstOrDefaultAsync(a => a.Id == id && !a.IsDeleted);
        if (appeal == null) return NotFound(ApiResponse<object>.FailureResponse("Appeal not found."));

        var dec = (body.Decision ?? "").Trim();
        if (dec != "Approved" && dec != "Rejected" && dec != "UnderReview" && dec != "Closed")
            return BadRequest(ApiResponse<object>.FailureResponse("Decision must be Approved, Rejected, UnderReview, or Closed."));

        var now = DateTime.UtcNow;
        appeal.Status = dec;
        appeal.AdminDecisionNote = body.AdminNote?.Trim();
        appeal.ReviewedByAdminId = AdminId;
        appeal.ReviewedAt = now;
        appeal.UpdatedAt = now;

        if (dec == "Approved" && body.ReinstateAccount)
        {
            appeal.User.AccountStatus = "Active";
            appeal.User.ModerationStatus = "Active";
            appeal.User.IsActive = true;
            appeal.User.IsVerified = true;
            appeal.User.RestrictionReason = null;
            appeal.User.RestrictedAt = null;
            appeal.User.SuspendedUntil = null;
            appeal.User.TokenVersion += 1;
            appeal.User.UpdatedAt = now;
        }

        await _db.SaveChangesAsync();
        await _audit.LogAsync(AdminId, "Admin", $"ReviewAppeal_{dec}", "AccountAppeal", id.ToString(), body.AdminNote ?? dec);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            appealId = appeal.Id,
            status = appeal.Status,
            accountStatus = appeal.User.AccountStatus
        }, $"Appeal marked {appeal.Status}."));
    }
}

using System.Security.Claims;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Domain.Entities;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/support")]
[Authorize]
public class SupportController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IHubContext<RideHub> _hub;

    public SupportController(RideSharingDbContext db, IHubContext<RideHub> hub)
    {
        _db = db;
        _hub = hub;
    }

    private Guid UserId => Guid.Parse(
        User.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? User.FindFirstValue("sub")
        ?? throw new UnauthorizedAccessException());

    public class CreateSupportMessageRequest
    {
        public string? Name { get; set; }
        public string? Phone { get; set; }
        public string? Email { get; set; }
        public string? Subject { get; set; }
        public string? Message { get; set; }
    }

    public class UpdateSupportStatusRequest
    {
        public string Status { get; set; } = "New";
        public string? AdminNotes { get; set; }
    }

    [HttpPost("messages")]
    public async Task<IActionResult> CreateMessage([FromBody] CreateSupportMessageRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.Message) || req.Message.Trim().Length < 20)
            return BadRequest(new { success = false, message = "Message must be at least 20 characters." });

        if (req.Message.Length > 1000)
            return BadRequest(new { success = false, message = "Message cannot exceed 1000 characters." });

        // Anti-spam: max 5 messages per user per hour
        var oneHourAgo = DateTime.UtcNow.AddHours(-1);
        var recentCount = await _db.SupportMessages
            .CountAsync(m => m.UserId == UserId && m.CreatedAt >= oneHourAgo && !m.IsDeleted);

        if (recentCount >= 5)
            return BadRequest(new { success = false, message = "Rate limit exceeded. You can submit up to 5 support messages per hour." });

        var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == UserId);
        var entity = new SupportMessage
        {
            Id = Guid.NewGuid(),
            UserId = UserId,
            UserName = !string.IsNullOrWhiteSpace(req.Name) ? req.Name.Trim() : $"{user?.FirstName} {user?.LastName}".Trim(),
            UserPhone = !string.IsNullOrWhiteSpace(req.Phone) ? req.Phone.Trim() : user?.PhoneNumber ?? "",
            UserEmail = !string.IsNullOrWhiteSpace(req.Email) ? req.Email.Trim() : user?.Email ?? "",
            Subject = !string.IsNullOrWhiteSpace(req.Subject) ? req.Subject.Trim() : "General Inquiry",
            Message = req.Message.Trim(),
            Status = "New",
            CreatedAt = DateTime.UtcNow
        };

        _db.SupportMessages.Add(entity);
        await _db.SaveChangesAsync();

        // Broadcast to Admins and all
        var payload = new
        {
            messageId = entity.Id,
            subject = entity.Subject,
            userName = entity.UserName,
            userPhone = entity.UserPhone,
            createdAt = entity.CreatedAt,
            status = entity.Status
        };
        await _hub.Clients.All.SendAsync("SupportMessageReceived", payload);
        await _hub.Clients.Group("Admins").SendAsync("SupportMessageReceived", payload);

        return Ok(new { success = true, data = entity, message = "Support message sent successfully." });
    }

    [HttpGet("messages/my")]
    public async Task<IActionResult> GetMyMessages()
    {
        var list = await _db.SupportMessages
            .AsNoTracking()
            .Where(m => m.UserId == UserId && !m.IsDeleted)
            .OrderByDescending(m => m.CreatedAt)
            .ToListAsync();

        return Ok(new { success = true, data = list });
    }

    [HttpGet("/api/v{version:apiVersion}/admin/support/messages")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> GetAdminMessages(
        [FromQuery] string? status = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        var q = _db.SupportMessages.AsNoTracking().Where(m => !m.IsDeleted);

        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            q = q.Where(m => m.Status.ToLower() == status.ToLower());
        }

        var total = await q.CountAsync();
        var newCount = await _db.SupportMessages.CountAsync(m => !m.IsDeleted && m.Status == "New");
        var inProgressCount = await _db.SupportMessages.CountAsync(m => !m.IsDeleted && m.Status == "InProgress");
        var resolvedCount = await _db.SupportMessages.CountAsync(m => !m.IsDeleted && m.Status == "Resolved");

        var items = await q
            .OrderByDescending(m => m.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync();

        return Ok(new
        {
            success = true,
            total,
            page,
            pageSize,
            counts = new { all = total, @new = newCount, inProgress = inProgressCount, resolved = resolvedCount },
            data = items
        });
    }

    [HttpPut("/api/v{version:apiVersion}/admin/support/messages/{id:guid}")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> UpdateMessageStatus(Guid id, [FromBody] UpdateSupportStatusRequest req)
    {
        var msg = await _db.SupportMessages.FirstOrDefaultAsync(m => m.Id == id && !m.IsDeleted);
        if (msg == null) return NotFound(new { success = false, message = "Support message not found." });

        msg.Status = req.Status;
        if (!string.IsNullOrWhiteSpace(req.AdminNotes))
        {
            msg.AdminNotes = req.AdminNotes.Trim();
        }
        msg.UpdatedAt = DateTime.UtcNow;

        if (req.Status.Equals("Resolved", StringComparison.OrdinalIgnoreCase))
        {
            msg.ResolvedAt = DateTime.UtcNow;
            msg.ResolvedByAdminId = UserId;
        }

        await _db.SaveChangesAsync();
        return Ok(new { success = true, data = msg, message = "Support ticket updated." });
    }

    [HttpGet("faq")]
    [AllowAnonymous]
    public async Task<IActionResult> GetFaqs()
    {
        var items = await _db.FaqItems
            .Where(f => !f.IsDeleted && f.IsActive)
            .OrderBy(f => f.DisplayOrder)
            .ToListAsync();
        return Ok(ApiResponse<object>.SuccessResponse(items));
    }
}

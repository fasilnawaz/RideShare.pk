using System.Security.Claims;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/admin")]
[Authorize(Policy = "AdminAccess")]
public class AdminSupportSosController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IAuditLogService _audit;
    private readonly IHubContext<RideHub> _hub;

    public AdminSupportSosController(RideSharingDbContext db, IAuditLogService audit, IHubContext<RideHub> hub)
    {
        _db = db;
        _audit = audit;
        _hub = hub;
    }

    private Guid AdminId => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;
    private string ActorName => User.FindFirstValue(ClaimTypes.Name) ?? User.FindFirstValue(ClaimTypes.Email) ?? "Admin";
    private string ActorRole => User.FindFirst("AdminLevel")?.Value ?? "Admin";
    private string? Ip => HttpContext.Connection.RemoteIpAddress?.ToString();

    // =============================================================
    // 7. SOS DETAIL (with ride, driver, passengers, pings & attached chat)
    // =============================================================
    [HttpGet("sos/{id:guid}/detail")]
    [RequireAdminModule("sos_command")]
    public async Task<IActionResult> GetSosDetail(Guid id)
    {
        var sos = await _db.SosAlerts.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id && !s.IsDeleted);
        if (sos == null) return NotFound(ApiResponse<object>.FailureResponse("SOS alert not found."));

        var pings = await _db.SosLocationPings.AsNoTracking()
            .Where(p => p.SosAlertId == id && !p.IsDeleted)
            .OrderByDescending(p => p.CreatedAt)
            .Take(50)
            .Select(p => new { p.Latitude, p.Longitude, p.CreatedAt })
            .ToListAsync();

        object? rideInfo = null;
        var attachedChats = new List<object>();
        if (sos.RideId.HasValue)
        {
            var ride = await _db.Rides.AsNoTracking()
                .Include(r => r.Route)
                .Include(r => r.Participants).ThenInclude(p => p.User)
                .FirstOrDefaultAsync(r => r.Id == sos.RideId.Value);
            if (ride != null)
            {
                rideInfo = new
                {
                    ride.Id,
                    status = ride.Status.ToString(),
                    source = ride.Route?.SourceAddress ?? "",
                    destination = ride.Route?.DestinationAddress ?? "",
                    participants = ride.Participants.Where(p => !p.IsDeleted).Select(p => new
                    {
                        p.UserId,
                        role = p.Role.ToString(),
                        name = p.User != null ? $"{p.User.FirstName} {p.User.LastName}".Trim() : "User",
                        phone = p.User?.PhoneNumber ?? ""
                    }).ToList()
                };
            }

            var chats = await _db.ChatMessages.AsNoTracking()
                .Include(c => c.Sender)
                .Where(c => c.RideId == sos.RideId.Value && !c.IsDeleted)
                .OrderBy(c => c.CreatedAt)
                .Take(50)
                .Select(c => new
                {
                    c.Id,
                    senderName = c.Sender != null ? (c.Sender.FirstName + " " + c.Sender.LastName).Trim() : "User",
                    content = c.Message,
                    c.CreatedAt
                })
                .ToListAsync();
            attachedChats.AddRange(chats);
        }

        return Ok(ApiResponse<object>.SuccessResponse(new { sos, pings, ride = rideInfo, attachedChats }));
    }

    public class SosFalseAlarmDto { public string? Notes { get; set; } }

    [HttpPost("sos/{id:guid}/false-alarm")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("sos_command")]
    public async Task<IActionResult> MarkFalseAlarm(Guid id, [FromBody] SosFalseAlarmDto body)
    {
        var sos = await _db.SosAlerts.FirstOrDefaultAsync(s => s.Id == id && !s.IsDeleted);
        if (sos == null) return NotFound(ApiResponse<object>.FailureResponse("SOS alert not found."));

        var before = new { sos.Status, sos.ResolutionNotes };
        sos.Status = "FalseAlarm";
        sos.ResolvedAt = DateTime.UtcNow;
        sos.ResolvedByAdminId = AdminId;
        sos.ResolutionNotes = body?.Notes ?? "Marked as false alarm by admin";
        await _db.SaveChangesAsync();

        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SosStatusChanged", new { id = sos.Id, status = "FalseAlarm", notes = sos.ResolutionNotes });
        await _audit.LogAsync(AdminId, ActorName, ActorRole, "SosFalseAlarm", "sos_command", "SosAlert", id.ToString(), sos.UserName, before, new { sos.Status, sos.ResolutionNotes }, body?.Notes, Ip);

        return Ok(ApiResponse<object>.SuccessResponse(new { sos.Id, sos.Status }, "SOS marked as false alarm."));
    }

    // =============================================================
    // 8. SUPPORT INBOX WITH 24-HOUR SLA & ASSIGNEE
    // =============================================================
    [HttpGet("support/inbox")]
    [RequireAdminModule("support_faq")]
    public async Task<IActionResult> GetSupportInbox(
        [FromQuery] string? q = null,
        [FromQuery] string? status = null,
        [FromQuery] bool? overdueOnly = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = _db.SupportMessages.AsNoTracking().Where(m => !m.IsDeleted);
        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("All", StringComparison.OrdinalIgnoreCase))
            query = query.Where(m => m.Status == status);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim().ToLower();
            query = query.Where(m => m.UserName.ToLower().Contains(s)
                || m.UserEmail.ToLower().Contains(s)
                || m.UserPhone.Contains(s)
                || m.Subject.ToLower().Contains(s)
                || m.Message.ToLower().Contains(s));
        }

        var now = DateTime.UtcNow;
        var all = await query.OrderByDescending(m => m.CreatedAt).ToListAsync();
        var mapped = all.Select(m =>
        {
            var hoursElapsed = Math.Round((now - m.CreatedAt).TotalHours, 1);
            var isOverdue = m.Status != "Resolved" && hoursElapsed >= 24.0;
            return new
            {
                m.Id,
                m.UserId,
                m.UserName,
                m.UserPhone,
                m.UserEmail,
                m.Subject,
                m.Message,
                m.Status,
                m.AssignedAdminId,
                m.AssignedAdminName,
                m.AdminNotes,
                m.CreatedAt,
                m.ResolvedAt,
                slaHoursElapsed = hoursElapsed,
                isSlaOverdue = isOverdue
            };
        }).AsEnumerable();

        if (overdueOnly == true) mapped = mapped.Where(x => x.isSlaOverdue);

        var list = mapped.ToList();
        var total = list.Count;
        var items = list.Skip((page - 1) * pageSize).Take(pageSize).ToList();

        return Ok(ApiResponse<object>.SuccessResponse(new { items, total, page, pageSize }));
    }

    public class UpdateSupportTicketDto
    {
        public string? Status { get; set; } // New, InProgress, Resolved
        public bool AssignToMe { get; set; }
        public string? AdminNotes { get; set; }
    }

    [HttpPut("support/tickets/{id:guid}/manage")]
    [RequireAdminModule("support_faq")]
    public async Task<IActionResult> ManageSupportTicket(Guid id, [FromBody] UpdateSupportTicketDto body)
    {
        var msg = await _db.SupportMessages.FirstOrDefaultAsync(m => m.Id == id && !m.IsDeleted);
        if (msg == null) return NotFound(ApiResponse<object>.FailureResponse("Support message not found."));

        var before = new { msg.Status, msg.AssignedAdminName, msg.AdminNotes };
        if (!string.IsNullOrWhiteSpace(body.Status))
        {
            msg.Status = body.Status.Trim();
            if (msg.Status == "Resolved")
            {
                msg.ResolvedAt = DateTime.UtcNow;
                msg.ResolvedByAdminId = AdminId;
            }
        }
        if (body.AssignToMe)
        {
            msg.AssignedAdminId = AdminId;
            msg.AssignedAdminName = ActorName;
        }
        if (body.AdminNotes != null) msg.AdminNotes = body.AdminNotes.Trim();

        await _db.SaveChangesAsync();
        await _audit.LogAsync(AdminId, ActorName, ActorRole, "UpdateSupportTicket", "support_faq", "SupportMessage", id.ToString(), msg.Subject, before, new { msg.Status, msg.AssignedAdminName, msg.AdminNotes }, null, Ip);

        return Ok(ApiResponse<object>.SuccessResponse(msg, "Support ticket updated."));
    }
}

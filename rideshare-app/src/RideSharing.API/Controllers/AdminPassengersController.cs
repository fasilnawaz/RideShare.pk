using System.Security.Claims;
using System.Text;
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
[Route("api/v{version:apiVersion}/admin/passengers")]
[Authorize(Policy = "AdminAccess")]
public class AdminPassengersController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IAuditLogService _audit;

    public AdminPassengersController(RideSharingDbContext db, IAuditLogService audit)
    {
        _db = db;
        _audit = audit;
    }

    private Guid AdminId => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;
    private string ActorName => User.FindFirstValue(ClaimTypes.Name) ?? User.FindFirstValue(ClaimTypes.Email) ?? "Admin";
    private string ActorRole => User.FindFirst("AdminLevel")?.Value ?? "Admin";
    private string? Ip => HttpContext.Connection.RemoteIpAddress?.ToString();

    [HttpGet("export")]
    [RequireAdminModule("passengers")]
    public async Task<IActionResult> ExportPassengers(
        [FromQuery] string? q = null,
        [FromQuery] string? status = null,
        [FromQuery] string? city = null,
        [FromQuery] string? gender = null)
    {
        var query = _db.Users.AsNoTracking()
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .Where(u => !u.IsDeleted && u.UserRoles.Any(ur => ur.Role.Name == "Passenger"));

        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim().ToLower();
            query = query.Where(u => (u.FirstName + " " + u.LastName).ToLower().Contains(s)
                || u.Email.ToLower().Contains(s)
                || (u.PhoneNumber != null && u.PhoneNumber.Contains(s)));
        }
        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("All", StringComparison.OrdinalIgnoreCase))
            query = query.Where(u => u.ModerationStatus == status || (status == "Active" && u.IsActive && u.ModerationStatus == "Active") || (status == "Suspended" && !u.IsActive));
        if (!string.IsNullOrWhiteSpace(city) && !city.Equals("All", StringComparison.OrdinalIgnoreCase))
            query = query.Where(u => (u.City != null && u.City.ToLower().Contains(city.ToLower())) || (u.HomeArea != null && u.HomeArea.ToLower().Contains(city.ToLower())));
        if (!string.IsNullOrWhiteSpace(gender) && Enum.TryParse<Gender>(gender, true, out var g))
            query = query.Where(u => u.Gender == g);

        var users = await query.OrderByDescending(u => u.CreatedAt).Take(5000).ToListAsync();
        var sb = new StringBuilder();
        sb.AppendLine("Id,Name,Email,Phone,City,Gender,Status,Joined");
        foreach (var u in users)
        {
            var st = string.IsNullOrWhiteSpace(u.ModerationStatus) ? (u.IsActive ? "Active" : "Suspended") : u.ModerationStatus;
            sb.AppendLine($"\"{u.Id}\",\"{Esc($"{u.FirstName} {u.LastName}".Trim())}\",\"{Esc(u.Email)}\",\"{Esc(u.PhoneNumber)}\",\"{Esc(u.City ?? u.HomeArea)}\",\"{u.Gender}\",\"{st}\",\"{u.CreatedAt:O}\"");
        }
        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"passengers-{DateTime.UtcNow:yyyyMMdd}.csv");
    }

    [HttpGet("{id:guid}")]
    [RequireAdminModule("passengers")]
    public async Task<IActionResult> GetPassengerDetail(Guid id)
    {
        var user = await _db.Users.AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted);
        if (user == null) return NotFound(ApiResponse<object>.FailureResponse("Passenger not found."));

        var emergencyContacts = await _db.EmergencyContacts.AsNoTracking()
            .Where(e => e.UserId == id && !e.IsDeleted)
            .Select(e => new { e.Id, e.Name, e.PhoneNumber, e.Relationship })
            .ToListAsync();

        var participantRides = await _db.RideParticipants.AsNoTracking()
            .Include(p => p.Ride).ThenInclude(r => r!.Route)
            .Where(p => p.UserId == id && p.Role == ParticipantRole.Passenger && !p.IsDeleted && p.Ride != null && !p.Ride.IsDeleted)
            .OrderByDescending(p => p.Ride!.CreatedAt)
            .Take(50)
            .Select(p => new
            {
                id = p.Ride!.Id,
                status = p.Ride.Status.ToString(),
                source = p.Ride.Route != null ? p.Ride.Route.SourceAddress : "",
                destination = p.Ride.Route != null ? p.Ride.Route.DestinationAddress : "",
                fare = p.Ride.FareAmount ?? 0m,
                distanceKm = p.Ride.DistanceKm ?? 0m,
                createdAt = p.Ride.CreatedAt,
                completedAt = p.Ride.CompletedAt
            })
            .ToListAsync();

        var payments = await _db.Payments.AsNoTracking()
            .Where(p => p.PayerUserId == id && !p.IsDeleted)
            .OrderByDescending(p => p.CreatedAt)
            .Take(50)
            .Select(p => new
            {
                p.Id,
                p.RideId,
                p.Amount,
                method = p.Method.ToString(),
                status = p.Status.ToString(),
                p.CreatedAt
            })
            .ToListAsync();

        var reports = await _db.Reports.AsNoTracking()
            .Where(r => !r.IsDeleted && (r.TargetId == id || r.ReporterUserId == id))
            .OrderByDescending(r => r.CreatedAt)
            .Take(30)
            .ToListAsync();

        var sosHistory = await _db.SosAlerts.AsNoTracking()
            .Where(s => s.UserId == id && !s.IsDeleted)
            .OrderByDescending(s => s.CreatedAt)
            .Take(30)
            .Select(s => new { s.Id, s.Status, latitude = s.InitialLatitude, longitude = s.InitialLongitude, routeDescription = s.ResolutionNotes, s.CreatedAt, s.ResolvedAt })
            .ToListAsync();

        var supportMessages = await _db.SupportMessages.AsNoTracking()
            .Where(m => m.UserId == id && !m.IsDeleted)
            .OrderByDescending(m => m.CreatedAt)
            .Take(30)
            .Select(m => new { m.Id, m.Subject, m.Message, m.Status, adminReply = m.AdminNotes, m.CreatedAt })
            .ToListAsync();

        var sessions = await _db.RefreshTokens.AsNoTracking()
            .Where(t => t.UserId == id)
            .OrderByDescending(t => t.CreatedAt)
            .Take(20)
            .Select(t => new { t.Id, t.CreatedAt, t.ExpiresAt, isRevoked = t.RevokedAt != null, t.CreatedByIp })
            .ToListAsync();

        var notes = await _db.AdminNotes.AsNoTracking()
            .Where(n => n.TargetType == "Passenger" && n.TargetId == id && !n.IsDeleted)
            .OrderByDescending(n => n.CreatedAt)
            .ToListAsync();

        var moderations = await _db.UserModerations.AsNoTracking()
            .Where(m => m.UserId == id && !m.IsDeleted)
            .OrderByDescending(m => m.CreatedAt)
            .Take(20)
            .ToListAsync();

        var activeRidesCount = participantRides.Count(r => r.status == "Confirmed" || r.status == "InProgress" || r.status == "DriverArriving");
        var totalSpent = payments.Where(p => p.status == "Completed" || p.status == "Paid").Sum(p => p.Amount);
        if (totalSpent == 0) totalSpent = participantRides.Where(r => r.status == "Completed").Sum(r => r.fare);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            overview = new
            {
                user.Id,
                fullName = $"{user.FirstName} {user.LastName}".Trim(),
                user.Email,
                phoneNumber = user.PhoneNumber ?? "",
                city = user.City ?? user.HomeArea ?? "Islamabad",
                gender = user.Gender.ToString(),
                homeArea = user.HomeArea ?? "",
                workArea = user.WorkArea ?? "",
                user.InstitutionName,
                user.WomenOnlyPreference,
                user.RequireChatRequest,
                user.IsVerified,
                user.IsActive,
                status = string.IsNullOrWhiteSpace(user.ModerationStatus) ? (user.IsActive ? "Active" : "Suspended") : user.ModerationStatus,
                user.SuspendedUntil,
                user.LastActiveAt,
                user.CreatedAt,
                totalSpent,
                activeRidesCount,
                completedRides = participantRides.Count(r => r.status == "Completed"),
                cancelledRides = participantRides.Count(r => r.status == "Cancelled"),
                emergencyContacts,
                commutePattern = new
                {
                    frequentOrigin = participantRides.FirstOrDefault()?.source ?? user.HomeArea ?? "N/A",
                    frequentDestination = participantRides.FirstOrDefault()?.destination ?? user.WorkArea ?? "N/A"
                }
            },
            rides = participantRides,
            payments,
            reports,
            sosHistory,
            supportMessages,
            activity = sessions,
            notes,
            moderations
        }));
    }

    public class ModeratePassengerDto
    {
        public string Status { get; set; } = "Suspended"; // Active, Suspended, Banned
        public string Reason { get; set; } = string.Empty;
        public DateTime? SuspendedUntil { get; set; }
        public bool Force { get; set; }
    }

    [HttpPost("{id:guid}/moderate")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("passengers")]
    public async Task<IActionResult> ModeratePassenger(Guid id, [FromBody] ModeratePassengerDto body)
    {
        if (string.IsNullOrWhiteSpace(body.Reason) || body.Reason.Trim().Length < 3)
            return BadRequest(ApiResponse<object>.FailureResponse("A reason is required."));

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted);
        if (user == null) return NotFound(ApiResponse<object>.FailureResponse("Passenger not found."));

        var targetStatus = body.Status?.Trim() ?? "Suspended";
        if (targetStatus != "Active" && targetStatus != "Suspended" && targetStatus != "Banned")
            return BadRequest(ApiResponse<object>.FailureResponse("Invalid moderation status."));

        if (targetStatus != "Active")
        {
            var hasActiveRide = await _db.RideParticipants.AnyAsync(p =>
                p.UserId == id && !p.IsDeleted && p.Ride != null && !p.Ride.IsDeleted &&
                (p.Ride.Status == RideStatus.Confirmed || p.Ride.Status == RideStatus.InProgress || p.Ride.Status == RideStatus.DriverArriving));
            if (hasActiveRide && !body.Force)
            {
                return Conflict(new
                {
                    success = false,
                    code = "ACTIVE_RIDE_EXISTS",
                    message = "This passenger has an active ride. Confirm with force to proceed."
                });
            }
        }

        var before = new { user.ModerationStatus, user.IsActive, user.SuspendedUntil };
        user.ModerationStatus = targetStatus;
        user.IsActive = targetStatus == "Active";
        user.SuspendedUntil = targetStatus == "Suspended" ? body.SuspendedUntil : null;

        if (targetStatus != "Active")
        {
            var tokens = await _db.RefreshTokens.Where(t => t.UserId == id && t.RevokedAt == null).ToListAsync();
            foreach (var t in tokens) { t.RevokedAt = DateTime.UtcNow; t.RevokedByIp = Ip; }
        }

        _db.UserModerations.Add(new UserModeration
        {
            UserId = id,
            Status = targetStatus,
            Reason = body.Reason.Trim(),
            SuspendedUntil = user.SuspendedUntil,
            AdminId = AdminId,
            AdminName = ActorName,
            CreatedAt = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        await _audit.LogAsync(
            AdminId, ActorName, ActorRole,
            $"Passenger_{targetStatus}", "passengers", "Passenger", id.ToString(),
            $"{user.FirstName} {user.LastName}".Trim(),
            before, new { user.ModerationStatus, user.IsActive, user.SuspendedUntil },
            body.Reason.Trim(), Ip);

        return Ok(ApiResponse<object>.SuccessResponse(new { id, status = targetStatus, user.IsActive, user.SuspendedUntil }, $"Passenger marked as {targetStatus}."));
    }

    public class ReasonOnlyDto { public string Reason { get; set; } = string.Empty; }

    [HttpPost("{id:guid}/revoke-sessions")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("passengers")]
    public async Task<IActionResult> RevokeSessions(Guid id, [FromBody] ReasonOnlyDto body)
    {
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted);
        if (user == null) return NotFound(ApiResponse<object>.FailureResponse("Passenger not found."));

        var tokens = await _db.RefreshTokens.Where(t => t.UserId == id && t.RevokedAt == null).ToListAsync();
        foreach (var t in tokens) { t.RevokedAt = DateTime.UtcNow; t.RevokedByIp = Ip; }
        await _db.SaveChangesAsync();

        await _audit.LogAsync(
            AdminId, ActorName, ActorRole,
            "RevokeSessions", "passengers", "Passenger", id.ToString(),
            $"{user.FirstName} {user.LastName}".Trim(), null, new { revokedCount = tokens.Count },
            body?.Reason ?? "Sessions revoked by admin", Ip);

        return Ok(ApiResponse<object>.SuccessResponse(new { revokedCount = tokens.Count }, "All active sessions revoked."));
    }

    public class AdminNotifyUserDto
    {
        public string Title { get; set; } = string.Empty;
        public string Message { get; set; } = string.Empty;
    }

    [HttpPost("{id:guid}/notify")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("passengers")]
    public async Task<IActionResult> NotifyPassenger(Guid id, [FromBody] AdminNotifyUserDto body)
    {
        if (string.IsNullOrWhiteSpace(body.Message))
            return BadRequest(ApiResponse<object>.FailureResponse("Message is required."));

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted);
        if (user == null) return NotFound(ApiResponse<object>.FailureResponse("Passenger not found."));

        _db.Notifications.Add(new AppNotification
        {
            UserId = id,
            Title = string.IsNullOrWhiteSpace(body.Title) ? "Message from RideShare.pk Admin" : body.Title.Trim(),
            Body = body.Message.Trim(),
            Type = NotificationType.General,
            IsRead = false,
            CreatedAt = DateTime.UtcNow
        });
        await _db.SaveChangesAsync();

        await _audit.LogAsync(AdminId, ActorName, ActorRole, "NotifyPassenger", "passengers", "Passenger", id.ToString(), $"{user.FirstName} {user.LastName}".Trim(), null, new { body.Title, body.Message }, null, Ip);
        return Ok(ApiResponse<object>.SuccessResponse(new { sent = true }, "Notification sent."));
    }

    public class AddAdminNoteDto { public string Content { get; set; } = string.Empty; }

    [HttpPost("{id:guid}/notes")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("passengers")]
    public async Task<IActionResult> AddNote(Guid id, [FromBody] AddAdminNoteDto body)
    {
        if (string.IsNullOrWhiteSpace(body.Content))
            return BadRequest(ApiResponse<object>.FailureResponse("Note content is required."));

        var note = new AdminNote
        {
            TargetType = "Passenger",
            TargetId = id,
            AuthorAdminId = AdminId,
            AuthorName = ActorName,
            Content = body.Content.Trim(),
            CreatedAt = DateTime.UtcNow
        };
        _db.AdminNotes.Add(note);
        await _db.SaveChangesAsync();

        await _audit.LogAsync(AdminId, ActorName, ActorRole, "AddNote", "passengers", "Passenger", id.ToString(), null, null, new { note.Content }, null, Ip);
        return Ok(ApiResponse<object>.SuccessResponse(note, "Note added."));
    }

    private static string Esc(string? s) => (s ?? "").Replace("\"", "\"\"");
}

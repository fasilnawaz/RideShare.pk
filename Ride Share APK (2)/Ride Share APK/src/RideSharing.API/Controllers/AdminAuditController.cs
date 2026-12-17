using System.Security.Claims;
using System.Text;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/admin")]
[Authorize(Policy = "AdminAccess")]
public class AdminAuditController : ControllerBase
{
    private readonly RideSharingDbContext _db;

    public AdminAuditController(RideSharingDbContext db)
    {
        _db = db;
    }

    // =============================================================
    // GET /api/v1/admin/audit-logs (SuperAdmin only, immutable)
    // =============================================================
    [HttpGet("audit-logs")]
    [Authorize(Policy = "AdminSuperOnly")]
    public async Task<IActionResult> GetAuditLogs(
        [FromQuery] string? q = null,
        [FromQuery] string? module = null,
        [FromQuery] Guid? actorId = null,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null,
        [FromQuery] string? sort = "newest",
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = BuildAuditQuery(q, module, actorId, from, to, sort);
        var total = await query.CountAsync();
        var items = await query
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(a => new
            {
                a.Id,
                a.ActorUserId,
                a.ActorName,
                a.ActorRole,
                a.Action,
                a.Module,
                a.TargetType,
                a.TargetId,
                a.TargetLabel,
                a.BeforeJson,
                a.AfterJson,
                a.Reason,
                a.IpAddress,
                a.CreatedAt
            })
            .ToListAsync();

        return Ok(ApiResponse<object>.SuccessResponse(new { items, total, page, pageSize }));
    }

    [HttpGet("audit-logs/export")]
    [Authorize(Policy = "AdminSuperOnly")]
    public async Task<IActionResult> ExportAuditLogs(
        [FromQuery] string? q = null,
        [FromQuery] string? module = null,
        [FromQuery] Guid? actorId = null,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null,
        [FromQuery] string? sort = "newest")
    {
        var items = await BuildAuditQuery(q, module, actorId, from, to, sort).Take(5000).ToListAsync();
        var sb = new StringBuilder();
        sb.AppendLine("Timestamp,Actor,Role,Action,Module,TargetType,TargetId,TargetLabel,Reason,IpAddress");
        foreach (var a in items)
        {
            sb.AppendLine($"\"{a.CreatedAt:O}\",\"{Esc(a.ActorName)}\",\"{Esc(a.ActorRole)}\",\"{Esc(a.Action)}\",\"{Esc(a.Module)}\",\"{Esc(a.TargetType)}\",\"{Esc(a.TargetId)}\",\"{Esc(a.TargetLabel)}\",\"{Esc(a.Reason)}\",\"{Esc(a.IpAddress)}\"");
        }
        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"audit-logs-{DateTime.UtcNow:yyyyMMdd}.csv");
    }

    private IQueryable<Domain.Entities.AuditLog> BuildAuditQuery(
        string? q, string? module, Guid? actorId, DateTime? from, DateTime? to, string? sort)
    {
        var query = _db.AuditLogs.AsNoTracking().Where(a => !a.IsDeleted);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim().ToLower();
            query = query.Where(a =>
                a.ActorName.ToLower().Contains(term) ||
                a.Action.ToLower().Contains(term) ||
                a.Module.ToLower().Contains(term) ||
                (a.TargetLabel != null && a.TargetLabel.ToLower().Contains(term)) ||
                (a.TargetId != null && a.TargetId.ToLower().Contains(term)) ||
                (a.Reason != null && a.Reason.ToLower().Contains(term)));
        }
        if (!string.IsNullOrWhiteSpace(module) && !module.Equals("all", StringComparison.OrdinalIgnoreCase))
            query = query.Where(a => a.Module == module);
        if (actorId.HasValue && actorId.Value != Guid.Empty)
            query = query.Where(a => a.ActorUserId == actorId.Value);
        if (from.HasValue)
            query = query.Where(a => a.CreatedAt >= from.Value);
        if (to.HasValue)
            query = query.Where(a => a.CreatedAt <= to.Value.Date.AddDays(1));

        return sort == "oldest"
            ? query.OrderBy(a => a.CreatedAt)
            : query.OrderByDescending(a => a.CreatedAt);
    }

    // =============================================================
    // GET /api/v1/admin/nav-badges
    // =============================================================
    [HttpGet("nav-badges")]
    public async Task<IActionResult> GetNavBadges()
    {
        var activeSos = await _db.SosAlerts.CountAsync(s => !s.IsDeleted && (s.Status == "Active" || s.Status == "Acknowledged"));
        var openSupport = await _db.SupportMessages.CountAsync(m => !m.IsDeleted && m.Status != "Resolved");
        var pendingApplications = await _db.DriverProfiles.CountAsync(d => !d.IsDeleted && d.VerificationStatus == VerificationStatus.Pending);
        var pendingTopUps = await _db.TopUpRequests.CountAsync(t => !t.IsDeleted && t.Status == TopUpRequestStatus.Pending);
        var openReports = await _db.Reports.CountAsync(r => !r.IsDeleted && (r.Status == "New" || r.Status == "InProgress"));

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            activeSos,
            openSupport,
            pendingApplications,
            pendingTopUps,
            openReports
        }));
    }

    // =============================================================
    // GET /api/v1/admin/global-search?q=
    // =============================================================
    [HttpGet("global-search")]
    public async Task<IActionResult> GlobalSearch([FromQuery] string? q = null)
    {
        if (string.IsNullOrWhiteSpace(q) || q.Trim().Length < 2)
        {
            return Ok(ApiResponse<object>.SuccessResponse(new
            {
                passengers = Array.Empty<object>(),
                drivers = Array.Empty<object>(),
                rides = Array.Empty<object>()
            }));
        }

        var term = q.Trim().ToLower();

        var driverUserIds = await _db.DriverProfiles.AsNoTracking()
            .Where(d => !d.IsDeleted)
            .Select(d => d.UserId)
            .ToListAsync();
        var driverSet = driverUserIds.ToHashSet();

        var matchedUsers = await _db.Users.AsNoTracking()
            .Where(u => !u.IsDeleted && u.AdminLevel == null && (
                (u.FirstName + " " + u.LastName).ToLower().Contains(term) ||
                u.Email.ToLower().Contains(term) ||
                (u.PhoneNumber != null && u.PhoneNumber.ToLower().Contains(term))))
            .Take(20)
            .Select(u => new
            {
                u.Id,
                FullName = (u.FirstName + " " + u.LastName).Trim(),
                u.Email,
                u.PhoneNumber,
                u.ModerationStatus,
                IsDriver = driverSet.Contains(u.Id)
            })
            .ToListAsync();

        var passengers = matchedUsers.Where(u => !u.IsDriver).Take(6).ToList();
        var drivers = matchedUsers.Where(u => u.IsDriver).Take(6).ToList();

        var rides = await _db.Rides.AsNoTracking()
            .Include(r => r.Route)
            .Where(r => !r.IsDeleted && (
                r.Id.ToString().ToLower().Contains(term) ||
                (r.Route != null && (r.Route.SourceAddress.ToLower().Contains(term) || r.Route.DestinationAddress.ToLower().Contains(term)))))
            .OrderByDescending(r => r.CreatedAt)
            .Take(6)
            .Select(r => new
            {
                r.Id,
                Status = r.Status.ToString(),
                Source = r.Route != null ? r.Route.SourceAddress : "",
                Destination = r.Route != null ? r.Route.DestinationAddress : "",
                r.FareAmount,
                r.CreatedAt
            })
            .ToListAsync();

        return Ok(ApiResponse<object>.SuccessResponse(new { passengers, drivers, rides }));
    }

    private static string Esc(string? s) => (s ?? "").Replace("\"", "\"\"");
}

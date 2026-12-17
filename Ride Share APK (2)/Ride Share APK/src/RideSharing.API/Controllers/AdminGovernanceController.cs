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
[Route("api/v{version:apiVersion}/admin")]
[Authorize(Policy = "AdminAccess")]
public class AdminGovernanceController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IAuditLogService _audit;

    public AdminGovernanceController(RideSharingDbContext db, IAuditLogService audit)
    {
        _db = db;
        _audit = audit;
    }

    private Guid AdminId => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;
    private string ActorName => User.FindFirstValue(ClaimTypes.Name) ?? User.FindFirstValue(ClaimTypes.Email) ?? "Admin";
    private string ActorRole => User.FindFirst("AdminLevel")?.Value ?? "Admin";
    private string? Ip => HttpContext.Connection.RemoteIpAddress?.ToString();

    // =============================================================
    // 1. OVERVIEW KPIs + 30-DAY CHARTS + NEEDS ATTENTION
    // =============================================================
    [HttpGet("overview-kpis")]
    [RequireAdminModule("live_operations")]
    public async Task<IActionResult> GetOverviewKpis()
    {
        var now = DateTime.UtcNow;
        var today = now.Date;
        var monthStart = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        var since30d = today.AddDays(-29);

        var totalPassengers = await _db.Users.CountAsync(u => !u.IsDeleted && u.UserRoles.Any(ur => ur.Role.Name == "Passenger"));
        var totalDrivers = await _db.DriverProfiles.CountAsync(d => !d.IsDeleted);
        var onlineDrivers = await _db.DriverProfiles.CountAsync(d => !d.IsDeleted && d.IsAvailable);
        var activeRides = await _db.Rides.CountAsync(r => !r.IsDeleted && (r.Status == RideStatus.Confirmed || r.Status == RideStatus.InProgress || r.Status == RideStatus.DriverArriving));
        var completedToday = await _db.Rides.CountAsync(r => !r.IsDeleted && r.Status == RideStatus.Completed && r.CompletedAt >= today);

        var grossFaresToday = await _db.Rides.Where(r => !r.IsDeleted && r.Status == RideStatus.Completed && r.CompletedAt >= today).SumAsync(r => r.FareAmount ?? 0m);
        var grossFaresMonth = await _db.Rides.Where(r => !r.IsDeleted && r.Status == RideStatus.Completed && r.CompletedAt >= monthStart).SumAsync(r => r.FareAmount ?? 0m);

        var settings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
        var commRate = (settings?.DriverCommissionPercent ?? 5m) / 100m;
        var commissionToday = Math.Round(grossFaresToday * commRate, 2);
        var commissionMonth = Math.Round(grossFaresMonth * commRate, 2);

        var pendingApplications = await _db.DriverProfiles.CountAsync(d => !d.IsDeleted && d.VerificationStatus == VerificationStatus.Pending);
        var pendingTopUps = await _db.TopUpRequests.CountAsync(t => !t.IsDeleted && t.Status == TopUpRequestStatus.Pending);
        var openSupport = await _db.SupportMessages.CountAsync(m => !m.IsDeleted && m.Status != "Resolved");
        var activeSos = await _db.SosAlerts.CountAsync(s => !s.IsDeleted && (s.Status == "Active" || s.Status == "Acknowledged"));
        var openReports = await _db.Reports.CountAsync(r => !r.IsDeleted && (r.Status == "New" || r.Status == "InProgress"));

        var rides30 = await _db.Rides.AsNoTracking()
            .Where(r => !r.IsDeleted && r.CreatedAt >= since30d)
            .Select(r => new { r.CreatedAt, r.Status, r.FareAmount })
            .ToListAsync();

        var users30 = await _db.Users.AsNoTracking()
            .Where(u => !u.IsDeleted && u.CreatedAt >= since30d)
            .Select(u => u.CreatedAt)
            .ToListAsync();

        var dailySeries = Enumerable.Range(0, 30).Select(i =>
        {
            var day = since30d.AddDays(i);
            var nextDay = day.AddDays(1);
            var dayRides = rides30.Where(r => r.CreatedAt >= day && r.CreatedAt < nextDay).ToList();
            var dayFare = dayRides.Where(r => r.Status == RideStatus.Completed).Sum(r => r.FareAmount ?? 0m);
            var daySignups = users30.Count(d => d >= day && d < nextDay);
            return new
            {
                date = day.ToString("MMM dd"),
                rides = dayRides.Count,
                commission = Math.Round(dayFare * commRate, 2),
                signups = daySignups
            };
        }).ToList();

        var needsAttention = new List<object>();
        if (activeSos > 0) needsAttention.Add(new { type = "SOS", severity = "critical", label = $"{activeSos} active SOS alert(s) require immediate response", link = "/app/admin/sos" });
        if (pendingApplications > 0) needsAttention.Add(new { type = "Applications", severity = "warning", label = $"{pendingApplications} pending driver application(s) awaiting review", link = "/app/admin/applications" });
        if (pendingTopUps > 0) needsAttention.Add(new { type = "TopUps", severity = "warning", label = $"{pendingTopUps} wallet top-up request(s) pending approval", link = "/app/admin/payments" });
        if (openSupport > 0) needsAttention.Add(new { type = "Support", severity = "info", label = $"{openSupport} open support message(s) in inbox", link = "/app/admin/support" });
        if (openReports > 0) needsAttention.Add(new { type = "Reports", severity = "warning", label = $"{openReports} unresolved user/ride report(s)", link = "/app/admin/reports" });

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            kpis = new
            {
                totalPassengers,
                totalDrivers,
                onlineDrivers,
                activeRides,
                completedToday,
                grossFaresToday,
                grossFaresMonth,
                commissionToday,
                commissionMonth,
                pendingApplications,
                pendingTopUps,
                openSupport,
                activeSos,
                openReports
            },
            charts = dailySeries,
            needsAttention
        }));
    }

    // =============================================================
    // 9. PAYMENTS COMMISSION REPORT & CSV EXPORT
    // =============================================================
    [HttpGet("payments/commission-report")]
    [RequireAdminModule("payments_commission")]
    public async Task<IActionResult> GetCommissionReport([FromQuery] DateTime? from = null, [FromQuery] DateTime? to = null)
    {
        var start = from ?? DateTime.UtcNow.Date.AddDays(-29);
        var end = (to ?? DateTime.UtcNow.Date).AddDays(1);
        var settings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
        var commRate = (settings?.DriverCommissionPercent ?? 5m) / 100m;

        var rides = await _db.Rides.AsNoTracking()
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted && r.Status == RideStatus.Completed && r.CompletedAt >= start && r.CompletedAt < end)
            .ToListAsync();

        var byDay = rides
            .GroupBy(r => (r.CompletedAt ?? r.CreatedAt).Date)
            .OrderByDescending(g => g.Key)
            .Select(g => new
            {
                date = g.Key.ToString("yyyy-MM-dd"),
                ridesCount = g.Count(),
                grossFare = g.Sum(r => r.FareAmount ?? 0m),
                commission = Math.Round(g.Sum(r => r.FareAmount ?? 0m) * commRate, 2)
            }).ToList();

        var byDriver = rides
            .Select(r => new
            {
                ride = r,
                driver = r.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted)
            })
            .Where(x => x.driver != null)
            .GroupBy(x => x.driver!.UserId)
            .Select(g =>
            {
                var u = g.First().driver!.User;
                var gross = g.Sum(x => x.ride.FareAmount ?? 0m);
                return new
                {
                    driverId = g.Key,
                    driverName = u != null ? $"{u.FirstName} {u.LastName}".Trim() : "Driver",
                    ridesCount = g.Count(),
                    grossFare = gross,
                    commission = Math.Round(gross * commRate, 2)
                };
            })
            .OrderByDescending(x => x.commission)
            .ToList();

        return Ok(ApiResponse<object>.SuccessResponse(new { byDay, byDriver }));
    }

    [HttpGet("payments/export")]
    [RequireAdminModule("payments_commission")]
    public async Task<IActionResult> ExportPayments()
    {
        var list = await _db.Payments.AsNoTracking()
            .Include(p => p.Payer)
            .Where(p => !p.IsDeleted)
            .OrderByDescending(p => p.CreatedAt)
            .Take(5000)
            .ToListAsync();
        var sb = new StringBuilder();
        sb.AppendLine("Id,RideId,Payer,Amount,Method,Status,CreatedAt");
        foreach (var p in list)
        {
            var payer = p.Payer != null ? $"{p.Payer.FirstName} {p.Payer.LastName}".Trim() : "";
            sb.AppendLine($"\"{p.Id}\",\"{p.RideId}\",\"{Esc(payer)}\",\"{p.Amount}\",\"{p.Method}\",\"{p.Status}\",\"{p.CreatedAt:O}\"");
        }
        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"payments-{DateTime.UtcNow:yyyyMMdd}.csv");
    }

    // =============================================================
    // 10. REVIEWS & REPORTS
    // =============================================================
    [HttpGet("reviews")]
    [RequireAdminModule("reviews_reports")]
    public async Task<IActionResult> GetReviews(
        [FromQuery] string? q = null,
        [FromQuery] int? stars = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = _db.Ratings.AsNoTracking()
            .Include(r => r.FromUser)
            .Include(r => r.ToUser)
            .Where(r => !r.IsDeleted);

        if (stars.HasValue && stars.Value >= 1 && stars.Value <= 5)
            query = query.Where(r => r.Stars == stars.Value);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim().ToLower();
            query = query.Where(r => (r.Review != null && r.Review.ToLower().Contains(s))
                || (r.FromUser != null && (r.FromUser.FirstName + " " + r.FromUser.LastName).ToLower().Contains(s))
                || (r.ToUser != null && (r.ToUser.FirstName + " " + r.ToUser.LastName).ToLower().Contains(s)));
        }

        var total = await query.CountAsync();
        var items = await query.OrderByDescending(r => r.CreatedAt)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(r => new
            {
                r.Id,
                r.RideId,
                r.Stars,
                comment = r.Review,
                r.IsCommentHidden,
                r.IsInvalid,
                r.InvalidReason,
                fromUserId = r.FromUserId,
                fromName = r.FromUser != null ? (r.FromUser.FirstName + " " + r.FromUser.LastName).Trim() : "User",
                toUserId = r.ToUserId,
                toName = r.ToUser != null ? (r.ToUser.FirstName + " " + r.ToUser.LastName).Trim() : "User",
                r.CreatedAt
            }).ToListAsync();

        return Ok(ApiResponse<object>.SuccessResponse(new { items, total, page, pageSize }));
    }

    public class ReviewActionDto { public string Reason { get; set; } = string.Empty; }

    [HttpPost("reviews/{id:guid}/hide-comment")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("reviews_reports")]
    public async Task<IActionResult> HideReviewComment(Guid id, [FromBody] ReviewActionDto body)
    {
        var r = await _db.Ratings.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted);
        if (r == null) return NotFound(ApiResponse<object>.FailureResponse("Rating not found."));
        r.IsCommentHidden = true;
        await _db.SaveChangesAsync();
        await _audit.LogAsync(AdminId, ActorName, ActorRole, "HideReviewComment", "reviews_reports", "Rating", id.ToString(), null, null, new { r.IsCommentHidden }, body?.Reason, Ip);
        return Ok(ApiResponse<object>.SuccessResponse(new { id, r.IsCommentHidden }, "Comment hidden."));
    }

    [HttpPost("reviews/{id:guid}/invalidate")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("reviews_reports")]
    public async Task<IActionResult> InvalidateReview(Guid id, [FromBody] ReviewActionDto body)
    {
        if (string.IsNullOrWhiteSpace(body.Reason))
            return BadRequest(ApiResponse<object>.FailureResponse("A reason is required."));

        var r = await _db.Ratings.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted);
        if (r == null) return NotFound(ApiResponse<object>.FailureResponse("Rating not found."));

        r.IsInvalid = true;
        r.InvalidReason = body.Reason.Trim();
        await _db.SaveChangesAsync();

        // Recalculate target user's average excluding invalid ratings
        var validRatings = await _db.Ratings.Where(x => x.ToUserId == r.ToUserId && !x.IsDeleted && !x.IsInvalid).Select(x => x.Stars).ToListAsync();
        var avg = validRatings.Count > 0 ? Math.Round((decimal)validRatings.Average(), 2) : 0m;
        var targetUser = await _db.Users.FirstOrDefaultAsync(u => u.Id == r.ToUserId);
        if (targetUser != null) { targetUser.AverageRating = avg; targetUser.RatingCount = validRatings.Count; }
        var dp = await _db.DriverProfiles.FirstOrDefaultAsync(d => d.UserId == r.ToUserId);
        if (dp != null) dp.AverageRating = avg;
        await _db.SaveChangesAsync();

        await _audit.LogAsync(AdminId, ActorName, ActorRole, "InvalidateRating", "reviews_reports", "Rating", id.ToString(), null, null, new { r.IsInvalid, newAverage = avg }, body.Reason.Trim(), Ip);
        return Ok(ApiResponse<object>.SuccessResponse(new { id, newAverage = avg }, "Rating invalidated and average recalculated."));
    }

    [HttpGet("reports")]
    [RequireAdminModule("reviews_reports")]
    public async Task<IActionResult> GetReports(
        [FromQuery] string? q = null,
        [FromQuery] string? status = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var query = _db.Reports.AsNoTracking().Where(r => !r.IsDeleted);
        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("All", StringComparison.OrdinalIgnoreCase))
            query = query.Where(r => r.Status == status);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim().ToLower();
            query = query.Where(r => r.Category.ToLower().Contains(s) || r.Description.ToLower().Contains(s));
        }

        var total = await query.CountAsync();
        var items = await query.OrderByDescending(r => r.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();
        return Ok(ApiResponse<object>.SuccessResponse(new { items, total, page, pageSize }));
    }

    [HttpGet("reports/{id:guid}/chats")]
    [RequireAdminModule("reviews_reports")]
    public async Task<IActionResult> GetReportAttachedChats(Guid id)
    {
        var rep = await _db.Reports.AsNoTracking().FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (rep == null) return NotFound(ApiResponse<object>.FailureResponse("Report not found."));
        if (!rep.RideId.HasValue) return Ok(ApiResponse<object>.SuccessResponse(Array.Empty<object>()));

        var chats = await _db.ChatMessages.AsNoTracking()
            .Include(c => c.Sender)
            .Where(c => c.RideId == rep.RideId.Value && !c.IsDeleted)
            .OrderBy(c => c.CreatedAt)
            .Take(100)
            .Select(c => new
            {
                c.Id,
                senderName = c.Sender != null ? (c.Sender.FirstName + " " + c.Sender.LastName).Trim() : "User",
                content = c.Message,
                c.CreatedAt
            }).ToListAsync();

        await _audit.LogAsync(AdminId, ActorName, ActorRole, "ViewReportAttachedChats", "reviews_reports", "Report", id.ToString(), null, null, new { chatCount = chats.Count }, null, Ip);
        return Ok(ApiResponse<object>.SuccessResponse(chats));
    }

    public class UpdateReportDto { public string Status { get; set; } = "InProgress"; public string? ResolutionNote { get; set; } }

    [HttpPut("reports/{id:guid}")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("reviews_reports")]
    public async Task<IActionResult> UpdateReport(Guid id, [FromBody] UpdateReportDto body)
    {
        var rep = await _db.Reports.FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (rep == null) return NotFound(ApiResponse<object>.FailureResponse("Report not found."));

        var before = new { rep.Status, rep.ResolutionNote };
        rep.Status = body.Status;
        rep.ResolutionNote = body.ResolutionNote?.Trim();
        rep.AssignedAdminId = AdminId;
        await _db.SaveChangesAsync();

        await _audit.LogAsync(AdminId, ActorName, ActorRole, "UpdateReport", "reviews_reports", "Report", id.ToString(), rep.Category, before, new { rep.Status, rep.ResolutionNote }, body.ResolutionNote, Ip);
        return Ok(ApiResponse<object>.SuccessResponse(rep, "Report updated."));
    }

    // =============================================================
    // 11. INSIGHTS
    // =============================================================
    [HttpGet("insights-summary")]
    [RequireAdminModule("insights")]
    public async Task<IActionResult> GetInsightsSummary()
    {
        var rides = await _db.Rides.AsNoTracking().Include(r => r.Route).Where(r => !r.IsDeleted).ToListAsync();

        var topCorridors = rides
            .Where(r => r.Route != null)
            .GroupBy(r => $"{r.Route!.SourceAddress} → {r.Route.DestinationAddress}")
            .Select(g => new { corridor = g.Key, count = g.Count(), avgFare = Math.Round(g.Average(x => x.FareAmount ?? 0m), 0) })
            .OrderByDescending(x => x.count).Take(8).ToList();

        var peakHours = rides
            .GroupBy(r => r.CreatedAt.Hour)
            .Select(g => new { hour = $"{g.Key:00}:00", count = g.Count() })
            .OrderBy(x => x.hour).ToList();

        var cancellationsByReason = rides
            .Where(r => r.Status == RideStatus.Cancelled)
            .GroupBy(r => string.IsNullOrWhiteSpace(r.CancellationReason) ? "Unspecified" : r.CancellationReason!)
            .Select(g => new { reason = g.Key, count = g.Count() })
            .OrderByDescending(x => x.count).Take(8).ToList();

        var users = await _db.Users.AsNoTracking().Where(u => !u.IsDeleted && u.AdminLevel == null).ToListAsync();
        var activeUsers = users.Count(u => u.IsActive);
        var signupsLast30 = users.Count(u => u.CreatedAt >= DateTime.UtcNow.AddDays(-30));

        var supplyByArea = await _db.Users.AsNoTracking()
            .Where(u => !u.IsDeleted && u.HomeArea != null)
            .GroupBy(u => u.HomeArea!)
            .Select(g => new { area = g.Key, users = g.Count() })
            .OrderByDescending(x => x.users).Take(8).ToListAsync();

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            topCorridors,
            peakHours,
            cancellationsByReason,
            supplyVsDemand = supplyByArea,
            totals = new { totalUsers = users.Count, activeUsers, signupsLast30, totalRides = rides.Count }
        }));
    }

    // =============================================================
    // 12. BROADCAST
    // =============================================================
    [HttpGet("broadcasts")]
    [RequireAdminModule("broadcast")]
    public async Task<IActionResult> GetBroadcasts([FromQuery] int page = 1, [FromQuery] int pageSize = 20)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var query = _db.Broadcasts.AsNoTracking().Where(b => !b.IsDeleted);
        var total = await query.CountAsync();
        var items = await query.OrderByDescending(b => b.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();
        return Ok(ApiResponse<object>.SuccessResponse(new { items, total, page, pageSize }));
    }

    public class SendBroadcastDto
    {
        public string Title { get; set; } = string.Empty;
        public string Message { get; set; } = string.Empty;
        public string TargetSegment { get; set; } = "AllPassengers";
        public string? TargetFilterValue { get; set; }
    }

    [HttpPost("broadcasts")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("broadcast")]
    public async Task<IActionResult> SendBroadcast([FromBody] SendBroadcastDto body)
    {
        if (string.IsNullOrWhiteSpace(body.Title) || string.IsNullOrWhiteSpace(body.Message))
            return BadRequest(ApiResponse<object>.FailureResponse("Title and message are required."));

        List<Guid> recipients;
        if (body.TargetSegment == "AllDrivers")
        {
            recipients = await _db.DriverProfiles.AsNoTracking().Where(d => !d.IsDeleted).Select(d => d.UserId).ToListAsync();
        }
        else if (body.TargetSegment == "LowBalanceDrivers")
        {
            recipients = await _db.DriverWallets.AsNoTracking().Where(w => !w.IsDeleted && w.Balance < 50m).Select(w => w.DriverId).ToListAsync();
        }
        else if (body.TargetSegment == "City" && !string.IsNullOrWhiteSpace(body.TargetFilterValue))
        {
            var c = body.TargetFilterValue.Trim().ToLower();
            recipients = await _db.Users.AsNoTracking()
                .Where(u => !u.IsDeleted && u.IsActive && ((u.City != null && u.City.ToLower().Contains(c)) || (u.HomeArea != null && u.HomeArea.ToLower().Contains(c))))
                .Select(u => u.Id).ToListAsync();
        }
        else if (body.TargetSegment == "SingleUser" && Guid.TryParse(body.TargetFilterValue, out var uid))
        {
            recipients = new List<Guid> { uid };
        }
        else
        {
            recipients = await _db.Users.AsNoTracking()
                .Where(u => !u.IsDeleted && u.IsActive && u.UserRoles.Any(ur => ur.Role.Name == "Passenger"))
                .Select(u => u.Id).ToListAsync();
        }

        var now = DateTime.UtcNow;
        foreach (var rid in recipients.Distinct())
        {
            _db.Notifications.Add(new AppNotification
            {
                UserId = rid,
                Title = body.Title.Trim(),
                Body = body.Message.Trim(),
                Type = NotificationType.General,
                IsRead = false,
                CreatedAt = now
            });
        }

        var broadcast = new Broadcast
        {
            SenderAdminId = AdminId,
            SenderName = ActorName,
            Title = body.Title.Trim(),
            Message = body.Message.Trim(),
            TargetSegment = body.TargetSegment,
            TargetFilterValue = body.TargetFilterValue,
            RecipientCount = recipients.Distinct().Count(),
            CreatedAt = now
        };
        _db.Broadcasts.Add(broadcast);
        await _db.SaveChangesAsync();

        await _audit.LogAsync(AdminId, ActorName, ActorRole, "SendBroadcast", "broadcast", "Broadcast", broadcast.Id.ToString(), broadcast.Title, null, new { broadcast.TargetSegment, broadcast.RecipientCount }, null, Ip);
        return Ok(ApiResponse<object>.SuccessResponse(broadcast, $"Broadcast delivered to {broadcast.RecipientCount} user(s)."));
    }

    private static string Esc(string? s) => (s ?? "").Replace("\"", "\"\"");
}

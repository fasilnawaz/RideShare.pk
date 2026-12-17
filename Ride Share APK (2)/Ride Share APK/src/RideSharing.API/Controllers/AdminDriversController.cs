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
public class AdminDriversController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IAuditLogService _audit;

    public AdminDriversController(RideSharingDbContext db, IAuditLogService audit)
    {
        _db = db;
        _audit = audit;
    }

    private Guid AdminId => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;
    private string ActorName => User.FindFirstValue(ClaimTypes.Name) ?? User.FindFirstValue(ClaimTypes.Email) ?? "Admin";
    private string ActorRole => User.FindFirst("AdminLevel")?.Value ?? "Admin";
    private string? Ip => HttpContext.Connection.RemoteIpAddress?.ToString();

    [HttpGet("drivers/export")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> ExportDrivers(
        [FromQuery] string? q = null,
        [FromQuery] string? status = null,
        [FromQuery] string? city = null)
    {
        var query = _db.DriverProfiles.AsNoTracking()
            .Include(d => d.User)
            .Where(d => !d.IsDeleted && d.User != null && !d.User.IsDeleted);

        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim().ToLower();
            query = query.Where(d => (d.User.FirstName + " " + d.User.LastName).ToLower().Contains(s)
                || d.User.Email.ToLower().Contains(s)
                || (d.User.PhoneNumber != null && d.User.PhoneNumber.Contains(s)));
        }
        if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<VerificationStatus>(status, true, out var vs))
            query = query.Where(d => d.VerificationStatus == vs);
        if (!string.IsNullOrWhiteSpace(city) && !city.Equals("All", StringComparison.OrdinalIgnoreCase))
            query = query.Where(d => d.User.City != null && d.User.City.ToLower().Contains(city.ToLower()));

        var list = await query.OrderByDescending(d => d.CreatedAt).Take(5000).ToListAsync();
        var sb = new StringBuilder();
        sb.AppendLine("UserId,Name,Email,Phone,City,License,Status,Online,Rating,CompletedRides,Joined");
        foreach (var d in list)
        {
            sb.AppendLine($"\"{d.UserId}\",\"{Esc($"{d.User.FirstName} {d.User.LastName}".Trim())}\",\"{Esc(d.User.Email)}\",\"{Esc(d.User.PhoneNumber)}\",\"{Esc(d.User.City ?? d.User.HomeArea)}\",\"{Esc(d.LicenseNumber)}\",\"{d.VerificationStatus}\",\"{d.IsAvailable}\",\"{d.AverageRating}\",\"{d.TotalRidesCompleted}\",\"{d.CreatedAt:O}\"");
        }
        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"drivers-{DateTime.UtcNow:yyyyMMdd}.csv");
    }

    [HttpGet("drivers/{id:guid}")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> GetDriverDetail(Guid id)
    {
        var profile = await _db.DriverProfiles.AsNoTracking()
            .Include(d => d.User)
            .FirstOrDefaultAsync(d => (d.UserId == id || d.Id == id) && !d.IsDeleted);
        if (profile == null || profile.User == null)
            return NotFound(ApiResponse<object>.FailureResponse("Driver not found."));

        var userId = profile.UserId;
        var user = profile.User;

        var vehicles = await _db.Vehicles.AsNoTracking()
            .Include(v => v.VehicleType)
            .Where(v => v.DriverId == userId && !v.IsDeleted)
            .Select(v => new
            {
                v.Id,
                type = v.VehicleType != null ? v.VehicleType.Name : "Car",
                v.Make,
                v.Model,
                v.Color,
                v.RegistrationNumber,
                v.SeatingCapacity,
                v.IsActive
            })
            .ToListAsync();

        var documents = await _db.DriverDocuments.AsNoTracking()
            .Where(doc => doc.UserId == userId && !doc.IsDeleted)
            .OrderByDescending(doc => doc.CreatedAt)
            .Select(doc => new
            {
                doc.Id,
                documentType = doc.DocumentType.ToString(),
                doc.FileName,
                doc.StoragePath,
                doc.ContentType,
                status = doc.Status.ToString(),
                doc.AdminNote,
                doc.ExpiryDate,
                doc.CreatedAt
            })
            .ToListAsync();

        var trips = await _db.DriverTrips.AsNoTracking()
            .Where(t => t.DriverId == userId && !t.IsDeleted)
            .OrderByDescending(t => t.CreatedAt)
            .Take(30)
            .Select(t => new
            {
                t.Id,
                t.SourceAddress,
                t.DestinationAddress,
                t.DistanceKm,
                t.TotalSeats,
                status = t.Status.ToString(),
                t.DepartureTime,
                t.CreatedAt
            })
            .ToListAsync();

        var rides = await _db.RideParticipants.AsNoTracking()
            .Include(p => p.Ride).ThenInclude(r => r!.Route)
            .Where(p => p.UserId == userId && p.Role == ParticipantRole.Driver && !p.IsDeleted && p.Ride != null && !p.Ride.IsDeleted)
            .OrderByDescending(p => p.Ride!.CreatedAt)
            .Take(50)
            .Select(p => new
            {
                id = p.Ride!.Id,
                status = p.Ride.Status.ToString(),
                source = p.Ride.Route != null ? p.Ride.Route.SourceAddress : "",
                destination = p.Ride.Route != null ? p.Ride.Route.DestinationAddress : "",
                fare = p.Ride.FareAmount ?? 0m,
                createdAt = p.Ride.CreatedAt
            })
            .ToListAsync();

        var wallet = await _db.DriverWallets.AsNoTracking()
            .FirstOrDefaultAsync(w => w.DriverId == userId && !w.IsDeleted);
        var walletTxns = wallet != null
            ? await _db.DriverWalletTransactions.AsNoTracking()
                .Where(t => t.DriverWalletId == wallet.Id && !t.IsDeleted)
                .OrderByDescending(t => t.CreatedAt)
                .Take(40)
                .Select(t => new { t.Id, type = t.Type.ToString(), t.Amount, t.BalanceAfter, t.Description, t.CreatedAt })
                .ToListAsync()
            : new();

        // Ratings from passengers only
        var ratings = await _db.Ratings.AsNoTracking()
            .Include(r => r.FromUser)
            .Where(r => r.ToUserId == userId && !r.IsDeleted)
            .OrderByDescending(r => r.CreatedAt)
            .Take(40)
            .Select(r => new
            {
                r.Id,
                r.RideId,
                r.Stars,
                comment = r.Review,
                fromName = r.FromUser != null ? (r.FromUser.FirstName + " " + r.FromUser.LastName).Trim() : "Passenger",
                r.CreatedAt
            })
            .ToListAsync();

        var reports = await _db.Reports.AsNoTracking()
            .Where(r => !r.IsDeleted && r.TargetId == userId)
            .OrderByDescending(r => r.CreatedAt)
            .Take(20)
            .ToListAsync();

        var sosAlerts = await _db.SosAlerts.AsNoTracking()
            .Where(s => !s.IsDeleted && s.UserId == userId)
            .OrderByDescending(s => s.CreatedAt)
            .Take(20)
            .Select(s => new { s.Id, s.Status, s.InitialLatitude, s.InitialLongitude, s.CreatedAt })
            .ToListAsync();

        var activity = await _db.RefreshTokens.AsNoTracking()
            .Where(t => t.UserId == userId)
            .OrderByDescending(t => t.CreatedAt)
            .Take(20)
            .Select(t => new { t.Id, t.CreatedAt, t.ExpiresAt, isRevoked = t.RevokedAt != null, t.CreatedByIp })
            .ToListAsync();

        var notes = await _db.AdminNotes.AsNoTracking()
            .Where(n => n.TargetType == "Driver" && n.TargetId == userId && !n.IsDeleted)
            .OrderByDescending(n => n.CreatedAt)
            .ToListAsync();

        var completedRides = rides.Count(r => r.status == "Completed");
        var cancelledRides = rides.Count(r => r.status == "Cancelled");
        var totalRides = rides.Count;
        var cancellationRate = totalRides > 0 ? Math.Round((double)cancelledRides / totalRides * 100, 1) : 0.0;
        var acceptanceRate = totalRides > 0 ? Math.Round(Math.Max(0, 100.0 - cancellationRate), 1) : 100.0;

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            profile = new
            {
                userId,
                profileId = profile.Id,
                fullName = $"{user.FirstName} {user.LastName}".Trim(),
                user.Email,
                phoneNumber = user.PhoneNumber ?? "",
                city = user.City ?? user.HomeArea ?? "Islamabad",
                gender = user.Gender.ToString(),
                profile.LicenseNumber,
                profile.LicenseExpiryDate,
                profile.YearsOfExperience,
                verificationStatus = profile.VerificationStatus.ToString(),
                moderationStatus = user.ModerationStatus,
                user.IsActive,
                profile.IsAvailable,
                profile.AverageRating,
                completedRides,
                cancelledRides,
                acceptanceRate,
                cancellationRate,
                user.CreatedAt
            },
            vehicles,
            documents,
            trips,
            rides,
            wallet = new
            {
                balance = wallet?.Balance ?? 0m,
                isBlocked = (wallet?.Balance ?? 0m) < 0m,
                transactions = walletTxns
            },
            ratings,
            performance = new
            {
                completedRides,
                cancelledRides,
                acceptanceRate,
                cancellationRate,
                averageRating = profile.AverageRating
            },
            reports,
            sosAlerts,
            activity,
            notes
        }));
    }

    [HttpGet("drivers/documents/{docId:guid}/file")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> GetDocumentFile(Guid docId)
    {
        var doc = await _db.DriverDocuments.AsNoTracking().FirstOrDefaultAsync(d => d.Id == docId && !d.IsDeleted);
        if (doc == null || string.IsNullOrWhiteSpace(doc.StoragePath) || !System.IO.File.Exists(doc.StoragePath))
            return NotFound(ApiResponse<object>.FailureResponse("Document file not found."));

        var bytes = await System.IO.File.ReadAllBytesAsync(doc.StoragePath);
        return File(bytes, string.IsNullOrWhiteSpace(doc.ContentType) ? "image/jpeg" : doc.ContentType);
    }

    [HttpPost("drivers/{driverId:guid}/documents/{docId:guid}/access-log")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> LogDocumentAccess(Guid driverId, Guid docId)
    {
        var doc = await _db.DriverDocuments.AsNoTracking().FirstOrDefaultAsync(d => d.Id == docId && !d.IsDeleted);
        if (doc == null) return NotFound(ApiResponse<object>.FailureResponse("Document not found."));

        await _audit.LogAsync(
            AdminId, ActorName, ActorRole,
            "ViewDriverDocument", "drivers", "DriverDocument", docId.ToString(),
            $"{doc.DocumentType} ({doc.FileName})", null, new { driverId, doc.FileName }, null, Ip);

        return Ok(ApiResponse<object>.SuccessResponse(new { logged = true }));
    }

    public class ReviewDocumentDto
    {
        public string Decision { get; set; } = "Approved"; // Approved, Rejected
        public string? Reason { get; set; }
        public DateOnly? ExpiryDate { get; set; }
    }

    [HttpPost("drivers/{driverId:guid}/documents/{docId:guid}/review")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> ReviewDocument(Guid driverId, Guid docId, [FromBody] ReviewDocumentDto body)
    {
        var doc = await _db.DriverDocuments.FirstOrDefaultAsync(d => d.Id == docId && !d.IsDeleted);
        if (doc == null) return NotFound(ApiResponse<object>.FailureResponse("Document not found."));

        var isApprove = string.Equals(body.Decision, "Approved", StringComparison.OrdinalIgnoreCase);
        if (!isApprove && string.IsNullOrWhiteSpace(body.Reason))
            return BadRequest(ApiResponse<object>.FailureResponse("A rejection reason is required."));

        var before = new { Status = doc.Status.ToString(), doc.AdminNote, doc.ExpiryDate };
        doc.Status = isApprove ? VerificationRequestStatus.Approved : VerificationRequestStatus.Rejected;
        doc.AdminNote = body.Reason?.Trim();
        doc.ExpiryDate = body.ExpiryDate ?? doc.ExpiryDate;
        doc.ReviewedByAdminId = AdminId;
        await _db.SaveChangesAsync();

        await _audit.LogAsync(
            AdminId, ActorName, ActorRole,
            isApprove ? "ApproveDocument" : "RejectDocument", "drivers", "DriverDocument", docId.ToString(),
            doc.DocumentType.ToString(), before, new { Status = doc.Status.ToString(), doc.AdminNote, doc.ExpiryDate },
            body.Reason, Ip);

        return Ok(ApiResponse<object>.SuccessResponse(new { doc.Id, status = doc.Status.ToString() }, $"Document {doc.Status}."));
    }

    public class AddNoteDto { public string Content { get; set; } = string.Empty; }

    [HttpPost("drivers/{driverId:guid}/notes")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> AddDriverNote(Guid driverId, [FromBody] AddNoteDto body)
    {
        if (string.IsNullOrWhiteSpace(body.Content))
            return BadRequest(ApiResponse<object>.FailureResponse("Note content is required."));

        var note = new AdminNote
        {
            TargetType = "Driver",
            TargetId = driverId,
            AuthorAdminId = AdminId,
            AuthorName = ActorName,
            Content = body.Content.Trim(),
            CreatedAt = DateTime.UtcNow
        };
        _db.AdminNotes.Add(note);
        await _db.SaveChangesAsync();

        await _audit.LogAsync(AdminId, ActorName, ActorRole, "AddDriverNote", "drivers", "Driver", driverId.ToString(), null, null, new { note.Content }, null, Ip);
        return Ok(ApiResponse<object>.SuccessResponse(note, "Note added."));
    }

    // =============================================================
    // 5. DRIVER APPLICATIONS QUEUE & DECISION
    // =============================================================
    [HttpGet("applications")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> GetDriverApplications(
        [FromQuery] string? q = null,
        [FromQuery] string? status = "Pending",
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = _db.DriverProfiles.AsNoTracking()
            .Include(d => d.User)
            .Where(d => !d.IsDeleted && d.User != null && !d.User.IsDeleted);

        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("All", StringComparison.OrdinalIgnoreCase) &&
            Enum.TryParse<VerificationStatus>(status, true, out var vs))
        {
            query = query.Where(d => d.VerificationStatus == vs);
        }

        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim().ToLower();
            query = query.Where(d => (d.User.FirstName + " " + d.User.LastName).ToLower().Contains(s)
                || d.User.Email.ToLower().Contains(s)
                || (d.User.PhoneNumber != null && d.User.PhoneNumber.Contains(s)));
        }

        var total = await query.CountAsync();
        var profiles = await query.OrderBy(d => d.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();
        var userIds = profiles.Select(p => p.UserId).ToList();

        var vehicles = await _db.Vehicles.AsNoTracking()
            .Include(v => v.VehicleType)
            .Where(v => userIds.Contains(v.DriverId) && !v.IsDeleted)
            .ToListAsync();

        var docs = await _db.DriverDocuments.AsNoTracking()
            .Where(d => userIds.Contains(d.UserId) && !d.IsDeleted)
            .ToListAsync();

        var items = profiles.Select(p =>
        {
            var v = vehicles.FirstOrDefault(x => x.DriverId == p.UserId);
            var pDocs = docs.Where(x => x.UserId == p.UserId).Select(d => new
            {
                d.Id,
                documentType = d.DocumentType.ToString(),
                d.FileName,
                d.StoragePath,
                status = d.Status.ToString(),
                d.ExpiryDate,
                d.AdminNote
            }).ToList();

            var waitingHours = Math.Round((DateTime.UtcNow - p.CreatedAt).TotalHours, 1);

            return new
            {
                driverId = p.UserId,
                profileId = p.Id,
                fullName = $"{p.User.FirstName} {p.User.LastName}".Trim(),
                p.User.Email,
                phoneNumber = p.User.PhoneNumber ?? "",
                city = p.User.City ?? p.User.HomeArea ?? "Islamabad",
                p.LicenseNumber,
                p.LicenseExpiryDate,
                status = p.VerificationStatus.ToString(),
                waitingHours,
                submittedAt = p.CreatedAt,
                vehicle = v != null ? new
                {
                    v.Id,
                    type = v.VehicleType?.Name ?? "Car",
                    v.Make,
                    v.Model,
                    v.RegistrationNumber,
                    v.SeatingCapacity
                } : null,
                documents = pDocs
            };
        }).ToList();

        return Ok(ApiResponse<object>.SuccessResponse(new { items, total, page, pageSize }));
    }

    public class ApplicationDecisionDto
    {
        public string Action { get; set; } = "Approve"; // Approve, Reject, RequestChanges
        public string? Reason { get; set; }
    }

    [HttpPost("applications/{driverId:guid}/decision")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("drivers")]
    public async Task<IActionResult> DecideApplication(Guid driverId, [FromBody] ApplicationDecisionDto body)
    {
        var profile = await _db.DriverProfiles.Include(d => d.User).FirstOrDefaultAsync(d => d.UserId == driverId && !d.IsDeleted);
        if (profile == null || profile.User == null)
            return NotFound(ApiResponse<object>.FailureResponse("Driver application not found."));

        var action = body.Action?.Trim() ?? "Approve";
        if ((action == "Reject" || action == "RequestChanges") && string.IsNullOrWhiteSpace(body.Reason))
            return BadRequest(ApiResponse<object>.FailureResponse("A reason or message is required."));

        var before = new { Status = profile.VerificationStatus.ToString(), profile.Notes };

        string notifTitle;
        string notifBody;
        if (action.Equals("Approve", StringComparison.OrdinalIgnoreCase))
        {
            profile.VerificationStatus = VerificationStatus.Verified;
            profile.User.IsVerified = true;
            profile.User.IsActive = true;
            var pendingDocs = await _db.DriverDocuments
                .Where(d => d.UserId == driverId && !d.IsDeleted && d.Status == VerificationRequestStatus.Pending)
                .ToListAsync();
            foreach (var doc in pendingDocs)
            {
                doc.Status = VerificationRequestStatus.Approved;
                doc.ReviewedByAdminId = AdminId;
            }
            var pendingReqs = await _db.VerificationRequests
                .Where(r => r.UserId == driverId && !r.IsDeleted && r.Status == VerificationRequestStatus.Pending)
                .ToListAsync();
            foreach (var vr in pendingReqs)
            {
                vr.Status = VerificationRequestStatus.Approved;
                vr.ReviewedByAdminId = AdminId;
                vr.ReviewedAt = DateTime.UtcNow;
            }
            notifTitle = "Driver application approved";
            notifBody = "Congratulations! Your RideShare.pk driver application has been approved. You can now log in, go online, and accept rides.";
        }
        else if (action.Equals("Reject", StringComparison.OrdinalIgnoreCase))
        {
            profile.VerificationStatus = VerificationStatus.Rejected;
            profile.Notes = body.Reason?.Trim();
            notifTitle = "Driver application rejected";
            notifBody = $"Your driver application was rejected. Reason: {body.Reason?.Trim()}";
        }
        else
        {
            profile.VerificationStatus = VerificationStatus.Pending;
            profile.Notes = $"Changes requested: {body.Reason?.Trim()}";
            notifTitle = "Action required on your driver application";
            notifBody = $"Admin requested updates to your application: {body.Reason?.Trim()}";
        }

        _db.Notifications.Add(new AppNotification
        {
            UserId = driverId,
            Title = notifTitle,
            Body = notifBody,
            Type = NotificationType.General,
            IsRead = false,
            CreatedAt = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        await _audit.LogAsync(
            AdminId, ActorName, ActorRole,
            $"Application_{action}", "drivers", "DriverApplication", driverId.ToString(),
            $"{profile.User.FirstName} {profile.User.LastName}".Trim(),
            before, new { Status = profile.VerificationStatus.ToString(), profile.Notes },
            body.Reason, Ip);

        return Ok(ApiResponse<object>.SuccessResponse(new { driverId, status = profile.VerificationStatus.ToString() }, $"Application updated ({action})."));
    }

    private static string Esc(string? s) => (s ?? "").Replace("\"", "\"\"");
}

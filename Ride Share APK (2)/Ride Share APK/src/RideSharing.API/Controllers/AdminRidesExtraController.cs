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
[Route("api/v{version:apiVersion}/admin/rides")]
[Authorize(Policy = "AdminAccess")]
public class AdminRidesExtraController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IAuditLogService _audit;

    public AdminRidesExtraController(RideSharingDbContext db, IAuditLogService audit)
    {
        _db = db;
        _audit = audit;
    }

    private Guid AdminId => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;
    private string ActorName => User.FindFirstValue(ClaimTypes.Name) ?? User.FindFirstValue(ClaimTypes.Email) ?? "Admin";
    private string ActorRole => User.FindFirst("AdminLevel")?.Value ?? "Admin";
    private string? Ip => HttpContext.Connection.RemoteIpAddress?.ToString();

    [HttpGet("export")]
    [RequireAdminModule("rides_dispatch")]
    public async Task<IActionResult> ExportRides(
        [FromQuery] string? status = null,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null)
    {
        var q = _db.Rides.AsNoTracking().Include(r => r.Route).Where(r => !r.IsDeleted);
        if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<RideStatus>(status, true, out var st))
            q = q.Where(r => r.Status == st);
        if (from.HasValue) q = q.Where(r => r.CreatedAt >= from.Value);
        if (to.HasValue) q = q.Where(r => r.CreatedAt <= to.Value.Date.AddDays(1));

        var rides = await q.OrderByDescending(r => r.CreatedAt).Take(5000).ToListAsync();
        var sb = new StringBuilder();
        sb.AppendLine("RideId,Status,Source,Destination,DistanceKm,FareAmount,CreatedAt,CompletedAt,CancellationReason");
        foreach (var r in rides)
        {
            sb.AppendLine($"\"{r.Id}\",\"{r.Status}\",\"{Esc(r.Route?.SourceAddress)}\",\"{Esc(r.Route?.DestinationAddress)}\",\"{r.DistanceKm ?? 0}\",\"{r.FareAmount ?? 0}\",\"{r.CreatedAt:O}\",\"{r.CompletedAt:O}\",\"{Esc(r.CancellationReason)}\"");
        }
        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"rides-{DateTime.UtcNow:yyyyMMdd}.csv");
    }

    [HttpGet("{id:guid}/full")]
    [RequireAdminModule("rides_dispatch")]
    public async Task<IActionResult> GetRideFullDetail(Guid id)
    {
        var ride = await _db.Rides.AsNoTracking()
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Include(r => r.History)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted);
        var passengerParts = ride.Participants.Where(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted).ToList();

        var payments = await _db.Payments.AsNoTracking()
            .Where(p => p.RideId == id && !p.IsDeleted)
            .Select(p => new { p.Id, p.Amount, p.BaseFare, p.DistanceFare, p.SharedFare, method = p.Method.ToString(), status = p.Status.ToString(), p.CreatedAt })
            .ToListAsync();

        var ratings = await _db.Ratings.AsNoTracking()
            .Include(r => r.FromUser)
            .Where(r => r.RideId == id && !r.IsDeleted)
            .Select(r => new { r.Id, r.Stars, comment = r.Review, fromName = r.FromUser != null ? (r.FromUser.FirstName + " " + r.FromUser.LastName).Trim() : "User", r.CreatedAt })
            .ToListAsync();

        var linkedSos = await _db.SosAlerts.AsNoTracking()
            .Where(s => s.RideId == id && !s.IsDeleted)
            .Select(s => new { s.Id, s.Status, s.UserName, s.InitialLatitude, s.InitialLongitude, s.CreatedAt })
            .ToListAsync();

        var notes = await _db.AdminNotes.AsNoTracking()
            .Where(n => n.TargetType == "Ride" && n.TargetId == id && !n.IsDeleted)
            .OrderByDescending(n => n.CreatedAt)
            .ToListAsync();

        var matches = ride.RideRequestId.HasValue
            ? await _db.RideMatches.AsNoTracking()
                .Where(m => m.RideRequestId == ride.RideRequestId.Value && !m.IsDeleted)
                .Select(m => new { m.Id, driverId = m.MatchedUserId, m.MatchScore, m.ScoreBreakdown, status = m.Status.ToString(), m.CreatedAt })
                .ToListAsync()
            : new();

        var finalFare = ride.FareAmount ?? payments.FirstOrDefault()?.Amount ?? 0m;
        var baseFare = payments.FirstOrDefault()?.BaseFare ?? 30m;
        var distFare = payments.FirstOrDefault()?.DistanceFare ?? Math.Max(0, finalFare - baseFare);
        var seatDiscount = passengerParts.Count > 1 ? Math.Round(finalFare * 0.1m, 0) : 0m;
        var platformFee = Math.Round(finalFare * 0.05m, 2);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            ride = new
            {
                ride.Id,
                status = ride.Status.ToString(),
                source = ride.Route?.SourceAddress ?? "",
                destination = ride.Route?.DestinationAddress ?? "",
                sourceLat = ride.Route?.SourceLatitude,
                sourceLng = ride.Route?.SourceLongitude,
                destLat = ride.Route?.DestinationLatitude,
                destLng = ride.Route?.DestinationLongitude,
                ride.DriverCurrentLat,
                ride.DriverCurrentLng,
                ride.DistanceKm,
                ride.Notes,
                ride.CancellationReason,
                ride.CreatedAt,
                ride.ConfirmedAt,
                ride.StartedAt,
                ride.CompletedAt,
                ride.CancelledAt,
                vehicle = ride.Vehicle != null ? $"{ride.Vehicle.Make} {ride.Vehicle.Model} ({ride.Vehicle.RegistrationNumber})" : "Standard"
            },
            driver = driverPart?.User != null ? new
            {
                id = driverPart.UserId,
                name = $"{driverPart.User.FirstName} {driverPart.User.LastName}".Trim(),
                phone = driverPart.User.PhoneNumber ?? ""
            } : null,
            passengers = passengerParts.Select(p => new
            {
                id = p.UserId,
                name = p.User != null ? $"{p.User.FirstName} {p.User.LastName}".Trim() : "Passenger",
                phone = p.User?.PhoneNumber ?? "",
                confirmed = p.HasConfirmed
            }).ToList(),
            timeline = ride.History.OrderBy(h => h.CreatedAt).Select(h => new
            {
                from = h.FromStatus.ToString(),
                to = h.ToStatus.ToString(),
                h.Note,
                at = h.CreatedAt
            }).ToList(),
            fareBreakdown = new { baseFare, distanceFare = distFare, seatDiscount, finalFare, platformFee },
            payments,
            ratings,
            linkedSos,
            notes,
            matchDebug = new
            {
                rideRequestId = ride.RideRequestId,
                candidateMatchesCount = matches.Count,
                matches
            }
        }));
    }

    public class DisputeDto { public string Reason { get; set; } = string.Empty; }

    [HttpPost("{id:guid}/flag-dispute")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("rides_dispatch")]
    public async Task<IActionResult> FlagDispute(Guid id, [FromBody] DisputeDto body)
    {
        if (string.IsNullOrWhiteSpace(body.Reason))
            return BadRequest(ApiResponse<object>.FailureResponse("A reason is required."));

        var ride = await _db.Rides.FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        var before = new { ride.Notes };
        ride.Notes = string.IsNullOrWhiteSpace(ride.Notes) ? $"[DISPUTED] {body.Reason.Trim()}" : $"{ride.Notes}\n[DISPUTED] {body.Reason.Trim()}";
        _db.Reports.Add(new Report
        {
            ReporterUserId = AdminId,
            TargetType = "Ride",
            TargetId = id,
            RideId = id,
            Category = "Dispute",
            Description = body.Reason.Trim(),
            Status = "InProgress",
            AssignedAdminId = AdminId,
            CreatedAt = DateTime.UtcNow
        });
        await _db.SaveChangesAsync();

        await _audit.LogAsync(AdminId, ActorName, ActorRole, "FlagRideDisputed", "rides_dispatch", "Ride", id.ToString(), null, before, new { ride.Notes }, body.Reason.Trim(), Ip);
        return Ok(ApiResponse<object>.SuccessResponse(new { flagged = true }, "Ride flagged as disputed."));
    }

    public class RideNoteDto { public string Content { get; set; } = string.Empty; }

    [HttpPost("{id:guid}/notes")]
    [Authorize(Policy = "AdminWrite")]
    [RequireAdminModule("rides_dispatch")]
    public async Task<IActionResult> AddRideNote(Guid id, [FromBody] RideNoteDto body)
    {
        if (string.IsNullOrWhiteSpace(body.Content))
            return BadRequest(ApiResponse<object>.FailureResponse("Note content is required."));

        var note = new AdminNote
        {
            TargetType = "Ride",
            TargetId = id,
            AuthorAdminId = AdminId,
            AuthorName = ActorName,
            Content = body.Content.Trim(),
            CreatedAt = DateTime.UtcNow
        };
        _db.AdminNotes.Add(note);
        await _db.SaveChangesAsync();

        await _audit.LogAsync(AdminId, ActorName, ActorRole, "AddRideNote", "rides_dispatch", "Ride", id.ToString(), null, null, new { note.Content }, null, Ip);
        return Ok(ApiResponse<object>.SuccessResponse(note, "Note added."));
    }

    private static string Esc(string? s) => (s ?? "").Replace("\"", "\"\"");
}

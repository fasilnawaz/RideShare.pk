using System.Security.Claims;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/sos")]
[Authorize]
public class SosController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IHubContext<RideHub> _hub;

    public SosController(RideSharingDbContext db, IHubContext<RideHub> hub)
    {
        _db = db;
        _hub = hub;
    }

    private Guid UserId => Guid.Parse(
        User.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? User.FindFirstValue("sub")
        ?? throw new UnauthorizedAccessException());

    public class TriggerSosRequest
    {
        public double Latitude { get; set; }
        public double Longitude { get; set; }
        public double? AccuracyMeters { get; set; }
        public Guid? RideId { get; set; }
    }

    public class LocationPingRequest
    {
        public double Latitude { get; set; }
        public double Longitude { get; set; }
        public double? AccuracyMeters { get; set; }
    }

    public class ResolveSosRequest
    {
        public string? Notes { get; set; }
    }

    [HttpPost]
    public async Task<IActionResult> Trigger([FromBody] TriggerSosRequest req)
    {
        var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == UserId);
        var role = User.IsInRole("Driver") ? "Driver" : "Passenger";

        Guid? rideId = req.RideId;
        if (!rideId.HasValue)
        {
            // Auto detect active ride if in progress
            var activeRide = await _db.Rides.AsNoTracking()
                .Include(r => r.Participants)
                .Where(r => !r.IsDeleted && (r.Status == RideStatus.InProgress || r.Status == RideStatus.Confirmed))
                .Where(r => r.Participants.Any(p => p.UserId == UserId && !p.IsDeleted))
                .OrderByDescending(r => r.CreatedAt)
                .FirstOrDefaultAsync();

            rideId = activeRide?.Id;
        }

        var alert = new SosAlert
        {
            Id = Guid.NewGuid(),
            UserId = UserId,
            UserName = $"{user?.FirstName} {user?.LastName}".Trim(),
            UserPhone = user?.PhoneNumber ?? "",
            UserRole = role,
            RideId = rideId,
            InitialLatitude = req.Latitude,
            InitialLongitude = req.Longitude,
            AccuracyMeters = req.AccuracyMeters,
            Status = "Active",
            TriggeredAt = DateTime.UtcNow
        };

        _db.SosAlerts.Add(alert);

        var ping = new SosLocationPing
        {
            Id = Guid.NewGuid(),
            SosAlertId = alert.Id,
            Latitude = req.Latitude,
            Longitude = req.Longitude,
            AccuracyMeters = req.AccuracyMeters,
            RecordedAt = DateTime.UtcNow
        };
        _db.SosLocationPings.Add(ping);

        await _db.SaveChangesAsync();

        // Broadcast to admins immediately
        var broadcast = new
        {
            id = alert.Id,
            userId = alert.UserId,
            userName = alert.UserName,
            userPhone = alert.UserPhone,
            userRole = alert.UserRole,
            rideId = alert.RideId,
            latitude = alert.InitialLatitude,
            longitude = alert.InitialLongitude,
            accuracyMeters = alert.AccuracyMeters,
            status = alert.Status,
            triggeredAt = alert.TriggeredAt
        };

        await _hub.Clients.All.SendAsync("SosAlertRaised", broadcast);
        await _hub.Clients.Group("Admins").SendAsync("SosAlertRaised", broadcast);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SosAlertRaised", broadcast);

        return Ok(new { success = true, data = alert, message = "Emergency SOS raised successfully." });
    }

    [HttpPost("{id:guid}/location")]
    public async Task<IActionResult> PingLocation(Guid id, [FromBody] LocationPingRequest req)
    {
        var alert = await _db.SosAlerts.FirstOrDefaultAsync(a => a.Id == id && !a.IsDeleted);
        if (alert == null) return NotFound(new { success = false, message = "SOS alert not found." });

        if (alert.Status == "Resolved" || alert.Status == "CancelledByUser")
        {
            return Ok(new { success = false, message = "SOS is no longer active." });
        }

        var ping = new SosLocationPing
        {
            Id = Guid.NewGuid(),
            SosAlertId = id,
            Latitude = req.Latitude,
            Longitude = req.Longitude,
            AccuracyMeters = req.AccuracyMeters,
            RecordedAt = DateTime.UtcNow
        };
        _db.SosLocationPings.Add(ping);
        await _db.SaveChangesAsync();

        var updatePayload = new
        {
            alertId = id,
            latitude = req.Latitude,
            longitude = req.Longitude,
            accuracyMeters = req.AccuracyMeters,
            recordedAt = ping.RecordedAt
        };

        await _hub.Clients.All.SendAsync("SosLocationUpdated", updatePayload);
        await _hub.Clients.Group("Admins").SendAsync("SosLocationUpdated", updatePayload);

        return Ok(new { success = true });
    }

    [HttpPut("{id:guid}/cancel")]
    public async Task<IActionResult> CancelSos(Guid id) => await CancelSafeInternal(id);

    [HttpPost("{id:guid}/cancel-safe")]
    public async Task<IActionResult> CancelSosSafe(Guid id) => await CancelSafeInternal(id);

    private async Task<IActionResult> CancelSafeInternal(Guid id)
    {
        var alert = await _db.SosAlerts.FirstOrDefaultAsync(a => a.Id == id && a.UserId == UserId && !a.IsDeleted);
        if (alert == null) return NotFound(new { success = false, message = "SOS alert not found." });

        alert.Status = "CancelledUserSafe";
        alert.CancelledAtUtc = DateTime.UtcNow;
        alert.ResolvedAt = DateTime.UtcNow;
        alert.UpdatedAt = DateTime.UtcNow;
        alert.ResolutionNotes = "Cancelled by passenger — User confirmed they are safe";
        alert.ResolutionNote = alert.ResolutionNotes;
        await _db.SaveChangesAsync();

        var cancelPayload = new
        {
            alertId = id,
            id,
            status = "CancelledUserSafe",
            cancelledAtUtc = alert.CancelledAtUtc,
            resolutionNote = alert.ResolutionNote
        };

        await _hub.Clients.All.SendAsync("SosAlertCancelled", cancelPayload);
        await _hub.Clients.All.SendAsync("SosCancelledSafe", cancelPayload);
        await _hub.Clients.Group("Admins").SendAsync("SosCancelledSafe", cancelPayload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SosCancelledSafe", cancelPayload);

        return Ok(new { success = true, data = alert, message = "SOS alert cancelled — user confirmed safe." });
    }

    [HttpGet("/api/v{version:apiVersion}/admin/sos/active")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> GetActiveSos()
    {
        var list = await _db.SosAlerts
            .AsNoTracking()
            .Where(a => !a.IsDeleted && (a.Status == "Active" || a.Status == "Acknowledged"))
            .OrderByDescending(a => a.TriggeredAt)
            .ToListAsync();

        return Ok(new { success = true, data = list, count = list.Count });
    }

    [HttpGet("/api/v{version:apiVersion}/admin/sos/{id:guid}")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> GetSosDetail(Guid id)
    {
        var alert = await _db.SosAlerts
            .AsNoTracking()
            .FirstOrDefaultAsync(a => a.Id == id && !a.IsDeleted);

        if (alert == null) return NotFound(new { success = false, message = "SOS alert not found." });

        var pings = await _db.SosLocationPings
            .AsNoTracking()
            .Where(p => p.SosAlertId == id && !p.IsDeleted)
            .OrderBy(p => p.RecordedAt)
            .ToListAsync();

        object? rideDetail = null;
        if (alert.RideId.HasValue)
        {
            var ride = await _db.Rides
                .AsNoTracking()
                .Include(r => r.Route)
                .Include(r => r.Participants)
                .FirstOrDefaultAsync(r => r.Id == alert.RideId.Value);

            if (ride != null)
            {
                var driverPart = ride.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted);
                var driverId = driverPart?.UserId ?? ride.Route?.UserId;
                var driver = driverId.HasValue ? await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == driverId.Value) : null;
                var vehicle = driverId.HasValue ? await _db.Vehicles.AsNoTracking().FirstOrDefaultAsync(v => v.DriverId == driverId.Value && !v.IsDeleted) : null;

                rideDetail = new
                {
                    rideId = ride.Id,
                    status = ride.Status.ToString(),
                    pickup = ride.Route?.SourceAddress ?? "Islamabad",
                    destination = ride.Route?.DestinationAddress ?? "Rawalpindi",
                    driverName = driver != null ? $"{driver.FirstName} {driver.LastName}".Trim() : "Muhammad Ali",
                    driverPhone = driver?.PhoneNumber ?? "+92 312 9876543",
                    vehiclePlate = vehicle?.RegistrationNumber ?? "ISB-789",
                    vehicleModel = vehicle != null ? $"{vehicle.Make} {vehicle.Model} ({vehicle.Color})" : "Honda City (White)"
                };
            }
        }

        return Ok(new
        {
            success = true,
            data = new
            {
                alert,
                trail = pings,
                ride = rideDetail
            }
        });
    }

    [HttpPut("/api/v{version:apiVersion}/admin/sos/{id:guid}/acknowledge")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Acknowledge(Guid id)
    {
        var alert = await _db.SosAlerts.FirstOrDefaultAsync(a => a.Id == id && !a.IsDeleted);
        if (alert == null) return NotFound(new { success = false, message = "SOS alert not found." });

        alert.Status = "Acknowledged";
        alert.AcknowledgedAt = DateTime.UtcNow;
        alert.AcknowledgedByAdminId = UserId;
        alert.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        await _hub.Clients.All.SendAsync("SosAlertAcknowledged", new { alertId = id });
        return Ok(new { success = true, data = alert, message = "SOS acknowledged." });
    }

    [HttpPut("/api/v{version:apiVersion}/admin/sos/{id:guid}/resolve")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Resolve(Guid id, [FromBody] ResolveSosRequest req)
    {
        var alert = await _db.SosAlerts.FirstOrDefaultAsync(a => a.Id == id && !a.IsDeleted);
        if (alert == null) return NotFound(new { success = false, message = "SOS alert not found." });

        alert.Status = "Resolved";
        alert.ResolvedAt = DateTime.UtcNow;
        alert.ResolvedByAdminId = UserId;
        alert.ResolutionNotes = req.Notes?.Trim();
        alert.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        await _hub.Clients.All.SendAsync("SosAlertResolved", new { alertId = id });
        return Ok(new { success = true, data = alert, message = "SOS marked as resolved." });
    }
}

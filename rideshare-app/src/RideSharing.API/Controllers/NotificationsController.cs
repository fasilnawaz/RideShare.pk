using System.Security.Claims;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RideSharing.Application.Interfaces;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

public class NotificationPreferencesDto
{
    public bool MatchAlerts { get; set; } = true;
    public bool ChatMessages { get; set; } = true;
    public bool RideStatusUpdates { get; set; } = true;
    public bool PaymentAlerts { get; set; } = true;
    public bool SOSAlerts { get; set; } = true;
}

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/notifications")]
[Authorize]
public class NotificationsController : ControllerBase
{
    private readonly INotificationService _svc;
    public NotificationsController(INotificationService svc) => _svc = svc;
    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet]
    public async Task<IActionResult> GetMine([FromQuery] int take = 50)
        => Ok(await _svc.GetMyAsync(UserId, take));

    [HttpGet("unread-count")]
    public async Task<IActionResult> UnreadCount()
        => Ok(await _svc.GetUnreadCountAsync(UserId));

    [HttpPost("{id:guid}/read")]
    public async Task<IActionResult> MarkRead(Guid id)
    {
        var r = await _svc.MarkReadAsync(UserId, id);
        return r.Success ? Ok(r) : NotFound(r);
    }

    [HttpPost("read-all")]
    public async Task<IActionResult> MarkAllRead()
        => Ok(await _svc.MarkAllReadAsync(UserId));

    [HttpGet("preferences")]
    public async Task<IActionResult> GetPreferences([FromServices] RideSharingDbContext db)
    {
        var user = await db.Users.FindAsync(UserId);
        if (user == null) return NotFound();
        return Ok(new NotificationPreferencesDto
        {
            MatchAlerts = user.PrefMatchAlerts,
            ChatMessages = user.PrefChatMessages,
            RideStatusUpdates = user.PrefRideStatusUpdates,
            PaymentAlerts = user.PrefPaymentAlerts,
            SOSAlerts = true
        });
    }

    [HttpPut("preferences")]
    public async Task<IActionResult> UpdatePreferences([FromBody] NotificationPreferencesDto dto, [FromServices] RideSharingDbContext db)
    {
        var user = await db.Users.FindAsync(UserId);
        if (user == null) return NotFound();
        user.PrefMatchAlerts = dto.MatchAlerts;
        user.PrefChatMessages = dto.ChatMessages;
        user.PrefRideStatusUpdates = dto.RideStatusUpdates;
        user.PrefPaymentAlerts = dto.PaymentAlerts;
        user.PrefSosAlerts = true;
        user.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();

        return Ok(new NotificationPreferencesDto
        {
            MatchAlerts = user.PrefMatchAlerts,
            ChatMessages = user.PrefChatMessages,
            RideStatusUpdates = user.PrefRideStatusUpdates,
            PaymentAlerts = user.PrefPaymentAlerts,
            SOSAlerts = true
        });
    }
}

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
[Route("api/v{version:apiVersion}/config")]
[Authorize]
public class AdminConfigController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IHubContext<RideHub> _hub;

    public AdminConfigController(RideSharingDbContext db, IHubContext<RideHub> hub)
    {
        _db = db;
        _hub = hub;
    }

    private Guid CurrentUserId =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var g) ? g : Guid.Empty;

    [HttpGet("maps")]
    [Authorize(Roles = "Passenger,Driver,Admin")]
    public async Task<IActionResult> GetMapConfig()
    {
        var s = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            preferGoogleMaps = s?.PreferGoogleMaps ?? true,
            googleMapsApiKey = s?.GoogleMapsApiKey ?? string.Empty
        }));
    }

    public class UpdateMapConfigDto
    {
        public string? GoogleMapsApiKey { get; set; }
        public bool? PreferGoogleMaps { get; set; }
    }

    [HttpGet("admin/maps")]
    [Authorize(Roles = "Admin")]
    [RequireAdminModule("system_settings")]
    public async Task<IActionResult> GetAdminMapConfig()
    {
        var s = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            preferGoogleMaps = s?.PreferGoogleMaps ?? true,
            googleMapsApiKey = s?.GoogleMapsApiKey ?? string.Empty
        }));
    }

    [HttpPut("admin/maps")]
    [Authorize(Roles = "Admin")]
    [RequireAdminModule("system_settings")]
    public async Task<IActionResult> UpdateAdminMapConfig([FromBody] UpdateMapConfigDto req)
    {
        var s = await _db.SystemSettings.FirstOrDefaultAsync();
        if (s == null)
        {
            s = new SystemSettings { CreatedAt = DateTime.UtcNow };
            _db.SystemSettings.Add(s);
        }

        if (req.GoogleMapsApiKey != null)
            s.GoogleMapsApiKey = req.GoogleMapsApiKey.Trim();
        if (req.PreferGoogleMaps.HasValue)
            s.PreferGoogleMaps = req.PreferGoogleMaps.Value;

        s.UpdatedByAdminId = CurrentUserId;
        s.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync();
        await _hub.Clients.All.SendAsync("SystemSettingsUpdated", s);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            preferGoogleMaps = s.PreferGoogleMaps,
            googleMapsApiKey = s.GoogleMapsApiKey
        }, "Map engine configuration updated."));
    }
}

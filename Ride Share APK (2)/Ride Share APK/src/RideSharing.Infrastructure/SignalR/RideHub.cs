using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.SignalR;

/// <summary>
/// Live ride hub. On connect, user joins user-{id} so match/accept notifications work
/// without requiring JoinRide first.
/// </summary>
[Authorize]
public class RideHub : Hub
{
  private readonly RideSharingDbContext _db;

  public RideHub(RideSharingDbContext db)
  {
    _db = db;
  }

  public const string AdminGroup = "Role_Admin";
  public const string DriverGroup = "Role_Driver";
  public const string PassengerGroup = "Role_Passenger";
  public static string GroupName(string rideId) => $"ride-{rideId}";
  public static string GroupName(Guid rideId) => $"ride-{rideId}";
  public static string RideGroup(Guid rideId) => $"Ride_{rideId}";
  public static string UserGroup(string userId) => $"user-{userId}";
  public static string UserGroup(Guid userId) => $"user-{userId}";
  public static string DriverUserGroup(Guid driverId) => $"Driver_{driverId}";
  public static string PassengerUserGroup(Guid passengerId) => $"Passenger_{passengerId}";

  private Guid? GetUserId()
  {
    var id =
        Context.User?.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? Context.User?.FindFirstValue("sub")
        ?? Context.User?.FindFirstValue("uid");
    return Guid.TryParse(id, out var g) ? g : null;
  }

  private string GetRole()
  {
    return Context.User?.FindFirstValue(ClaimTypes.Role)
        ?? Context.User?.FindFirst("role")?.Value
        ?? string.Empty;
  }

  /// <summary>
  /// Critical: join personal group and role groups on every connection.
  /// </summary>
  public override async Task OnConnectedAsync()
  {
    var userId = GetUserId();
    var role = GetRole();
    var isAdmin = Context.User?.IsInRole("Admin") == true || role.Equals("Admin", StringComparison.OrdinalIgnoreCase);
    var isDriver = Context.User?.IsInRole("Driver") == true || role.Equals("Driver", StringComparison.OrdinalIgnoreCase);
    var isPassenger = Context.User?.IsInRole("Passenger") == true || role.Equals("Passenger", StringComparison.OrdinalIgnoreCase);

    if (userId != null)
    {
      await Groups.AddToGroupAsync(Context.ConnectionId, UserGroup(userId.Value));
      await Groups.AddToGroupAsync(Context.ConnectionId, $"User_{userId.Value}");

      if (isDriver)
      {
        await Groups.AddToGroupAsync(Context.ConnectionId, $"Driver_{userId.Value}");
        await Groups.AddToGroupAsync(Context.ConnectionId, "Role_Driver");
      }
      if (isPassenger)
      {
        await Groups.AddToGroupAsync(Context.ConnectionId, $"Passenger_{userId.Value}");
        await Groups.AddToGroupAsync(Context.ConnectionId, "Role_Passenger");
      }

      // Automatically rejoin active ride groups on connect/reconnect so missed group joins never drop live events
      try
      {
        var activeRideIds = await _db.RideParticipants
            .AsNoTracking()
            .Where(p => p.UserId == userId.Value && !p.IsDeleted)
            .Select(p => p.RideId)
            .Distinct()
            .ToListAsync();

        foreach (var rid in activeRideIds)
        {
          await Groups.AddToGroupAsync(Context.ConnectionId, GroupName(rid));
          await Groups.AddToGroupAsync(Context.ConnectionId, RideGroup(rid));
        }
      }
      catch { /* non-fatal on connect */ }
    }

    if (isAdmin)
    {
      await Groups.AddToGroupAsync(Context.ConnectionId, "Admins");
      await Groups.AddToGroupAsync(Context.ConnectionId, "Role_Admin");
    }
    await base.OnConnectedAsync();
  }

  public async Task JoinRide(string rideId)
  {
    if (string.IsNullOrWhiteSpace(rideId) || !Guid.TryParse(rideId, out var rid))
      throw new HubException("Invalid ride id");

    var userId = GetUserId();
    if (userId == null)
      throw new HubException("Not authenticated");

    var isParticipant = await _db.RideParticipants
        .AsNoTracking()
        .AnyAsync(p => p.RideId == rid && p.UserId == userId.Value);

    if (!isParticipant)
    {
      var ride = await _db.Rides.AsNoTracking().FirstOrDefaultAsync(r => r.Id == rid);
      if (ride == null)
        throw new HubException("Ride not found");

      var driverId = ride.GetType().GetProperty("DriverId")?.GetValue(ride) as Guid?;
      var passengerId = ride.GetType().GetProperty("PassengerId")?.GetValue(ride) as Guid?;
      var createdBy = ride.GetType().GetProperty("CreatedByUserId")?.GetValue(ride) as Guid?;

      isParticipant =
          (driverId.HasValue && driverId == userId) ||
          (passengerId.HasValue && passengerId == userId) ||
          (createdBy.HasValue && createdBy == userId);
    }

    if (!isParticipant && Context.User?.IsInRole("Admin") != true)
      throw new HubException("You are not a participant of this ride");

    await Groups.AddToGroupAsync(Context.ConnectionId, GroupName(rid));
    await Groups.AddToGroupAsync(Context.ConnectionId, $"Ride_{rid}");
    await Groups.AddToGroupAsync(Context.ConnectionId, UserGroup(userId.Value));

    await Clients.Caller.SendAsync("JoinedRide", new { rideId });
  }

  public async Task LeaveRide(string rideId)
  {
    if (string.IsNullOrWhiteSpace(rideId)) return;
    await Groups.RemoveFromGroupAsync(Context.ConnectionId, GroupName(rideId));
    await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"Ride_{rideId}");
  }

  private static bool IsValidCoordinate(double latitude, double longitude) =>
      !double.IsNaN(latitude) && !double.IsInfinity(latitude) &&
      !double.IsNaN(longitude) && !double.IsInfinity(longitude) &&
      latitude is >= -90 and <= 90 &&
      longitude is >= -180 and <= 180 &&
      !(Math.Abs(latitude) < 0.0001 && Math.Abs(longitude) < 0.0001);

  public async Task StreamDriverLocation(double latitude, double longitude, double? heading, double? speedKmh, string? origin, string? destination, double? accuracyMeters = null, long? timestampMs = null)
  {
    var userId = GetUserId();
    if (userId == null) return;
    if (Context.User?.IsInRole("Driver") != true && Context.User?.IsInRole("Admin") != true) return;
    if (!IsValidCoordinate(latitude, longitude)) return;

    var reportedAt = timestampMs.HasValue && timestampMs.Value > 0
        ? DateTimeOffset.FromUnixTimeMilliseconds(timestampMs.Value).UtcDateTime
        : DateTime.UtcNow;

    var payload = new
    {
      driverId = userId.Value.ToString(),
      lat = latitude,
      lng = longitude,
      accuracyMeters = accuracyMeters,
      heading = heading ?? 0,
      speedKmh = speedKmh ?? 0,
      origin = origin ?? string.Empty,
      destination = destination ?? string.Empty,
      at = reportedAt
    };

    await Clients.Group("Role_Admin").SendAsync("DriverLocationStreamed", payload);
    await Clients.Group("Admins").SendAsync("DriverLocationStreamed", payload);
  }

  public async Task UpdateDriverLocation(string rideId, double latitude, double longitude, double? heading, double? speedKmh, double? accuracyMeters = null, long? timestampMs = null)
  {
    if (string.IsNullOrWhiteSpace(rideId) || !Guid.TryParse(rideId, out var rid)) return;
    var userId = GetUserId();
    if (userId == null) return;
    if (!IsValidCoordinate(latitude, longitude)) return;

    var ride = await _db.Rides.FirstOrDefaultAsync(r => r.Id == rid && !r.IsDeleted);
    if (ride == null) return;

    // Verify caller is a participant (driver) or Admin for this ride
    if (Context.User?.IsInRole("Admin") != true)
    {
      var isDriverParticipant = await _db.RideParticipants
          .AsNoTracking()
          .AnyAsync(p => p.RideId == rid && p.UserId == userId.Value && !p.IsDeleted);
      if (!isDriverParticipant) return;
    }

    var reportedAt = timestampMs.HasValue && timestampMs.Value > 0
        ? DateTimeOffset.FromUnixTimeMilliseconds(timestampMs.Value).UtcDateTime
        : DateTime.UtcNow;

    var payload = new
    {
      rideId,
      driverId = userId.Value.ToString(),
      lat = latitude,
      lng = longitude,
      accuracyMeters = accuracyMeters,
      heading = heading ?? 0,
      speedKmh = speedKmh ?? 0,
      at = reportedAt
    };

    await Clients.Group(GroupName(rid)).SendAsync("DriverLocationUpdated", payload);
    await Clients.Group($"Ride_{rid}").SendAsync("DriverLocationUpdated", payload);
    await Clients.Group("Role_Admin").SendAsync("DriverLocationUpdated", payload);
    await Clients.Group("Admins").SendAsync("DriverLocationUpdated", payload);
    try
    {
      ride.DriverCurrentLat = (decimal)latitude;
      ride.DriverCurrentLng = (decimal)longitude;
      await _db.SaveChangesAsync();
    }
    catch { /* ignore */ }
  }

  public async Task UpdatePassengerLocation(string rideId, double latitude, double longitude, double? accuracy = null)
  {
    if (string.IsNullOrWhiteSpace(rideId) || !Guid.TryParse(rideId, out var rid)) return;
    var userId = GetUserId();
    if (userId == null) return;
    if (double.IsNaN(latitude) || double.IsNaN(longitude) ||
        latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180 ||
        (latitude == 0 && longitude == 0))
      return;

    var ride = await _db.Rides
      .Include(r => r.Participants)
      .FirstOrDefaultAsync(r => r.Id == rid && !r.IsDeleted);
    if (ride == null) return;

    bool isActive = ride.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                    ride.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                    ride.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                    ride.Status == RideSharing.Domain.Enums.RideStatus.InProgress;
    if (!isActive) return;

    var isPassenger = ride.Participants.Any(p =>
      p.UserId == userId.Value &&
      p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger &&
      !p.IsDeleted);
    if (!isPassenger) return;

    var now = DateTime.UtcNow;
    ride.PassengerLocationSharingEnabled = true;
    ride.PassengerCurrentLat = (decimal)latitude;
    ride.PassengerCurrentLng = (decimal)longitude;
    ride.PassengerLocationAccuracy = accuracy;
    ride.PassengerLocationUpdatedAt = now;
    ride.PassengerLocationConsentAt ??= now;
    ride.UpdatedAt = now;
    await _db.SaveChangesAsync();

    var driverPart = ride.Participants.FirstOrDefault(p =>
      p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);

    var payload = new
    {
      rideId,
      passengerId = userId.Value.ToString(),
      driverId = driverPart?.UserId.ToString(),
      lat = latitude,
      lng = longitude,
      accuracy,
      sharingEnabled = true,
      at = now
    };

    await Clients.Group(GroupName(rid)).SendAsync("PassengerLocationUpdated", payload);
    await Clients.Group(RideGroup(rid)).SendAsync("PassengerLocationUpdated", payload);
    if (driverPart != null)
    {
      await Clients.Group(UserGroup(driverPart.UserId)).SendAsync("PassengerLocationUpdated", payload);
      await Clients.Group(DriverUserGroup(driverPart.UserId)).SendAsync("PassengerLocationUpdated", payload);
    }
    await Clients.Group(AdminGroup).SendAsync("PassengerLocationUpdated", payload);
  }

  public async Task StopPassengerLocationShare(string rideId)
  {
    if (string.IsNullOrWhiteSpace(rideId) || !Guid.TryParse(rideId, out var rid)) return;
    var userId = GetUserId();
    if (userId == null) return;

    var ride = await _db.Rides
      .Include(r => r.Participants)
      .FirstOrDefaultAsync(r => r.Id == rid && !r.IsDeleted);
    if (ride == null) return;

    var isPassenger = ride.Participants.Any(p =>
      p.UserId == userId.Value &&
      p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger &&
      !p.IsDeleted);
    if (!isPassenger) return;

    var now = DateTime.UtcNow;
    ride.PassengerLocationSharingEnabled = false;
    ride.PassengerCurrentLat = null;
    ride.PassengerCurrentLng = null;
    ride.PassengerLocationAccuracy = null;
    ride.PassengerLocationUpdatedAt = now;
    ride.UpdatedAt = now;
    await _db.SaveChangesAsync();

    var driverPart = ride.Participants.FirstOrDefault(p =>
      p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);

    var payload = new
    {
      rideId,
      passengerId = userId.Value.ToString(),
      driverId = driverPart?.UserId.ToString(),
      stopped = true,
      sharingEnabled = false,
      at = now
    };
    await Clients.Group(GroupName(rid)).SendAsync("PassengerLocationStopped", payload);
    await Clients.Group(RideGroup(rid)).SendAsync("PassengerLocationStopped", payload);
    if (driverPart != null)
    {
      await Clients.Group(UserGroup(driverPart.UserId)).SendAsync("PassengerLocationStopped", payload);
      await Clients.Group(DriverUserGroup(driverPart.UserId)).SendAsync("PassengerLocationStopped", payload);
    }
    await Clients.Group(AdminGroup).SendAsync("PassengerLocationStopped", payload);
  }

  public async Task PassengerOnMyWay(string rideId)
  {
    if (string.IsNullOrWhiteSpace(rideId) || !Guid.TryParse(rideId, out var rid)) return;
    var userId = GetUserId();
    var payload = new
    {
      rideId,
      passengerId = userId?.ToString(),
      message = "Passenger is on the way to the pickup spot",
      at = DateTime.UtcNow
    };
    await Clients.Group(GroupName(rid)).SendAsync("PassengerOnMyWay", payload);
    await Clients.Group($"Ride_{rid}").SendAsync("PassengerOnMyWay", payload);
    await Clients.Group("Role_Admin").SendAsync("PassengerOnMyWay", payload);
    await Clients.Group("Admins").SendAsync("PassengerOnMyWay", payload);
    await Clients.Group("Role_Driver").SendAsync("PassengerOnMyWay", payload);
  }

  public async Task UpdateRideStops(string rideId, object stops)
  {
    if (string.IsNullOrWhiteSpace(rideId) || !Guid.TryParse(rideId, out var rid)) return;
    var payload = new { rideId, stops, at = DateTime.UtcNow };
    await Clients.Group(GroupName(rid)).SendAsync("RideStopsUpdated", payload);
    await Clients.Group($"Ride_{rid}").SendAsync("RideStopsUpdated", payload);
    await Clients.Group("Role_Admin").SendAsync("RideStopsUpdated", payload);
    await Clients.Group("Admins").SendAsync("RideStopsUpdated", payload);
  }

  public override Task OnDisconnectedAsync(Exception? exception)
  {
    return base.OnDisconnectedAsync(exception);
  }
}

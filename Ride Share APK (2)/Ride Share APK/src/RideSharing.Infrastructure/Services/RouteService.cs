using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Geo;
using RideSharing.Application.DTOs.Routes;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.Geo;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class RouteService : IRouteService
{
  private readonly RideSharingDbContext _db;
  private readonly IRoutingService _routing;

  public RouteService(
      RideSharingDbContext db,
      IRoutingService routing)
  {
    _db = db;
    _routing = routing;
  }

  public async Task<ApiResponse<List<RouteDto>>> GetMyRoutesAsync(Guid userId)
  {
    var routes = await _db.Routes
        .Include(r => r.RideSchedules.Where(s => !s.IsDeleted))
        .Where(r => r.UserId == userId && !r.IsDeleted)
        .OrderByDescending(r => r.CreatedAt)
        .ToListAsync();

    return ApiResponse<List<RouteDto>>
        .SuccessResponse(routes.Select(Map).ToList());
  }

  public async Task<ApiResponse<RouteDto>> GetByIdAsync(
      Guid id,
      Guid userId,
      bool isAdmin)
  {
    var route = await _db.Routes
        .Include(r => r.RideSchedules.Where(s => !s.IsDeleted))
        .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

    if (route == null)
      return ApiResponse<RouteDto>
          .FailureResponse("Route not found.");

    if (!isAdmin && route.UserId != userId)
      return ApiResponse<RouteDto>
          .FailureResponse("You are not allowed to view this route.");

    return ApiResponse<RouteDto>
        .SuccessResponse(Map(route));
  }

  public async Task<ApiResponse<RouteDto>> CreateAsync(
      Guid userId,
      CreateRouteRequest request)
  {
    if (!TimeOnly.TryParse(
            request.PreferredDepartureTime,
            out var departure))
    {
      return ApiResponse<RouteDto>
          .FailureResponse("Invalid departure time.");
    }

    var route = new Route
    {
      Id = Guid.NewGuid(),
      UserId = userId,

      SourceLatitude = request.SourceLatitude,
      SourceLongitude = request.SourceLongitude,
      SourceAddress = request.SourceAddress.Trim(),

      DestinationLatitude = request.DestinationLatitude,
      DestinationLongitude = request.DestinationLongitude,
      DestinationAddress = request.DestinationAddress.Trim(),

      PreferredDepartureTime = departure,
      MaximumTimeToleranceMinutes =
            request.MaximumTimeToleranceMinutes,

      IsActive = request.IsActive,

      // ============================================
      // DRIVER / PASSENGER
      // ============================================

      IsDriverRoute = request.IsDriverRoute,

      AvailableSeats = request.IsDriverRoute
            ? request.AvailableSeats
            : 0,

      AllowedGender = ParseGenderPref(request.AllowedGender),

      CreatedAt = DateTime.UtcNow
    };

    var creator = await _db.Users.FindAsync(userId);
    if (creator != null && creator.Gender == Gender.Male &&
        (route.AllowedGender == GenderPreference.FemaleOnly || route.AllowedGender == GenderPreference.WomenOnly))
    {
      return ApiResponse<RouteDto>.FailureResponse("Male drivers cannot create women-only rides.");
    }

    foreach (var s in request.Schedules ?? new())
    {
      if (!s.HasAnyDay)
        continue;

      route.RideSchedules.Add(new RideSchedule
      {
        Id = Guid.NewGuid(),
        UserId = userId,
        RouteId = route.Id,

        Monday = s.Monday,
        Tuesday = s.Tuesday,
        Wednesday = s.Wednesday,
        Thursday = s.Thursday,
        Friday = s.Friday,
        Saturday = s.Saturday,
        Sunday = s.Sunday,

        IsActive = s.IsActive,
        EffectiveFrom = s.EffectiveFrom,
        EffectiveTo = s.EffectiveTo,

        CreatedAt = DateTime.UtcNow
      });
    }

    // Build & store road polyline
    await FillPolylineAsync(route);

    _db.Routes.Add(route);

    await _db.SaveChangesAsync();

    return ApiResponse<RouteDto>
        .SuccessResponse(
            Map(route),
            "Route created.");
  }

  public async Task<ApiResponse<RouteDto>> UpdateAsync(
      Guid id,
      Guid userId,
      bool isAdmin,
      UpdateRouteRequest request)
  {
    _db.ChangeTracker.Clear();

    var route = await _db.Routes
        .FirstOrDefaultAsync(
            r => r.Id == id && !r.IsDeleted);

    if (route == null)
    {
      return ApiResponse<RouteDto>
          .FailureResponse("Route not found.");
    }

    if (!isAdmin && route.UserId != userId)
    {
      return ApiResponse<RouteDto>
          .FailureResponse(
              "You are not allowed to modify this route.");
    }

    if (!TimeOnly.TryParse(
            request.PreferredDepartureTime,
            out var departure))
    {
      return ApiResponse<RouteDto>
          .FailureResponse("Invalid departure time.");
    }

    route.SourceLatitude = request.SourceLatitude;
    route.SourceLongitude = request.SourceLongitude;
    route.SourceAddress = request.SourceAddress.Trim();

    route.DestinationLatitude =
        request.DestinationLatitude;

    route.DestinationLongitude =
        request.DestinationLongitude;

    route.DestinationAddress =
        request.DestinationAddress.Trim();

    route.PreferredDepartureTime = departure;

    route.MaximumTimeToleranceMinutes =
        request.MaximumTimeToleranceMinutes;

    route.IsActive = request.IsActive;

    // ============================================
    // DRIVER / PASSENGER
    // ============================================

    route.IsDriverRoute = request.IsDriverRoute;

    route.AvailableSeats = request.IsDriverRoute
        ? request.AvailableSeats
        : 0;

    var newAllowedGender = ParseGenderPref(request.AllowedGender);
    var updCreator = await _db.Users.FindAsync(userId);
    if (updCreator != null && updCreator.Gender == Gender.Male &&
        (newAllowedGender == GenderPreference.FemaleOnly || newAllowedGender == GenderPreference.WomenOnly))
    {
      return ApiResponse<RouteDto>.FailureResponse("Male drivers cannot create women-only rides.");
    }
    route.AllowedGender = newAllowedGender;

    route.UpdatedAt = DateTime.UtcNow;

    // Remove old schedules
    // MongoDB store: load + update tracked entities (replaces the SQL-only ExecuteUpdateAsync)
    var oldSchedules = await _db.RideSchedules
        .IgnoreQueryFilters()
        .Where(s =>
            s.RouteId == id &&
            !s.IsDeleted)
        .ToListAsync();

    foreach (var old in oldSchedules)
    {
      old.IsDeleted = true;
      old.DeletedAt = DateTime.UtcNow;
      old.IsActive = false;
      old.UpdatedAt = DateTime.UtcNow;
    }

    // Add new schedules
    foreach (var s in request.Schedules ?? new())
    {
      if (!s.HasAnyDay)
        continue;

      _db.RideSchedules.Add(new RideSchedule
      {
        Id = Guid.NewGuid(),
        UserId = route.UserId,
        RouteId = route.Id,

        Monday = s.Monday,
        Tuesday = s.Tuesday,
        Wednesday = s.Wednesday,
        Thursday = s.Thursday,
        Friday = s.Friday,
        Saturday = s.Saturday,
        Sunday = s.Sunday,

        IsActive = s.IsActive,
        EffectiveFrom = s.EffectiveFrom,
        EffectiveTo = s.EffectiveTo,

        CreatedAt = DateTime.UtcNow
      });
    }

    // Refresh road polyline
    await FillPolylineAsync(route);

    try
    {
      await _db.SaveChangesAsync();
    }
    catch (DbUpdateConcurrencyException)
    {
      _db.ChangeTracker.Clear();

      return ApiResponse<RouteDto>
          .FailureResponse(
              "Route was modified by another process. Please retry.");
    }

    var reloaded = await _db.Routes
        .AsNoTracking()
        .Include(r =>
            r.RideSchedules.Where(s => !s.IsDeleted))
        .FirstAsync(r => r.Id == id);

    return ApiResponse<RouteDto>
        .SuccessResponse(
            Map(reloaded),
            "Route updated.");
  }

  public async Task<ApiResponse> DeleteAsync(
      Guid id,
      Guid userId,
      bool isAdmin)
  {
    var route = await _db.Routes
        .FirstOrDefaultAsync(
            r => r.Id == id && !r.IsDeleted);

    if (route == null)
    {
      return ApiResponse
          .FailureResponse("Route not found.");
    }

    if (!isAdmin && route.UserId != userId)
    {
      return ApiResponse
          .FailureResponse(
              "You are not allowed to delete this route.");
    }

    route.IsDeleted = true;
    route.DeletedAt = DateTime.UtcNow;
    route.IsActive = false;
    route.UpdatedAt = DateTime.UtcNow;

    await _db.SaveChangesAsync();

    return ApiResponse
        .SuccessResponse("Route deleted.");
  }

  /// <summary>
  /// Calls OSRM and stores road points on the route
  /// for corridor matching.
  /// </summary>
  private async Task FillPolylineAsync(
      Route route,
      CancellationToken ct = default)
  {
    try
    {
      var geo = await _routing.GetRouteAsync(
          (double)route.SourceLatitude,
          (double)route.SourceLongitude,
          (double)route.DestinationLatitude,
          (double)route.DestinationLongitude,
          ct);

      var points =
          geo.Points?.ToList()
          ?? new List<GeoPoint>();

      if (points.Count >= 2)
      {
        points =
            LehtrarCorridorPlaces
                .EnrichWithNearbyPlaces(
                    points,
                    maxKm: 1.5)
                .ToList();

        route.RoutePolylineJson =
            RoutePolylineCodec.Serialize(points);

        route.DistanceKm =
            geo.DistanceKm;

        route.DurationMinutes =
            geo.DurationMinutes;
      }
    }
    catch
    {
      // Leave polyline null.
      // Matching can call OSRM live later.
    }
  }

  private static RouteDto Map(Route r)
  {
    return new RouteDto
    {
      Id = r.Id,

      UserId = r.UserId,

      SourceLatitude =
            r.SourceLatitude,

      SourceLongitude =
            r.SourceLongitude,

      SourceAddress =
            r.SourceAddress,

      DestinationLatitude =
            r.DestinationLatitude,

      DestinationLongitude =
            r.DestinationLongitude,

      DestinationAddress =
            r.DestinationAddress,

      PreferredDepartureTime =
            r.PreferredDepartureTime
                .ToString("HH:mm"),

      MaximumTimeToleranceMinutes =
            r.MaximumTimeToleranceMinutes,

      IsActive =
            r.IsActive,

      // ============================================
      // DRIVER / PASSENGER
      // ============================================

      IsDriverRoute =
            r.IsDriverRoute,

      AvailableSeats =
            r.AvailableSeats,

      AllowedGender =
            r.AllowedGender.ToString(),

      CreatedAt =
            r.CreatedAt,

      Schedules =
            r.RideSchedules?
                .Where(s => !s.IsDeleted)
                .Select(s => new ScheduleDto
                {
                  Id = s.Id,

                  Monday = s.Monday,
                  Tuesday = s.Tuesday,
                  Wednesday = s.Wednesday,
                  Thursday = s.Thursday,
                  Friday = s.Friday,
                  Saturday = s.Saturday,
                  Sunday = s.Sunday,

                  IsActive = s.IsActive,

                  EffectiveFrom =
                        s.EffectiveFrom,

                  EffectiveTo =
                        s.EffectiveTo
                })
                .ToList()
            ?? new()
    };
  }

  private static GenderPreference ParseGenderPref(string? val)
  {
    if (string.IsNullOrWhiteSpace(val)) return GenderPreference.Any;
    var norm = val.Trim().ToLowerInvariant();
    if (norm is "femaleonly" or "womenonly" or "female" or "women") return GenderPreference.FemaleOnly;
    if (norm is "maleonly" or "menonly" or "male" or "men") return GenderPreference.MaleOnly;
    if (Enum.TryParse<GenderPreference>(val, true, out var p)) return p;
    return GenderPreference.Any;
  }
}

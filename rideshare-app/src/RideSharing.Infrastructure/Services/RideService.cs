using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Rides;
using RideSharing.Application.DTOs.Routes;
using RideSharing.Application.Interfaces;
using RideSharing.Application.DTOs.Realtime;
using RideSharing.Domain.Common;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class RideService : IRideService
{
  private readonly RideSharingDbContext _db;
  private readonly IRideRealtimeNotifier _realtime;
  private readonly INotificationService _notifications;
  private readonly IDriverWalletService? _walletService;
  private readonly IRouteCorridorMatcher _corridorMatcher;

  public RideService(
      RideSharingDbContext db,
      IRideRealtimeNotifier realtime,
      INotificationService notifications,
      IRouteCorridorMatcher corridorMatcher,
      IDriverWalletService? walletService = null)
  {
    _db = db;
    _realtime = realtime;
    _notifications = notifications;
    _corridorMatcher = corridorMatcher;
    _walletService = walletService;
  }

    private async Task PublishStatusAsync(Guid rideId, string status, string? previous, string message, Guid? byUser)
    {
        var evt = new RideStatusChangedEvent
        {
            RideId = rideId,
            Status = status,
            PreviousStatus = previous,
            Message = message,
            ChangedByUserId = byUser,
            At = DateTime.UtcNow
        };
        try
        {
            await _realtime.NotifyRideStatusAsync(rideId, evt);
            await _realtime.NotifyNotificationAsync(rideId, new RideNotificationEvent
            {
                RideId = rideId,
                Type = "status",
                Title = "Ride update",
                Message = message,
                At = DateTime.UtcNow
            });
            var participants = await _db.RideParticipants.AsNoTracking()
                .Where(p => p.RideId == rideId && !p.IsDeleted && p.UserId != byUser)
                .Select(p => p.UserId)
                .ToListAsync();
            foreach (var uid in participants)
            {
                await _realtime.NotifyRideStatusToUserAsync(uid, evt);
            }
        }
        catch { /* realtime must not break HTTP */ }

    try
    {
      var type = status switch
      {
        "Confirmed" => NotificationType.RideConfirmed,
        "DriverArriving" => NotificationType.DriverArriving,
        "DriverArrived" => NotificationType.DriverArrived,
        "InProgress" => NotificationType.RideStarted,
        "Completed" => NotificationType.RideCompleted,
        "Cancelled" => NotificationType.Cancellation,
        _ => NotificationType.General
      };
      await _notifications.CreateForRideParticipantsAsync(
          rideId, byUser, type, "Ride update", message, $"/app/rides/{rideId}");
    }
    catch { /* ignore notification failures */ }
  }

  public async Task<ApiResponse<RideDto>> CreateFromMatchAsync(Guid userId, Guid matchId)
  {
    var match = await _db.RideMatches
        .Include(m => m.RideRequest).ThenInclude(r => r!.Route)
        .Include(m => m.Vehicle)
        .FirstOrDefaultAsync(m => m.Id == matchId && !m.IsDeleted);

    if (match == null) return ApiResponse<RideDto>.FailureResponse("Match not found.");
    if (match.RideRequest.UserId != userId)
      return ApiResponse<RideDto>.FailureResponse("Only the passenger can create the ride from this match.");
    if (match.MatchedUserId == match.RideRequest.UserId)
      return ApiResponse<RideDto>.FailureResponse("Invalid match: driver and passenger are the same user.");
    if (match.Status != MatchStatus.Accepted && match.Status != MatchStatus.Pending)
      return ApiResponse<RideDto>.FailureResponse("Match must be pending or accepted.");

    var passenger = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == match.RideRequest.UserId && !u.IsDeleted);
    var driver = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == match.MatchedUserId && !u.IsDeleted);
    var driverProfile = await _db.DriverProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == match.MatchedUserId && !p.IsDeleted);
    var activeTrip = await _db.DriverTrips.AsNoTracking()
        .Where(t => t.DriverId == match.MatchedUserId && !t.IsDeleted &&
                    (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
        .OrderByDescending(t => t.CreatedAt)
        .FirstOrDefaultAsync();
    string? matchCorridorGenderFilter = null;
    if (!string.IsNullOrWhiteSpace(driverProfile?.PreferredCorridor))
    {
      try
      {
        using var gfDoc = System.Text.Json.JsonDocument.Parse(driverProfile.PreferredCorridor);
        if (gfDoc.RootElement.TryGetProperty("genderFilter", out var gfProp))
          matchCorridorGenderFilter = gfProp.GetString();
      }
      catch { }
    }

    var genderEval = RideSharing.Application.Common.WomenOnlyPolicy.Evaluate(
        passenger?.Gender,
        match.RideRequest.GenderPreference,
        passenger?.WomenOnlyPreference ?? false,
        driver?.Gender,
        activeTrip?.PassengerGenderPreference ?? PassengerGenderPreference.Anyone,
        driverProfile?.AllowedGender ?? GenderPreference.Any,
        driver?.WomenOnlyPreference ?? false,
        matchCorridorGenderFilter);
    if (!genderEval.IsEligible)
      return ApiResponse<RideDto>.FailureResponse(genderEval.RejectionReason ?? "Women Only restriction prevents this booking.");

    if (match.Status == MatchStatus.Pending)
    {
      match.Status = MatchStatus.Accepted;
      match.UpdatedAt = DateTime.UtcNow;
      match.RideRequest.Status = RideRequestStatus.Matched;
    }

    if (await _db.Rides.AsNoTracking().AnyAsync(r => r.RideMatchId == matchId && !r.IsDeleted))
      return ApiResponse<RideDto>.FailureResponse("A ride already exists for this match.");

    var activeDriverTrip = await _db.DriverTrips
        .Where(t => t.DriverId == match.MatchedUserId && !t.IsDeleted &&
                    (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
        .OrderByDescending(t => t.CreatedAt)
        .FirstOrDefaultAsync();

    var route = match.RideRequest.Route;
    var rideId = Guid.NewGuid();

    _db.Rides.Add(new Ride
    {
      Id = rideId,
      RideRequestId = match.RideRequestId,
      RideMatchId = match.Id,
      DriverTripId = activeDriverTrip?.Id,
      PnrCode = Ride.GeneratePnr(rideId),
      SeatsBooked = Math.Max(1, match.RideRequest.SeatsNeeded),
      RouteId = route.Id,
      VehicleId = match.VehicleId,
      TravelDate = match.RideRequest.TravelDate,
      ScheduledDepartureTime = match.RideRequest.PreferredDepartureTime,
      Status = RideStatus.Matched,
      PaymentMethod = "Cash",
      CreatedAt = DateTime.UtcNow
    });

    _db.RideParticipants.Add(new RideParticipant
    {
      Id = Guid.NewGuid(),
      RideId = rideId,
      UserId = match.RideRequest.UserId,
      Role = ParticipantRole.Passenger,
      CreatedAt = DateTime.UtcNow
    });
    _db.RideParticipants.Add(new RideParticipant
    {
      Id = Guid.NewGuid(),
      RideId = rideId,
      UserId = match.MatchedUserId,
      Role = ParticipantRole.Driver,
      CreatedAt = DateTime.UtcNow
    });
    _db.RideHistories.Add(new RideHistory
    {
      Id = Guid.NewGuid(),
      RideId = rideId,
      FromStatus = RideStatus.Requested,
      ToStatus = RideStatus.Matched,
      ChangedByUserId = userId,
      Note = "Ride created from accepted match",
      ChangedAt = DateTime.UtcNow,
      CreatedAt = DateTime.UtcNow
    });

    await _db.SaveChangesAsync();
    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(rideId), "Ride created.");
  }

  public async Task<ApiResponse<List<RideDto>>> GetMyRidesAsync(Guid userId, string? filter = null)
  {
    var query = _db.Rides.AsNoTracking()
        .Include(r => r.Route).Include(r => r.Vehicle)
        .Include(r => r.Participants).ThenInclude(p => p.User)
        .Include(r => r.History)
        .Where(r => !r.IsDeleted && r.Participants.Any(p => p.UserId == userId && !p.IsDeleted));

    filter = filter?.ToLowerInvariant();
    query = filter switch
    {
      "upcoming" => query.Where(r => r.Status == RideStatus.Matched || r.Status == RideStatus.Confirmed
          || r.Status == RideStatus.DriverArriving || r.Status == RideStatus.DriverArrived),
      "active" => query.Where(r => r.Status == RideStatus.DriverArriving || r.Status == RideStatus.DriverArrived
          || r.Status == RideStatus.InProgress),
      "history" => query.Where(r => r.Status == RideStatus.Completed || r.Status == RideStatus.Cancelled),
      _ => query
    };

    var list = await query.OrderByDescending(r => r.CreatedAt).ToListAsync();
    var rideIds = list.Select(r => r.Id).ToList();
    var payments = await _db.Payments.AsNoTracking().Where(p => rideIds.Contains(p.RideId)).ToListAsync();
    var ratings = await _db.Ratings.AsNoTracking().Where(rt => rideIds.Contains(rt.RideId) && rt.FromUserId == userId).ToListAsync();

    var dtos = list.Select(r => {
        var p = payments.FirstOrDefault(x => x.RideId == r.Id);
        var rt = ratings.FirstOrDefault(x => x.RideId == r.Id);
        return Map(r, p, rt);
    }).ToList();

    return ApiResponse<List<RideDto>>.SuccessResponse(dtos);
  }

  public async Task<ApiResponse<RideDto>> GetByIdAsync(Guid id, Guid userId, bool isAdmin)
  {
    var ride = await LoadRide(id);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");
    if (!isAdmin && !ride.Participants.Any(p => p.UserId == userId))
      return ApiResponse<RideDto>.FailureResponse("Not allowed.");
    var payment = await _db.Payments.AsNoTracking().FirstOrDefaultAsync(p => p.RideId == id);
    var rating = await _db.Ratings.AsNoTracking().FirstOrDefaultAsync(rt => rt.RideId == id && rt.FromUserId == userId);
    return ApiResponse<RideDto>.SuccessResponse(Map(ride, payment, rating));
  }

  public async Task<ApiResponse<RideDto>> ConfirmAsync(Guid id, Guid userId)
  {
    _db.ChangeTracker.Clear();
    var ride = await _db.Rides.Include(r => r.Participants)
        .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");

    var participant = ride.Participants.FirstOrDefault(p => p.UserId == userId && !p.IsDeleted);
    if (participant == null) return ApiResponse<RideDto>.FailureResponse("Not allowed.");
    if (ride.Status != RideStatus.Matched)
      return ApiResponse<RideDto>.FailureResponse($"Cannot confirm from status {ride.Status}.");
    if (participant.HasConfirmed)
      return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), "Already confirmed.");

    participant.HasConfirmed = true;
    participant.ConfirmedAt = DateTime.UtcNow;
    participant.UpdatedAt = DateTime.UtcNow;

    var allConfirmed = ride.Participants.Where(p => !p.IsDeleted).All(p => p.HasConfirmed);
    var roleName = participant.Role.ToString(); // Driver | Passenger

    if (allConfirmed)
    {
      try { RideStateMachine.EnsureCanTransition(ride.Status, RideStatus.Confirmed); }
      catch (InvalidOperationException ex) { return ApiResponse<RideDto>.FailureResponse(ex.Message); }

      var from = ride.Status;
      ride.Status = RideStatus.Confirmed;
      ride.ConfirmedAt = DateTime.UtcNow;
      if (ride.Route != null && !string.IsNullOrEmpty(ride.Route.RoutePolylineJson))
      {
        ride.RoutePolylineJson = ride.Route.RoutePolylineJson;
      }
      ride.UpdatedAt = DateTime.UtcNow;
      _db.RideHistories.Add(new RideHistory
      {
        Id = Guid.NewGuid(),
        RideId = ride.Id,
        FromStatus = from,
        ToStatus = RideStatus.Confirmed,
        ChangedByUserId = userId,
        Note = "Both parties confirmed",
        ChangedAt = DateTime.UtcNow,
        CreatedAt = DateTime.UtcNow
      });
    }
    else
    {
      _db.RideHistories.Add(new RideHistory
      {
        Id = Guid.NewGuid(),
        RideId = ride.Id,
        FromStatus = ride.Status,
        ToStatus = ride.Status,
        ChangedByUserId = userId,
        Note = $"{roleName} confirmed",
        ChangedAt = DateTime.UtcNow,
        CreatedAt = DateTime.UtcNow
      });
    }

    try { await _db.SaveChangesAsync(); }
    catch (DbUpdateConcurrencyException)
    {
      _db.ChangeTracker.Clear();
      return ApiResponse<RideDto>.FailureResponse("Data changed. Refresh and try Confirm again.");
    }

    // Broadcast / inbox: other party must NOT see "Your confirmation..."
    var broadcastMsg = allConfirmed
        ? "Both parties confirmed. Ride is confirmed."
        : $"{roleName} confirmed the ride. Waiting for the other party to confirm.";

    // HTTP response for the person who clicked Confirm
    var actorMsg = allConfirmed
        ? "Both parties confirmed. Ride is confirmed."
        : "Your confirmation recorded. Waiting for the other party.";

    var dto = await LoadDto(id);
    await PublishStatusAsync(id, dto.Status, null, broadcastMsg, userId);
    return ApiResponse<RideDto>.SuccessResponse(dto, actorMsg);
  }

  public Task<ApiResponse<RideDto>> MarkDriverArrivingAsync(Guid id, Guid userId)
      => SimpleTransition(id, userId, RideStatus.DriverArriving, true, "Driver is arriving");

  public async Task<ApiResponse<RideDto>> MarkDriverArrivedAsync(Guid id, Guid userId)
  {
    var ride = await _db.Rides.Include(r => r.Participants)
        .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");

    // Generate random 4-digit boarding OTP
    var otp = new Random().Next(1000, 9999).ToString();
    ride.ArrivedAt = DateTime.UtcNow;
    ride.BoardingOtp = otp;
    ride.OtpVerified = false;
    await _db.SaveChangesAsync();

    var result = await SimpleTransition(id, userId, RideStatus.DriverArrived, true, "Driver arrived");
    if (!result.Success) return result;

    // Send boarding OTP notification to passenger(s)
    var passengers = ride.Participants.Where(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);
    foreach (var passenger in passengers)
    {
      await _notifications.CreateForUserAsync(
          passenger.UserId,
          NotificationType.General,
          "Boarding Code",
          $"Your boarding code: {otp}. Show this code to your driver.",
          ride.Id,
          $"/app/rides/lifecycle/{ride.Id}");
    }

    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), "Driver arrived. Boarding code generated.");
  }

  public async Task<ApiResponse<RideDto>> StartAsync(Guid id, Guid userId, string? otp = null)
  {
    var ride = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");

    var isDriver = ride.Participants.Any(p => p.UserId == userId && p.Role == ParticipantRole.Driver && !p.IsDeleted);
    if (!isDriver) return ApiResponse<RideDto>.FailureResponse("Only the driver can perform this action.");

    if (!string.IsNullOrWhiteSpace(ride.BoardingOtp))
    {
      if (string.IsNullOrWhiteSpace(otp) || otp.Trim() != ride.BoardingOtp.Trim())
      {
        return ApiResponse<RideDto>.FailureResponse("Invalid boarding OTP. Ask passenger for their 4-digit code.");
      }
    }

    var result = await SimpleTransition(id, userId, RideStatus.InProgress, true, "Ride started");
    if (!result.Success) return result;

    ride.OtpVerified = true;
    ride.BoardingOtp = null;
    ride.StartedAt = DateTime.UtcNow;
    await _db.SaveChangesAsync();

    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), "Ride started.");
  }

  public async Task<ApiResponse<RideDto>> CompleteAsync(Guid id, Guid userId, bool skipTest = false)
  {
    if (skipTest)
    {
      var sysSettings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
      if (sysSettings != null && !sysSettings.TestingModeEnabled)
        return ApiResponse<RideDto>.FailureResponse("QA testing skip mode is currently disabled by Admin.");

      var skipRide = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
      if (skipRide == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");
      if (!skipRide.Participants.Any(p => p.UserId == userId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
        return ApiResponse<RideDto>.FailureResponse("Only the assigned driver can complete this ride.");

      var prevStatus = skipRide.Status;
      skipRide.Status = RideStatus.Completed;
      skipRide.StartedAt ??= DateTime.UtcNow;
      skipRide.CompletedAt = DateTime.UtcNow;
      skipRide.OtpVerified = true;
      skipRide.CompletedViaTestSkip = true;
      skipRide.FareAmount ??= 180m;
      skipRide.UpdatedAt = DateTime.UtcNow;

      _db.RideHistories.Add(new RideHistory
      {
        Id = Guid.NewGuid(),
        RideId = skipRide.Id,
        FromStatus = prevStatus,
        ToStatus = RideStatus.Completed,
        ChangedByUserId = userId,
        Note = "Ride completed via QA Test Skip",
        ChangedAt = DateTime.UtcNow,
        CreatedAt = DateTime.UtcNow
      });

      var pendingPayments = await _db.Payments.Where(p => p.RideId == id && p.Status != PaymentStatus.Completed && !p.IsDeleted).ToListAsync();
      foreach (var pay in pendingPayments)
      {
        pay.Status = PaymentStatus.Completed;
        pay.CompletedAt = DateTime.UtcNow;
      }

      await _db.SaveChangesAsync();

      if (_walletService != null)
      {
        await _walletService.DeductCommissionOnRideCompleteAsync(id);
      }

      await PublishStatusAsync(id, RideStatus.Completed.ToString(), prevStatus.ToString(), "Ride completed (Test Skip)", userId);
      return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), "Ride completed via Test Skip.");
    }

    var result = await SimpleTransition(id, userId, RideStatus.Completed, true, "Ride completed");
    if (!result.Success) return result;
    var ride = await _db.Rides.FirstOrDefaultAsync(r => r.Id == id);
    if (ride != null) { ride.CompletedAt = DateTime.UtcNow; ride.FareAmount ??= 0; await _db.SaveChangesAsync(); }
    if (_walletService != null)
    {
      await _walletService.DeductCommissionOnRideCompleteAsync(id);
    }
    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), "Ride completed.");
  }

  public async Task<ApiResponse<RideDto>> CancelAsync(Guid id, Guid userId, string? reason)
  {
    _db.ChangeTracker.Clear();
    var ride = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");
    if (!ride.Participants.Any(p => p.UserId == userId && !p.IsDeleted))
      return ApiResponse<RideDto>.FailureResponse("Not allowed.");

    try { RideStateMachine.EnsureCanTransition(ride.Status, RideStatus.Cancelled); }
    catch (InvalidOperationException ex) { return ApiResponse<RideDto>.FailureResponse(ex.Message); }

    var from = ride.Status;
    ride.Status = RideStatus.Cancelled;
    ride.CancelledAt = DateTime.UtcNow;
    ride.CancellationReason = reason;
    ride.UpdatedAt = DateTime.UtcNow;
    _db.RideHistories.Add(new RideHistory
    {
      Id = Guid.NewGuid(),
      RideId = ride.Id,
      FromStatus = from,
      ToStatus = RideStatus.Cancelled,
      ChangedByUserId = userId,
      Note = reason ?? "Cancelled by user",
      ChangedAt = DateTime.UtcNow,
      CreatedAt = DateTime.UtcNow
    });

    try { await _db.SaveChangesAsync(); }
    catch (DbUpdateConcurrencyException)
    {
      return ApiResponse<RideDto>.FailureResponse("Concurrent update. Refresh and try again.");
    }

    await PublishStatusAsync(id, RideStatus.Cancelled.ToString(), from.ToString(), "Ride cancelled.", userId);
    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), "Ride cancelled.");
  }

  private async Task<ApiResponse<RideDto>> SimpleTransition(Guid id, Guid userId, RideStatus to, bool driverOnly, string note)
  {
    _db.ChangeTracker.Clear();
    var ride = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");

    var isDriver = ride.Participants.Any(p => p.UserId == userId && p.Role == ParticipantRole.Driver && !p.IsDeleted);
    var isPart = ride.Participants.Any(p => p.UserId == userId && !p.IsDeleted);
    if (driverOnly && !isDriver) return ApiResponse<RideDto>.FailureResponse("Only the driver can perform this action.");
    if (!driverOnly && !isPart) return ApiResponse<RideDto>.FailureResponse("Not allowed.");

    try { RideStateMachine.EnsureCanTransition(ride.Status, to); }
    catch (InvalidOperationException ex) { return ApiResponse<RideDto>.FailureResponse(ex.Message); }

    var from = ride.Status;
    ride.Status = to;
    ride.UpdatedAt = DateTime.UtcNow;
    _db.RideHistories.Add(new RideHistory
    {
      Id = Guid.NewGuid(),
      RideId = ride.Id,
      FromStatus = from,
      ToStatus = to,
      ChangedByUserId = userId,
      Note = note,
      ChangedAt = DateTime.UtcNow,
      CreatedAt = DateTime.UtcNow
    });

    try { await _db.SaveChangesAsync(); }
    catch (DbUpdateConcurrencyException)
    {
      return ApiResponse<RideDto>.FailureResponse("Concurrent update. Refresh and try again.");
    }

    await PublishStatusAsync(id, to.ToString(), from.ToString(), note, userId);
    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), note);
  }

  private async Task<Ride?> LoadRide(Guid id) =>
      await _db.Rides.AsNoTracking()
          .Include(r => r.Route).Include(r => r.Vehicle)
          .Include(r => r.Participants).ThenInclude(p => p.User)
          .Include(r => r.History)
          .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

  public async Task<ApiResponse<List<NearbyRideResultDto>>> SearchNearbyAsync(Guid userId, SearchNearbyRidesRequest request)
  {
    var sysSettings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
    var defaultRadius = sysSettings?.SearchRadiusKm > 0 ? sysSettings.SearchRadiusKm : 6.0;
    var radius = request.RadiusKm > 0 ? request.RadiusKm : defaultRadius;

    var requestingUser = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId);
    var passengerGender = requestingUser?.Gender ?? Gender.PreferNotToSay;
    var passengerWomenOnlyFlag = requestingUser?.WomenOnlyPreference ?? false;
    var requestedGenderPref = RideSharing.Application.Common.WomenOnlyPolicy.ParseGenderPreference(request.GenderPreference, passengerWomenOnlyFlag);
    if (RideSharing.Application.Common.WomenOnlyPolicy.IsWomenOnly(requestedGenderPref) &&
        !RideSharing.Application.Common.WomenOnlyPolicy.IsVerifiedFemale(requestingUser?.Gender))
    {
      return ApiResponse<List<NearbyRideResultDto>>.FailureResponse("Women Only ride matching is only available for female accounts.");
    }

    var onlineProfiles = await _db.DriverProfiles
        .AsNoTracking()
        .Include(p => p.User)
            .ThenInclude(u => u.UserRoles)
                .ThenInclude(ur => ur.Role)
        .Where(p => p.IsAvailable && !p.IsDeleted && p.User.IsActive && !p.User.IsDeleted && p.UserId != userId)
        .OrderByDescending(p => p.UpdatedAt ?? p.CreatedAt)
        .ToListAsync();

    var availableDriverIds = onlineProfiles.Select(p => p.UserId).Distinct().ToList();

    var driverRoutes = await _db.Routes
        .AsNoTracking()
        .Where(r => r.IsActive && r.IsDriverRoute && !r.IsDeleted && availableDriverIds.Contains(r.UserId))
        .OrderByDescending(r => r.CreatedAt)
        .ToListAsync();

    var activeTrips = await _db.DriverTrips
        .AsNoTracking()
        .Where(t => availableDriverIds.Contains(t.DriverId) && !t.IsDeleted &&
                    (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress))
        .OrderByDescending(t => t.CreatedAt)
        .ToListAsync();

    var activeRides = await _db.Rides
        .AsNoTracking()
        .Include(r => r.Participants).ThenInclude(p => p.User)
        .Include(r => r.Route)
        .Where(r => !r.IsDeleted &&
                    (r.Status == RideStatus.Confirmed ||
                     r.Status == RideStatus.DriverArriving ||
                     r.Status == RideStatus.DriverArrived ||
                     r.Status == RideStatus.InProgress))
        .ToListAsync();

    var vehicles = await _db.Vehicles
        .AsNoTracking()
        .Include(v => v.VehicleType)
        .Where(v => availableDriverIds.Contains(v.DriverId) && v.IsActive && !v.IsDeleted)
        .ToListAsync();

    var baseFare = sysSettings?.BaseFarePkr ?? 30m;
    var perKmRate = sysSettings?.PerKmRatePkr > 0 ? sysSettings.PerKmRatePkr : 22m;
    var minFare = sysSettings?.MinimumFarePkr > 0 ? sysSettings.MinimumFarePkr : 80m;

    var destDistKm = HaversineKm(
        request.PickupLatitude, request.PickupLongitude,
        request.DestinationLatitude, request.DestinationLongitude);
    var estimatedFare = Math.Max(minFare, Math.Round(baseFare + (decimal)Math.Max(1.0, destDistKm) * perKmRate));

    var results = new List<NearbyRideResultDto>();
    var seenDriverIds = new HashSet<Guid>();

    foreach (var dp in onlineProfiles)
    {
      var driver = dp.User;
      if (!seenDriverIds.Add(driver.Id))
        continue;

      var roleNames = driver.UserRoles
          .Where(ur => !ur.IsDeleted && ur.Role != null)
          .Select(ur => ur.Role.Name)
          .ToList();
      if (!roleNames.Contains("Driver", StringComparer.OrdinalIgnoreCase) ||
          roleNames.Contains("Admin", StringComparer.OrdinalIgnoreCase) ||
          driver.AdminLevel != null)
      {
        continue;
      }

      var trip = activeTrips.FirstOrDefault(t => t.DriverId == dp.UserId);
      var dr = driverRoutes.FirstOrDefault(r => r.UserId == dp.UserId);
      var veh = vehicles.FirstOrDefault(v => v.DriverId == dp.UserId);

      string? corridorGenderFilter = null;
      if (!string.IsNullOrWhiteSpace(dp.PreferredCorridor))
      {
        try
        {
          using var gfDoc = System.Text.Json.JsonDocument.Parse(dp.PreferredCorridor);
          if (gfDoc.RootElement.TryGetProperty("genderFilter", out var gfProp))
            corridorGenderFilter = gfProp.GetString();
        }
        catch { }
      }

      var genderEval = RideSharing.Application.Common.WomenOnlyPolicy.Evaluate(
          passengerGender,
          requestedGenderPref,
          passengerWomenOnlyFlag,
          driver.Gender,
          trip?.PassengerGenderPreference ?? PassengerGenderPreference.Anyone,
          dp.AllowedGender,
          driver.WomenOnlyPreference,
          corridorGenderFilter);
      if (!genderEval.IsEligible)
        continue;

      var driverRides = activeRides
          .Where(r => r.Participants.Any(p => p.UserId == dp.UserId && p.Role == ParticipantRole.Driver && !p.IsDeleted)
                   || (r.Route != null && r.Route.UserId == dp.UserId))
          .ToList();

      var totalSeats = trip?.TotalSeats > 0
          ? trip.TotalSeats
          : (veh?.SeatingCapacity > 0 ? veh.SeatingCapacity : 4);

      var viaLabel = "Via Islamabad Expressway · Faizabad";
      string? corridorPolyline = null;
      string corridorOrigin = trip?.SourceAddress ?? dr?.SourceAddress ?? "Corridor Start";
      string corridorDest = trip?.DestinationAddress ?? dr?.DestinationAddress ?? "Corridor Destination";
      double? corrOriginLat = null, corrOriginLng = null, corrDestLat = null, corrDestLng = null;
      var bookedRidersList = new List<BookedRiderDto>();

      if (trip != null && !string.IsNullOrWhiteSpace(trip.ViaRoads))
      {
        try
        {
          var viaRoads = System.Text.Json.JsonSerializer.Deserialize<List<string>>(trip.ViaRoads);
          if (viaRoads != null && viaRoads.Count > 0)
            viaLabel = $"via {string.Join(", ", viaRoads)}";
        }
        catch { }
      }

      if (!string.IsNullOrWhiteSpace(dp.PreferredCorridor))
      {
        try
        {
          using var doc = System.Text.Json.JsonDocument.Parse(dp.PreferredCorridor);
          var root = doc.RootElement;
          if (root.TryGetProperty("origin", out var op) && !string.IsNullOrWhiteSpace(op.GetString())) corridorOrigin = op.GetString()!;
          if (root.TryGetProperty("destination", out var dpProp) && !string.IsNullOrWhiteSpace(dpProp.GetString())) corridorDest = dpProp.GetString()!;
          if (root.TryGetProperty("selectedViaRouteLabel", out var vlp) && !string.IsNullOrWhiteSpace(vlp.GetString())) viaLabel = vlp.GetString()!;
          if (root.TryGetProperty("totalSeats", out var tsp) && tsp.GetInt32() > 0) totalSeats = tsp.GetInt32();
          if (root.TryGetProperty("routePolyline", out var rpp)) corridorPolyline = rpp.GetString();
          if (root.TryGetProperty("originLat", out var olat)) corrOriginLat = olat.GetDouble();
          if (root.TryGetProperty("originLng", out var olng)) corrOriginLng = olng.GetDouble();
          if (root.TryGetProperty("destLat", out var dlatP)) corrDestLat = dlatP.GetDouble();
          if (root.TryGetProperty("destLng", out var dlngP)) corrDestLng = dlngP.GetDouble();
          if (root.TryGetProperty("bookedRiders", out var brp) && brp.ValueKind == System.Text.Json.JsonValueKind.Array)
          {
            foreach (var el in brp.EnumerateArray())
            {
              var item = System.Text.Json.JsonSerializer.Deserialize<BookedRiderDto>(el.GetRawText(), new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true });
              if (item != null && !string.Equals(item.Status, "Cancelled", StringComparison.OrdinalIgnoreCase)
                  && !string.Equals(item.Status, "Completed", StringComparison.OrdinalIgnoreCase))
              {
                bookedRidersList.Add(item);
              }
            }
          }
        }
        catch { }
      }

      // Merge any live active Ride passengers not already represented in bookedRidersList
      foreach (var ar in driverRides)
      {
        var passPart = ar.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Passenger && !p.IsDeleted);
        if (passPart != null && !bookedRidersList.Any(b => b.PassengerId == passPart.UserId))
        {
          var pGender = passPart.User?.Gender == Gender.Female ? "Female" : (passPart.User?.Gender == Gender.Male ? "Male" : "PreferNotToSay");
          bookedRidersList.Add(new BookedRiderDto
          {
            PassengerId = passPart.UserId,
            Name = passPart.User != null ? $"{passPart.User.FirstName} {passPart.User.LastName}".Trim() : "Passenger",
            Gender = pGender,
            SeatsBooked = 1,
            Pickup = ar.Route?.SourceAddress ?? "",
            Dropoff = ar.Route?.DestinationAddress ?? "",
            Fare = ar.FareAmount ?? 180m,
            Status = ar.Status.ToString()
          });
        }
      }

      var bookedSeats = Math.Max(driverRides.Count, bookedRidersList.Sum(b => Math.Max(1, b.SeatsBooked)));
      var availableSeats = Math.Max(0, totalSeats - bookedSeats);
      if (availableSeats < request.SeatsNeeded)
        continue;

      var latestActiveRide = driverRides.OrderByDescending(r => r.CreatedAt).FirstOrDefault();
      var driverLat = (double?)latestActiveRide?.DriverCurrentLat
          ?? (double?)trip?.LastKnownLatitude
          ?? corrOriginLat
          ?? (double?)trip?.SourceLatitude
          ?? (double?)dr?.SourceLatitude
          ?? 0;
      var driverLng = (double?)latestActiveRide?.DriverCurrentLng
          ?? (double?)trip?.LastKnownLongitude
          ?? corrOriginLng
          ?? (double?)trip?.SourceLongitude
          ?? (double?)dr?.SourceLongitude
          ?? 0;

      var polyJson = !string.IsNullOrWhiteSpace(corridorPolyline)
          ? corridorPolyline
          : trip?.RouteGeometry;

      var startLat = corrOriginLat ?? (double?)trip?.SourceLatitude ?? (double?)dr?.SourceLatitude;
      var startLng = corrOriginLng ?? (double?)trip?.SourceLongitude ?? (double?)dr?.SourceLongitude;
      var endLat = corrDestLat ?? (double?)trip?.DestinationLatitude ?? (double?)dr?.DestinationLatitude;
      var endLng = corrDestLng ?? (double?)trip?.DestinationLongitude ?? (double?)dr?.DestinationLongitude;

      var polyline = _corridorMatcher.ParsePolyline(polyJson, startLat, startLng, endLat, endLng);

      if (driverLat == 0 && polyline.Count > 0)
      {
        driverLat = polyline[0].Latitude;
        driverLng = polyline[0].Longitude;
      }
      if (driverLat == 0)
      {
        driverLat = 33.6625;
        driverLng = 73.0844;
      }

      double distKm;
      if (polyline.Count >= 2)
      {
        // CORRIDOR & FORWARD DIRECTION CHECK (<= 6.0 km perpendicular, forward along route)
        var eval = _corridorMatcher.EvaluateCorridorMatch(
            (double)request.PickupLatitude,
            (double)request.PickupLongitude,
            (double)request.DestinationLatitude,
            (double)request.DestinationLongitude,
            polyline,
            driverLat,
            driverLng,
            maxPerpendicularKm: 6.0,
            maxSearchRadiusKm: radius);

        if (!eval.IsMatch)
          continue;

        distKm = eval.DistanceFromDriverKm;
      }
      else
      {
        // Open-Mode online driver (no custom route defined): match within search radius
        distKm = HaversineKm(request.PickupLatitude, request.PickupLongitude, (decimal)driverLat, (decimal)driverLng);
        if (distKm > radius)
          continue;
      }

      var vehName = veh != null ? $"{veh.Make} {veh.Model}" : "Standard Car";
      var vehType = veh?.VehicleType?.Name ?? "Car";
      var vehPlate = veh?.RegistrationNumber ?? "ICT-2024";

      var femaleCount = bookedRidersList.Count(r => r.Gender?.Equals("Female", StringComparison.OrdinalIgnoreCase) == true);
      var maleCount = bookedRidersList.Count(r => r.Gender?.Equals("Male", StringComparison.OrdinalIgnoreCase) == true);
      string genderBreakdown;
      if (bookedRidersList.Count == 0)
      {
        genderBreakdown = $"All {totalSeats} seats available";
      }
      else
      {
        var parts = new List<string>();
        if (femaleCount > 0) parts.Add($"{femaleCount} Female");
        if (maleCount > 0) parts.Add($"{maleCount} Male");
        if (parts.Count == 0) parts.Add($"{bookedSeats} booked");
        genderBreakdown = $"{string.Join(", ", parts)} seated · {availableSeats} seats left";
      }

      var driverDisplayName = $"{driver.FirstName} {driver.LastName}".Trim();
      if (string.IsNullOrWhiteSpace(driverDisplayName) ||
          driverDisplayName.Equals("System Admin", StringComparison.OrdinalIgnoreCase) ||
          driverDisplayName.Equals("Administrator", StringComparison.OrdinalIgnoreCase) ||
          driverDisplayName.Equals("Super Admin", StringComparison.OrdinalIgnoreCase))
      {
        driverDisplayName = "Driver information unavailable";
      }

      results.Add(new NearbyRideResultDto
      {
        Id = trip?.Id ?? dr?.Id ?? dp.UserId,
        DriverId = dp.UserId,
        DriverName = driverDisplayName,
        DriverRating = dp.AverageRating > 0 ? (double)dp.AverageRating : 4.85,
        VehicleInfo = vehName,
        VehicleType = vehType,
        VehiclePlate = vehPlate,
        DistanceKm = Math.Round(distKm, 1),
        EstimatedArrivalMinutes = (int)Math.Max(2, Math.Round(distKm * 3.0)),
        TotalSeats = totalSeats,
        AvailableSeats = availableSeats,
        SelectedViaRouteLabel = viaLabel,
        RoutePolyline = polyJson ?? string.Empty,
        BookedRiders = bookedRidersList,
        GenderBreakdownText = genderBreakdown,
        EstimatedFare = estimatedFare,
        SourceAddress = corridorOrigin,
        DestinationAddress = corridorDest,
        DriverLatitude = (decimal)driverLat,
        DriverLongitude = (decimal)driverLng,
        IsVerified = driver.IsVerified,
        GenderPreference = trip?.PassengerGenderPreference.ToString() ?? "Any"
      });
    }

    results = results.OrderBy(r => r.DistanceKm).ToList();
    return ApiResponse<List<NearbyRideResultDto>>.SuccessResponse(results);
  }

  private static double HaversineKm(decimal lat1, decimal lon1, decimal lat2, decimal lon2)
  {
    var r = 6371.0;
    var dLat = (double)(lat2 - lat1) * Math.PI / 180.0;
    var dLon = (double)(lon2 - lon1) * Math.PI / 180.0;
    var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
            Math.Cos((double)lat1 * Math.PI / 180.0) * Math.Cos((double)lat2 * Math.PI / 180.0) *
            Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
    var c = 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
    return r * c;
  }

  private async Task<RideDto> LoadDto(Guid id) => Map((await LoadRide(id))!);

  private static RideDto Map(Ride r, RideSharing.Domain.Entities.Payment? payment = null, Rating? rating = null) => new()
  {
    Id = r.Id,
    RouteId = r.RouteId,
    SourceAddress = r.Route?.SourceAddress ?? "",
    DestinationAddress = r.Route?.DestinationAddress ?? "",
    PickupLatitude = r.Route?.SourceLatitude,
    PickupLongitude = r.Route?.SourceLongitude,
    DestinationLatitude = r.Route?.DestinationLatitude,
    DestinationLongitude = r.Route?.DestinationLongitude,
    DriverCurrentLat = r.DriverCurrentLat,
    DriverCurrentLng = r.DriverCurrentLng,
    RoutePolylineJson = r.RoutePolylineJson ?? r.Route?.RoutePolylineJson,
    DistanceKm = r.DistanceKm ?? (r.Route != null ? (decimal)r.Route.DistanceKm : null),
    TravelDate = r.TravelDate,
    ScheduledDepartureTime = r.ScheduledDepartureTime.ToString("HH:mm"),
    Status = r.Status.ToString(),
    VehicleId = r.VehicleId,
    VehicleInfo = r.Vehicle != null ? $"{r.Vehicle.Make} ({r.Vehicle.RegistrationNumber})" : null,
    FareAmount = r.FareAmount,
    CancellationReason = r.CancellationReason,
    ConfirmedAt = r.ConfirmedAt,
    StartedAt = r.StartedAt,
    CompletedAt = r.CompletedAt,
    DriverName = r.Participants?.FirstOrDefault(p => !p.IsDeleted && p.Role == ParticipantRole.Driver)?.User != null
        ? $"{r.Participants.First(p => !p.IsDeleted && p.Role == ParticipantRole.Driver).User!.FirstName} {r.Participants.First(p => !p.IsDeleted && p.Role == ParticipantRole.Driver).User!.LastName}".Trim()
        : null,
    DriverAvatarUrl = r.Participants?.FirstOrDefault(p => !p.IsDeleted && p.Role == ParticipantRole.Driver)?.User?.ProfileImageUrl,
    VehicleType = r.Vehicle != null && (r.Vehicle.Make.Contains("Bike") || r.Vehicle.Model.Contains("CD 70")) ? "Bike" : "Car",
    Notes = r.Notes,
    PaymentMethod = payment != null
        ? (payment.Method == PaymentMethodType.MockWallet ? "Wallet" : payment.Method.ToString())
        : (r.Notes != null && r.Notes.Contains("PaymentMethod:OnlinePayment") ? "Online payment" : "Cash"),
    PaymentStatus = payment != null ? payment.Status.ToString() : (r.Status == RideStatus.Completed ? "Completed" : r.Status == RideStatus.Cancelled ? "Cancelled" : "Pending"),
    PassengerRating = rating != null ? (decimal)rating.Stars : (r.Status == RideStatus.Completed ? 4.0m : null),
    BoardingOtp = r.BoardingOtp,
    OtpVerified = r.OtpVerified,
    CompletedViaTestSkip = r.CompletedViaTestSkip,
    CreatedAt = r.CreatedAt,
    Participants = r.Participants?.Where(p => !p.IsDeleted).Select(p => new RideParticipantDto
    {
      UserId = p.UserId,
      FullName = p.User != null ? $"{p.User.FirstName} {p.User.LastName}" : "",
      Role = p.Role.ToString(),
      HasConfirmed = p.HasConfirmed
    }).ToList() ?? new(),
    History = r.History?.OrderBy(h => h.ChangedAt).Select(h => new RideHistoryItemDto
    {
      FromStatus = h.FromStatus.ToString(),
      ToStatus = h.ToStatus.ToString(),
      Note = h.Note,
      ChangedAt = h.ChangedAt
    }).ToList() ?? new()
  };
}

using System.Security.Claims;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Dispatch;
using RideSharing.Application.DTOs.Rides;
using RideSharing.Application.Interfaces;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/[controller]")]
[Authorize]
public class RidesController : ControllerBase
{
    private readonly IRideService _rides;
    private readonly ILiveDispatchService _dispatch;
    private readonly RideSharingDbContext _db;
    private readonly IHubContext<RideHub> _hub;
    private readonly ISharedFareService _sharedFare;

    public RidesController(IRideService rides, ILiveDispatchService dispatch, RideSharingDbContext db, IHubContext<RideHub> hub, ISharedFareService sharedFare)
    {
        _rides = rides;
        _dispatch = dispatch;
        _db = db;
        _hub = hub;
        _sharedFare = sharedFare;
    }

    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private bool IsAdmin => User.IsInRole("Admin");

    [HttpGet("my/count")]
    public async Task<IActionResult> GetMyCount()
    {
        var count = await _db.Rides.AsNoTracking()
            .CountAsync(r => !r.IsDeleted && r.Participants.Any(p => p.UserId == UserId && !p.IsDeleted));
        return Ok(new { total = count, count });
    }

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateRideFromMatchRequest body)
    {
        var r = await _rides.CreateFromMatchAsync(UserId, body.MatchId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("search-nearby")]
    public async Task<IActionResult> SearchNearby([FromBody] SearchNearbyRidesRequest body)
    {
        var r = await _rides.SearchNearbyAsync(UserId, body);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpGet("my")]
    public async Task<IActionResult> GetMy(
        [FromQuery] string? filter = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 10,
        [FromQuery] string? sort = "newest")
    {
        var res = await _rides.GetMyRidesAsync(UserId, filter);
        if (!res.Success || res.Data == null) return Ok(res);

        var items = res.Data;
        if (sort == "newest")
        {
            items = items.OrderByDescending(r => r.CreatedAt).ToList();
        }
        else if (sort == "oldest")
        {
            items = items.OrderBy(r => r.CreatedAt).ToList();
        }

        if (pageSize > 0)
        {
            items = items.Skip((Math.Max(1, page) - 1) * pageSize).Take(pageSize).ToList();
        }

        return Ok(new
        {
            success = true,
            data = items,
            total = res.Data.Count,
            page,
            pageSize
        });
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> GetById(Guid id)
    {
        var r = await _rides.GetByIdAsync(id, UserId, IsAdmin);
        if (!r.Success) return r.Message.Contains("Not allowed") ? Forbid() : NotFound(r);
        return Ok(r);
    }

    [HttpPost("{id:guid}/confirm")]
    public async Task<IActionResult> Confirm(Guid id)
    {
        var r = await _rides.ConfirmAsync(id, UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("{id:guid}/driver-arriving")]
    public async Task<IActionResult> DriverArriving(Guid id)
    {
        var r = await _rides.MarkDriverArrivingAsync(id, UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("{id:guid}/driver-arrived")]
    public async Task<IActionResult> DriverArrived(Guid id)
    {
        var r = await _rides.MarkDriverArrivedAsync(id, UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("{id:guid}/start")]
    public async Task<IActionResult> Start(Guid id, [FromBody] StartRideRequest? body = null)
    {
        var r = await _rides.StartAsync(id, UserId, body?.Otp);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpGet("testing-mode")]
    public async Task<IActionResult> GetTestingMode()
    {
        var s = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
        return Ok(ApiResponse<object>.SuccessResponse(new { testingModeEnabled = s?.TestingModeEnabled ?? true }));
    }

    [HttpGet("active-manifest")]
    [Authorize(Roles = "Driver,Admin")]
    public async Task<IActionResult> GetActiveManifest()
    {
        var driverId = UserId;
        var vehicle = await _db.Vehicles.AsNoTracking()
            .FirstOrDefaultAsync(v => v.DriverId == driverId && v.IsActive && !v.IsDeleted);
        var totalSeats = vehicle?.SeatingCapacity > 0 ? vehicle.SeatingCapacity : 4;

        var windowStart = DateTime.UtcNow.AddHours(-3);
        var activeRidesRaw = await _db.Rides.AsNoTracking()
            .Include(r => r.Route)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted &&
                        r.Participants.Any(p => p.UserId == driverId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted) &&
                        (r.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.InProgress))
            .OrderBy(r => r.CreatedAt)
            .ToListAsync();

        // Deduplicate strictly by Ride Id so distinct active bookings for the same passenger remain separate,
        // while Completed/Cancelled/Rejected/Expired historical bookings are excluded from current trip management.
        var activeRides = activeRidesRaw
            .GroupBy(r => r.Id)
            .Select(g => g.First())
            .ToList();
        var ridersList = activeRides;

        var historicalCompletedCount = await _db.Rides.AsNoTracking()
            .Where(r => !r.IsDeleted &&
                        r.Status == RideSharing.Domain.Enums.RideStatus.Completed &&
                        r.CompletedAt >= windowStart &&
                        r.Participants.Any(p => p.UserId == driverId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            .CountAsync();

        var riders = ridersList.Select(r =>
        {
            var pPart = r.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted);
            var u = pPart?.User;
            var paymentMethod = !string.IsNullOrWhiteSpace(r.PaymentMethod)
                ? r.PaymentMethod
                : (r.Notes?.Contains("Online", StringComparison.OrdinalIgnoreCase) == true ? "OnlinePayment" : "Cash");
            var seatsBooked = Math.Max(1, r.SeatsBooked);
            return new
            {
                rideId = r.Id,
                bookingId = r.Id,
                pnrCode = !string.IsNullOrWhiteSpace(r.PnrCode) ? r.PnrCode : RideSharing.Domain.Entities.Ride.GeneratePnr(r.Id),
                driverTripId = r.DriverTripId,
                passengerId = pPart?.UserId ?? Guid.Empty,
                name = u != null ? $"{u.FirstName} {u.LastName}".Trim() : "Passenger",
                avatar = u?.ProfileImageUrl ?? "",
                gender = u?.Gender.ToString() ?? "PreferNotToSay",
                phone = u?.PhoneNumber ?? "",
                pickupAddress = r.Route?.SourceAddress ?? "Pickup",
                dropoffAddress = r.Route?.DestinationAddress ?? "Dropoff",
                pickupLat = r.Route?.SourceLatitude,
                pickupLng = r.Route?.SourceLongitude,
                dropoffLat = r.Route?.DestinationLatitude,
                dropoffLng = r.Route?.DestinationLongitude,
                seatsBooked,
                fare = r.FareAmount ?? 180m,
                paymentMethod,
                boardingOtp = r.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ? r.BoardingOtp : null,
                arrivedAt = r.ArrivedAt,
                startedAt = r.StartedAt,
                completedAt = r.CompletedAt,
                passengerLocationSharingEnabled = r.PassengerLocationSharingEnabled,
                passengerCurrentLat = r.PassengerLocationSharingEnabled ? r.PassengerCurrentLat : null,
                passengerCurrentLng = r.PassengerLocationSharingEnabled ? r.PassengerCurrentLng : null,
                status = r.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ? "Arrived" : r.Status.ToString()
            };
        }).ToList();

        var bookedCount = activeRides.Sum(r => Math.Max(1, r.SeatsBooked));
        var completedCount = 0;
        var availableSeats = Math.Max(0, totalSeats - bookedCount);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            totalSeats,
            bookedCount,
            completedCount,
            historicalCompletedCount,
            availableSeats,
            riders
        }));
    }

    [HttpPost("bookings/{bookingId:guid}/arrived")]
    [Authorize(Roles = "Driver")]
    public async Task<IActionResult> MarkBookingArrived(Guid bookingId)
    {
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == bookingId && !r.IsDeleted);

        if (ride == null)
            return NotFound(ApiResponse<object>.FailureResponse("Booking not found."));

        if (!ride.Participants.Any(p => p.UserId == UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            return StatusCode(403, ApiResponse<object>.FailureResponse("Unauthorized driver for this booking."));

        var fromStatus = ride.Status;
        ride.Status = RideSharing.Domain.Enums.RideStatus.DriverArrived;
        ride.ArrivedAt = DateTime.UtcNow;
        ride.UpdatedAt = DateTime.UtcNow;
        if (string.IsNullOrWhiteSpace(ride.BoardingOtp))
        {
            ride.BoardingOtp = Random.Shared.Next(1000, 9999).ToString();
            ride.OtpVerified = false;
        }
        ride.Notes = (ride.Notes ?? "") + " | DriverArrived";

        _db.RideHistories.Add(new RideSharing.Domain.Entities.RideHistory
        {
            Id = Guid.NewGuid(),
            RideId = ride.Id,
            FromStatus = fromStatus,
            ToStatus = RideSharing.Domain.Enums.RideStatus.DriverArrived,
            Note = "Driver arrived for passenger",
            ChangedByUserId = UserId,
            ChangedAt = DateTime.UtcNow,
            CreatedAt = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        var passenger = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted);
        var payload = new
        {
            bookingId = bookingId.ToString(),
            rideId = bookingId.ToString(),
            passengerId = passenger?.UserId.ToString(),
            status = "Arrived",
            message = "Your driver is here",
            at = DateTime.UtcNow
        };

        var statusPayload = new
        {
            bookingId = bookingId.ToString(),
            rideId = bookingId.ToString(),
            passengerId = passenger?.UserId.ToString(),
            status = "DriverArrived",
            message = "Your driver has arrived.",
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.RideGroup(bookingId)).SendAsync("RiderStatusUpdated", payload);
        await _hub.Clients.Group(RideHub.RideGroup(bookingId)).SendAsync("DriverArrived", payload);
        await _hub.Clients.Group(RideHub.GroupName(bookingId)).SendAsync("RideStatusChanged", statusPayload);
        await _hub.Clients.Group(RideHub.RideGroup(bookingId)).SendAsync("RideStatusChanged", statusPayload);
        if (passenger != null)
        {
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("RiderStatusUpdated", payload);
            await _hub.Clients.Group(RideHub.PassengerUserGroup(passenger.UserId)).SendAsync("RiderStatusUpdated", payload);
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("DriverArrived", payload);
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("RideStatusChanged", statusPayload);
            await _hub.Clients.Group(RideHub.PassengerUserGroup(passenger.UserId)).SendAsync("RideStatusChanged", statusPayload);
        }
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RiderStatusUpdated", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideStatusChanged", statusPayload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Passenger marked as arrived."));
    }

    [HttpPost("bookings/{bookingId:guid}/start")]
    [Authorize(Roles = "Driver")]
    public async Task<IActionResult> StartBookingRide(Guid bookingId, [FromQuery] bool skipTest = false, [FromBody] StartRideRequest? body = null)
    {
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == bookingId && !r.IsDeleted);

        if (ride == null)
            return NotFound(ApiResponse<object>.FailureResponse("Booking not found."));

        if (!ride.Participants.Any(p => p.UserId == UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            return StatusCode(403, ApiResponse<object>.FailureResponse("Unauthorized driver for this booking."));

        var fromStatus = ride.Status;
        ride.Status = RideSharing.Domain.Enums.RideStatus.InProgress;
        ride.OtpVerified = true;
        ride.BoardingOtp = null;
        ride.StartedAt = DateTime.UtcNow;
        ride.UpdatedAt = DateTime.UtcNow;

        if (ride.DriverTripId.HasValue)
        {
            var trip = await _db.DriverTrips.FirstOrDefaultAsync(t => t.Id == ride.DriverTripId.Value && !t.IsDeleted);
            if (trip != null && trip.Status == RideSharing.Domain.Enums.DriverTripStatus.Active)
            {
                trip.Status = RideSharing.Domain.Enums.DriverTripStatus.InProgress;
                trip.UpdatedAt = DateTime.UtcNow;
            }
        }

        _db.RideHistories.Add(new RideSharing.Domain.Entities.RideHistory
        {
            Id = Guid.NewGuid(),
            RideId = ride.Id,
            FromStatus = fromStatus,
            ToStatus = RideSharing.Domain.Enums.RideStatus.InProgress,
            Note = skipTest ? "Ride started (Test Skip)" : "Ride started for passenger",
            ChangedByUserId = UserId,
            ChangedAt = DateTime.UtcNow,
            CreatedAt = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        var passenger = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted);
        var payload = new
        {
            bookingId = bookingId.ToString(),
            rideId = bookingId.ToString(),
            passengerId = passenger?.UserId.ToString(),
            status = "InProgress",
            startedAt = ride.StartedAt,
            message = "Your ride has started.",
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.RideGroup(bookingId)).SendAsync("RiderStatusUpdated", payload);
        await _hub.Clients.Group(RideHub.RideGroup(bookingId)).SendAsync("RideStatusChanged", payload);
        if (passenger != null)
        {
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("RiderStatusUpdated", payload);
            await _hub.Clients.Group(RideHub.PassengerUserGroup(passenger.UserId)).SendAsync("RiderStatusUpdated", payload);
            await _hub.Clients.Group(RideHub.UserGroup(passenger.UserId)).SendAsync("RideStatusChanged", payload);
        }
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RiderStatusUpdated", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideStatusChanged", payload);

        return Ok(ApiResponse<object>.SuccessResponse(payload, "Passenger ride started."));
    }

    [HttpPost("bookings/{bookingId:guid}/end")]
    [Authorize(Roles = "Driver")]
    public async Task<IActionResult> EndBookingRide(Guid bookingId, [FromQuery] bool skipTest = false)
    {
        var rideDetails = await _db.Rides
            .AsNoTracking()
            .Include(x => x.Participants)
            .FirstOrDefaultAsync(x => x.Id == bookingId && !x.IsDeleted);
        var riderPart = rideDetails?.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted);
        var riderId = riderPart?.UserId ?? Guid.Empty;

        return await DropOffRider(bookingId, riderId, skipTest);
    }

    [HttpPost("{id:guid}/complete")]
    public async Task<IActionResult> Complete(Guid id, [FromQuery] bool skipTest = false)
    {
        var r = await _rides.CompleteAsync(id, UserId, skipTest);
        if (r.Success && r.Data != null)
        {
            var payload = new
            {
                rideId = id,
                status = "Completed",
                fare = r.Data.FareAmount ?? 0m,
                completedViaTestSkip = skipTest,
                at = DateTime.UtcNow
            };
            await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("RideCompleted", payload);
            await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideCompleted", payload);
            foreach (var p in r.Data.Participants)
            {
                await _hub.Clients.Group(RideHub.UserGroup(p.UserId)).SendAsync("RideCompleted", payload);
                await _hub.Clients.Group(RideHub.UserGroup(p.UserId)).SendAsync("RideHistoryUpdated", payload);
            }
            await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideHistoryUpdated", payload);

            // Auto-release seat lock on ride completion
            var compRide = await _db.Rides.FirstOrDefaultAsync(x => x.Id == id);
            if (compRide != null && compRide.RemainingSeatsLocked)
            {
                compRide.RemainingSeatsLocked = false;
                compRide.SeatLockStatus = "Released";
                compRide.SeatLockReleasedAt = DateTime.UtcNow;
                await _db.SaveChangesAsync();
            }

            // Broadcast restored seat availability
            var vehicle = await _db.Vehicles.AsNoTracking().FirstOrDefaultAsync(v => v.DriverId == UserId && v.IsActive && !v.IsDeleted);
            var totalSeats = vehicle?.SeatingCapacity > 0 ? vehicle.SeatingCapacity : 4;
            var remainingActive = await _db.Rides.AsNoTracking().CountAsync(x =>
                !x.IsDeleted &&
                (x.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                 x.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                 x.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                 x.Status == RideSharing.Domain.Enums.RideStatus.InProgress) &&
                x.Participants.Any(p => p.UserId == UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted));
            var availSeats = Math.Max(0, totalSeats - remainingActive);

            var seatPayload = new
            {
                driverId = UserId.ToString(),
                totalSeats,
                availableSeats = availSeats,
                bookedCount = remainingActive,
                bookedRiders = Array.Empty<object>(),
                at = DateTime.UtcNow
            };
            await _hub.Clients.All.SendAsync("SeatAvailabilityUpdated", seatPayload);
            await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SeatAvailabilityUpdated", seatPayload);
        }
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("{id:guid}/riders/{riderId:guid}/dropoff")]
    public async Task<IActionResult> DropOffRider(Guid id, Guid riderId, [FromQuery] bool skipTest = false)
    {
        var r = await _rides.CompleteAsync(id, UserId, skipTest: skipTest);
        if (!r.Success || r.Data == null)
        {
            return BadRequest(r);
        }

        var rideDetails = await _db.Rides
            .AsNoTracking()
            .Include(x => x.Route)
            .Include(x => x.Participants)
                .ThenInclude(p => p.User)
            .FirstOrDefaultAsync(x => x.Id == id);

        var driverPart = rideDetails?.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        var driverName = driverPart?.User != null ? $"{driverPart.User.FirstName} {driverPart.User.LastName}".Trim() : "Driver";
        var routeLabel = rideDetails?.Route != null
            ? $"{rideDetails.Route.SourceAddress} → {rideDetails.Route.DestinationAddress}"
            : "Your trip";
        var payMethod = rideDetails?.Notes?.Contains("OnlinePayment", StringComparison.OrdinalIgnoreCase) == true
            ? "Online payment"
            : "Cash";

        var payload = new
        {
            rideId = id,
            passengerId = riderId,
            driverId = UserId,
            driverName,
            route = routeLabel,
            fare = r.Data.FareAmount ?? 0m,
            paymentMethod = payMethod,
            status = "Completed",
            midRouteDropoff = true,
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.RideGroup(id)).SendAsync("RideCompleted", payload);
        await _hub.Clients.Group(RideHub.UserGroup(riderId)).SendAsync("RideCompleted", payload);
        await _hub.Clients.Group(RideHub.PassengerUserGroup(riderId)).SendAsync("RideCompleted", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideCompleted", payload);
        await _hub.Clients.Group(RideHub.UserGroup(riderId)).SendAsync("RideHistoryUpdated", payload);
        await _hub.Clients.Group(RideHub.UserGroup(UserId)).SendAsync("RideHistoryUpdated", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideHistoryUpdated", payload);

        var vehicle = await _db.Vehicles.AsNoTracking().FirstOrDefaultAsync(v => v.DriverId == UserId && v.IsActive && !v.IsDeleted);
        var totalSeats = vehicle?.SeatingCapacity > 0 ? vehicle.SeatingCapacity : 4;
        var remainingActiveRides = await _db.Rides
            .AsNoTracking()
            .Include(x => x.Participants)
                .ThenInclude(p => p.User)
            .Where(x => !x.IsDeleted &&
                        (x.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                         x.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                         x.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                         x.Status == RideSharing.Domain.Enums.RideStatus.InProgress) &&
                        x.Participants.Any(p => p.UserId == UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            .ToListAsync();

        var remainingCount = remainingActiveRides.Sum(x => Math.Max(1, x.SeatsBooked));
        var availSeats = Math.Max(0, totalSeats - remainingCount);
        var bookedRidersList = remainingActiveRides
            .Select(x => new { Ride = x, Pass = x.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted) })
            .Where(x => x.Pass != null)
            .Select(x => new
            {
                passengerId = x.Pass!.UserId,
                name = x.Pass.User != null ? $"{x.Pass.User.FirstName} {x.Pass.User.LastName}".Trim() : "Passenger",
                gender = x.Pass.User?.Gender.ToString() ?? "PreferNotToSay",
                seatsBooked = Math.Max(1, x.Ride.SeatsBooked)
            }).ToList();

        await SyncDriverCorridorBookedRidersAsync(UserId, totalSeats, availSeats, bookedRidersList);

        if (remainingActiveRides.Count == 0)
        {
            var activeTrips = await _db.DriverTrips
                .Where(t => t.DriverId == UserId && !t.IsDeleted &&
                            (t.Status == RideSharing.Domain.Enums.DriverTripStatus.Active ||
                             t.Status == RideSharing.Domain.Enums.DriverTripStatus.InProgress))
                .ToListAsync();
            foreach (var t in activeTrips)
            {
                t.Status = RideSharing.Domain.Enums.DriverTripStatus.Completed;
                t.UpdatedAt = DateTime.UtcNow;
            }
            if (activeTrips.Count > 0) await _db.SaveChangesAsync();
        }

        var seatPayload = new
        {
            driverId = UserId.ToString(),
            totalSeats,
            availableSeats = availSeats,
            bookedCount = remainingCount,
            bookedRiders = bookedRidersList,
            at = DateTime.UtcNow
        };
        await _hub.Clients.All.SendAsync("SeatAvailabilityUpdated", seatPayload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SeatAvailabilityUpdated", seatPayload);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            payload,
            totalSeats,
            availableSeats = availSeats,
            remainingRiders = remainingCount
        }, "Passenger dropped off and seat freed."));
    }

    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid id, [FromBody] CancelRideRequest? body)
    {
        var fullReason = body?.Reason;
        if (!string.IsNullOrWhiteSpace(body?.CustomNote))
        {
            fullReason = string.IsNullOrWhiteSpace(fullReason) ? body.CustomNote : $"{fullReason}: {body.CustomNote}";
        }

        var r = await _rides.CancelAsync(id, UserId, fullReason);
        if (r.Success)
        {
            var cancelledRide = await _db.Rides.AsNoTracking()
                .Include(x => x.Participants)
                .FirstOrDefaultAsync(x => x.Id == id);
            var driverPart = cancelledRide?.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
            if (driverPart != null)
            {
                var dId = driverPart.UserId;
                // Auto-release seat lock on cancel & recalculate remaining passengers' fares
                var cr = await _db.Rides.FirstOrDefaultAsync(x => x.Id == id);
                if (cr != null && cr.RemainingSeatsLocked)
                {
                    cr.RemainingSeatsLocked = false;
                    cr.SeatLockStatus = "Released";
                    cr.SeatLockReleasedAt = DateTime.UtcNow;
                    await _db.SaveChangesAsync();
                }
                await _sharedFare.RecalculateForDriverActiveRidesAsync(dId, "PassengerCancelled");

                var veh = await _db.Vehicles.AsNoTracking().FirstOrDefaultAsync(v => v.DriverId == dId && v.IsActive && !v.IsDeleted);
                var tSeats = veh?.SeatingCapacity > 0 ? veh.SeatingCapacity : 4;
                var remRides = await _db.Rides.AsNoTracking()
                    .Include(x => x.Participants).ThenInclude(p => p.User)
                    .Where(x => !x.IsDeleted &&
                                (x.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                                 x.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                                 x.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                                 x.Status == RideSharing.Domain.Enums.RideStatus.InProgress) &&
                                x.Participants.Any(p => p.UserId == dId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
                    .ToListAsync();
                var remBooked = remRides.Sum(x => Math.Max(1, x.SeatsBooked));
                var remAvail = Math.Max(0, tSeats - remBooked);
                var remRiders = remRides
                    .Select(x => new { Ride = x, Pass = x.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted) })
                    .Where(x => x.Pass != null)
                    .Select(x => new
                    {
                        passengerId = x.Pass!.UserId,
                        name = x.Pass.User != null ? $"{x.Pass.User.FirstName} {x.Pass.User.LastName}".Trim() : "Passenger",
                        gender = x.Pass.User?.Gender.ToString() ?? "PreferNotToSay",
                        seatsBooked = Math.Max(1, x.Ride.SeatsBooked)
                    }).ToList();
                await SyncDriverCorridorBookedRidersAsync(dId, tSeats, remAvail, remRiders);
                await _hub.Clients.All.SendAsync("SeatAvailabilityUpdated", new
                {
                    driverId = dId.ToString(),
                    totalSeats = tSeats,
                    availableSeats = remAvail,
                    bookedCount = remBooked,
                    bookedRiders = remRiders,
                    at = DateTime.UtcNow
                });
            }

            var cancelPayload = new
            {
                rideId = id,
                reason = body?.Reason ?? "Cancelled by user",
                customNote = body?.CustomNote,
                cancelledBy = UserId,
                at = DateTime.UtcNow
            };
            await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("RideCancelled", cancelPayload);
            await _hub.Clients.Group($"Ride_{id}").SendAsync("RideCancelled", cancelPayload);
            await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideCancelled", cancelPayload);
            await _hub.Clients.Group(RideHub.DriverGroup).SendAsync("RideCancelled", cancelPayload);
            await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideHistoryUpdated", cancelPayload);
            await _hub.Clients.Group(RideHub.DriverGroup).SendAsync("RideHistoryUpdated", cancelPayload);
            await _hub.Clients.Group(RideHub.UserGroup(UserId)).SendAsync("RideHistoryUpdated", cancelPayload);
        }
        return r.Success ? Ok(r) : BadRequest(r);
    }

    public class RateRideRequestDto
    {
        public int Stars { get; set; } = 5;
        public string? Comment { get; set; }
    }

    [HttpPost("{id:guid}/rate")]
    public async Task<IActionResult> RateRide(Guid id, [FromBody] RateRideRequestDto body)
    {
        var stars = Math.Clamp(body.Stars, 1, 5);
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

        if (ride == null)
            return NotFound(new { success = false, message = "Ride not found." });

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        if (driverPart == null)
            return BadRequest(new { success = false, message = "Driver not found for this ride." });

        var existing = await _db.Ratings.FirstOrDefaultAsync(r => r.RideId == id && r.FromUserId == UserId && !r.IsDeleted);
        if (existing != null)
        {
            existing.Stars = stars;
            existing.Review = body.Comment?.Trim();
            existing.UpdatedAt = DateTime.UtcNow;
        }
        else
        {
            _db.Ratings.Add(new RideSharing.Domain.Entities.Rating
            {
                Id = Guid.NewGuid(),
                RideId = id,
                FromUserId = UserId,
                ToUserId = driverPart.UserId,
                Stars = stars,
                Review = body.Comment?.Trim(),
                CreatedAt = DateTime.UtcNow
            });
        }

        await _db.SaveChangesAsync();

        var validRatings = await _db.Ratings
            .Where(r => r.ToUserId == driverPart.UserId && !r.IsDeleted && !r.IsInvalid)
            .Select(r => r.Stars)
            .ToListAsync();
        var avg = validRatings.Count > 0 ? Math.Round((decimal)validRatings.Average(), 2) : 5.0m;

        var driverUser = await _db.Users.FirstOrDefaultAsync(u => u.Id == driverPart.UserId);
        if (driverUser != null) { driverUser.AverageRating = avg; driverUser.RatingCount = validRatings.Count; }
        var dp = await _db.DriverProfiles.FirstOrDefaultAsync(d => d.UserId == driverPart.UserId);
        if (dp != null) dp.AverageRating = avg;
        await _db.SaveChangesAsync();

        var ratedPayload = new
        {
            rideId = id,
            driverId = driverPart.UserId,
            stars,
            comment = body.Comment?.Trim(),
            newAverage = avg,
            at = DateTime.UtcNow
        };
        await _hub.Clients.Group(RideHub.UserGroup(driverPart.UserId)).SendAsync("RideRated", ratedPayload);
        await _hub.Clients.Group(RideHub.UserGroup(UserId)).SendAsync("RideHistoryUpdated", ratedPayload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideRated", ratedPayload);

        return Ok(new { success = true, message = "Rating submitted successfully.", data = ratedPayload });
    }

    [HttpPost("{id:guid}/on-my-way")]
    public async Task<IActionResult> PassengerOnMyWay(Guid id)
    {
        var ride = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(new { success = false, message = "Ride not found." });

        var isParticipant = ride.Participants.Any(p => p.UserId == UserId && !p.IsDeleted);
        if (!isParticipant && !IsAdmin) return Forbid();

        var payload = new
        {
            rideId = id,
            passengerId = UserId,
            message = "Passenger is on the way to the pickup spot",
            at = DateTime.UtcNow
        };

        await _hub.Clients.Group(RideHub.GroupName(id)).SendAsync("PassengerOnMyWay", payload);
        await _hub.Clients.Group($"Ride_{id}").SendAsync("PassengerOnMyWay", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("PassengerOnMyWay", payload);
        await _hub.Clients.Group(RideHub.DriverGroup).SendAsync("PassengerOnMyWay", payload);

        return Ok(new { success = true, message = "Driver notified that you are on your way." });
    }

    public class SubmitRideRatingDto
    {
        public int Stars { get; set; }
        public string? Comment { get; set; }
    }

    [HttpPost("{id:guid}/rating")]
    public async Task<IActionResult> SubmitRating(Guid id, [FromBody] SubmitRideRatingDto body)
    {
        if (body.Stars is < 1 or > 5)
            return BadRequest(new { success = false, message = "Stars must be between 1 and 5." });

        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

        if (ride == null)
            return NotFound(new { success = false, message = "Ride not found." });

        if (ride.Status != RideSharing.Domain.Enums.RideStatus.Completed)
            return BadRequest(new { success = false, message = "You can only rate after the ride is completed." });

        var driverParticipant = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        var driverId = driverParticipant?.UserId ?? ride.Route?.UserId;

        if (!driverId.HasValue)
            return BadRequest(new { success = false, message = "Could not identify driver for this ride." });

        if (driverId.Value == UserId)
            return BadRequest(new { success = false, message = "Cannot rate yourself." });

        var isPassenger = ride.Participants.Any(p => p.UserId == UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted) || (driverId.Value != UserId);
        if (!isPassenger)
            return BadRequest(new { success = false, message = "Only passengers who took this ride can submit a rating." });

        var alreadyRated = await _db.Ratings.AnyAsync(r => r.RideId == id && r.FromUserId == UserId && !r.IsDeleted);
        if (alreadyRated)
            return BadRequest(new { success = false, message = "You have already rated the driver for this ride." });

        var comment = !string.IsNullOrWhiteSpace(body.Comment)
            ? (body.Comment.Trim().Length > 200 ? body.Comment.Trim()[..200] : body.Comment.Trim())
            : null;

        var rating = new RideSharing.Domain.Entities.Rating
        {
            Id = Guid.NewGuid(),
            RideId = id,
            FromUserId = UserId,
            ToUserId = driverId.Value,
            Stars = body.Stars,
            Review = comment,
            CreatedAt = DateTime.UtcNow
        };
        _db.Ratings.Add(rating);

        var driver = await _db.Users.FirstOrDefaultAsync(u => u.Id == driverId.Value);
        if (driver != null)
        {
            var prevCount = driver.RatingCount;
            var prevAvg = driver.AverageRating ?? 5.0m;
            var newCount = prevCount + 1;
            var newAvg = Math.Round(((prevAvg * prevCount) + body.Stars) / newCount, 1);
            driver.RatingCount = newCount;
            driver.AverageRating = newAvg;
            driver.UpdatedAt = DateTime.UtcNow;
        }

        await _db.SaveChangesAsync();

        return Ok(new { success = true, data = rating, message = "Rating submitted successfully." });
    }

    [HttpPost("live-dispatch")]
    public async Task<IActionResult> StartLiveDispatch([FromBody] LiveDispatchRequest req)
    {
        if (RideSharing.Application.Common.ServiceAreaValidator.IsSameLocation(
                req.PickupLat, req.PickupLng, req.PickupAddress,
                req.DropoffLat, req.DropoffLng, req.DropoffAddress))
        {
            return BadRequest(new
            {
                success = false,
                error = "same_location",
                message = RideSharing.Application.Common.ServiceAreaValidator.SameLocationMessage
            });
        }

        if (!RideSharing.Application.Common.ServiceAreaValidator.IsWithinPindiIslamabad(req.PickupLat, req.PickupLng, req.PickupAddress) ||
            !RideSharing.Application.Common.ServiceAreaValidator.IsWithinPindiIslamabad(req.DropoffLat, req.DropoffLng, req.DropoffAddress))
        {
            return BadRequest(new
            {
                success = false,
                error = "outside_service_area",
                message = RideSharing.Application.Common.ServiceAreaValidator.OutOfAreaMessage
            });
        }

        var res = await _dispatch.StartDispatchAsync(UserId, req);
        return res.Success ? Ok(res) : BadRequest(res);
    }

    [HttpGet("live-dispatch/{sessionId}")]
    public async Task<IActionResult> GetLiveDispatchSession(string sessionId)
    {
        var res = await _dispatch.GetSessionStatusAsync(sessionId);
        return res.Success ? Ok(res) : NotFound(res);
    }

    [HttpPost("live-dispatch/{sessionId}/accept")]
    public async Task<IActionResult> AcceptLiveDispatch(string sessionId, [FromQuery] Guid? driverId = null)
    {
        var targetDriverId = driverId ?? UserId;
        var isDriver = User.IsInRole("Driver") || await _db.DriverProfiles.AnyAsync(p => p.UserId == targetDriverId);
        if (!isDriver && !IsAdmin)
        {
            return StatusCode(403, ApiResponse<object>.FailureResponse("Only active drivers can accept ride offers."));
        }

        if (targetDriverId != UserId && !IsAdmin)
        {
            return StatusCode(403, ApiResponse<object>.FailureResponse("Unauthorized driver assignment."));
        }

        var res = await _dispatch.AcceptOfferAsync(sessionId, targetDriverId);
        if (!res.Success)
        {
            if (res.Message.Contains("assigned to you"))
                return StatusCode(403, res);
            return BadRequest(res);
        }
        return Ok(res);
    }

    [HttpPost("live-dispatch/{sessionId}/decline")]
    public async Task<IActionResult> DeclineLiveDispatch(string sessionId, [FromQuery] Guid? driverId = null)
    {
        var targetDriverId = driverId ?? UserId;
        var isDriver = User.IsInRole("Driver") || await _db.DriverProfiles.AnyAsync(p => p.UserId == targetDriverId);
        if (!isDriver && !IsAdmin)
        {
            return StatusCode(403, ApiResponse<object>.FailureResponse("Only active drivers can decline ride offers."));
        }

        if (targetDriverId != UserId && !IsAdmin)
        {
            return StatusCode(403, ApiResponse<object>.FailureResponse("Unauthorized driver assignment."));
        }

        var res = await _dispatch.DeclineOfferAsync(sessionId, targetDriverId);
        if (!res.Success)
        {
            if (res.Message.Contains("assigned to you"))
                return StatusCode(403, res);
            return BadRequest(res);
        }
        return Ok(res);
    }

    [HttpPost("live-dispatch/{sessionId}/cancel")]
    public async Task<IActionResult> CancelLiveDispatch(string sessionId)
    {
        var res = await _dispatch.CancelDispatchAsync(sessionId, UserId);
        return res.Success ? Ok(res) : BadRequest(res);
    }

    [HttpGet("nearby-vehicles")]
    public async Task<IActionResult> GetNearbyVehicles([FromQuery] double lat = 33.6625, [FromQuery] double lng = 73.0844, [FromQuery] double radiusKm = 6.0)
    {
        var res = await _dispatch.GetNearbyVehiclesAsync(lat, lng, radiusKm);
        return Ok(res);
    }

    [HttpGet("active")]
    public async Task<IActionResult> GetMyActiveRide()
    {
        var ride = await _db.Rides.AsNoTracking()
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted &&
                        (r.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.InProgress) &&
                        r.Participants.Any(p => p.UserId == UserId && !p.IsDeleted))
            .OrderByDescending(r => r.UpdatedAt ?? r.CreatedAt)
            .FirstOrDefaultAsync();

        if (ride == null)
            return Ok(ApiResponse<object?>.SuccessResponse(null, "No active ride."));

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        var driverProfile = driverPart != null
            ? await _db.DriverProfiles.AsNoTracking().FirstOrDefaultAsync(d => d.UserId == driverPart.UserId && !d.IsDeleted)
            : null;

        var boardingOtp = "";
        if (!string.IsNullOrWhiteSpace(ride.Notes))
        {
            var m = System.Text.RegularExpressions.Regex.Match(ride.Notes, @"OTP:(\d{4})");
            if (m.Success) boardingOtp = m.Groups[1].Value;
        }

        var dto = new
        {
            id = ride.Id.ToString(),
            status = ride.Status.ToString(),
            sourceAddress = ride.Route?.SourceAddress ?? "Pickup",
            destinationAddress = ride.Route?.DestinationAddress ?? "Destination",
            pickupLat = (double)(ride.Route?.SourceLatitude ?? 0),
            pickupLng = (double)(ride.Route?.SourceLongitude ?? 0),
            destLat = (double)(ride.Route?.DestinationLatitude ?? 0),
            destLng = (double)(ride.Route?.DestinationLongitude ?? 0),
            fareAmount = ride.FareAmount ?? 180m,
            paymentMethod = ride.Notes?.Contains("OnlinePayment") == true ? "OnlinePayment" : "Cash",
            boardingOtp = string.IsNullOrEmpty(boardingOtp) ? "7912" : boardingOtp,
            driverCurrentLat = (double?)ride.DriverCurrentLat,
            driverCurrentLng = (double?)ride.DriverCurrentLng,
            passengerLocationSharingEnabled = ride.PassengerLocationSharingEnabled,
            passengerCurrentLat = (double?)ride.PassengerCurrentLat,
            passengerCurrentLng = (double?)ride.PassengerCurrentLng,
            passengerLocationAccuracy = ride.PassengerLocationAccuracy,
            passengerLocationUpdatedAt = ride.PassengerLocationUpdatedAt,
            startedAt = ride.StartedAt,
            updatedAt = ride.UpdatedAt ?? ride.CreatedAt,
            stops = ParseStops(ride),
            sharedPassengerCount = ride.SharedPassengerCount,
            remainingSeatsLocked = ride.RemainingSeatsLocked,
            seatLockStatus = ride.SeatLockStatus ?? "None",
            seatLockConsents = ParseConsents(ride.SeatLockConsentsJson),
            driver = driverPart == null ? null : new
            {
                driverId = driverPart.UserId.ToString(),
                driverName = driverPart.User != null ? $"{driverPart.User.FirstName} {driverPart.User.LastName}".Trim() : "Driver",
                phoneNumber = driverPart.User?.PhoneNumber ?? "",
                rating = driverProfile != null && driverProfile.AverageRating > 0 ? (double)driverProfile.AverageRating : 5.0,
                vehicleModel = ride.Vehicle != null ? $"{ride.Vehicle.Make} {ride.Vehicle.Model}".Trim() : "Car",
                vehicleColor = ride.Vehicle?.Color ?? "White",
                plateNumber = ride.Vehicle?.RegistrationNumber ?? "ICT-2024",
                profileImageUrl = driverPart.User?.ProfileImageUrl
            }
        };

        return Ok(ApiResponse<object>.SuccessResponse(dto, "Active ride retrieved."));
    }

    [HttpPost("{id:guid}/driver-gps")]
    public async Task<IActionResult> UpdateDriverGps(Guid id, [FromBody] DriverGpsUpdateDto body)
    {
        await _dispatch.UpdateDriverGpsAsync(UserId, id, body.Lat, body.Lng, body.Heading, body.SpeedKmh);
        return Ok(new { success = true });
    }

    [HttpPost("{id:guid}/passenger-gps")]
    public async Task<IActionResult> UpdatePassengerGps(Guid id, [FromBody] PassengerGpsUpdateDto body)
    {
        var res = await _dispatch.UpdatePassengerGpsAsync(UserId, id, body.Lat, body.Lng, body.Accuracy);
        if (!res.Success)
        {
            if (res.Message != null && res.Message.StartsWith("Unauthorized", StringComparison.OrdinalIgnoreCase))
                return Forbid();
            return BadRequest(res);
        }
        return Ok(res);
    }

    [HttpPost("{id:guid}/passenger-gps/stop")]
    public async Task<IActionResult> StopPassengerGps(Guid id)
    {
        var res = await _dispatch.StopPassengerLocationShareAsync(UserId, id);
        if (!res.Success)
        {
            if (res.Message != null && res.Message.StartsWith("Unauthorized", StringComparison.OrdinalIgnoreCase))
                return Forbid();
            return BadRequest(res);
        }
        return Ok(res);
    }

    // =========================================================================
    // PASSENGER / PARTICIPANT JOURNEY STOPS (PERSISTED + REAL-TIME SIGNALR)
    // =========================================================================
    public class RideStopItem
    {
        public string Id { get; set; } = string.Empty;
        public int Sequence { get; set; }
        public string Name { get; set; } = string.Empty;
        public string Address { get; set; } = string.Empty;
        public double Lat { get; set; }
        public double Lng { get; set; }
        public string Status { get; set; } = "Active";
        public string? AddedByUserId { get; set; }
        public DateTime AddedAt { get; set; }
        public DateTime? UpdatedAt { get; set; }
    }

    public class RideStopRequestDto
    {
        public string Name { get; set; } = string.Empty;
        public string? Address { get; set; }
        public double Lat { get; set; }
        public double Lng { get; set; }
    }

    private static readonly System.Text.Json.JsonSerializerOptions CamelCaseJson =
        new() { PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase };

    private static List<RideStopItem> ParseStops(RideSharing.Domain.Entities.Ride ride)
    {
        var raw = ride.StopsJson;
        if (string.IsNullOrWhiteSpace(raw) && !string.IsNullOrWhiteSpace(ride.Notes))
        {
            var idx = ride.Notes.LastIndexOf("Stops:", StringComparison.Ordinal);
            if (idx >= 0) raw = ride.Notes[(idx + 6)..].Trim();
        }
        if (string.IsNullOrWhiteSpace(raw)) return new List<RideStopItem>();
        try
        {
            var list = System.Text.Json.JsonSerializer.Deserialize<List<RideStopItem>>(
                raw,
                new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            return list ?? new List<RideStopItem>();
        }
        catch
        {
            return new List<RideStopItem>();
        }
    }

    private static bool IsNearOrSamePlace(string nameA, double latA, double lngA, string nameB, double latB, double lngB)
    {
        if (!string.IsNullOrWhiteSpace(nameA) && !string.IsNullOrWhiteSpace(nameB) &&
            string.Equals(nameA.Trim(), nameB.Trim(), StringComparison.OrdinalIgnoreCase))
            return true;
        if (latA == 0 || lngA == 0 || latB == 0 || lngB == 0) return false;
        const double R = 6371000.0;
        var dLat = (latB - latA) * Math.PI / 180.0;
        var dLng = (lngB - lngA) * Math.PI / 180.0;
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(latA * Math.PI / 180.0) * Math.Cos(latB * Math.PI / 180.0) *
                Math.Sin(dLng / 2) * Math.Sin(dLng / 2);
        var distMeters = 2 * R * Math.Asin(Math.Min(1.0, Math.Sqrt(a)));
        return distMeters < 100.0;
    }

    private static bool IsModifiableStatus(RideSharing.Domain.Enums.RideStatus status) =>
        status == RideSharing.Domain.Enums.RideStatus.Matched ||
        status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
        status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
        status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
        status == RideSharing.Domain.Enums.RideStatus.InProgress;

    private async Task BroadcastStopEventAsync(
        RideSharing.Domain.Entities.Ride ride,
        string eventName,
        string action,
        RideStopItem? changedStop,
        List<RideStopItem> stops,
        int previousCount,
        string notifTitle,
        string notifBody)
    {
        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        var passengerPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted);

        var passengerName = passengerPart?.User != null
            ? $"{passengerPart.User.FirstName} {passengerPart.User.LastName}".Trim()
            : "Passenger";
        var pickupAddr = ride.Route?.SourceAddress ?? "Pickup";
        var destAddr = ride.Route?.DestinationAddress ?? "Destination";
        var chain = new List<string> { pickupAddr };
        chain.AddRange(stops.Select(s => string.IsNullOrWhiteSpace(s.Name) ? s.Address : s.Name));
        chain.Add(destAddr);
        var journeySummary = string.Join(" → ", chain);
        var now = DateTime.UtcNow;

        if (driverPart != null)
        {
            var notif = new RideSharing.Domain.Entities.AppNotification
            {
                Id = Guid.NewGuid(),
                UserId = driverPart.UserId,
                Type = RideSharing.Domain.Enums.NotificationType.General,
                Title = notifTitle,
                Body = notifBody,
                IsRead = false,
                RelatedEntityId = ride.Id,
                LinkUrl = "/driver/active-ride",
                CreatedAt = now
            };
            _db.Notifications.Add(notif);
            await _db.SaveChangesAsync();

            var userNotifPayload = new
            {
                id = notif.Id,
                rideId = ride.Id.ToString(),
                type = "RideStop",
                title = notifTitle,
                message = notifBody,
                body = notifBody,
                linkUrl = "/driver/active-ride",
                at = now
            };
            await _hub.Clients.Group(RideHub.UserGroup(driverPart.UserId)).SendAsync("ReceiveUserNotification", userNotifPayload);
        }

        var eventPayload = new
        {
            rideId = ride.Id.ToString(),
            bookingId = ride.RideRequestId?.ToString(),
            passengerId = passengerPart?.UserId.ToString(),
            passengerName,
            driverId = driverPart?.UserId.ToString(),
            stopId = changedStop?.Id,
            stopName = changedStop?.Name,
            stopAddress = changedStop?.Address,
            lat = changedStop?.Lat,
            lng = changedStop?.Lng,
            sequence = changedStop?.Sequence,
            previousStopCount = previousCount,
            totalAdditionalStops = stops.Count,
            totalJourneyStops = stops.Count + 2,
            pickupAddress = pickupAddr,
            destinationAddress = destAddr,
            journeySummary,
            action,
            stop = changedStop,
            stops,
            lastStop = changedStop ?? stops.LastOrDefault(),
            at = now
        };

        var targets = new HashSet<string>
        {
            RideHub.AdminGroup
        };
        if (driverPart != null)
            targets.Add(RideHub.UserGroup(driverPart.UserId));
        if (passengerPart != null)
            targets.Add(RideHub.UserGroup(passengerPart.UserId));

        foreach (var grp in targets)
        {
            await _hub.Clients.Group(grp).SendAsync(eventName, eventPayload);
            await _hub.Clients.Group(grp).SendAsync("RideStopsUpdated", eventPayload);
        }
    }

    [HttpGet("{id:guid}/stops")]
    public async Task<IActionResult> GetStops(Guid id)
    {
        var ride = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));
        if (!IsAdmin && !ride.Participants.Any(p => p.UserId == UserId && !p.IsDeleted))
            return Forbid();

        var stops = ParseStops(ride);
        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            rideId = ride.Id.ToString(),
            pickupAddress = ride.Route?.SourceAddress ?? "Pickup",
            destinationAddress = ride.Route?.DestinationAddress ?? "Destination",
            totalAdditionalStops = stops.Count,
            totalJourneyStops = stops.Count + 2,
            stops
        }));
    }

    [HttpPost("{id:guid}/stops")]
    public async Task<IActionResult> AddStop(Guid id, [FromBody] RideStopRequestDto body)
    {
        var ride = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));
        if (!IsAdmin && !ride.Participants.Any(p => p.UserId == UserId && !p.IsDeleted))
            return Forbid();
        if (!IsModifiableStatus(ride.Status))
            return BadRequest(ApiResponse<object>.FailureResponse($"Cannot modify stops when ride is {ride.Status}."));

        var name = (body.Name ?? "").Trim();
        var address = string.IsNullOrWhiteSpace(body.Address) ? name : body.Address.Trim();
        if (string.IsNullOrWhiteSpace(name))
            return BadRequest(ApiResponse<object>.FailureResponse("Stop name is required."));
        if (body.Lat < -90 || body.Lat > 90 || body.Lng < -180 || body.Lng > 180 || (body.Lat == 0 && body.Lng == 0))
            return BadRequest(ApiResponse<object>.FailureResponse("Valid stop coordinates (lat/lng) are required."));

        var pickupName = ride.Route?.SourceAddress ?? "";
        var pickupLat = (double)(ride.Route?.SourceLatitude ?? 0);
        var pickupLng = (double)(ride.Route?.SourceLongitude ?? 0);
        if (IsNearOrSamePlace(name, body.Lat, body.Lng, pickupName, pickupLat, pickupLng))
            return BadRequest(ApiResponse<object>.FailureResponse("Stop cannot be the same as the original pickup location."));

        var destName = ride.Route?.DestinationAddress ?? "";
        var destLat = (double)(ride.Route?.DestinationLatitude ?? 0);
        var destLng = (double)(ride.Route?.DestinationLongitude ?? 0);
        if (IsNearOrSamePlace(name, body.Lat, body.Lng, destName, destLat, destLng))
            return BadRequest(ApiResponse<object>.FailureResponse("Stop cannot be the same as the final destination."));

        var stops = ParseStops(ride);
        if (stops.Any(s => IsNearOrSamePlace(name, body.Lat, body.Lng, s.Name, s.Lat, s.Lng)))
            return BadRequest(ApiResponse<object>.FailureResponse("This stop has already been added to the journey."));

        var previousCount = stops.Count;
        var newStop = new RideStopItem
        {
            Id = Guid.NewGuid().ToString(),
            Sequence = stops.Count + 1,
            Name = name,
            Address = address,
            Lat = body.Lat,
            Lng = body.Lng,
            Status = "Active",
            AddedByUserId = UserId.ToString(),
            AddedAt = DateTime.UtcNow
        };
        stops.Add(newStop);
        ride.StopsJson = System.Text.Json.JsonSerializer.Serialize(stops, CamelCaseJson);
        ride.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        var passengerPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted);
        var pName = passengerPart?.User != null ? $"{passengerPart.User.FirstName} {passengerPart.User.LastName}".Trim() : "Passenger";
        var notifBody = $"{pName} added stop #{newStop.Sequence}: {newStop.Name}. Total additional stops: {stops.Count}.";

        await BroadcastStopEventAsync(ride, "PassengerStopAdded", "added", newStop, stops, previousCount, "New Stop Added", notifBody);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            rideId = ride.Id.ToString(),
            stop = newStop,
            stops,
            previousStopCount = previousCount,
            totalAdditionalStops = stops.Count,
            totalJourneyStops = stops.Count + 2
        }, "Stop added and driver notified."));
    }

    [HttpPut("{id:guid}/stops/{stopId}")]
    public async Task<IActionResult> UpdateStop(Guid id, string stopId, [FromBody] RideStopRequestDto body)
    {
        var ride = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));
        if (!IsAdmin && !ride.Participants.Any(p => p.UserId == UserId && !p.IsDeleted))
            return Forbid();
        if (!IsModifiableStatus(ride.Status))
            return BadRequest(ApiResponse<object>.FailureResponse($"Cannot modify stops when ride is {ride.Status}."));

        var stops = ParseStops(ride);
        var target = stops.FirstOrDefault(s => string.Equals(s.Id, stopId, StringComparison.OrdinalIgnoreCase));
        if (target == null) return NotFound(ApiResponse<object>.FailureResponse("Stop not found."));

        var name = (body.Name ?? "").Trim();
        var address = string.IsNullOrWhiteSpace(body.Address) ? name : body.Address.Trim();
        if (string.IsNullOrWhiteSpace(name))
            return BadRequest(ApiResponse<object>.FailureResponse("Stop name is required."));
        if (body.Lat < -90 || body.Lat > 90 || body.Lng < -180 || body.Lng > 180 || (body.Lat == 0 && body.Lng == 0))
            return BadRequest(ApiResponse<object>.FailureResponse("Valid stop coordinates (lat/lng) are required."));

        var pickupName = ride.Route?.SourceAddress ?? "";
        var pickupLat = (double)(ride.Route?.SourceLatitude ?? 0);
        var pickupLng = (double)(ride.Route?.SourceLongitude ?? 0);
        if (IsNearOrSamePlace(name, body.Lat, body.Lng, pickupName, pickupLat, pickupLng))
            return BadRequest(ApiResponse<object>.FailureResponse("Stop cannot be the same as the original pickup location."));

        var destName = ride.Route?.DestinationAddress ?? "";
        var destLat = (double)(ride.Route?.DestinationLatitude ?? 0);
        var destLng = (double)(ride.Route?.DestinationLongitude ?? 0);
        if (IsNearOrSamePlace(name, body.Lat, body.Lng, destName, destLat, destLng))
            return BadRequest(ApiResponse<object>.FailureResponse("Stop cannot be the same as the final destination."));

        if (stops.Any(s => s.Id != target.Id && IsNearOrSamePlace(name, body.Lat, body.Lng, s.Name, s.Lat, s.Lng)))
            return BadRequest(ApiResponse<object>.FailureResponse("This stop already exists in the journey."));

        target.Name = name;
        target.Address = address;
        target.Lat = body.Lat;
        target.Lng = body.Lng;
        target.UpdatedAt = DateTime.UtcNow;

        ride.StopsJson = System.Text.Json.JsonSerializer.Serialize(stops, CamelCaseJson);
        ride.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        var passengerPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted);
        var pName = passengerPart?.User != null ? $"{passengerPart.User.FirstName} {passengerPart.User.LastName}".Trim() : "Passenger";
        var notifBody = $"{pName} updated stop #{target.Sequence} to {target.Name}. Total additional stops: {stops.Count}.";

        await BroadcastStopEventAsync(ride, "PassengerStopUpdated", "updated", target, stops, stops.Count, "Journey Stop Updated", notifBody);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            rideId = ride.Id.ToString(),
            stop = target,
            stops,
            totalAdditionalStops = stops.Count,
            totalJourneyStops = stops.Count + 2
        }, "Stop updated and driver notified."));
    }

    [HttpDelete("{id:guid}/stops/{stopId}")]
    public async Task<IActionResult> RemoveStop(Guid id, string stopId)
    {
        var ride = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));
        if (!IsAdmin && !ride.Participants.Any(p => p.UserId == UserId && !p.IsDeleted))
            return Forbid();
        if (!IsModifiableStatus(ride.Status))
            return BadRequest(ApiResponse<object>.FailureResponse($"Cannot modify stops when ride is {ride.Status}."));

        var stops = ParseStops(ride);
        var target = stops.FirstOrDefault(s => string.Equals(s.Id, stopId, StringComparison.OrdinalIgnoreCase));
        if (target == null) return NotFound(ApiResponse<object>.FailureResponse("Stop not found."));

        var previousCount = stops.Count;
        stops.Remove(target);
        for (int i = 0; i < stops.Count; i++)
            stops[i].Sequence = i + 1;

        ride.StopsJson = System.Text.Json.JsonSerializer.Serialize(stops, CamelCaseJson);
        ride.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        var passengerPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger && !p.IsDeleted);
        var pName = passengerPart?.User != null ? $"{passengerPart.User.FirstName} {passengerPart.User.LastName}".Trim() : "Passenger";
        var notifBody = $"{pName} removed stop ({target.Name}). Remaining additional stops: {stops.Count}.";

        await BroadcastStopEventAsync(ride, "PassengerStopRemoved", "removed", target, stops, previousCount, "Journey Stop Removed", notifBody);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            rideId = ride.Id.ToString(),
            removedStop = target,
            stops,
            previousStopCount = previousCount,
            totalAdditionalStops = stops.Count,
            totalJourneyStops = stops.Count + 2
        }, "Stop removed and driver notified."));
    }

    private async Task SyncDriverCorridorBookedRidersAsync<T>(Guid driverId, int totalSeats, int availableSeats, List<T> bookedRiders)
    {
        var dp = await _db.DriverProfiles.FirstOrDefaultAsync(d => d.UserId == driverId && !d.IsDeleted);
        if (dp == null || string.IsNullOrWhiteSpace(dp.PreferredCorridor)) return;
        try
        {
            var dict = System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, object>>(dp.PreferredCorridor) ?? new();
            dict["seats"] = totalSeats;
            dict["availableSeats"] = availableSeats;
            dict["bookedRiders"] = bookedRiders;
            dp.PreferredCorridor = System.Text.Json.JsonSerializer.Serialize(dict);
            dp.UpdatedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync();
        }
        catch { /* ignore malformed corridor JSON */ }
    }

    // =========================================================================
    // PART A & B: SHARED FARE REDISTRIBUTION & REMAINING SEAT LOCKING
    // =========================================================================
    public class SeatLockConsentItem
    {
        public string UserId { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public bool? Consented { get; set; }
        public DateTime? RespondedAt { get; set; }
    }

    public class SeatLockConsentDto
    {
        public bool Agree { get; set; } = true;
    }

    public class SeatLockDriverDecisionDto
    {
        public bool Accept { get; set; }
    }

    private static List<SeatLockConsentItem> ParseConsents(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return new List<SeatLockConsentItem>();
        try
        {
            return System.Text.Json.JsonSerializer.Deserialize<List<SeatLockConsentItem>>(json, new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true })
                ?? new List<SeatLockConsentItem>();
        }
        catch { return new List<SeatLockConsentItem>(); }
    }

    [HttpPost("{id:guid}/recalculate-fare")]
    public async Task<IActionResult> RecalculateFare(Guid id)
    {
        var res = await _sharedFare.RecalculateRideAsync(id, "ManualRecalculate");
        return res.Success ? Ok(ApiResponse<object>.SuccessResponse(res)) : NotFound(ApiResponse<object>.FailureResponse("Ride not found."));
    }

    [HttpGet("{id:guid}/seat-lock")]
    public async Task<IActionResult> GetSeatLockStatus(Guid id)
    {
        var ride = await _db.Rides
            .Include(r => r.Vehicle)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));
        if (!IsAdmin && !ride.Participants.Any(p => p.UserId == UserId && !p.IsDeleted)) return Forbid();

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        var activeCount = driverPart == null ? 1 : await _db.Rides.AsNoTracking()
            .CountAsync(r => !r.IsDeleted &&
                             (r.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                              r.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                              r.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                              r.Status == RideSharing.Domain.Enums.RideStatus.InProgress) &&
                             r.Participants.Any(p => p.UserId == driverPart.UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted));
        int cap = ride.Vehicle?.SeatingCapacity > 0 ? ride.Vehicle.SeatingCapacity : 4;
        int remainingPhysical = Math.Max(0, cap - activeCount);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            rideId = ride.Id.ToString(),
            remainingSeatsLocked = ride.RemainingSeatsLocked,
            seatLockStatus = ride.SeatLockStatus ?? "None",
            vehicleCapacity = cap,
            confirmedPassengers = activeCount,
            availablePhysicalSeats = remainingPhysical,
            bookableSeats = ride.RemainingSeatsLocked ? 0 : remainingPhysical,
            consents = ParseConsents(ride.SeatLockConsentsJson)
        }));
    }

    [HttpPost("{id:guid}/seat-lock/request")]
    public async Task<IActionResult> RequestSeatLock(Guid id)
    {
        var ride = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));
        if (!ride.Participants.Any(p => p.UserId == UserId && p.Role != RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            return Forbid();
        if (!IsModifiableStatus(ride.Status))
            return BadRequest(ApiResponse<object>.FailureResponse($"Cannot lock seats when ride is {ride.Status}."));

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        if (driverPart == null) return BadRequest(ApiResponse<object>.FailureResponse("Driver not assigned."));

        // Gather all active passengers sharing this driver's active trip
        var sharedRides = await _db.Rides
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted &&
                        (r.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.InProgress) &&
                        r.Participants.Any(p => p.UserId == driverPart.UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            .ToListAsync();

        var passengerParts = sharedRides
            .SelectMany(r => r.Participants.Where(p => !p.IsDeleted && p.Role == RideSharing.Domain.Enums.ParticipantRole.Passenger))
            .GroupBy(p => p.UserId)
            .Select(g => g.First())
            .ToList();

        var now = DateTime.UtcNow;
        var consents = passengerParts.Select(p => new SeatLockConsentItem
        {
            UserId = p.UserId.ToString(),
            Name = p.User != null ? $"{p.User.FirstName} {p.User.LastName}".Trim() : "Passenger",
            Consented = p.UserId == UserId ? true : (bool?)null,
            RespondedAt = p.UserId == UserId ? now : null
        }).ToList();

        bool allConsented = consents.All(c => c.Consented == true);
        string status = allConsented ? "PendingDriverApproval" : "PendingConsent";
        string serialized = System.Text.Json.JsonSerializer.Serialize(consents, CamelCaseJson);

        foreach (var sr in sharedRides)
        {
            sr.SeatLockRequestedByUserId = UserId;
            sr.SeatLockConsentsJson = serialized;
            sr.SeatLockStatus = status;
            sr.UpdatedAt = now;
        }
        await _db.SaveChangesAsync();

        await BroadcastSeatLockStateAsync(sharedRides, driverPart.UserId, consents, status, false);
        return Ok(ApiResponse<object>.SuccessResponse(new { seatLockStatus = status, consents },
            allConsented ? "Request sent to driver for approval." : "Waiting for co-passengers to agree."));
    }

    [HttpPost("{id:guid}/seat-lock/consent")]
    public async Task<IActionResult> RespondSeatLockConsent(Guid id, [FromBody] SeatLockConsentDto body)
    {
        var ride = await _db.Rides
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        if (driverPart == null) return BadRequest(ApiResponse<object>.FailureResponse("Driver not found."));

        var sharedRides = await _db.Rides
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted &&
                        (r.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.InProgress) &&
                        r.Participants.Any(p => p.UserId == driverPart.UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            .ToListAsync();

        var consents = ParseConsents(ride.SeatLockConsentsJson);
        var me = consents.FirstOrDefault(c => string.Equals(c.UserId, UserId.ToString(), StringComparison.OrdinalIgnoreCase));
        if (me == null) return Forbid();

        var now = DateTime.UtcNow;
        me.Consented = body.Agree;
        me.RespondedAt = now;

        string status = !body.Agree
            ? "Declined"
            : (consents.All(c => c.Consented == true) ? "PendingDriverApproval" : "PendingConsent");

        string serialized = System.Text.Json.JsonSerializer.Serialize(consents, CamelCaseJson);
        foreach (var sr in sharedRides)
        {
            sr.SeatLockConsentsJson = serialized;
            sr.SeatLockStatus = status;
            if (!body.Agree) sr.RemainingSeatsLocked = false;
            sr.UpdatedAt = now;
        }
        await _db.SaveChangesAsync();

        await BroadcastSeatLockStateAsync(sharedRides, driverPart.UserId, consents, status, false);
        return Ok(ApiResponse<object>.SuccessResponse(new { seatLockStatus = status, consents }));
    }

    [HttpPost("{id:guid}/seat-lock/withdraw")]
    public async Task<IActionResult> WithdrawSeatLock(Guid id)
    {
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));
        if (!ride.Participants.Any(p => p.UserId == UserId && p.Role != RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            return Forbid();

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        if (driverPart == null) return BadRequest(ApiResponse<object>.FailureResponse("Driver not found."));

        var sharedRides = await _db.Rides
            .Include(r => r.Participants)
            .Where(r => !r.IsDeleted &&
                        (r.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.InProgress) &&
                        r.Participants.Any(p => p.UserId == driverPart.UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            .ToListAsync();

        var now = DateTime.UtcNow;
        foreach (var sr in sharedRides)
        {
            sr.RemainingSeatsLocked = false;
            sr.SeatLockStatus = "Released";
            sr.SeatLockReleasedAt = now;
            sr.UpdatedAt = now;
        }
        await _db.SaveChangesAsync();

        await BroadcastSeatLockStateAsync(sharedRides, driverPart.UserId, new List<SeatLockConsentItem>(), "Released", false);
        return Ok(ApiResponse<object>.SuccessResponse(new { remainingSeatsLocked = false, seatLockStatus = "Released" }, "Seat lock withdrawn; seats reopened."));
    }

    [HttpPost("{id:guid}/seat-lock/driver-decision")]
    public async Task<IActionResult> DriverSeatLockDecision(Guid id, [FromBody] SeatLockDriverDecisionDto body)
    {
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));
        if (!ride.Participants.Any(p => p.UserId == UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            return Forbid();

        var consents = ParseConsents(ride.SeatLockConsentsJson);
        if (body.Accept && (consents.Count == 0 || !consents.All(c => c.Consented == true)))
            return BadRequest(ApiResponse<object>.FailureResponse("All affected passengers must consent before locking remaining seats."));

        var sharedRides = await _db.Rides
            .Include(r => r.Participants)
            .Where(r => !r.IsDeleted &&
                        (r.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.InProgress) &&
                        r.Participants.Any(p => p.UserId == UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            .ToListAsync();

        var now = DateTime.UtcNow;
        string status = body.Accept ? "Active" : "Declined";
        foreach (var sr in sharedRides)
        {
            sr.RemainingSeatsLocked = body.Accept;
            sr.SeatLockStatus = status;
            if (body.Accept) sr.SeatLockActivatedAt = now;
            else sr.SeatLockReleasedAt = now;
            sr.UpdatedAt = now;
        }
        await _db.SaveChangesAsync();

        await BroadcastSeatLockStateAsync(sharedRides, UserId, consents, status, body.Accept);
        return Ok(ApiResponse<object>.SuccessResponse(new { remainingSeatsLocked = body.Accept, seatLockStatus = status },
            body.Accept ? "Remaining seats locked for this shared journey." : "Seat lock request declined."));
    }

    [HttpPost("{id:guid}/seat-lock/reopen")]
    public async Task<IActionResult> ReopenSeats(Guid id)
    {
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
        if (ride == null) return NotFound(ApiResponse<object>.FailureResponse("Ride not found."));
        if (!IsAdmin && !ride.Participants.Any(p => p.UserId == UserId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            return Forbid();

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        var driverId = driverPart?.UserId ?? UserId;

        var sharedRides = await _db.Rides
            .Include(r => r.Participants)
            .Where(r => !r.IsDeleted &&
                        (r.Status == RideSharing.Domain.Enums.RideStatus.Confirmed ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArriving ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.DriverArrived ||
                         r.Status == RideSharing.Domain.Enums.RideStatus.InProgress) &&
                        r.Participants.Any(p => p.UserId == driverId && p.Role == RideSharing.Domain.Enums.ParticipantRole.Driver && !p.IsDeleted))
            .ToListAsync();

        var now = DateTime.UtcNow;
        foreach (var sr in sharedRides)
        {
            sr.RemainingSeatsLocked = false;
            sr.SeatLockStatus = "Released";
            sr.SeatLockReleasedAt = now;
            sr.UpdatedAt = now;
        }
        await _db.SaveChangesAsync();

        await BroadcastSeatLockStateAsync(sharedRides, driverId, new List<SeatLockConsentItem>(), "Released", false);
        return Ok(ApiResponse<object>.SuccessResponse(new { remainingSeatsLocked = false, seatLockStatus = "Released" }, "Remaining seats reopened."));
    }

    private async Task BroadcastSeatLockStateAsync(
        List<RideSharing.Domain.Entities.Ride> sharedRides,
        Guid driverId,
        List<SeatLockConsentItem> consents,
        string status,
        bool isLocked)
    {
        var now = DateTime.UtcNow;
        var passengerIds = sharedRides
            .SelectMany(r => r.Participants.Where(p => !p.IsDeleted && p.Role != RideSharing.Domain.Enums.ParticipantRole.Driver).Select(p => p.UserId))
            .Distinct()
            .ToList();

        var payload = new
        {
            driverId = driverId.ToString(),
            rideIds = sharedRides.Select(r => r.Id.ToString()).ToList(),
            remainingSeatsLocked = isLocked,
            seatLockStatus = status,
            consents,
            confirmedPassengers = passengerIds.Count,
            at = now
        };

        await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("SeatLockUpdated", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SeatLockUpdated", payload);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("SeatAvailabilityUpdated", payload);

        if (status == "PendingDriverApproval")
        {
            var notif = new RideSharing.Domain.Entities.AppNotification
            {
                Id = Guid.NewGuid(),
                UserId = driverId,
                Type = RideSharing.Domain.Enums.NotificationType.General,
                Title = "Passengers Request a Private Shared Journey",
                Body = $"{passengerIds.Count} passenger(s) agreed to keep remaining seats empty. Open Active Ride to Accept or Decline.",
                IsRead = false,
                RelatedEntityId = sharedRides.FirstOrDefault()?.Id,
                LinkUrl = "/driver/active-ride",
                CreatedAt = now
            };
            _db.Notifications.Add(notif);
            await _db.SaveChangesAsync();
            await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("ReceiveUserNotification", new
            {
                id = notif.Id,
                title = notif.Title,
                message = notif.Body,
                body = notif.Body,
                type = "SeatLockRequest",
                at = now
            });
        }

        foreach (var pid in passengerIds)
        {
            await _hub.Clients.Group(RideHub.UserGroup(pid)).SendAsync("SeatLockUpdated", payload);
            if (status == "PendingConsent")
            {
                await _hub.Clients.Group(RideHub.UserGroup(pid)).SendAsync("SeatLockConsentRequested", payload);
            }
        }
    }
}

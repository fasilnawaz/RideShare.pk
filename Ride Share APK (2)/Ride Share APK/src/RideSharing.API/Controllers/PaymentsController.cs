using System.Security.Claims;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.DTOs.Payments;
using RideSharing.Application.Interfaces;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/payments")]
[Authorize]
public class PaymentsController : ControllerBase
{
  private readonly IPaymentService _payments;
  private readonly RideSharingDbContext _db;

  public PaymentsController(IPaymentService payments, RideSharingDbContext db)
  {
    _payments = payments;
    _db = db;
  }

  private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

  [HttpGet("fare/{rideId:guid}")]
  public async Task<IActionResult> Estimate(Guid rideId)
  {
    var r = await _payments.EstimateFareAsync(rideId, UserId);
    return r.Success ? Ok(r) : BadRequest(r);
  }

  [HttpGet("estimate")]
  public async Task<IActionResult> EstimateGeneral(
      [FromQuery] decimal? sourceLat, [FromQuery] decimal? sourceLng,
      [FromQuery] decimal? destLat, [FromQuery] decimal? destLng,
      [FromQuery] int seats = 1,
      [FromQuery] int totalSeatsInCar = 1)
  {
      seats = Math.Max(1, seats);
      totalSeatsInCar = Math.Max(1, Math.Max(seats, totalSeatsInCar));
      double distKm = 7.6;
      if (sourceLat.HasValue && sourceLng.HasValue && destLat.HasValue && destLng.HasValue)
      {
          var lat1 = (double)sourceLat.Value;
          var lon1 = (double)sourceLng.Value;
          var lat2 = (double)destLat.Value;
          var lon2 = (double)destLng.Value;

          const double R = 6371;
          var dLat = (lat2 - lat1) * Math.PI / 180.0;
          var dLon = (lon2 - lon1) * Math.PI / 180.0;
          var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                  Math.Cos(lat1 * Math.PI / 180.0) * Math.Cos(lat2 * Math.PI / 180.0) *
                  Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
          var c = 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
          distKm = Math.Round(R * c, 1);
      }

      var sysSettings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
      var fsSettings = await _db.FareSettings.OrderByDescending(f => f.UpdatedAt).FirstOrDefaultAsync();

      decimal fixedBase = sysSettings?.FixedBaseFarePerPersonPkr >= 80m
          ? sysSettings.FixedBaseFarePerPersonPkr
          : (sysSettings?.BaseFarePkr >= 80m ? sysSettings.BaseFarePkr : 80m);
      decimal perKmRate = sysSettings?.PerKmRatePkr > 0
          ? sysSettings.PerKmRatePkr
          : (fsSettings?.PricePerKm > 0 ? fsSettings.PricePerKm : 22m);

      decimal distanceCost = Math.Round((decimal)distKm * perKmRate, 0);
      decimal totalPool = fixedBase + distanceCost;
      int sharedRiders = Math.Max(1, Math.Max(seats, totalSeatsInCar));
      decimal perPassengerFare = Math.Round(totalPool / sharedRiders, 0, MidpointRounding.AwayFromZero);
      decimal finalFare = Math.Round(perPassengerFare * Math.Max(1, seats), 0);

      decimal minRange = Math.Round(finalFare * 0.92m, 0);
      decimal maxRange = Math.Round(finalFare * 1.08m, 0);

      string breakdown = sharedRiders > 1
          ? $"Your share: PKR {perPassengerFare:F0} ({sharedRiders} passengers)"
          : $"Estimated fare: PKR {finalFare:F0}";

      return Ok(new {
          distanceKm = distKm,
          baseFare = (int)fixedBase,
          fixedBaseFarePerPersonPkr = (int)fixedBase,
          pricePerKm = (int)perKmRate,
          distanceShare = (int)Math.Round(distanceCost / sharedRiders, 0),
          sharedRiders = sharedRiders,
          calculatedFare = (int)finalFare,
          seatsDiscount = 0,
          finalFare = (int)finalFare,
          estimatedMin = (int)minRange,
          estimatedMax = (int)maxRange,
          estimatedFare = (int)finalFare,
          estimatedFareMin = (int)minRange,
          estimatedFareMax = (int)maxRange,
          breakdown = breakdown,
          seatsBooked = seats,
          totalSeatsInCar = sharedRiders,
          currency = fsSettings?.Currency ?? "PKR"
      });
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] CreatePaymentRequest body)
  {
    var r = await _payments.CreatePaymentAsync(UserId, body);
    return r.Success ? Ok(r) : BadRequest(r);
  }

  [HttpPost("{id:guid}/confirm-cash")]
  public async Task<IActionResult> ConfirmCash(Guid id)
  {
    var r = await _payments.ConfirmCashAsync(id, UserId);
    return r.Success ? Ok(r) : BadRequest(r);
  }

  /// <summary>Confirm JazzCash / EasyPaisa simulated OTP.</summary>
  [HttpPost("{id:guid}/confirm-otp")]
  public async Task<IActionResult> ConfirmOtp(Guid id, [FromBody] ConfirmMobileWalletRequest body)
  {
    var r = await _payments.ConfirmMobileWalletAsync(id, UserId, body);
    return r.Success ? Ok(r) : BadRequest(r);
  }

  [HttpGet("my")]
  public async Task<IActionResult> My() => Ok(await _payments.GetMyPaymentsAsync(UserId));

  [HttpGet("{id:guid}")]
  public async Task<IActionResult> Get(Guid id)
  {
    var r = await _payments.GetByIdAsync(id, UserId);
    return r.Success ? Ok(r) : BadRequest(r);
  }

  [HttpGet("ride/{rideId:guid}")]
  public async Task<IActionResult> ForRide(Guid rideId)
  {
    var r = await _payments.GetRidePaymentsAsync(rideId, UserId);
    return r.Success ? Ok(r) : BadRequest(r);
  }
}

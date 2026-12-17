using System.Security.Claims;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.DTOs.Rides;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/matches")]
[Authorize]
public class MatchesController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IRideRequestService _rideRequestService;

    public MatchesController(RideSharingDbContext db, IRideRequestService rideRequestService)
    {
        _db = db;
        _rideRequestService = rideRequestService;
    }

    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> GetMatchDetail(Guid id)
    {
        var match = await _db.RideMatches
            .Include(m => m.RideRequest).ThenInclude(rr => rr.User)
            .Include(m => m.RideRequest).ThenInclude(rr => rr.Route)
            .Include(m => m.MatchedUser)
            .Include(m => m.Vehicle)
            .FirstOrDefaultAsync(m => (m.Id == id || m.RideRequestId == id) && !m.IsDeleted);

        if (match == null || match.RideRequest == null || match.RideRequest.User == null)
        {
            return NotFound(new { success = false, message = "Ride match details not found." });
        }

        var passenger = match.RideRequest.User;
        var route = match.RideRequest.Route;

        double distKm = route?.DistanceKm ?? 7.6;
        if (route != null && (!route.DistanceKm.HasValue || route.DistanceKm <= 0))
        {
            const double R = 6371;
            var lat1 = (double)route.SourceLatitude;
            var lon1 = (double)route.SourceLongitude;
            var lat2 = (double)route.DestinationLatitude;
            var lon2 = (double)route.DestinationLongitude;
            var dLat = (lat2 - lat1) * Math.PI / 180.0;
            var dLon = (lon2 - lon1) * Math.PI / 180.0;
            var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                    Math.Cos(lat1 * Math.PI / 180.0) * Math.Cos(lat2 * Math.PI / 180.0) *
                    Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
            distKm = Math.Round(R * (2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a))), 1);
        }

        var fareConfig = await _db.FareSettings.OrderByDescending(f => f.UpdatedAt).FirstOrDefaultAsync()
            ?? new FareSettings { BaseFare = 80m, PricePerKm = 22m, MinimumFare = 80m };

        decimal distFare = Math.Round((decimal)distKm * fareConfig.PricePerKm, 0);
        decimal totalFare = Math.Max(fareConfig.MinimumFare, fareConfig.BaseFare + distFare);

        // Has driver accepted this match?
        bool isAccepted = match.Status == MatchStatus.Accepted;

        var totalPassengerRides = await _db.RideParticipants
            .CountAsync(p => p.UserId == passenger.Id && !p.IsDeleted);

        var travelDateTime = match.RideRequest.TravelDate.ToDateTime(match.RideRequest.PreferredDepartureTime);

        var dto = new RideMatchDetailDto
        {
            MatchId = match.Id,
            RideRequestId = match.RideRequestId,
            Status = match.Status.ToString(),

            PassengerId = passenger.Id,
            PassengerFirstName = passenger.FirstName,
            PassengerLastName = passenger.LastName,
            PassengerPhone = isAccepted ? (passenger.PhoneNumber ?? "—") : "Accept to see contact details",
            PassengerEmail = isAccepted ? passenger.Email : "Accept to see contact details",
            PassengerWhatsApp = isAccepted ? passenger.WhatsAppNumber : null,
            PassengerGender = passenger.Gender.ToString(),
            PassengerAvatarUrl = passenger.ProfileImageUrl,
            PassengerRating = passenger.AverageRating ?? 5.0m,
            PassengerTotalRides = totalPassengerRides,
            PassengerIsVerified = passenger.IsVerified,

            PickupAddress = route?.SourceAddress ?? "Pickup location",
            DropoffAddress = route?.DestinationAddress ?? "Dropoff destination",
            PickupLat = (double)(route?.SourceLatitude ?? 33.6844m),
            PickupLng = (double)(route?.SourceLongitude ?? 73.0479m),
            DropoffLat = (double)(route?.DestinationLatitude ?? 33.7294m),
            DropoffLng = (double)(route?.DestinationLongitude ?? 73.0931m),
            DistanceKm = (decimal)distKm,
            SeatsRequested = match.RideRequest.SeatsNeeded,
            PaymentMethod = "Cash",
            EstimatedFare = totalFare,
            GenderPreference = match.RideRequest.GenderPreference.ToString(),

            BaseFare = fareConfig.BaseFare,
            DistanceFare = distFare,

            RequestedDepartureTime = match.RideRequest.PreferredDepartureTime.ToString("hh:mm tt"),
            TravelDate = travelDateTime,
            DayOfWeek = match.RideRequest.TravelDate.DayOfWeek.ToString()
        };

        return Ok(new { success = true, data = dto });
    }

    [HttpPost("{id:guid}/accept")]
    public async Task<IActionResult> Accept(Guid id)
    {
        var res = await _rideRequestService.RespondToMatchAsync(id, UserId, true);
        if (!res.Success) return BadRequest(res);

        // Find created ride if any
        var ride = await _db.Rides.FirstOrDefaultAsync(r => r.RideMatchId == id && !r.IsDeleted);
        return Ok(new
        {
            success = true,
            message = "Ride confirmed! Passenger notified.",
            rideId = ride?.Id
        });
    }

    [HttpPost("{id:guid}/reject")]
    public async Task<IActionResult> Reject(Guid id)
    {
        var res = await _rideRequestService.RespondToMatchAsync(id, UserId, false);
        return res.Success ? Ok(res) : BadRequest(res);
    }
}

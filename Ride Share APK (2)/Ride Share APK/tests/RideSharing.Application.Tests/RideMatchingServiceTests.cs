using System.Text.Json;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.Services;
using Xunit;

namespace RideSharing.Application.Tests;

public class RideMatchingServiceTests
{
    private readonly RideMatchingService _sut = new();

    // Standard polyline along Islamabad Expressway: Faizabad -> I-8 -> Sohan -> Kurri -> Khanna Pul
    private static readonly List<double[]> ExpresswayCoords = new()
    {
        new[] { 73.0844, 33.6625 }, // Faizabad (Start)
        new[] { 73.0900, 33.6550 }, // I-8 interchange
        new[] { 73.1020, 33.6400 }, // Sohan interchange
        new[] { 73.1130, 33.6280 }, // Kurri Road interchange
        new[] { 73.1250, 33.6120 }  // Khanna Pul (End)
    };

    private static DriverTrip CreateTestTrip(
        DriverTripStatus status = DriverTripStatus.Active,
        int totalSeats = 4,
        PassengerGenderPreference genderPref = PassengerGenderPreference.Anyone,
        Gender driverGender = Gender.Male)
    {
        var driver = new User
        {
            Id = Guid.NewGuid(),
            FirstName = "Imran",
            LastName = "Ahmed",
            Gender = driverGender,
            IsActive = true
        };

        return new DriverTrip
        {
            Id = Guid.NewGuid(),
            DriverId = driver.Id,
            Driver = driver,
            VehicleId = Guid.NewGuid(),
            SourceAddress = "Faizabad Interchange, Islamabad",
            SourceLatitude = 33.6625m,
            SourceLongitude = 73.0844m,
            DestinationAddress = "Khanna Pul, Islamabad Expressway",
            DestinationLatitude = 33.6120m,
            DestinationLongitude = 73.1250m,
            ViaRoads = "[\"Islamabad Expressway\"]",
            RouteGeometry = JsonSerializer.Serialize(ExpresswayCoords),
            DistanceKm = 7.2,
            DurationMin = 14,
            DepartureTime = new DateTime(2026, 11, 24, 8, 0, 0, DateTimeKind.Utc),
            TotalSeats = totalSeats,
            PassengerGenderPreference = genderPref,
            Status = status
        };
    }

    private static RideRequest CreateTestRequest(
        double sLat, double sLng, double dLat, double dLng,
        int seats = 1,
        DateTime? departureTime = null,
        Gender passengerGender = Gender.Male,
        GenderPreference driverGenderPref = GenderPreference.Any,
        List<double[]>? routePolyline = null)
    {
        var user = new User
        {
            Id = Guid.NewGuid(),
            FirstName = "Tariq",
            LastName = "Mahmood",
            Gender = passengerGender,
            IsActive = true
        };

        var route = new Route
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            SourceAddress = "Pickup",
            SourceLatitude = (decimal)sLat,
            SourceLongitude = (decimal)sLng,
            DestinationAddress = "Dropoff",
            DestinationLatitude = (decimal)dLat,
            DestinationLongitude = (decimal)dLng,
            RoutePolylineJson = routePolyline != null ? JsonSerializer.Serialize(routePolyline) : null,
            IsActive = true
        };

        var dep = departureTime ?? new DateTime(2026, 11, 24, 8, 5, 0, DateTimeKind.Utc);

        return new RideRequest
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            User = user,
            RouteId = route.Id,
            Route = route,
            TravelDate = DateOnly.FromDateTime(dep),
            PreferredDepartureTime = TimeOnly.FromDateTime(dep),
            SeatsNeeded = seats,
            GenderPreference = driverGenderPref,
            Status = RideRequestStatus.Open
        };
    }

    [Fact]
    public void Match_OnSameRoad_ReturnsTrue()
    {
        // Pickup: Sohan (33.6400, 73.1020), Dropoff: Khanna Pul (33.6120, 73.1250)
        var trip = CreateTestTrip();
        var req = CreateTestRequest(33.6400, 73.1020, 33.6120, 73.1250, seats: 1);

        var result = _sut.EvaluateMatch(trip, req, availableSeats: 3);

        Assert.True(result.IsMatch);
        Assert.Equal(0, result.FailedRuleNumber);
    }

    [Fact]
    public void Fail_ParallelRoad_Rule6()
    {
        // Parallel road (Lehtrar Road: ~3 km East, parallel to Expressway)
        // Pickup (33.6450, 73.1450) -> Dropoff (33.6200, 73.1600)
        var trip = CreateTestTrip();
        var req = CreateTestRequest(33.6450, 73.1450, 33.6200, 73.1600);

        var result = _sut.EvaluateMatch(trip, req, availableSeats: 3);

        // Fails Rule 1 or Rule 6 (corridor / parallel road)
        Assert.False(result.IsMatch);
        Assert.True(result.FailedRuleNumber == 1 || result.FailedRuleNumber == 6);
    }

    [Fact]
    public void Fail_DestinationBeyondEnd_Rule4()
    {
        // Pickup at Sohan, Dropoff at T-Chowk Rawat (33.5150, 73.1950) far past Khanna Pul
        var trip = CreateTestTrip();
        var req = CreateTestRequest(33.6400, 73.1020, 33.5150, 73.1950);

        var result = _sut.EvaluateMatch(trip, req, availableSeats: 3);

        Assert.False(result.IsMatch);
        Assert.True(result.FailedRuleNumber == 2 || result.FailedRuleNumber == 4);
    }

    [Fact]
    public void Fail_PickupBehindDriver_InProgress_Rule5()
    {
        // Trip is InProgress, driver is currently at Sohan (33.6400, 73.1020)
        var trip = CreateTestTrip(status: DriverTripStatus.InProgress);
        trip.LastKnownLatitude = 33.6400m;
        trip.LastKnownLongitude = 73.1020m;

        // Passenger requests pickup at I-8 (33.6550, 73.0900) which driver has already passed!
        var req = CreateTestRequest(33.6550, 73.0900, 33.6120, 73.1250);

        var result = _sut.EvaluateMatch(trip, req, availableSeats: 3);

        Assert.False(result.IsMatch);
        Assert.Equal(5, result.FailedRuleNumber);
        Assert.Contains("passed", result.Reason);
    }

    [Fact]
    public void Fail_OppositeDirection_Rule3()
    {
        // Passenger wants Khanna Pul -> Sohan (backwards against traffic)
        var trip = CreateTestTrip();
        var req = CreateTestRequest(33.6120, 73.1250, 33.6400, 73.1020);

        var result = _sut.EvaluateMatch(trip, req, availableSeats: 3);

        Assert.False(result.IsMatch);
        Assert.Equal(3, result.FailedRuleNumber);
    }

    [Fact]
    public void Fail_SeatsInsufficient_Rule8()
    {
        var trip = CreateTestTrip();
        // Passenger needs 2 seats, but only 1 seat is open
        var req = CreateTestRequest(33.6400, 73.1020, 33.6120, 73.1250, seats: 2);

        var result = _sut.EvaluateMatch(trip, req, availableSeats: 1);

        Assert.False(result.IsMatch);
        Assert.Equal(8, result.FailedRuleNumber);
        Assert.Contains("seats", result.Reason, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Fail_GenderMismatch_Rule8()
    {
        // Driver prefers WomenOnly, passenger is Male
        var trip = CreateTestTrip(genderPref: PassengerGenderPreference.WomenOnly, driverGender: Gender.Female);
        var req = CreateTestRequest(33.6400, 73.1020, 33.6120, 73.1250, passengerGender: Gender.Male);

        var result = _sut.EvaluateMatch(trip, req, availableSeats: 3);

        Assert.False(result.IsMatch);
        Assert.Equal(8, result.FailedRuleNumber);
        Assert.Contains("Gender", result.Reason);
    }

    [Fact]
    public void Fail_DepartureTimeExceeded_Rule7()
    {
        var trip = CreateTestTrip();
        // Driver arrival is ~8:07 AM, passenger requested pickup at 8:45 AM (38 minutes later)
        var lateTime = new DateTime(2026, 11, 24, 8, 45, 0, DateTimeKind.Utc);
        var req = CreateTestRequest(33.6400, 73.1020, 33.6120, 73.1250, departureTime: lateTime);

        var result = _sut.EvaluateMatch(trip, req, availableSeats: 3);

        Assert.False(result.IsMatch);
        Assert.Equal(7, result.FailedRuleNumber);
        Assert.Contains("window", result.Reason);
    }
}

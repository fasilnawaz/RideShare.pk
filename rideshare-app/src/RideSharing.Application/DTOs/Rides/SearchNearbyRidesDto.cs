using System;
using System.Collections.Generic;
using RideSharing.Application.DTOs.Routes;
using RideSharing.Domain.Enums;

namespace RideSharing.Application.DTOs.Rides;

public class SearchNearbyRidesRequest
{
    public decimal PickupLatitude { get; set; }
    public decimal PickupLongitude { get; set; }
    public string? PickupAddress { get; set; }
    public decimal DestinationLatitude { get; set; }
    public decimal DestinationLongitude { get; set; }
    public string? DestinationAddress { get; set; }
    public int SeatsNeeded { get; set; } = 1;
    public string GenderPreference { get; set; } = "Any";
    public double RadiusKm { get; set; } = 6.0;
}

public class NearbyRideResultDto
{
    public Guid Id { get; set; }
    public Guid DriverId { get; set; }
    public string DriverName { get; set; } = string.Empty;
    public double DriverRating { get; set; } = 4.8;
    public string VehicleInfo { get; set; } = string.Empty;
    public string VehicleType { get; set; } = "Car";
    public string VehiclePlate { get; set; } = string.Empty;
    public double DistanceKm { get; set; }
    public int EstimatedArrivalMinutes { get; set; }
    public int TotalSeats { get; set; } = 4;
    public int AvailableSeats { get; set; } = 3;
    public string SelectedViaRouteLabel { get; set; } = "Via Islamabad Expressway · Faizabad";
    public string RoutePolyline { get; set; } = string.Empty;
    public List<BookedRiderDto> BookedRiders { get; set; } = new();
    public string GenderBreakdownText { get; set; } = "All 4 seats available";
    public decimal EstimatedFare { get; set; }
    public string SourceAddress { get; set; } = string.Empty;
    public string DestinationAddress { get; set; } = string.Empty;
    public decimal DriverLatitude { get; set; }
    public decimal DriverLongitude { get; set; }
    public bool IsVerified { get; set; }
    public string GenderPreference { get; set; } = "Any";
}

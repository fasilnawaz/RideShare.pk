using System;
using System.Collections.Generic;

namespace RideSharing.Application.DTOs.Dispatch;

public class LiveDispatchRequest
{
    public double PickupLat { get; set; }
    public double PickupLng { get; set; }
    public string PickupAddress { get; set; } = string.Empty;
    public double DropoffLat { get; set; }
    public double DropoffLng { get; set; }
    public string DropoffAddress { get; set; } = string.Empty;
    public decimal EstimatedFare { get; set; }
    public string PaymentMethod { get; set; } = "Cash";
    public int Seats { get; set; } = 1;
    public string GenderPreference { get; set; } = "Any";
    public double RadiusKm { get; set; } = 6.0;
}

public class DispatchCandidateDto
{
    public Guid DriverId { get; set; }
    public string DriverName { get; set; } = string.Empty;
    public double Rating { get; set; } = 5.0;
    public string VehicleModel { get; set; } = "Suzuki Alto";
    public string VehicleColor { get; set; } = "White";
    public string PlateNumber { get; set; } = "BRV050";
    public string VehicleType { get; set; } = "Car";
    public double Latitude { get; set; }
    public double Longitude { get; set; }
    public double Heading { get; set; } = 45.0;
    public double DistanceKm { get; set; }
    public int EtaMinutes { get; set; } = 3;
    public int AvailableSeats { get; set; } = 3;
    public string? ProfileImageUrl { get; set; }
    public string CarrierName { get; set; } = "TECH HUT(SMC-PRIVATE) LIMITED";
    public string PhoneNumber { get; set; } = "03001234567";
}

public class DispatchSessionStatusDto
{
    public string SessionId { get; set; } = string.Empty;
    public Guid PassengerId { get; set; }
    public string PassengerName { get; set; } = string.Empty;
    public string PickupAddress { get; set; } = string.Empty;
    public string DropoffAddress { get; set; } = string.Empty;
    public double PickupLat { get; set; }
    public double PickupLng { get; set; }
    public double DropoffLat { get; set; }
    public double DropoffLng { get; set; }
    public decimal Fare { get; set; }
    public string PaymentMethod { get; set; } = "Cash";
    public string GenderPreference { get; set; } = "Any";
    public int Seats { get; set; } = 1;
    public int CurrentDriverIndex { get; set; }
    public int TotalDrivers { get; set; }
    public DispatchCandidateDto? CurrentDriver { get; set; }
    public int SecondsRemaining { get; set; } = 30;
    public string Status { get; set; } = "Searching"; // Searching, Accepted, Declined, TimedOut, Cancelled
    public Guid? AcceptedRideId { get; set; }
    public string? BoardingOtp { get; set; }
    public List<DispatchCandidateDto> CandidateDrivers { get; set; } = new();
}

public class LiveRideOfferDto
{
    public string SessionId { get; set; } = string.Empty;
    public Guid PassengerId { get; set; }
    public string PassengerName { get; set; } = string.Empty;
    public string PickupAddress { get; set; } = string.Empty;
    public string DropoffAddress { get; set; } = string.Empty;
    public double PickupLat { get; set; }
    public double PickupLng { get; set; }
    public double DropoffLat { get; set; }
    public double DropoffLng { get; set; }
    public decimal EstimatedFare { get; set; }
    public double DistanceKm { get; set; }
    public int Seats { get; set; } = 1;
    public string PaymentMethod { get; set; } = "Cash";
    public string GenderPreference { get; set; } = "Any";
    public DateTime ExpiresAtUtc { get; set; }
    public int SecondsRemaining { get; set; } = 30;
}

public class NearbyVehicleDto
{
    public Guid DriverId { get; set; }
    public string DriverName { get; set; } = string.Empty;
    public double Rating { get; set; } = 5.0;
    public string VehicleModel { get; set; } = "Suzuki Alto";
    public string VehicleColor { get; set; } = "White";
    public string PlateNumber { get; set; } = "BRV050";
    public string VehicleType { get; set; } = "Car";
    public double Lat { get; set; }
    public double Lng { get; set; }
    public double Heading { get; set; }
    public int AvailableSeats { get; set; } = 3;
    public int EtaMinutes { get; set; } = 3;
    public double DistanceKm { get; set; }
    public string? ProfileImageUrl { get; set; }
}

public class DriverLocationUpdatePayload
{
    public Guid RideId { get; set; }
    public Guid DriverId { get; set; }
    public double Lat { get; set; }
    public double Lng { get; set; }
    public double? Heading { get; set; }
    public double? SpeedKmh { get; set; }
    public double DistanceToPickupKm { get; set; }
    public int EtaMinutes { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public class PassengerLocationUpdatePayload
{
    public Guid RideId { get; set; }
    public Guid PassengerId { get; set; }
    public double Lat { get; set; }
    public double Lng { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public class DriverGpsUpdateDto
{
    public double Lat { get; set; }
    public double Lng { get; set; }
    public double? Heading { get; set; }
    public double? SpeedKmh { get; set; }
}

public class PassengerGpsUpdateDto
{
    public double Lat { get; set; }
    public double Lng { get; set; }
    public double? Accuracy { get; set; }
}


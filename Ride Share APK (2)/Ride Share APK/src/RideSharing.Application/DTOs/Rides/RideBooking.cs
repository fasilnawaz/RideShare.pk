using System;

namespace RideSharing.Application.DTOs.Rides;

public class RideBookingRequest
{
    public Guid DriverId { get; set; }
    public double PickupLat { get; set; }
    public double PickupLng { get; set; }
    public string PickupAddress { get; set; } = string.Empty;
    public double DropoffLat { get; set; }
    public double DropoffLng { get; set; }
    public string DropoffAddress { get; set; } = string.Empty;
    public int SeatsNeeded { get; set; } = 1;
    public string PassengerGender { get; set; } = "Male";
    public string PaymentMethod { get; set; } = "Cash";
    public decimal EstimatedFare { get; set; }
}

public class RideBookingResponse
{
    public Guid BookingId { get; set; }
    public Guid DriverId { get; set; }
    public string Status { get; set; } = "Pending";
    public string Message { get; set; } = string.Empty;
}

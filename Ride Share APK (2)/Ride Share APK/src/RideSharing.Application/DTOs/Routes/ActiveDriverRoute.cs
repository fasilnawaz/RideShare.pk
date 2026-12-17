using System;
using System.Collections.Generic;

namespace RideSharing.Application.DTOs.Routes;

public class BookedRiderDto
{
    public Guid PassengerId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Gender { get; set; } = "Male";
    public int SeatsBooked { get; set; } = 1;
    public string Pickup { get; set; } = string.Empty;
    public string Dropoff { get; set; } = string.Empty;
    public string PaymentMethod { get; set; } = "Cash";
    public decimal Fare { get; set; }
    public string Status { get; set; } = "Confirmed"; // Confirmed, Cancelled, Completed
    public DateTime BookedAt { get; set; } = DateTime.UtcNow;
}

public class ActiveDriverRouteDto
{
    public Guid DriverId { get; set; }
    public string DriverName { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string VehicleInfo { get; set; } = string.Empty;
    public string PlateNumber { get; set; } = string.Empty;
    public string OriginAddress { get; set; } = string.Empty;
    public string DestinationAddress { get; set; } = string.Empty;
    public double OriginLat { get; set; }
    public double OriginLng { get; set; }
    public double DestLat { get; set; }
    public double DestLng { get; set; }
    public string SelectedViaRouteLabel { get; set; } = string.Empty;
    public string RoutePolyline { get; set; } = string.Empty;
    public int TotalSeats { get; set; } = 4;
    public int AvailableSeats { get; set; } = 4;
    public string GenderFilter { get; set; } = "Any";
    public bool IsOnline { get; set; } = true;
    public List<BookedRiderDto> BookedRiders { get; set; } = new();
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

using RideSharing.Domain.Common;
using RideSharing.Domain.Enums;

namespace RideSharing.Domain.Entities;

public class DriverTrip : BaseEntity
{
    public Guid DriverId { get; set; }
    public User Driver { get; set; } = null!;

    public Guid VehicleId { get; set; }
    public Vehicle Vehicle { get; set; } = null!;

    public string SourceAddress { get; set; } = string.Empty;
    public decimal SourceLatitude { get; set; }
    public decimal SourceLongitude { get; set; }

    public string DestinationAddress { get; set; } = string.Empty;
    public decimal DestinationLatitude { get; set; }
    public decimal DestinationLongitude { get; set; }

    /// <summary>JSON array of road names, e.g. ["Islamabad Expressway", "Sohan", "Khanna Pul"].</summary>
    public string ViaRoads { get; set; } = "[]";

    /// <summary>JSON polyline coordinates with cumulative chainage meters.</summary>
    public string RouteGeometry { get; set; } = string.Empty;

    public double DistanceKm { get; set; }
    public double DurationMin { get; set; }

    public DateTime DepartureTime { get; set; }

    /// <summary>Comma separated list of days e.g. "Mon,Tue,Wed,Thu,Fri".</summary>
    public string? RecurringDays { get; set; }

    /// <summary>Snapshot from Vehicle.TotalSeats at trip creation. Locked for driver.</summary>
    public int TotalSeats { get; set; } = 4;

    public PassengerGenderPreference PassengerGenderPreference { get; set; } = PassengerGenderPreference.Anyone;

    public DriverTripStatus Status { get; set; } = DriverTripStatus.Active;

    public decimal? LastKnownLatitude { get; set; }
    public decimal? LastKnownLongitude { get; set; }
}

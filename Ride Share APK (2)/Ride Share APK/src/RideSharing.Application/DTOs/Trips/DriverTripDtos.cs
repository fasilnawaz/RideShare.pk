using System.Text.Json;
using System.Text.Json.Serialization;
using RideSharing.Domain.Enums;

namespace RideSharing.Application.DTOs.Trips;

public class FlexiblePassengerGenderPreferenceConverter : JsonConverter<PassengerGenderPreference>
{
    public override PassengerGenderPreference Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType == JsonTokenType.Number)
        {
            var val = reader.GetInt32();
            return val switch
            {
                1 => PassengerGenderPreference.MenOnly,
                2 => PassengerGenderPreference.WomenOnly,
                _ => PassengerGenderPreference.Anyone
            };
        }

        if (reader.TokenType == JsonTokenType.String)
        {
            var s = reader.GetString();
            if (string.Equals(s, "MenOnly", StringComparison.OrdinalIgnoreCase) || s == "1") return PassengerGenderPreference.MenOnly;
            if (string.Equals(s, "WomenOnly", StringComparison.OrdinalIgnoreCase) || s == "2") return PassengerGenderPreference.WomenOnly;
            return PassengerGenderPreference.Anyone;
        }

        return PassengerGenderPreference.Anyone;
    }

    public override void Write(Utf8JsonWriter writer, PassengerGenderPreference value, JsonSerializerOptions options)
    {
        writer.WriteStringValue(value.ToString());
    }
}

public class ChainagePointDto
{
    public double Latitude { get; set; }
    public double Longitude { get; set; }
    public double CumulativeDistanceMeters { get; set; }
}

public class RouteOptionDto
{
    public string Id { get; set; } = string.Empty;
    public string ViaRoadLabel { get; set; } = string.Empty;
    public List<string> MainRoads { get; set; } = new();
    public double DistanceKm { get; set; }
    public double DurationMin { get; set; }
    public List<string> Tags { get; set; } = new();
    public string PolylineGeoJson { get; set; } = string.Empty;
    public List<ChainagePointDto> ChainagePoints { get; set; } = new();
}

public class CreateDriverTripRequest
{
    public Guid? VehicleId { get; set; }
    public string SourceAddress { get; set; } = string.Empty;
    public decimal SourceLatitude { get; set; }
    public decimal SourceLongitude { get; set; }
    public string DestinationAddress { get; set; } = string.Empty;
    public decimal DestinationLatitude { get; set; }
    public decimal DestinationLongitude { get; set; }
    public List<string> ViaRoads { get; set; } = new();
    public string RouteGeometry { get; set; } = string.Empty;
    public string RouteSource { get; set; } = "Custom";
    public string MatchingMode { get; set; } = "Flexible";
    public List<DriverCustomStopDto> CustomStops { get; set; } = new();
    public double DistanceKm { get; set; }
    public double DurationMin { get; set; }
    public DateTime DepartureTime { get; set; }
    public string? RecurringDays { get; set; }
    [JsonConverter(typeof(FlexiblePassengerGenderPreferenceConverter))]
    public PassengerGenderPreference PassengerGenderPreference { get; set; } = PassengerGenderPreference.Anyone;
}

public class DriverTripDto
{
    public Guid Id { get; set; }
    public Guid DriverId { get; set; }
    public string DriverName { get; set; } = string.Empty;
    public Guid VehicleId { get; set; }
    public string VehicleInfo { get; set; } = string.Empty;
    public string SourceAddress { get; set; } = string.Empty;
    public decimal SourceLatitude { get; set; }
    public decimal SourceLongitude { get; set; }
    public string DestinationAddress { get; set; } = string.Empty;
    public decimal DestinationLatitude { get; set; }
    public decimal DestinationLongitude { get; set; }
    public List<string> ViaRoads { get; set; } = new();
    public string RouteGeometry { get; set; } = string.Empty;
    public string RouteSource { get; set; } = "Custom";
    public string MatchingMode { get; set; } = "Flexible";
    public List<DriverCustomStopDto> CustomStops { get; set; } = new();
    public double DistanceKm { get; set; }
    public double DurationMin { get; set; }
    public DateTime DepartureTime { get; set; }
    public string? RecurringDays { get; set; }
    public int TotalSeats { get; set; }
    public int AvailableSeats { get; set; }
    public int BookedSeats { get; set; }
    [JsonConverter(typeof(FlexiblePassengerGenderPreferenceConverter))]
    public PassengerGenderPreference PassengerGenderPreference { get; set; }
    public DriverTripStatus Status { get; set; }
    public decimal? LastKnownLatitude { get; set; }
    public decimal? LastKnownLongitude { get; set; }
    public DateTime CreatedAt { get; set; }
    public List<DriverMatchingRequestDto> MatchingRequests { get; set; } = new();
}

public class DriverMatchingRequestDto
{
    public Guid RequestId { get; set; }
    public string? SessionId { get; set; }
    public Guid PassengerId { get; set; }
    public string PassengerName { get; set; } = string.Empty;
    public string PassengerGender { get; set; } = string.Empty;
    public string PickupAddress { get; set; } = string.Empty;
    public decimal PickupLat { get; set; }
    public decimal PickupLng { get; set; }
    public string DropoffAddress { get; set; } = string.Empty;
    public decimal DropoffLat { get; set; }
    public decimal DropoffLng { get; set; }
    public DateTime RequestedDepartureTime { get; set; }
    public int SeatsNeeded { get; set; }
    public decimal EstimatedFare { get; set; }
    public decimal PlatformFee { get; set; }
    public string PaymentMethod { get; set; } = "Cash";
    public string Status { get; set; } = "Pending";
    public double Rating { get; set; } = 4.85;
    public int ReviewsCount { get; set; } = 120;
    public double DistanceKm { get; set; } = 1.2;
    public string RelativeTime { get; set; } = "Just now";
    public bool CanAccept { get; set; }
    public bool IsOnActiveRoute { get; set; } = true;
    public string MatchType { get; set; } = "On Route";
    public double? DetourKm { get; set; }
    public string? RouteGateReason { get; set; }
    public string? DisabledReason { get; set; }
}

public class DriverCustomStopDto
{
    public string Name { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public double Lat { get; set; }
    public double Lng { get; set; }
    public int OrderIndex { get; set; }
}

public class UpdateTripLocationRequest
{
    public decimal Latitude { get; set; }
    public decimal Longitude { get; set; }
}

public class AdminChangeVehicleSeatsRequest
{
    public int Seats { get; set; }
    public string Reason { get; set; } = string.Empty;
}

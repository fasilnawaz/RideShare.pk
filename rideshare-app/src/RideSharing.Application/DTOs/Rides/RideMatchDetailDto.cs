namespace RideSharing.Application.DTOs.Rides;

public class RideMatchDetailDto
{
    public Guid MatchId { get; set; }
    public Guid RideRequestId { get; set; }
    public string Status { get; set; } = "Pending";

    // Passenger info
    public Guid PassengerId { get; set; }
    public string PassengerFirstName { get; set; } = string.Empty;
    public string PassengerLastName { get; set; } = string.Empty;
    public string PassengerFullName => $"{PassengerFirstName} {PassengerLastName}".Trim();
    public string PassengerPhone { get; set; } = string.Empty;
    public string PassengerEmail { get; set; } = string.Empty;
    public string? PassengerWhatsApp { get; set; }
    public string PassengerGender { get; set; } = string.Empty;
    public string? PassengerAvatarUrl { get; set; }
    public decimal PassengerRating { get; set; } = 5.0m;
    public int PassengerTotalRides { get; set; } = 0;
    public bool PassengerIsVerified { get; set; } = false;

    // Ride details
    public string PickupAddress { get; set; } = string.Empty;
    public string DropoffAddress { get; set; } = string.Empty;
    public double PickupLat { get; set; }
    public double PickupLng { get; set; }
    public double DropoffLat { get; set; }
    public double DropoffLng { get; set; }
    public decimal DistanceKm { get; set; }
    public int SeatsRequested { get; set; } = 1;
    public string PaymentMethod { get; set; } = "Cash";
    public decimal EstimatedFare { get; set; }
    public string GenderPreference { get; set; } = "Any";

    // Fare breakdown
    public decimal BaseFare { get; set; } = 50m;
    public decimal DistanceFare { get; set; }
    public decimal TotalFare => EstimatedFare;

    // Schedule
    public string RequestedDepartureTime { get; set; } = string.Empty;
    public DateTime TravelDate { get; set; }
    public string DayOfWeek { get; set; } = string.Empty;
}

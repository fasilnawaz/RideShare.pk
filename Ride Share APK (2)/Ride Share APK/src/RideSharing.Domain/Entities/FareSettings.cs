using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class FareSettings : BaseEntity
{
    public decimal BaseFare { get; set; } = 80m;
    public decimal PricePerKm { get; set; } = 22m;
    public decimal PerKmRate { get => PricePerKm; set => PricePerKm = value; }
    public decimal MinimumFare { get; set; } = 80m;
    public string Currency { get; set; } = "PKR";
    public Guid? UpdatedByAdminId { get; set; }
}

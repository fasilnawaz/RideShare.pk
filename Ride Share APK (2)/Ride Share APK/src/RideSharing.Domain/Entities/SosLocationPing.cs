using RideSharing.Domain.Common;

namespace RideSharing.Domain.Entities;

public class SosLocationPing : BaseEntity
{
    public Guid SosAlertId { get; set; }
    public double Latitude { get; set; }
    public double Longitude { get; set; }
    public double? AccuracyMeters { get; set; }
    public DateTime RecordedAt { get; set; } = DateTime.UtcNow;
}

namespace RideSharing.Application.Interfaces;

public interface ICityValidationService
{
    bool IsInServiceArea(double lat, double lng);
}

using RideSharing.Application.Common;
using RideSharing.Application.Interfaces;

namespace RideSharing.Infrastructure.Services;

public class CityValidationService : ICityValidationService
{
    public bool IsInServiceArea(double lat, double lng)
    {
        return ServiceAreaValidator.IsWithinPindiIslamabad(lat, lng);
    }
}

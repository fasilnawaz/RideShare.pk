using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Dispatch;
using RideSharing.Application.DTOs.Geo;
using RideSharing.Domain.Enums;

namespace RideSharing.Application.Interfaces;

public interface ILiveDispatchService
{
    Task<ApiResponse<DispatchSessionStatusDto>> StartDispatchAsync(Guid passengerId, LiveDispatchRequest request, CancellationToken ct = default);
    Task<ApiResponse<DispatchSessionStatusDto>> GetSessionStatusAsync(string sessionId, CancellationToken ct = default);
    Task<ApiResponse<object>> AcceptOfferAsync(string sessionId, Guid driverId, CancellationToken ct = default);
    Task<ApiResponse<object>> DeclineOfferAsync(string sessionId, Guid driverId, CancellationToken ct = default);
    Task<ApiResponse<object>> CancelDispatchAsync(string sessionId, Guid passengerId, CancellationToken ct = default);
    Task<ApiResponse<List<NearbyVehicleDto>>> GetNearbyVehiclesAsync(double lat, double lng, double radiusKm = 6.0, CancellationToken ct = default);
    IReadOnlyList<LiveRideOfferDto> GetMatchingSearchingSessions(
        IReadOnlyList<GeoPoint> driverPolyline,
        double? driverLat,
        double? driverLng,
        int availableSeats,
        Gender driverGender,
        double searchRadiusKm = 6.0);
    IReadOnlyList<LiveRideOfferDto> GetAllSearchingSessions(int availableSeats, Gender driverGender);
    Task UpdateDriverGpsAsync(Guid driverId, Guid rideId, double lat, double lng, double? heading, double? speedKmh, CancellationToken ct = default);
    Task<ApiResponse<object>> UpdatePassengerGpsAsync(Guid passengerId, Guid rideId, double lat, double lng, double? accuracy = null, CancellationToken ct = default);
    Task<ApiResponse<object>> StopPassengerLocationShareAsync(Guid passengerId, Guid rideId, CancellationToken ct = default);
}

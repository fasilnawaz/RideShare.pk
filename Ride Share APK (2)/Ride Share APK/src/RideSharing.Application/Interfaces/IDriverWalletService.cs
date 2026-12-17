using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Wallets;

namespace RideSharing.Application.Interfaces;

public interface IDriverWalletService
{
    Task<DriverWalletSummaryDto> GetWalletSummaryAsync(Guid driverId, CancellationToken ct = default);
    Task<List<DriverWalletTransactionDto>> GetTransactionsAsync(Guid driverId, string? type, int page, int pageSize, CancellationToken ct = default);
    Task<RechargeInfoDto> GetRechargeInfoAsync(CancellationToken ct = default);
    Task<ApiResponse<TopUpRequestDto>> CreateTopUpRequestAsync(Guid driverId, CreateTopUpRequestDto dto, CancellationToken ct = default);
    Task<List<TopUpRequestDto>> GetTopUpRequestsAsync(Guid driverId, CancellationToken ct = default);
    Task<(bool CanAccept, string? ErrorCode, string? Message)> CanDriverAcceptRideAsync(Guid driverId, decimal estimatedFare, CancellationToken ct = default);
    Task<(bool Success, decimal CommissionDeducted, string? Message)> DeductCommissionOnRideCompleteAsync(Guid rideId, CancellationToken ct = default);
    Task<PlatformSettingsDto> GetPlatformSettingsAsync(CancellationToken ct = default);
    Task<ApiResponse<PlatformSettingsDto>> UpdatePlatformSettingsAsync(PlatformSettingsDto dto, Guid adminId, CancellationToken ct = default);
    Task<ApiResponse<TopUpRequestDto>> AdminApproveTopUpAsync(Guid requestId, Guid adminId, CancellationToken ct = default);
    Task<ApiResponse<TopUpRequestDto>> AdminRejectTopUpAsync(Guid requestId, Guid adminId, string? reason, CancellationToken ct = default);
    Task<ApiResponse<DriverWalletSummaryDto>> AdminAdjustBalanceAsync(Guid driverId, decimal amount, string reason, Guid adminId, CancellationToken ct = default);
    Task<object> GetAdminTopUpsAsync(string? status, string? search, int page, int pageSize, CancellationToken ct = default);
    Task<object> GetAdminDriversWalletsAsync(string? search, int page, int pageSize, CancellationToken ct = default);
}

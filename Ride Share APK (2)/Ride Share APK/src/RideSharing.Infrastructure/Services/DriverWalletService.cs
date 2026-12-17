using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Wallets;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class DriverWalletService : IDriverWalletService
{
    private readonly RideSharingDbContext _db;
    private readonly IHubContext<RideHub> _hub;

    public DriverWalletService(RideSharingDbContext db, IHubContext<RideHub> hub)
    {
        _db = db;
        _hub = hub;
    }

    private async Task<PlatformSettings> GetSettingsInternalAsync(CancellationToken ct = default)
    {
        var settings = await _db.PlatformSettings.FirstOrDefaultAsync(ct);
        if (settings == null)
        {
            settings = new PlatformSettings
            {
                CommissionPercent = 5.0m,
                LowBalanceThreshold = 200.0m,
                MinTopUpAmount = 200.0m,
                InitialDriverWalletBonusPkr = 200.0m,
                AdminEasyPaisaNumber = "0300-1234567",
                AdminAccountTitle = "RideShare.pk Admin",
                RechargeInstructions = "Send the amount to this number via EasyPaisa, then enter the details below."
            };
            _db.PlatformSettings.Add(settings);
            await _db.SaveChangesAsync(ct);
        }
        return settings;
    }

    public async Task<DriverWallet> GetOrCreateDriverWalletEntityAsync(Guid driverId, CancellationToken ct = default)
    {
        var wallet = await _db.DriverWallets
            .Include(w => w.Transactions)
            .FirstOrDefaultAsync(w => w.DriverId == driverId && !w.IsDeleted, ct);

        if (wallet == null)
        {
            var settings = await GetSettingsInternalAsync(ct);
            wallet = new DriverWallet
            {
                Id = Guid.NewGuid(),
                DriverId = driverId,
                Balance = settings.InitialDriverWalletBonusPkr,
                TotalCommissionPaid = 0m,
                Currency = "PKR",
                IsActive = true,
                CreatedAt = DateTime.UtcNow
            };

            // Seed initial bonus transaction if bonus > 0
            if (settings.InitialDriverWalletBonusPkr > 0)
            {
                wallet.Transactions.Add(new DriverWalletTransaction
                {
                    Id = Guid.NewGuid(),
                    DriverWalletId = wallet.Id,
                    DriverId = driverId,
                    Type = DriverWalletTransactionType.Adjustment,
                    Amount = settings.InitialDriverWalletBonusPkr,
                    BalanceAfter = settings.InitialDriverWalletBonusPkr,
                    Reference = "WELCOME-BONUS",
                    Description = "Welcome bonus credit",
                    CreatedAt = DateTime.UtcNow
                });
            }

            _db.DriverWallets.Add(wallet);
            await _db.SaveChangesAsync(ct);
        }

        return wallet;
    }

    public async Task<DriverWalletSummaryDto> GetWalletSummaryAsync(Guid driverId, CancellationToken ct = default)
    {
        var wallet = await GetOrCreateDriverWalletEntityAsync(driverId, ct);
        var settings = await GetSettingsInternalAsync(ct);

        bool isBlocked = wallet.Balance <= 0;
        bool isLow = wallet.Balance > 0 && wallet.Balance < settings.LowBalanceThreshold;

        string status = isBlocked
            ? "Recharge required"
            : (isLow ? "Low balance" : "Active");

        string statusMessage = isBlocked
            ? "Recharge required — you cannot accept rides"
            : (isLow ? $"Low balance (below PKR {settings.LowBalanceThreshold:0.#}). Please recharge soon." : "Your wallet is in good standing.");

        return new DriverWalletSummaryDto
        {
            Balance = wallet.Balance,
            CommissionPercent = settings.CommissionPercent,
            LowBalance = isLow,
            CanAcceptRides = !isBlocked,
            TotalCommissionPaid = wallet.TotalCommissionPaid,
            Status = status,
            StatusMessage = statusMessage
        };
    }

    public async Task<List<DriverWalletTransactionDto>> GetTransactionsAsync(Guid driverId, string? type, int page, int pageSize, CancellationToken ct = default)
    {
        var wallet = await GetOrCreateDriverWalletEntityAsync(driverId, ct);

        var q = _db.DriverWalletTransactions
            .Where(t => t.DriverId == driverId && !t.IsDeleted);

        if (!string.IsNullOrWhiteSpace(type) && !type.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            if (type.Equals("Commission", StringComparison.OrdinalIgnoreCase) || type.Equals("Deductions", StringComparison.OrdinalIgnoreCase) || type.Equals("Fees", StringComparison.OrdinalIgnoreCase))
            {
                q = q.Where(t => t.Type == DriverWalletTransactionType.Commission);
            }
            else if (type.Equals("TopUp", StringComparison.OrdinalIgnoreCase) || type.Equals("Recharges", StringComparison.OrdinalIgnoreCase))
            {
                q = q.Where(t => t.Type == DriverWalletTransactionType.TopUp);
            }
            else if (type.Equals("Adjustment", StringComparison.OrdinalIgnoreCase))
            {
                q = q.Where(t => t.Type == DriverWalletTransactionType.Adjustment);
            }
        }

        var list = await q.OrderByDescending(t => t.CreatedAt)
            .Skip(Math.Max(0, (page - 1) * pageSize))
            .Take(pageSize)
            .Select(t => new DriverWalletTransactionDto
            {
                Id = t.Id,
                Type = t.Type.ToString(),
                Amount = t.Amount,
                BalanceAfter = t.BalanceAfter,
                RideId = t.RideId,
                Reference = t.Reference,
                Description = t.Description,
                CreatedAt = t.CreatedAt
            })
            .ToListAsync(ct);

        return list;
    }

    public async Task<RechargeInfoDto> GetRechargeInfoAsync(CancellationToken ct = default)
    {
        var settings = await GetSettingsInternalAsync(ct);
        return new RechargeInfoDto
        {
            EasypaisaNumber = settings.AdminEasyPaisaNumber,
            AccountTitle = settings.AdminAccountTitle,
            Instructions = settings.RechargeInstructions,
            MinAmount = settings.MinTopUpAmount,
            CommissionPercent = settings.CommissionPercent,
            LowBalanceThreshold = settings.LowBalanceThreshold
        };
    }

    public async Task<ApiResponse<TopUpRequestDto>> CreateTopUpRequestAsync(Guid driverId, CreateTopUpRequestDto dto, CancellationToken ct = default)
    {
        var settings = await GetSettingsInternalAsync(ct);

        if (dto.Amount < settings.MinTopUpAmount)
        {
            return ApiResponse<TopUpRequestDto>.FailureResponse($"Minimum recharge amount is PKR {settings.MinTopUpAmount:0.#}.");
        }

        if (string.IsNullOrWhiteSpace(dto.TransactionId))
        {
            return ApiResponse<TopUpRequestDto>.FailureResponse("EasyPaisa Transaction ID (TID) is required.");
        }

        var cleanPhone = Regex.Replace(dto.SenderPhone ?? "", @"\D", "");
        if (!string.IsNullOrWhiteSpace(cleanPhone) && cleanPhone.Length == 11 && !cleanPhone.StartsWith("03"))
        {
            return ApiResponse<TopUpRequestDto>.FailureResponse("Please enter a valid Pakistani mobile number starting with 03 (e.g. 03001234567).");
        }

        var tidUpper = dto.TransactionId.Trim().ToUpperInvariant();

        // Check duplicate TID among pending requests
        var exists = await _db.TopUpRequests.AnyAsync(r => r.TransactionId == tidUpper && r.Status == TopUpRequestStatus.Pending && !r.IsDeleted, ct);
        if (exists)
        {
            return ApiResponse<TopUpRequestDto>.FailureResponse("A pending recharge request with this Transaction ID already exists.");
        }

        var driver = await _db.Users.FirstOrDefaultAsync(u => u.Id == driverId, ct);

        var req = new TopUpRequest
        {
            Id = Guid.NewGuid(),
            DriverId = driverId,
            Amount = dto.Amount,
            SenderPhone = dto.SenderPhone?.Trim() ?? string.Empty,
            TransactionId = tidUpper,
            ScreenshotUrl = dto.ScreenshotUrl,
            Status = TopUpRequestStatus.Pending,
            CreatedAt = DateTime.UtcNow
        };

        _db.TopUpRequests.Add(req);
        await _db.SaveChangesAsync(ct);

        var resultDto = new TopUpRequestDto
        {
            Id = req.Id,
            DriverId = req.DriverId,
            DriverName = driver != null ? $"{driver.FirstName} {driver.LastName}".Trim() : "Driver",
            DriverPhone = driver?.PhoneNumber ?? "",
            Amount = req.Amount,
            SenderPhone = req.SenderPhone,
            TransactionId = req.TransactionId,
            ScreenshotUrl = req.ScreenshotUrl,
            Status = req.Status.ToString(),
            CreatedAt = req.CreatedAt
        };

        // Emit SignalR notification to Admin
        var adminPayload = new
        {
            requestId = req.Id,
            driverId = req.DriverId,
            driverName = resultDto.DriverName,
            driverPhone = resultDto.DriverPhone,
            amount = req.Amount,
            transactionId = req.TransactionId,
            createdAt = req.CreatedAt
        };

        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("NewWalletRechargeRequest", adminPayload, ct);
        await _hub.Clients.Group("Role_Admin").SendAsync("TopUpRequested", adminPayload, ct);
        await _hub.Clients.Group("Admins").SendAsync("TopUpRequested", adminPayload, ct);

        return ApiResponse<TopUpRequestDto>.SuccessResponse(resultDto, "Your request was sent to admin. The balance updates after verification.");
    }

    public async Task<List<TopUpRequestDto>> GetTopUpRequestsAsync(Guid driverId, CancellationToken ct = default)
    {
        var driver = await _db.Users.FirstOrDefaultAsync(u => u.Id == driverId, ct);
        var driverName = driver != null ? $"{driver.FirstName} {driver.LastName}".Trim() : "Driver";
        var driverPhone = driver?.PhoneNumber ?? "";

        var list = await _db.TopUpRequests
            .Where(r => r.DriverId == driverId && !r.IsDeleted)
            .OrderByDescending(r => r.CreatedAt)
            .Take(50)
            .Select(r => new TopUpRequestDto
            {
                Id = r.Id,
                DriverId = r.DriverId,
                DriverName = driverName,
                DriverPhone = driverPhone,
                Amount = r.Amount,
                SenderPhone = r.SenderPhone,
                TransactionId = r.TransactionId,
                ScreenshotUrl = r.ScreenshotUrl,
                Status = r.Status.ToString(),
                AdminNote = r.AdminNote,
                CreatedAt = r.CreatedAt,
                ReviewedAt = r.ReviewedAt
            })
            .ToListAsync(ct);

        return list;
    }

    public async Task<(bool CanAccept, string? ErrorCode, string? Message)> CanDriverAcceptRideAsync(Guid driverId, decimal estimatedFare, CancellationToken ct = default)
    {
        var wallet = await GetOrCreateDriverWalletEntityAsync(driverId, ct);
        var settings = await GetSettingsInternalAsync(ct);

        if (wallet.Balance <= 0)
        {
            return (false, "WALLET_INSUFFICIENT", "Wallet balance is exhausted (PKR 0). Please recharge via EasyPaisa to continue taking rides.");
        }

        decimal requiredCommission = Math.Round(estimatedFare * (settings.CommissionPercent / 100m), 2);
        if (requiredCommission < 1m) requiredCommission = 1m;

        if (wallet.Balance < requiredCommission)
        {
            return (false, "WALLET_INSUFFICIENT", $"Wallet balance (PKR {wallet.Balance:0.#}) is insufficient for platform fee (PKR {requiredCommission:0.#}). Please recharge via EasyPaisa to accept this ride.");
        }

        return (true, null, null);
    }

    public async Task<(bool Success, decimal CommissionDeducted, string? Message)> DeductCommissionOnRideCompleteAsync(Guid rideId, CancellationToken ct = default)
    {
        // 1. Idempotency Check: unique transaction per RideId + Commission
        var alreadyDeducted = await _db.DriverWalletTransactions
            .AnyAsync(t => t.RideId == rideId && t.Type == DriverWalletTransactionType.Commission && !t.IsDeleted, ct);

        if (alreadyDeducted)
        {
            return (true, 0m, "Commission already deducted for this ride.");
        }

        var ride = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == rideId && !r.IsDeleted, ct);

        if (ride == null)
        {
            return (false, 0m, "Ride not found.");
        }

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == Domain.Enums.ParticipantRole.Driver && !p.IsDeleted);
        if (driverPart == null)
        {
            return (false, 0m, "No driver participant associated with this ride.");
        }

        var driverId = driverPart.UserId;
        var wallet = await GetOrCreateDriverWalletEntityAsync(driverId, ct);
        var settings = await GetSettingsInternalAsync(ct);

        decimal fare = ride.FareAmount ?? 100m;
        if (fare <= 0) fare = 100m;

        // Round to nearest rupee
        decimal commission = Math.Round(fare * (settings.CommissionPercent / 100m), 0);
        if (commission < 1m) commission = 1m;

        wallet.Balance -= commission;
        wallet.TotalCommissionPaid += commission;
        wallet.UpdatedAt = DateTime.UtcNow;

        string routeDesc = ride.Route != null
            ? $"{ride.Route.SourceAddress} → {ride.Route.DestinationAddress}"
            : "Ride completed";

        var tx = new DriverWalletTransaction
        {
            Id = Guid.NewGuid(),
            DriverWalletId = wallet.Id,
            DriverId = driverId,
            Type = DriverWalletTransactionType.Commission,
            Amount = -commission,
            BalanceAfter = wallet.Balance,
            RideId = rideId,
            Reference = $"RIDE-{rideId.ToString().Substring(0, 8).ToUpper()}",
            Description = $"Platform fee {settings.CommissionPercent:0.#}% · {routeDesc} · −PKR {commission:0.#}",
            CreatedAt = DateTime.UtcNow
        };

        _db.DriverWalletTransactions.Add(tx);
        await _db.SaveChangesAsync(ct);

        // Broadcast real-time SignalR updates
        var walletUpdatePayload = new
        {
            driverId,
            balance = wallet.Balance,
            totalCommissionPaid = wallet.TotalCommissionPaid,
            lowBalance = wallet.Balance > 0 && wallet.Balance < settings.LowBalanceThreshold,
            canAcceptRides = wallet.Balance > 0,
            status = wallet.Balance <= 0 ? "Recharge required" : (wallet.Balance < settings.LowBalanceThreshold ? "Low balance" : "Active"),
            message = $"Deducted PKR {commission:0.#} platform fee for completed ride."
        };

        await _hub.Clients.Group(RideHub.DriverUserGroup(driverId)).SendAsync("DriverWalletUpdated", walletUpdatePayload, ct);
        await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("DriverWalletUpdated", walletUpdatePayload, ct);
        await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("WalletUpdated", walletUpdatePayload, ct);

        return (true, commission, $"Platform fee PKR {commission:0.#} deducted successfully.");
    }

    public async Task<PlatformSettingsDto> GetPlatformSettingsAsync(CancellationToken ct = default)
    {
        var settings = await GetSettingsInternalAsync(ct);
        return new PlatformSettingsDto
        {
            CommissionPercent = settings.CommissionPercent,
            LowBalanceThreshold = settings.LowBalanceThreshold,
            MinTopUpAmount = settings.MinTopUpAmount,
            InitialDriverWalletBonusPkr = settings.InitialDriverWalletBonusPkr,
            AdminEasyPaisaNumber = settings.AdminEasyPaisaNumber,
            AdminAccountTitle = settings.AdminAccountTitle,
            RechargeInstructions = settings.RechargeInstructions
        };
    }

    public async Task<ApiResponse<PlatformSettingsDto>> UpdatePlatformSettingsAsync(PlatformSettingsDto dto, Guid adminId, CancellationToken ct = default)
    {
        var settings = await GetSettingsInternalAsync(ct);
        settings.CommissionPercent = dto.CommissionPercent;
        settings.LowBalanceThreshold = dto.LowBalanceThreshold;
        settings.MinTopUpAmount = dto.MinTopUpAmount;
        settings.InitialDriverWalletBonusPkr = dto.InitialDriverWalletBonusPkr;
        settings.AdminEasyPaisaNumber = dto.AdminEasyPaisaNumber.Trim();
        settings.AdminAccountTitle = dto.AdminAccountTitle.Trim();
        settings.RechargeInstructions = dto.RechargeInstructions.Trim();
        settings.UpdatedByAdminId = adminId;
        settings.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync(ct);
        return ApiResponse<PlatformSettingsDto>.SuccessResponse(dto, "Platform settings updated successfully.");
    }

    public async Task<ApiResponse<TopUpRequestDto>> AdminApproveTopUpAsync(Guid requestId, Guid adminId, CancellationToken ct = default)
    {
        var req = await _db.TopUpRequests.FirstOrDefaultAsync(r => r.Id == requestId && !r.IsDeleted, ct);
        if (req == null)
            return ApiResponse<TopUpRequestDto>.FailureResponse("Recharge request not found.");

        if (req.Status != TopUpRequestStatus.Pending)
            return ApiResponse<TopUpRequestDto>.FailureResponse($"Cannot approve request with status '{req.Status}'.");

        req.Status = TopUpRequestStatus.Approved;
        req.ReviewedAt = DateTime.UtcNow;
        req.ReviewedByAdminId = adminId;
        req.UpdatedAt = DateTime.UtcNow;

        var wallet = await GetOrCreateDriverWalletEntityAsync(req.DriverId, ct);
        wallet.Balance += req.Amount;
        wallet.UpdatedAt = DateTime.UtcNow;

        var tx = new DriverWalletTransaction
        {
            Id = Guid.NewGuid(),
            DriverWalletId = wallet.Id,
            DriverId = req.DriverId,
            Type = DriverWalletTransactionType.TopUp,
            Amount = req.Amount,
            BalanceAfter = wallet.Balance,
            Reference = req.TransactionId,
            Description = $"EasyPaisa top-up approved · TID {req.TransactionId} · +PKR {req.Amount:0.#}",
            CreatedAt = DateTime.UtcNow
        };

        _db.DriverWalletTransactions.Add(tx);
        await _db.SaveChangesAsync(ct);

        var driver = await _db.Users.FirstOrDefaultAsync(u => u.Id == req.DriverId, ct);
        var resultDto = new TopUpRequestDto
        {
            Id = req.Id,
            DriverId = req.DriverId,
            DriverName = driver != null ? $"{driver.FirstName} {driver.LastName}".Trim() : "Driver",
            DriverPhone = driver?.PhoneNumber ?? "",
            Amount = req.Amount,
            SenderPhone = req.SenderPhone,
            TransactionId = req.TransactionId,
            ScreenshotUrl = req.ScreenshotUrl,
            Status = "Approved",
            AdminNote = req.AdminNote,
            CreatedAt = req.CreatedAt,
            ReviewedAt = req.ReviewedAt
        };

        var settings = await GetSettingsInternalAsync(ct);

        // Notify Driver in Real-Time
        var driverNotificationPayload = new
        {
            driverId = req.DriverId,
            balance = wallet.Balance,
            amountAdded = req.Amount,
            lowBalance = wallet.Balance < settings.LowBalanceThreshold,
            canAcceptRides = wallet.Balance > 0,
            status = "Active",
            message = $"Your EasyPaisa recharge of PKR {req.Amount:0.#} has been approved!"
        };

        await _hub.Clients.Group(RideHub.DriverUserGroup(req.DriverId)).SendAsync("DriverWalletUpdated", driverNotificationPayload, ct);
        await _hub.Clients.Group(RideHub.UserGroup(req.DriverId)).SendAsync("DriverWalletUpdated", driverNotificationPayload, ct);
        await _hub.Clients.Group(RideHub.UserGroup(req.DriverId)).SendAsync("WalletUpdated", driverNotificationPayload, ct);
        await _hub.Clients.Group(RideHub.UserGroup(req.DriverId)).SendAsync("TopUpReviewed", resultDto, ct);

        return ApiResponse<TopUpRequestDto>.SuccessResponse(resultDto, $"Approved recharge request of PKR {req.Amount:0.#}.");
    }

    public async Task<ApiResponse<TopUpRequestDto>> AdminRejectTopUpAsync(Guid requestId, Guid adminId, string? reason, CancellationToken ct = default)
    {
        var req = await _db.TopUpRequests.FirstOrDefaultAsync(r => r.Id == requestId && !r.IsDeleted, ct);
        if (req == null)
            return ApiResponse<TopUpRequestDto>.FailureResponse("Recharge request not found.");

        if (req.Status != TopUpRequestStatus.Pending)
            return ApiResponse<TopUpRequestDto>.FailureResponse($"Cannot reject request with status '{req.Status}'.");

        req.Status = TopUpRequestStatus.Rejected;
        req.AdminNote = string.IsNullOrWhiteSpace(reason) ? "Rejected by administrator" : reason.Trim();
        req.ReviewedAt = DateTime.UtcNow;
        req.ReviewedByAdminId = adminId;
        req.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync(ct);

        var driver = await _db.Users.FirstOrDefaultAsync(u => u.Id == req.DriverId, ct);
        var resultDto = new TopUpRequestDto
        {
            Id = req.Id,
            DriverId = req.DriverId,
            DriverName = driver != null ? $"{driver.FirstName} {driver.LastName}".Trim() : "Driver",
            DriverPhone = driver?.PhoneNumber ?? "",
            Amount = req.Amount,
            SenderPhone = req.SenderPhone,
            TransactionId = req.TransactionId,
            ScreenshotUrl = req.ScreenshotUrl,
            Status = "Rejected",
            AdminNote = req.AdminNote,
            CreatedAt = req.CreatedAt,
            ReviewedAt = req.ReviewedAt
        };

        // Notify Driver
        await _hub.Clients.Group(RideHub.DriverUserGroup(req.DriverId)).SendAsync("TopUpReviewed", resultDto, ct);
        await _hub.Clients.Group(RideHub.UserGroup(req.DriverId)).SendAsync("TopUpReviewed", resultDto, ct);

        return ApiResponse<TopUpRequestDto>.SuccessResponse(resultDto, "Recharge request rejected.");
    }

    public async Task<ApiResponse<DriverWalletSummaryDto>> AdminAdjustBalanceAsync(Guid driverId, decimal amount, string reason, Guid adminId, CancellationToken ct = default)
    {
        var wallet = await GetOrCreateDriverWalletEntityAsync(driverId, ct);
        var settings = await GetSettingsInternalAsync(ct);

        wallet.Balance += amount;
        wallet.UpdatedAt = DateTime.UtcNow;

        var tx = new DriverWalletTransaction
        {
            Id = Guid.NewGuid(),
            DriverWalletId = wallet.Id,
            DriverId = driverId,
            Type = DriverWalletTransactionType.Adjustment,
            Amount = amount,
            BalanceAfter = wallet.Balance,
            Reference = $"ADMIN-ADJ",
            Description = $"Manual adjustment by admin: {reason.Trim()}",
            CreatedAt = DateTime.UtcNow
        };

        _db.DriverWalletTransactions.Add(tx);
        await _db.SaveChangesAsync(ct);

        var summary = await GetWalletSummaryAsync(driverId, ct);

        // Notify Driver
        var payload = new
        {
            driverId,
            balance = wallet.Balance,
            amount,
            reason,
            canAcceptRides = wallet.Balance > 0
        };
        await _hub.Clients.Group(RideHub.DriverUserGroup(driverId)).SendAsync("DriverWalletUpdated", payload, ct);
        await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("DriverWalletUpdated", payload, ct);
        await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("WalletUpdated", payload, ct);

        return ApiResponse<DriverWalletSummaryDto>.SuccessResponse(summary, $"Driver wallet adjusted by PKR {amount:+#;-#;0}.");
    }

    public async Task<object> GetAdminTopUpsAsync(string? status, string? search, int page, int pageSize, CancellationToken ct = default)
    {
        var q = _db.TopUpRequests.Where(r => !r.IsDeleted);

        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            if (Enum.TryParse<TopUpRequestStatus>(status, true, out var st))
            {
                q = q.Where(r => r.Status == st);
            }
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLowerInvariant();
            q = q.Where(r => r.TransactionId.ToLower().Contains(s) || r.SenderPhone.Contains(s));
        }

        var total = await q.CountAsync(ct);

        var items = await q.OrderByDescending(r => r.CreatedAt)
            .Skip(Math.Max(0, (page - 1) * pageSize))
            .Take(pageSize)
            .ToListAsync(ct);

        var driverIds = items.Select(i => i.DriverId).Distinct().ToList();
        var drivers = await _db.Users.Where(u => driverIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u, ct);

        var vehicles = (await _db.Vehicles
            .Where(v => driverIds.Contains(v.DriverId) && v.IsActive && !v.IsDeleted)
            .ToListAsync(ct))
            .GroupBy(v => v.DriverId)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(v => v.CreatedAt).First());

        var wallets = (await _db.DriverWallets
            .Where(w => driverIds.Contains(w.DriverId) && !w.IsDeleted)
            .ToListAsync(ct))
            .GroupBy(w => w.DriverId)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(w => w.UpdatedAt ?? w.CreatedAt).First().Balance);

        var result = items.Select(i =>
        {
            drivers.TryGetValue(i.DriverId, out var d);
            vehicles.TryGetValue(i.DriverId, out var v);
            wallets.TryGetValue(i.DriverId, out var bal);

            return new TopUpRequestDto
            {
                Id = i.Id,
                DriverId = i.DriverId,
                DriverName = d != null ? $"{d.FirstName} {d.LastName}".Trim() : "Driver",
                DriverPhone = d?.PhoneNumber ?? "",
                DriverAvatar = d?.ProfileImageUrl,
                DriverVehicle = v != null ? $"{v.Color} {v.Make} {v.Model}" : "Registered Vehicle",
                DriverPlate = v?.RegistrationNumber ?? "REG-000",
                DriverWalletBalance = bal,
                Amount = i.Amount,
                SenderPhone = i.SenderPhone,
                TransactionId = i.TransactionId,
                ScreenshotUrl = i.ScreenshotUrl,
                Status = i.Status.ToString(),
                AdminNote = i.AdminNote,
                CreatedAt = i.CreatedAt,
                ReviewedAt = i.ReviewedAt
            };
        }).ToList();

        return new { total, page, pageSize, data = result };
    }

    public async Task<object> GetAdminDriversWalletsAsync(string? search, int page, int pageSize, CancellationToken ct = default)
    {
        var driverProfilesQuery = _db.DriverProfiles
            .Include(d => d.User)
            .Where(d => !d.IsDeleted);

        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLowerInvariant();
            driverProfilesQuery = driverProfilesQuery.Where(d =>
                (d.User.FirstName + " " + d.User.LastName).ToLower().Contains(s) ||
                (d.User.PhoneNumber != null && d.User.PhoneNumber.Contains(s)));
        }

        var total = await driverProfilesQuery.CountAsync(ct);
        var driverProfiles = await driverProfilesQuery
            .OrderByDescending(d => d.CreatedAt)
            .Skip(Math.Max(0, (page - 1) * pageSize))
            .Take(pageSize)
            .ToListAsync(ct);

        var driverIds = driverProfiles.Select(d => d.UserId).ToList();
        var wallets = (await _db.DriverWallets
            .Where(w => driverIds.Contains(w.DriverId) && !w.IsDeleted)
            .ToListAsync(ct))
            .GroupBy(w => w.DriverId)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(w => w.UpdatedAt ?? w.CreatedAt).First());

        var settings = await GetSettingsInternalAsync(ct);

        var result = driverProfiles.Select(d =>
        {
            wallets.TryGetValue(d.UserId, out var w);
            decimal balance = w?.Balance ?? settings.InitialDriverWalletBonusPkr;
            decimal totalCommission = w?.TotalCommissionPaid ?? 0m;

            return new
            {
                driverId = d.UserId,
                driverName = $"{d.User.FirstName} {d.User.LastName}".Trim(),
                driverPhone = d.User.PhoneNumber ?? "",
                balance,
                totalCommissionPaid = totalCommission,
                averageRating = (double)d.AverageRating,
                totalRidesCompleted = d.TotalRidesCompleted,
                isAvailable = d.IsAvailable,
                canAcceptRides = balance > 0,
                status = balance <= 0 ? "Blocked" : (balance < settings.LowBalanceThreshold ? "Low balance" : "Active")
            };
        }).ToList();

        return new { total, page, pageSize, data = result };
    }
}

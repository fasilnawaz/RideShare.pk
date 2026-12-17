using System;
using System.Collections.Generic;
using RideSharing.Domain.Entities;

namespace RideSharing.Application.DTOs.Wallets;

public class DriverWalletSummaryDto
{
    public decimal Balance { get; set; }
    public decimal CommissionPercent { get; set; } = 5m;
    public bool LowBalance { get; set; }
    public bool CanAcceptRides { get; set; }
    public decimal TotalCommissionPaid { get; set; }
    public string Status { get; set; } = "Active"; // Active | Low balance | Blocked
    public string StatusMessage { get; set; } = string.Empty;
}

public class DriverWalletTransactionDto
{
    public Guid Id { get; set; }
    public string Type { get; set; } = string.Empty;
    public decimal Amount { get; set; }
    public decimal BalanceAfter { get; set; }
    public Guid? RideId { get; set; }
    public string? Reference { get; set; }
    public string? Description { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class RechargeInfoDto
{
    public string EasypaisaNumber { get; set; } = string.Empty;
    public string AccountTitle { get; set; } = string.Empty;
    public string Instructions { get; set; } = string.Empty;
    public decimal MinAmount { get; set; } = 200m;
    public decimal CommissionPercent { get; set; } = 5m;
    public decimal LowBalanceThreshold { get; set; } = 200m;
}

public class CreateTopUpRequestDto
{
    public decimal Amount { get; set; }
    public string SenderPhone { get; set; } = string.Empty;
    public string TransactionId { get; set; } = string.Empty;
    public string? ScreenshotUrl { get; set; }
}

public class TopUpRequestDto
{
    public Guid Id { get; set; }
    public Guid DriverId { get; set; }
    public string DriverName { get; set; } = string.Empty;
    public string DriverPhone { get; set; } = string.Empty;
    public string? DriverAvatar { get; set; }
    public string? DriverVehicle { get; set; }
    public string? DriverPlate { get; set; }
    public decimal DriverWalletBalance { get; set; }
    public decimal Amount { get; set; }
    public string SenderPhone { get; set; } = string.Empty;
    public string TransactionId { get; set; } = string.Empty;
    public string? ScreenshotUrl { get; set; }
    public string Status { get; set; } = "Pending";
    public string? AdminNote { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? ReviewedAt { get; set; }
}

public class PlatformSettingsDto
{
    public decimal CommissionPercent { get; set; } = 5m;
    public decimal LowBalanceThreshold { get; set; } = 200m;
    public decimal MinTopUpAmount { get; set; } = 200m;
    public decimal InitialDriverWalletBonusPkr { get; set; } = 200m;
    public string AdminEasyPaisaNumber { get; set; } = "0300-1234567";
    public string AdminAccountTitle { get; set; } = "RideShare.pk Admin";
    public string RechargeInstructions { get; set; } = "Send the amount to this number via EasyPaisa, then enter the details below.";
}

public class AdminAdjustWalletDto
{
    public decimal Amount { get; set; }
    public string Reason { get; set; } = string.Empty;
}

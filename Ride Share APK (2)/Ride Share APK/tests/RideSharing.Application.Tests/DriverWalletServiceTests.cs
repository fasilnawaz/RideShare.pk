using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.Services;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;
using Xunit;

namespace RideSharing.Application.Tests;

public class TestHubContext : IHubContext<RideHub>
{
    public IHubClients Clients => new TestHubClients();
    public IGroupManager Groups => throw new NotImplementedException();
}

public class TestHubClients : IHubClients
{
    public IClientProxy All => new TestClientProxy();
    public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => new TestClientProxy();
    public IClientProxy Client(string connectionId) => new TestClientProxy();
    public IClientProxy Clients(IReadOnlyList<string> connectionIds) => new TestClientProxy();
    public IClientProxy Group(string groupName) => new TestClientProxy();
    public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => new TestClientProxy();
    public IClientProxy Groups(IReadOnlyList<string> groupNames) => new TestClientProxy();
    public IClientProxy User(string userId) => new TestClientProxy();
    public IClientProxy Users(IReadOnlyList<string> userIds) => new TestClientProxy();
}

public class TestClientProxy : IClientProxy
{
    public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default) => Task.CompletedTask;
}

public class DriverWalletServiceTests
{
    private RideSharingDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<RideSharingDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options;
        var ctx = new RideSharingDbContext(options, null);
        return ctx;
    }

    [Fact]
    public async Task Driver_wallet_initializes_with_starter_bonus()
    {
        using var db = CreateDbContext();
        var sut = new DriverWalletService(db, new TestHubContext());
        var driverId = Guid.NewGuid();

        var summary = await sut.GetWalletSummaryAsync(driverId);

        Assert.Equal(200m, summary.Balance);
        Assert.True(summary.CanAcceptRides);
        Assert.Equal("Active", summary.Status);
    }

    [Fact]
    public async Task DeductCommission_deducts_five_percent_and_is_idempotent()
    {
        using var db = CreateDbContext();
        var sut = new DriverWalletService(db, new TestHubContext());
        var driverId = Guid.NewGuid();
        var passengerId = Guid.NewGuid();
        var rideId = Guid.NewGuid();

        var route = new Domain.Entities.Route
        {
            Id = Guid.NewGuid(),
            SourceAddress = "Faizabad",
            DestinationAddress = "F-10",
            SourceLatitude = 33.66m,
            SourceLongitude = 73.08m,
            DestinationLatitude = 33.70m,
            DestinationLongitude = 73.01m,
            PreferredDepartureTime = TimeOnly.Parse("08:00"),
            IsActive = true
        };
        db.Routes.Add(route);

        var ride = new Ride
        {
            Id = rideId,
            RouteId = route.Id,
            FareAmount = 200m, // 5% = 10 PKR
            Status = RideStatus.InProgress,
            CreatedAt = DateTime.UtcNow
        };
        ride.Participants.Add(new RideParticipant
        {
            Id = Guid.NewGuid(),
            RideId = rideId,
            UserId = driverId,
            Role = ParticipantRole.Driver
        });
        ride.Participants.Add(new RideParticipant
        {
            Id = Guid.NewGuid(),
            RideId = rideId,
            UserId = passengerId,
            Role = ParticipantRole.Passenger
        });
        db.Rides.Add(ride);
        await db.SaveChangesAsync();

        // Initialize wallet (balance = 200)
        await sut.GetWalletSummaryAsync(driverId);

        // 1st Complete: deducts 10 PKR
        var (success1, commission1, msg1) = await sut.DeductCommissionOnRideCompleteAsync(rideId);
        Assert.True(success1, msg1 ?? "failed");
        Assert.Equal(10m, commission1);

        var summaryAfter1 = await sut.GetWalletSummaryAsync(driverId);
        Assert.Equal(190m, summaryAfter1.Balance);

        // 2nd Complete: duplicate call must be idempotent (0 additional deduction)
        var (success2, commission2, msg2) = await sut.DeductCommissionOnRideCompleteAsync(rideId);
        Assert.True(success2);
        Assert.Equal(0m, commission2);

        var summaryAfter2 = await sut.GetWalletSummaryAsync(driverId);
        Assert.Equal(190m, summaryAfter2.Balance);
    }

    [Fact]
    public async Task Depleted_wallet_blocks_ride_acceptance()
    {
        using var db = CreateDbContext();
        var sut = new DriverWalletService(db, new TestHubContext());
        var driverId = Guid.NewGuid();

        // Initialize wallet
        var wallet = await sut.GetOrCreateDriverWalletEntityAsync(driverId);
        wallet.Balance = 0m;
        await db.SaveChangesAsync();

        var (canAccept, errCode, msg) = await sut.CanDriverAcceptRideAsync(driverId, 150m);
        Assert.False(canAccept);
        Assert.Equal("WALLET_INSUFFICIENT", errCode);
    }

    [Fact]
    public async Task Admin_approve_topup_credits_wallet_atomically()
    {
        using var db = CreateDbContext();
        var sut = new DriverWalletService(db, new TestHubContext());
        var driverId = Guid.NewGuid();
        var adminId = Guid.NewGuid();

        var createRes = await sut.CreateTopUpRequestAsync(driverId, new DTOs.Wallets.CreateTopUpRequestDto
        {
            Amount = 500m,
            SenderPhone = "03001234567",
            TransactionId = "EP-998877"
        });

        Assert.True(createRes.Success);
        var requestId = createRes.Data.Id;

        var approveRes = await sut.AdminApproveTopUpAsync(requestId, adminId);
        Assert.True(approveRes.Success);
        Assert.Equal("Approved", approveRes.Data.Status);

        var summary = await sut.GetWalletSummaryAsync(driverId);
        // Initial 200 + 500 = 700
        Assert.Equal(700m, summary.Balance);
    }
}

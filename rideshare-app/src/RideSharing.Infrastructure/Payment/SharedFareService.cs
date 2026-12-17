using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Payment;

public class SharedFareService : ISharedFareService
{
    private readonly RideSharingDbContext _db;
    private readonly IHubContext<RideHub> _hub;

    public SharedFareService(RideSharingDbContext db, IHubContext<RideHub> hub)
    {
        _db = db;
        _hub = hub;
    }

    public async Task<SharedFareRedistributionResult> RecalculateRideAsync(Guid rideId, string reason = "PassengerJoined", CancellationToken ct = default)
    {
        var ride = await _db.Rides
            .Include(r => r.Participants)
            .FirstOrDefaultAsync(r => r.Id == rideId && !r.IsDeleted, ct);
        if (ride == null)
            return new SharedFareRedistributionResult { Success = false };

        var driverPart = ride.Participants.FirstOrDefault(p => p.Role == ParticipantRole.Driver && !p.IsDeleted);
        if (driverPart == null)
            return new SharedFareRedistributionResult { Success = false };

        return await RecalculateForDriverActiveRidesAsync(driverPart.UserId, reason, ct);
    }

    public async Task<SharedFareRedistributionResult> RecalculateForDriverActiveRidesAsync(Guid driverId, string reason = "PassengerJoined", CancellationToken ct = default)
    {
        var activeRides = await _db.Rides
            .Include(r => r.Route)
            .Include(r => r.Participants).ThenInclude(p => p.User)
            .Where(r => !r.IsDeleted &&
                        (r.Status == RideStatus.Matched ||
                         r.Status == RideStatus.Confirmed ||
                         r.Status == RideStatus.DriverArriving ||
                         r.Status == RideStatus.DriverArrived ||
                         r.Status == RideStatus.InProgress))
            .Where(r => r.Participants.Any(p => p.UserId == driverId && p.Role == ParticipantRole.Driver && !p.IsDeleted))
            .OrderBy(r => r.CreatedAt)
            .ToListAsync(ct);

        if (activeRides.Count == 0)
            return new SharedFareRedistributionResult { Success = true, SharedPassengerCount = 0 };

        var sys = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync(ct);
        decimal baseFare = sys?.FixedBaseFarePerPersonPkr >= 80m
            ? sys.FixedBaseFarePerPersonPkr
            : (sys?.BaseFarePkr >= 80m ? sys.BaseFarePkr : 80m);
        decimal perKmRate = sys?.PerKmRatePkr > 0 ? sys.PerKmRatePkr : 22m;

        // Collect active passenger entries across the driver's shared rides
        var entries = new List<(Ride Ride, RideParticipant Passenger, double StartT, double EndT)>();
        double maxDistKm = 0;

        // Reference axis from first ride's route if available
        var refRoute = activeRides.Select(r => r.Route).FirstOrDefault(rt => rt != null);
        double refLat1 = (double)(refRoute?.SourceLatitude ?? 0);
        double refLng1 = (double)(refRoute?.SourceLongitude ?? 0);
        double refLat2 = (double)(refRoute?.DestinationLatitude ?? 0);
        double refLng2 = (double)(refRoute?.DestinationLongitude ?? 0);
        double dx = refLat2 - refLat1;
        double dy = refLng2 - refLng1;
        double norm2 = dx * dx + dy * dy;

        foreach (var r in activeRides)
        {
            if (r.DistanceKm.HasValue && (double)r.DistanceKm.Value > maxDistKm)
                maxDistKm = (double)r.DistanceKm.Value;

            var pList = r.Participants
                .Where(p => !p.IsDeleted && p.Role == ParticipantRole.Passenger)
                .ToList();

            foreach (var p in pList)
            {
                double sT = 0.0, eT = 1.0;
                double pLat = p.PickupLat ?? (double)(r.Route?.SourceLatitude ?? 0);
                double pLng = p.PickupLng ?? (double)(r.Route?.SourceLongitude ?? 0);
                double dLat = p.DropoffLat ?? (double)(r.Route?.DestinationLatitude ?? 0);
                double dLng = p.DropoffLng ?? (double)(r.Route?.DestinationLongitude ?? 0);

                if (norm2 > 1e-8 && pLat != 0 && dLat != 0)
                {
                    sT = Math.Clamp(((pLat - refLat1) * dx + (pLng - refLng1) * dy) / norm2, 0.0, 1.0);
                    eT = Math.Clamp(((dLat - refLat1) * dx + (dLng - refLng1) * dy) / norm2, 0.0, 1.0);
                    if (eT <= sT + 0.02) { sT = 0.0; eT = 1.0; }
                }
                entries.Add((r, p, sT, eT));
            }
        }

        if (entries.Count == 0)
            return new SharedFareRedistributionResult { Success = true, SharedPassengerCount = 0 };

        if (maxDistKm <= 0) maxDistKm = 10.0;
        decimal totalPool = Math.Max(baseFare, Math.Round(baseFare + (decimal)maxDistKm * perKmRate, 0, MidpointRounding.AwayFromZero));

        // Preserve consistent shared fare pool from first ride's established pool if available
        var firstRide = activeRides[0];
        decimal? establishedPool = null;
        if (!string.IsNullOrWhiteSpace(firstRide.FareHistoryJson))
        {
            try
            {
                using var doc = JsonDocument.Parse(firstRide.FareHistoryJson);
                if (doc.RootElement.ValueKind == JsonValueKind.Array && doc.RootElement.GetArrayLength() > 0)
                {
                    var last = doc.RootElement[doc.RootElement.GetArrayLength() - 1];
                    if (last.TryGetProperty("totalPool", out var tp) && tp.TryGetDecimal(out var tpVal) && tpVal >= baseFare)
                        establishedPool = tpVal;
                }
            }
            catch { }
        }
        if (!establishedPool.HasValue && firstRide.FareAmount.HasValue && firstRide.FareAmount.Value >= baseFare)
        {
            establishedPool = Math.Round(firstRide.FareAmount.Value * Math.Max(1, firstRide.SharedPassengerCount), 0, MidpointRounding.AwayFromZero);
        }
        if (establishedPool.HasValue && establishedPool.Value > totalPool)
        {
            totalPool = establishedPool.Value;
        }

        var inputs = entries.Select(e => new SharedSegmentInput
        {
            Id = e.Passenger.Id,
            StartT = e.StartT,
            EndT = e.EndT,
            Seats = Math.Max(1, e.Passenger.SeatCount)
        }).ToList();

        var poolResult = ComputePoolShares(totalPool, inputs);
        var now = DateTime.UtcNow;
        var allocations = new List<PassengerFareAllocationDto>();

        foreach (var (r, p, _, _) in entries)
        {
            decimal oldFare = p.AllocatedFare ?? r.FareAmount ?? totalPool;
            decimal newFare = poolResult.Allocations.TryGetValue(p.Id, out var alloc) ? alloc : Math.Round(totalPool / entries.Count, 0);

            // Check if OnlinePayment already completed
            var completedOnline = await _db.Payments
                .Where(pay => pay.RideId == r.Id && pay.PayerUserId == p.UserId && pay.Status == PaymentStatus.Completed && pay.Method != PaymentMethodType.Cash && !pay.IsDeleted)
                .FirstOrDefaultAsync(ct);

            if (completedOnline != null && newFare < oldFare)
            {
                decimal refundAmount = oldFare - newFare;
                var wallet = await _db.Wallets.FirstOrDefaultAsync(w => w.UserId == p.UserId && !w.IsDeleted, ct);
                if (wallet == null)
                {
                    wallet = new Wallet { Id = Guid.NewGuid(), UserId = p.UserId, Balance = 0m, CreatedAt = now };
                    _db.Wallets.Add(wallet);
                }
                wallet.Balance += refundAmount;
                wallet.UpdatedAt = now;
                _db.WalletTransactions.Add(new WalletTransaction
                {
                    Id = Guid.NewGuid(),
                    WalletId = wallet.Id,
                    Type = WalletTransactionType.Refund,
                    Amount = refundAmount,
                    BalanceAfter = wallet.Balance,
                    Description = $"Shared fare redistribution refund ({entries.Count} passengers)",
                    RelatedRideId = r.Id,
                    CreatedAt = now
                });
            }

            p.AllocatedFare = newFare;
            p.UpdatedAt = now;
            r.FareAmount = newFare;
            r.SharedPassengerCount = entries.Count;
            r.UpdatedAt = now;

            // Append FareHistoryJson audit entry
            var history = ParseFareHistory(r.FareHistoryJson);
            history.Add(new
            {
                at = now,
                reason,
                previousFare = oldFare,
                newFare,
                totalPool,
                sharedPassengerCount = entries.Count
            });
            r.FareHistoryJson = JsonSerializer.Serialize(history);

            allocations.Add(new PassengerFareAllocationDto
            {
                RideId = r.Id,
                PassengerId = p.UserId,
                PreviousFare = oldFare,
                NewFare = newFare,
                SharedPassengerCount = entries.Count
            });
        }

        await _db.SaveChangesAsync(ct);

        // Broadcast real-time SignalR updates to each affected passenger & driver
        foreach (var a in allocations)
        {
            string msg = a.SharedPassengerCount == 1
                ? $"Your estimated fare is PKR {a.NewFare:F0}."
                : $"Your shared ride now has {a.SharedPassengerCount} passengers. Your fare has been updated to PKR {a.NewFare:F0}.";

            var farePayload = new
            {
                rideId = a.RideId.ToString(),
                passengerId = a.PassengerId.ToString(),
                driverId = driverId.ToString(),
                previousFare = a.PreviousFare,
                newFare = a.NewFare,
                sharedPassengerCount = a.SharedPassengerCount,
                totalPool,
                message = msg,
                at = now
            };

            await _hub.Clients.Group(RideHub.UserGroup(a.PassengerId)).SendAsync("FareUpdated", farePayload, ct);

            if (a.PreviousFare != a.NewFare && a.SharedPassengerCount > 1)
            {
                var notif = new AppNotification
                {
                    Id = Guid.NewGuid(),
                    UserId = a.PassengerId,
                    Type = NotificationType.PaymentStatus,
                    Title = "Fare Updated",
                    Body = msg,
                    IsRead = false,
                    RelatedEntityId = a.RideId,
                    LinkUrl = "/app/find-ride",
                    CreatedAt = now
                };
                _db.Notifications.Add(notif);
                await _db.SaveChangesAsync(ct);

                await _hub.Clients.Group(RideHub.UserGroup(a.PassengerId)).SendAsync("ReceiveUserNotification", new
                {
                    id = notif.Id,
                    rideId = a.RideId.ToString(),
                    type = "FareUpdated",
                    title = notif.Title,
                    message = notif.Body,
                    body = notif.Body,
                    at = now
                }, ct);
            }
        }

        await _hub.Clients.Group(RideHub.UserGroup(driverId)).SendAsync("FareUpdated", new
        {
            driverId = driverId.ToString(),
            sharedPassengerCount = entries.Count,
            totalPool,
            allocations,
            at = now
        }, ct);

        return new SharedFareRedistributionResult
        {
            Success = true,
            SharedPassengerCount = entries.Count,
            TotalPool = totalPool,
            Allocations = allocations
        };
    }

    public SharedFarePoolResult ComputePoolShares(decimal totalPool, IReadOnlyList<SharedSegmentInput> passengers)
    {
        var result = new SharedFarePoolResult { TotalPool = totalPool };
        if (passengers == null || passengers.Count == 0) return result;

        if (passengers.Count == 1)
        {
            result.Allocations[passengers[0].Id] = Math.Round(totalPool, 0, MidpointRounding.AwayFromZero);
            return result;
        }

        bool allSameSegment = passengers.All(p =>
            Math.Abs(p.StartT - passengers[0].StartT) < 0.05 &&
            Math.Abs(p.EndT - passengers[0].EndT) < 0.05);

        if (allSameSegment)
        {
            int n = passengers.Count;
            decimal baseShare = Math.Floor(totalPool / n);
            int remainder = (int)(totalPool - baseShare * n);
            for (int i = 0; i < n; i++)
            {
                result.Allocations[passengers[i].Id] = baseShare + (i < remainder ? 1m : 0m);
            }
            return result;
        }

        // Segment-based allocation across ordered breakpoints
        var points = passengers
            .SelectMany(p => new[] { p.StartT, p.EndT })
            .Distinct()
            .OrderBy(t => t)
            .ToList();

        var rawTotals = passengers.ToDictionary(p => p.Id, _ => 0m);
        double totalCoveredLen = 0.0;
        var activeSegs = new List<(double A, double B, List<Guid> PIds)>();

        for (int i = 0; i < points.Count - 1; i++)
        {
            double a = points[i];
            double b = points[i + 1];
            double len = b - a;
            if (len <= 1e-6) continue;
            var covering = passengers.Where(p => p.StartT <= a + 1e-6 && p.EndT >= b - 1e-6).Select(p => p.Id).ToList();
            if (covering.Count > 0)
            {
                totalCoveredLen += len;
                activeSegs.Add((a, b, covering));
            }
        }

        if (totalCoveredLen <= 1e-6)
        {
            int n = passengers.Count;
            decimal baseShare = Math.Floor(totalPool / n);
            int remainder = (int)(totalPool - baseShare * n);
            for (int i = 0; i < n; i++)
                result.Allocations[passengers[i].Id] = baseShare + (i < remainder ? 1m : 0m);
            return result;
        }

        foreach (var (a, b, pIds) in activeSegs)
        {
            decimal segCost = totalPool * (decimal)((b - a) / totalCoveredLen);
            decimal perPerson = segCost / pIds.Count;
            foreach (var pid in pIds)
                rawTotals[pid] += perPerson;
        }

        // Round and distribute any rounding remainder deterministically so sum == totalPool
        decimal sumRounded = 0m;
        foreach (var p in passengers)
        {
            decimal rounded = Math.Floor(rawTotals[p.Id]);
            result.Allocations[p.Id] = rounded;
            sumRounded += rounded;
        }
        int rem = (int)(totalPool - sumRounded);
        for (int i = 0; i < rem && i < passengers.Count; i++)
            result.Allocations[passengers[i].Id] += 1m;
        for (int i = 0; i < -rem && i < passengers.Count; i++)
            if (result.Allocations[passengers[i].Id] > 0) result.Allocations[passengers[i].Id] -= 1m;

        return result;
    }

    private static List<object> ParseFareHistory(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return new List<object>();
        try { return JsonSerializer.Deserialize<List<object>>(json) ?? new List<object>(); }
        catch { return new List<object>(); }
    }
}

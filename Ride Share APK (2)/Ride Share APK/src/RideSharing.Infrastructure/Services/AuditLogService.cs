using System.Text.Json;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class AuditLogService : IAuditLogService
{
    private readonly RideSharingDbContext _db;

    public AuditLogService(RideSharingDbContext db)
    {
        _db = db;
    }

    public async Task LogAsync(
        Guid actorUserId,
        string actorName,
        string actorRole,
        string action,
        string module,
        string targetType,
        string? targetId = null,
        string? targetLabel = null,
        object? before = null,
        object? after = null,
        string? reason = null,
        string? ipAddress = null,
        CancellationToken ct = default)
    {
        var entry = new AuditLog
        {
            ActorUserId = actorUserId,
            ActorName = string.IsNullOrWhiteSpace(actorName) ? "Admin" : actorName,
            ActorRole = string.IsNullOrWhiteSpace(actorRole) ? "Admin" : actorRole,
            Action = action,
            Module = module,
            TargetType = targetType,
            TargetId = targetId,
            TargetLabel = targetLabel,
            BeforeJson = before != null ? JsonSerializer.Serialize(before) : null,
            AfterJson = after != null ? JsonSerializer.Serialize(after) : null,
            Reason = reason,
            IpAddress = ipAddress,
            CreatedAt = DateTime.UtcNow
        };

        _db.AuditLogs.Add(entry);
        await _db.SaveChangesAsync(ct);
    }
}

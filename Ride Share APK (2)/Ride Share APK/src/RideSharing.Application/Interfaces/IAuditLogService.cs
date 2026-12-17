namespace RideSharing.Application.Interfaces;

public interface IAuditLogService
{
    Task LogAsync(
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
        CancellationToken ct = default);
}

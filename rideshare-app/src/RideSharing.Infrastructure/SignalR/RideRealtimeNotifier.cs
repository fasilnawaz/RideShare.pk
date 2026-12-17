using Microsoft.AspNetCore.SignalR;
using RideSharing.Application.DTOs.Chat;
using RideSharing.Application.DTOs.Notifications;
using RideSharing.Application.DTOs.Realtime;
using RideSharing.Application.DTOs.Safety;
using RideSharing.Application.Interfaces;

namespace RideSharing.Infrastructure.SignalR;

public class RideRealtimeNotifier : IRideRealtimeNotifier
{
    private readonly IHubContext<RideHub> _hub;
    public RideRealtimeNotifier(IHubContext<RideHub> hub) => _hub = hub;

    public async Task NotifyRideStatusAsync(Guid rideId, RideStatusChangedEvent evt, CancellationToken ct = default)
    {
        await _hub.Clients.Group(RideHub.GroupName(rideId)).SendAsync("ReceiveRideStatus", evt, ct);
        await _hub.Clients.Group(RideHub.RideGroup(rideId)).SendAsync("ReceiveRideStatus", evt, ct);
        await _hub.Clients.Group(RideHub.GroupName(rideId)).SendAsync("RideStatusChanged", evt, ct);
        await _hub.Clients.Group(RideHub.RideGroup(rideId)).SendAsync("RideStatusChanged", evt, ct);
        await _hub.Clients.Group(RideHub.AdminGroup).SendAsync("RideStatusChanged", evt, ct);
        await _hub.Clients.Group("Admins").SendAsync("RideStatusChanged", evt, ct);
    }

    public async Task NotifyRideStatusToUserAsync(Guid userId, RideStatusChangedEvent evt, CancellationToken ct = default)
    {
        await _hub.Clients.Group(RideHub.UserGroup(userId)).SendAsync("RideStatusChanged", evt, ct);
        await _hub.Clients.Group(RideHub.PassengerUserGroup(userId)).SendAsync("RideStatusChanged", evt, ct);
        await _hub.Clients.Group(RideHub.UserGroup(userId)).SendAsync("ReceiveRideStatus", evt, ct);
        if (evt.Status == "DriverArrived")
            await _hub.Clients.Group(RideHub.UserGroup(userId)).SendAsync("DriverArrived", evt, ct);
        else if (evt.Status == "Completed")
            await _hub.Clients.Group(RideHub.UserGroup(userId)).SendAsync("RideCompleted", evt, ct);
        else if (evt.Status == "Cancelled")
            await _hub.Clients.Group(RideHub.UserGroup(userId)).SendAsync("RideCancelled", evt, ct);
    }

    public Task NotifyNotificationAsync(Guid rideId, RideNotificationEvent evt, CancellationToken ct = default)
        => _hub.Clients.Group(RideHub.GroupName(rideId)).SendAsync("ReceiveNotification", evt, ct);

    public Task NotifyChatMessageAsync(Guid rideId, ChatMessageDto message, CancellationToken ct = default)
        => _hub.Clients.Group(RideHub.GroupName(rideId)).SendAsync("ReceiveChatMessage", message, ct);

    public Task NotifyUserAsync(Guid userId, NotificationDto notification, CancellationToken ct = default)
        => _hub.Clients.Group(RideHub.UserGroup(userId)).SendAsync("ReceiveUserNotification", notification, ct);

    public Task NotifySosAsync(Guid rideId, SosBroadcastEvent evt, CancellationToken ct = default)
        => _hub.Clients.Group(RideHub.GroupName(rideId)).SendAsync("ReceiveSos", evt, ct);
}

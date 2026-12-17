using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Chat;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class ChatService : IChatService
{
    private readonly RideSharingDbContext _db;
    private readonly IRideRealtimeNotifier _realtime;
    private readonly INotificationService _notifications;
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<Guid, HashSet<Guid>> _deletedThreads = new();
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<Guid, DateTime> _cleanupDismissed = new();
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, SemaphoreSlim> _sendLocks = new();

    public ChatService(RideSharingDbContext db, IRideRealtimeNotifier realtime, INotificationService notifications)
    {
        _db = db;
        _realtime = realtime;
        _notifications = notifications;
    }

    public async Task<ApiResponse<List<ChatThreadDto>>> GetMyThreadsAsync(Guid userId)
    {
        var rideIds = await _db.RideParticipants.AsNoTracking()
            .Where(p => p.UserId == userId && !p.IsDeleted)
            .Select(p => p.RideId)
            .Distinct()
            .ToListAsync();

        var rides = await _db.Rides.AsNoTracking()
            .Include(r => r.Route)
            .Include(r => r.Vehicle)
            .Include(r => r.Participants)
                .ThenInclude(p => p.User)
            .Where(r => rideIds.Contains(r.Id) && !r.IsDeleted)
            .OrderByDescending(r => r.UpdatedAt ?? r.CreatedAt)
            .ToListAsync();

        var list = new List<ChatThreadDto>();
        foreach (var r in rides)
        {
            var last = await _db.ChatMessages.AsNoTracking()
                .Where(m => m.RideId == r.Id)
                .OrderByDescending(m => m.SentAt)
                .FirstOrDefaultAsync();

            var unread = await _db.ChatMessages.AsNoTracking()
                .CountAsync(m => m.RideId == r.Id && m.ReceiverId == userId && !m.IsRead);

            var src = r.Route?.SourceAddress?.Split(',')[0].Trim() ?? "Pickup";
            var dst = r.Route?.DestinationAddress?.Split(',')[0].Trim() ?? "Destination";
            var datePart = r.TravelDate != default ? r.TravelDate.ToString("d MMM") : r.CreatedAt.ToString("d MMM");
            var title = $"{src} → {dst} · {datePart}";

            var isReadOnly = r.Status == RideStatus.Completed || r.Status == RideStatus.Cancelled;
            var driverPart = r.Participants.FirstOrDefault(p => !p.IsDeleted && p.Role == ParticipantRole.Driver);
            var driverName = driverPart?.User != null ? $"{driverPart.User.FirstName} {driverPart.User.LastName}".Trim() : "Driver";

            var participants = r.Participants
                .Where(p => !p.IsDeleted)
                .Select(p => new ChatParticipantDto
                {
                    UserId = p.UserId,
                    FullName = p.User != null ? $"{p.User.FirstName} {p.User.LastName}".Trim() : (p.Role == ParticipantRole.Driver ? "Driver" : "Passenger"),
                    Role = p.Role.ToString(),
                    ProfileImageUrl = p.User?.ProfileImageUrl,
                    IsCurrentUser = p.UserId == userId
                }).ToList();

            list.Add(new ChatThreadDto
            {
                RideId = r.Id,
                Title = title,
                Status = r.Status.ToString(),
                IsReadOnly = isReadOnly,
                DriverName = driverName,
                DriverId = driverPart?.UserId,
                VehicleInfo = r.Vehicle != null ? $"{r.Vehicle.Make} ({r.Vehicle.RegistrationNumber})" : "Car",
                VehicleType = r.Vehicle != null && (r.Vehicle.Make.Contains("Bike") || r.Vehicle.Model.Contains("CD 70")) ? "Bike" : "Car",
                LastMessage = last?.Message,
                LastMessageAt = last?.SentAt,
                UnreadCount = unread,
                Participants = participants,
                RideDate = r.TravelDate != default ? r.TravelDate.ToDateTime(TimeOnly.MinValue) : r.CreatedAt
            });
        }
        return ApiResponse<List<ChatThreadDto>>.SuccessResponse(list);
    }

    public async Task<ApiResponse<ConversationListResponseDto>> GetConversationsAsync(Guid userId, string? scope, string? date)
    {
        var allThreadsResult = await GetMyThreadsAsync(userId);
        var allThreads = allThreadsResult.Data ?? new List<ChatThreadDto>();

        // Exclude threads deleted by this user
        if (_deletedThreads.TryGetValue(userId, out var deletedSet))
        {
            allThreads = allThreads.Where(t => !deletedSet.Contains(t.RideId)).ToList();
        }

        // Calculate unreviewed old conversations (>5 days old)
        var fiveDaysAgo = DateTime.UtcNow.AddDays(-5);
        _cleanupDismissed.TryGetValue(userId, out var dismissedAt);

        var oldChatsCount = allThreads.Count(t =>
        {
            var activityDate = t.LastMessageAt ?? t.RideDate;
            return activityDate < fiveDaysAgo && activityDate > dismissedAt;
        });

        // Split into Recent (top 3) and Archived (older)
        var orderedThreads = allThreads
            .OrderByDescending(t => t.Status == "Requested" || t.Status == "Confirmed" || t.Status == "DriverArriving" || t.Status == "InProgress")
            .ThenByDescending(t => t.LastMessageAt ?? t.RideDate)
            .ToList();

        // Mark IsArchived flag
        for (int i = 0; i < orderedThreads.Count; i++)
        {
            orderedThreads[i].IsArchived = i >= 3;
        }

        List<ChatThreadDto> resultList;
        var reqScope = (scope ?? "recent").Trim().ToLowerInvariant();
        if (reqScope == "archived")
        {
            resultList = orderedThreads.Skip(3).ToList();
        }
        else
        {
            resultList = orderedThreads.Take(3).ToList();
        }

        // Date filter if provided (YYYY-MM-DD)
        if (!string.IsNullOrWhiteSpace(date) && DateTime.TryParse(date, out var targetDate))
        {
            var dateOnly = targetDate.Date;
            resultList = resultList.Where(t =>
            {
                var d = (t.LastMessageAt ?? t.RideDate).Date;
                return d == dateOnly;
            }).ToList();
        }

        var response = new ConversationListResponseDto
        {
            Conversations = resultList,
            UnreviewedOldCount = oldChatsCount,
            TotalCount = orderedThreads.Count
        };

        return ApiResponse<ConversationListResponseDto>.SuccessResponse(response);
    }

    public Task<ApiResponse<object>> DeleteOldChatsAsync(Guid userId)
    {
        var fiveDaysAgo = DateTime.UtcNow.AddDays(-5);
        var deletedSet = _deletedThreads.GetOrAdd(userId, _ => new HashSet<Guid>());

        var rideIds = _db.RideParticipants.AsNoTracking()
            .Where(p => p.UserId == userId && !p.IsDeleted)
            .Select(p => p.RideId)
            .Distinct()
            .ToList();

        var oldRides = _db.Rides.AsNoTracking()
            .Where(r => rideIds.Contains(r.Id) && (r.UpdatedAt ?? r.CreatedAt) < fiveDaysAgo)
            .Select(r => r.Id)
            .ToList();

        lock (deletedSet)
        {
            foreach (var rId in oldRides)
            {
                deletedSet.Add(rId);
            }
        }

        return Task.FromResult(ApiResponse<object>.SuccessResponse(new { deletedCount = oldRides.Count }, "Old chats deleted."));
    }

    public Task<ApiResponse<object>> DismissCleanupAsync(Guid userId)
    {
        _cleanupDismissed[userId] = DateTime.UtcNow;
        return Task.FromResult(ApiResponse<object>.SuccessResponse(new { dismissed = true }, "Cleanup prompt dismissed."));
    }

    public Task<ApiResponse<object>> DeleteThreadAsync(Guid rideId, Guid userId)
    {
        var deletedSet = _deletedThreads.GetOrAdd(userId, _ => new HashSet<Guid>());
        lock (deletedSet)
        {
            deletedSet.Add(rideId);
        }
        return Task.FromResult(ApiResponse<object>.SuccessResponse(new { deleted = true }, "Thread deleted."));
    }

    public async Task<ApiResponse<List<ChatMessageDto>>> GetMessagesAsync(Guid rideId, Guid userId)
    {
        if (!await IsParticipant(rideId, userId))
            return ApiResponse<List<ChatMessageDto>>.FailureResponse("Not allowed.");

        var messages = await _db.ChatMessages.AsNoTracking()
            .Include(m => m.Sender)
            .Where(m => m.RideId == rideId)
            .OrderBy(m => m.SentAt)
            .Take(200)
            .ToListAsync();

        var dtos = messages.Select(m => Map(m, userId)).ToList();
        return ApiResponse<List<ChatMessageDto>>.SuccessResponse(dtos);
    }

    public async Task<ApiResponse<ChatMessageDto>> SendAsync(Guid rideId, Guid senderId, SendChatMessageRequest request)
    {
        var text = (request.Message ?? "").Trim();
        if (string.IsNullOrWhiteSpace(text))
            return ApiResponse<ChatMessageDto>.FailureResponse("Message is required.");
        if (text.Length > 2000)
            return ApiResponse<ChatMessageDto>.FailureResponse("Message too long.");

        var clientMsgId = string.IsNullOrWhiteSpace(request.ClientMessageId) ? null : request.ClientMessageId.Trim();
        SemaphoreSlim? sendLock = null;
        if (clientMsgId != null)
        {
            sendLock = _sendLocks.GetOrAdd($"{rideId}:{senderId}:{clientMsgId}", _ => new SemaphoreSlim(1, 1));
            await sendLock.WaitAsync();
        }

        try
        {
            if (clientMsgId != null)
            {
                var existing = await _db.ChatMessages
                    .Include(m => m.Sender)
                    .AsNoTracking()
                    .FirstOrDefaultAsync(m => m.RideId == rideId && m.SenderId == senderId && m.ClientMessageId == clientMsgId && !m.IsDeleted);
                if (existing != null)
                {
                    return ApiResponse<ChatMessageDto>.SuccessResponse(Map(existing, senderId), "Sent.");
                }
            }

            var ride = await _db.Rides.Include(r => r.Participants)
                .FirstOrDefaultAsync(r => r.Id == rideId && !r.IsDeleted);
            if (ride == null) return ApiResponse<ChatMessageDto>.FailureResponse("Ride not found.");

            // Read-only when ride completed or cancelled
            if (ride.Status == RideStatus.Completed || ride.Status == RideStatus.Cancelled)
                return ApiResponse<ChatMessageDto>.FailureResponse("Ride has ended. Chat is now read-only.");

            var parts = ride.Participants.Where(p => !p.IsDeleted).ToList();
            if (!parts.Any(p => p.UserId == senderId))
                return ApiResponse<ChatMessageDto>.FailureResponse("Only ride participants can chat.");

            Guid receiverId;
            if (request.ReceiverId.HasValue && parts.Any(p => p.UserId == request.ReceiverId.Value))
                receiverId = request.ReceiverId.Value;
            else
            {
                var other = parts.FirstOrDefault(p => p.UserId != senderId);
                if (other == null)
                    return ApiResponse<ChatMessageDto>.FailureResponse("No receiver on this ride.");
                receiverId = other.UserId;
            }

            if (receiverId == senderId)
                return ApiResponse<ChatMessageDto>.FailureResponse("Cannot message yourself.");

            // Check passenger-to-passenger chat permission & 3-message rule
            var perm = await CheckChatPermissionAsync(rideId, senderId, receiverId);
            if (!perm.Data!.CanChat)
            {
                return ApiResponse<ChatMessageDto>.FailureResponse(
                    perm.Data.NoticeMessage ?? "Waiting for recipient to accept your chat request.");
            }

            var entity = new ChatMessage
            {
                Id = Guid.NewGuid(),
                RideId = rideId,
                SenderId = senderId,
                ReceiverId = receiverId,
                Message = text,
                ClientMessageId = clientMsgId,
                SentAt = DateTime.UtcNow,
                IsRead = false,
                CreatedAt = DateTime.UtcNow
            };
            _db.ChatMessages.Add(entity);
            await _db.SaveChangesAsync();

            var sender = await _db.Users.AsNoTracking().FirstAsync(u => u.Id == senderId);
            entity.Sender = sender;
            var dto = Map(entity, senderId);

            await _realtime.NotifyChatMessageAsync(rideId, dto);
            await _notifications.CreateForUserAsync(
                receiverId,
                NotificationType.ChatMessage,
                "New message",
                text.Length > 80 ? text[..80] + "…" : text,
                rideId,
                $"/app/chat/{rideId}");

            // If this was 3rd passenger-to-passenger message, automatically initiate pending request
            var senderPart = parts.FirstOrDefault(p => p.UserId == senderId);
            var receiverPart = parts.FirstOrDefault(p => p.UserId == receiverId);
            if (senderPart?.Role == ParticipantRole.Passenger && receiverPart?.Role == ParticipantRole.Passenger)
            {
                var msgCount = await _db.ChatMessages.CountAsync(m => m.RideId == rideId && m.SenderId == senderId && m.ReceiverId == receiverId);
                if (msgCount >= 3)
                {
                    await CreateOrGetRequestAsync(rideId, senderId, receiverId);
                }
            }

            return ApiResponse<ChatMessageDto>.SuccessResponse(dto, "Sent.");
        }
        finally
        {
            sendLock?.Release();
        }
    }

    public async Task<ApiResponse<ChatPermissionDto>> CheckChatPermissionAsync(Guid rideId, Guid senderId, Guid receiverId)
    {
        var ride = await _db.Rides.AsNoTracking().FirstOrDefaultAsync(r => r.Id == rideId && !r.IsDeleted);
        if (ride != null && (ride.Status == RideStatus.Completed || ride.Status == RideStatus.Cancelled))
        {
            return ApiResponse<ChatPermissionDto>.SuccessResponse(new ChatPermissionDto
            {
                CanChat = false,
                NoticeMessage = "This ride has ended. Chat is now read-only."
            });
        }

        var participants = await _db.RideParticipants.AsNoTracking()
            .Where(p => p.RideId == rideId && !p.IsDeleted)
            .ToListAsync();

        var senderPart = participants.FirstOrDefault(p => p.UserId == senderId);
        var receiverPart = participants.FirstOrDefault(p => p.UserId == receiverId);

        // Driver ↔ Passenger: direct messaging allowed freely
        if (senderPart?.Role == ParticipantRole.Driver || receiverPart?.Role == ParticipantRole.Driver)
        {
            return ApiResponse<ChatPermissionDto>.SuccessResponse(new ChatPermissionDto
            {
                CanChat = true,
                MessagesRemaining = 999
            });
        }

        // Passenger ↔ Passenger: check if request already accepted
        var req = await _db.MessageRequests.AsNoTracking()
            .FirstOrDefaultAsync(r => r.RideId == rideId &&
                ((r.SenderId == senderId && r.ReceiverId == receiverId) || (r.SenderId == receiverId && r.ReceiverId == senderId)));

        if (req != null && req.Status == MessageRequestStatus.Accepted)
        {
            return ApiResponse<ChatPermissionDto>.SuccessResponse(new ChatPermissionDto
            {
                CanChat = true,
                MessagesRemaining = 999
            });
        }

        if (req != null && req.Status == MessageRequestStatus.Rejected)
        {
            var isSender = req.SenderId == senderId;
            return ApiResponse<ChatPermissionDto>.SuccessResponse(new ChatPermissionDto
            {
                CanChat = false,
                IsRejected = true,
                IsSender = isSender,
                MessagesRemaining = 0,
                NoticeMessage = isSender
                    ? "The passenger did not accept your request."
                    : "You ignored this chat request."
            });
        }

        if (req != null && req.Status == MessageRequestStatus.Pending)
        {
            var isSender = req.SenderId == senderId;
            return ApiResponse<ChatPermissionDto>.SuccessResponse(new ChatPermissionDto
            {
                CanChat = !isSender, // receiver can accept
                RequestPending = true,
                IsSender = isSender,
                RequestId = req.Id,
                MessagesRemaining = 0,
                NoticeMessage = isSender
                    ? "Chat request sent. Waiting for acceptance."
                    : "Wants to chat with you in this ride."
            });
        }

        // Check receiver preference: if RequireChatRequest enabled, require request from message 1
        var receiver = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == receiverId);
        if (receiver != null && receiver.RequireChatRequest)
        {
            return ApiResponse<ChatPermissionDto>.SuccessResponse(new ChatPermissionDto
            {
                CanChat = false,
                RequestPending = false,
                MessagesRemaining = 0,
                NoticeMessage = "Chat request required before messaging."
            });
        }

        // Check count of messages sent from sender to receiver
        var count = await _db.ChatMessages.AsNoTracking()
            .CountAsync(m => m.RideId == rideId && m.SenderId == senderId && m.ReceiverId == receiverId);

        if (count >= 3)
        {
            return ApiResponse<ChatPermissionDto>.SuccessResponse(new ChatPermissionDto
            {
                CanChat = false,
                RequestPending = true,
                IsSender = true,
                MessagesRemaining = 0,
                NoticeMessage = "Your message limit reached. Waiting for recipient to accept your chat request."
            });
        }

        return ApiResponse<ChatPermissionDto>.SuccessResponse(new ChatPermissionDto
        {
            CanChat = true,
            MessagesRemaining = 3 - count
        });
    }

    public async Task<ApiResponse<MessageRequestDto>> CreateOrGetRequestAsync(Guid rideId, Guid senderId, Guid receiverId)
    {
        var existing = await _db.MessageRequests
            .Include(r => r.Sender)
            .Include(r => r.Receiver)
            .FirstOrDefaultAsync(r => r.RideId == rideId && r.SenderId == senderId && r.ReceiverId == receiverId);

        if (existing != null)
        {
            return ApiResponse<MessageRequestDto>.SuccessResponse(MapRequest(existing));
        }

        var req = new MessageRequest
        {
            Id = Guid.NewGuid(),
            RideId = rideId,
            SenderId = senderId,
            ReceiverId = receiverId,
            Status = MessageRequestStatus.Pending,
            CreatedAt = DateTime.UtcNow
        };
        _db.MessageRequests.Add(req);
        await _db.SaveChangesAsync();

        var sender = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == senderId);
        var receiver = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == receiverId);
        req.Sender = sender;
        req.Receiver = receiver;

        await _notifications.CreateForUserAsync(
            receiverId,
            NotificationType.ChatMessage,
            "Chat Request",
            $"{sender?.FirstName ?? "A passenger"} wants to chat with you in your ride. Accept or ignore?",
            rideId,
            $"/app/chat/{rideId}");

        return ApiResponse<MessageRequestDto>.SuccessResponse(MapRequest(req), "Chat request sent.");
    }

    public async Task<ApiResponse<MessageRequestDto>> AcceptRequestAsync(Guid requestId, Guid userId)
    {
        var req = await _db.MessageRequests
            .Include(r => r.Sender)
            .Include(r => r.Receiver)
            .FirstOrDefaultAsync(r => r.Id == requestId && r.ReceiverId == userId);

        if (req == null)
            return ApiResponse<MessageRequestDto>.FailureResponse("Request not found.");

        req.Status = MessageRequestStatus.Accepted;
        req.RespondedAt = DateTime.UtcNow;
        req.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        return ApiResponse<MessageRequestDto>.SuccessResponse(MapRequest(req), "Chat request accepted.");
    }

    public async Task<ApiResponse<MessageRequestDto>> RejectRequestAsync(Guid requestId, Guid userId)
    {
        var req = await _db.MessageRequests
            .Include(r => r.Sender)
            .Include(r => r.Receiver)
            .FirstOrDefaultAsync(r => r.Id == requestId && r.ReceiverId == userId);

        if (req == null)
            return ApiResponse<MessageRequestDto>.FailureResponse("Request not found.");

        req.Status = MessageRequestStatus.Rejected;
        req.RespondedAt = DateTime.UtcNow;
        req.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        return ApiResponse<MessageRequestDto>.SuccessResponse(MapRequest(req), "Chat request rejected.");
    }

    public async Task<ApiResponse<List<MessageRequestDto>>> GetPendingRequestsAsync(Guid userId)
    {
        var list = await _db.MessageRequests.AsNoTracking()
            .Include(r => r.Sender)
            .Include(r => r.Receiver)
            .Where(r => r.ReceiverId == userId && r.Status == MessageRequestStatus.Pending)
            .OrderByDescending(r => r.CreatedAt)
            .ToListAsync();

        return ApiResponse<List<MessageRequestDto>>.SuccessResponse(list.Select(MapRequest).ToList());
    }

    private static MessageRequestDto MapRequest(MessageRequest r) => new()
    {
        Id = r.Id,
        SenderId = r.SenderId,
        SenderName = r.Sender != null ? $"{r.Sender.FirstName} {r.Sender.LastName}".Trim() : "Passenger",
        ReceiverId = r.ReceiverId,
        ReceiverName = r.Receiver != null ? $"{r.Receiver.FirstName} {r.Receiver.LastName}".Trim() : "Passenger",
        RideId = r.RideId,
        Status = r.Status.ToString(),
        CreatedAt = r.CreatedAt,
        RespondedAt = r.RespondedAt
    };

    public async Task<ApiResponse<object>> MarkReadAsync(Guid rideId, Guid userId)
    {
        if (!await IsParticipant(rideId, userId))
            return ApiResponse<object>.FailureResponse("Not allowed.");

        var unread = await _db.ChatMessages
            .Where(m => m.RideId == rideId && m.ReceiverId == userId && !m.IsRead)
            .ToListAsync();
        foreach (var m in unread)
        {
            m.IsRead = true;
            m.ReadAt = DateTime.UtcNow;
            m.UpdatedAt = DateTime.UtcNow;
        }
        if (unread.Count > 0) await _db.SaveChangesAsync();
        return ApiResponse<object>.SuccessResponse(new { marked = unread.Count });
    }

    private async Task<bool> IsParticipant(Guid rideId, Guid userId) =>
        await _db.RideParticipants.AnyAsync(p => p.RideId == rideId && p.UserId == userId && !p.IsDeleted);

    private static ChatMessageDto Map(ChatMessage m, Guid currentUserId) => new()
    {
        Id = m.Id,
        RideId = m.RideId,
        SenderId = m.SenderId,
        SenderName = m.Sender != null ? $"{m.Sender.FirstName} {m.Sender.LastName}".Trim() : "",
        ReceiverId = m.ReceiverId,
        Message = m.Message,
        ClientMessageId = m.ClientMessageId,
        SentAt = m.SentAt,
        IsRead = m.IsRead,
        IsMine = m.SenderId == currentUserId
    };
}

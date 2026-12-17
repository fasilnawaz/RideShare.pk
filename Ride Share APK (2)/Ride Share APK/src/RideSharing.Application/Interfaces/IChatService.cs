using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Chat;

namespace RideSharing.Application.Interfaces;

public interface IChatService
{
    Task<ApiResponse<List<ChatThreadDto>>> GetMyThreadsAsync(Guid userId);
    Task<ApiResponse<ConversationListResponseDto>> GetConversationsAsync(Guid userId, string? scope, string? date);
    Task<ApiResponse<object>> DeleteOldChatsAsync(Guid userId);
    Task<ApiResponse<object>> DismissCleanupAsync(Guid userId);
    Task<ApiResponse<object>> DeleteThreadAsync(Guid rideId, Guid userId);
    Task<ApiResponse<List<ChatMessageDto>>> GetMessagesAsync(Guid rideId, Guid userId);
    Task<ApiResponse<ChatMessageDto>> SendAsync(Guid rideId, Guid senderId, SendChatMessageRequest request);
    Task<ApiResponse<object>> MarkReadAsync(Guid rideId, Guid userId);
    Task<ApiResponse<MessageRequestDto>> CreateOrGetRequestAsync(Guid rideId, Guid senderId, Guid receiverId);
    Task<ApiResponse<MessageRequestDto>> AcceptRequestAsync(Guid requestId, Guid userId);
    Task<ApiResponse<MessageRequestDto>> RejectRequestAsync(Guid requestId, Guid userId);
    Task<ApiResponse<List<MessageRequestDto>>> GetPendingRequestsAsync(Guid userId);
    Task<ApiResponse<ChatPermissionDto>> CheckChatPermissionAsync(Guid rideId, Guid senderId, Guid receiverId);
}

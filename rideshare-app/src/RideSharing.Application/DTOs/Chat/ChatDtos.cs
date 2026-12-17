namespace RideSharing.Application.DTOs.Chat;

public class ChatMessageDto
{
    public Guid Id { get; set; }
    public Guid RideId { get; set; }
    public Guid SenderId { get; set; }
    public string SenderName { get; set; } = "";
    public Guid ReceiverId { get; set; }
    public string Message { get; set; } = "";
    public string? ClientMessageId { get; set; }
    public DateTime SentAt { get; set; }
    public bool IsRead { get; set; }
    public bool IsMine { get; set; }
}

public class SendChatMessageRequest
{
    public string Message { get; set; } = "";
    public Guid? ReceiverId { get; set; }
    public string? ClientMessageId { get; set; }
}

public class ChatParticipantDto
{
    public Guid UserId { get; set; }
    public string FullName { get; set; } = "";
    public string Role { get; set; } = ""; // Driver or Passenger
    public string? ProfileImageUrl { get; set; }
    public bool IsCurrentUser { get; set; }
}

public class ChatThreadDto
{
    public Guid RideId { get; set; }
    public string Title { get; set; } = "";
    public string Status { get; set; } = "";
    public bool IsReadOnly { get; set; }
    public string? DriverName { get; set; }
    public Guid? DriverId { get; set; }
    public string? VehicleInfo { get; set; }
    public string? VehicleType { get; set; }
    public string? LastMessage { get; set; }
    public DateTime? LastMessageAt { get; set; }
    public int UnreadCount { get; set; }
    public List<ChatParticipantDto> Participants { get; set; } = new();
    public bool IsArchived { get; set; }
    public DateTime RideDate { get; set; }
}

public class ConversationListResponseDto
{
    public List<ChatThreadDto> Conversations { get; set; } = new();
    public int UnreviewedOldCount { get; set; }
    public int TotalCount { get; set; }
}

public class MessageRequestDto
{
    public Guid Id { get; set; }
    public Guid SenderId { get; set; }
    public string SenderName { get; set; } = "";
    public Guid ReceiverId { get; set; }
    public string ReceiverName { get; set; } = "";
    public Guid RideId { get; set; }
    public string Status { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime? RespondedAt { get; set; }
}

public class ChatPermissionDto
{
    public bool CanChat { get; set; } = true;
    public bool RequestPending { get; set; }
    public bool IsSender { get; set; }
    public bool IsRejected { get; set; }
    public Guid? RequestId { get; set; }
    public int MessagesRemaining { get; set; } = 3;
    public string? NoticeMessage { get; set; }
}

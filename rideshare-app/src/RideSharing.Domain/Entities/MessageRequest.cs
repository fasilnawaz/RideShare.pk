using RideSharing.Domain.Common;
using RideSharing.Domain.Enums;

namespace RideSharing.Domain.Entities;

public class MessageRequest : BaseEntity
{
    public Guid SenderId { get; set; }
    public User? Sender { get; set; }

    public Guid ReceiverId { get; set; }
    public User? Receiver { get; set; }

    public Guid RideId { get; set; }
    public Ride? Ride { get; set; }

    public MessageRequestStatus Status { get; set; } = MessageRequestStatus.Pending;
    public DateTime? RespondedAt { get; set; }
}

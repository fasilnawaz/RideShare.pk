using System.Security.Claims;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RideSharing.Application.DTOs.Chat;
using RideSharing.Application.Interfaces;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/chats")]
[Route("api/v{version:apiVersion}/chat")]
[Authorize]
public class ChatsController : ControllerBase
{
    private readonly IChatService _chat;
    public ChatsController(IChatService chat) => _chat = chat;
    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet]
    public async Task<IActionResult> MyThreads() => Ok(await _chat.GetMyThreadsAsync(UserId));

    [HttpGet("conversations")]
    public async Task<IActionResult> GetConversations([FromQuery] string? scope = "recent", [FromQuery] string? date = null)
    {
        var r = await _chat.GetConversationsAsync(UserId, scope, date);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("cleanup/delete")]
    public async Task<IActionResult> DeleteOldChats()
    {
        var r = await _chat.DeleteOldChatsAsync(UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("cleanup/dismiss")]
    public async Task<IActionResult> DismissCleanup()
    {
        var r = await _chat.DismissCleanupAsync(UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("threads/{rideId:guid}/delete")]
    [HttpDelete("threads/{rideId:guid}")]
    public async Task<IActionResult> DeleteThread(Guid rideId)
    {
        var r = await _chat.DeleteThreadAsync(rideId, UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpGet("{rideId:guid}")]
    public async Task<IActionResult> GetMessages(Guid rideId)
    {
        var r = await _chat.GetMessagesAsync(rideId, UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("{rideId:guid}/messages")]
    public async Task<IActionResult> Send(Guid rideId, [FromBody] SendChatMessageRequest body)
    {
        var r = await _chat.SendAsync(rideId, UserId, body);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("{rideId:guid}/read")]
    public async Task<IActionResult> MarkRead(Guid rideId)
    {
        var r = await _chat.MarkReadAsync(rideId, UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("request/{targetUserId:guid}/{rideId:guid}")]
    public async Task<IActionResult> CreateRequest(Guid targetUserId, Guid rideId)
    {
        var r = await _chat.CreateOrGetRequestAsync(rideId, UserId, targetUserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("request/{requestId:guid}/accept")]
    public async Task<IActionResult> AcceptRequest(Guid requestId)
    {
        var r = await _chat.AcceptRequestAsync(requestId, UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpPost("request/{requestId:guid}/reject")]
    public async Task<IActionResult> RejectRequest(Guid requestId)
    {
        var r = await _chat.RejectRequestAsync(requestId, UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpGet("request/pending")]
    public async Task<IActionResult> GetPendingRequests()
    {
        var r = await _chat.GetPendingRequestsAsync(UserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpGet("permission/{rideId:guid}/{targetUserId:guid}")]
    public async Task<IActionResult> CheckPermission(Guid rideId, Guid targetUserId)
    {
        var r = await _chat.CheckChatPermissionAsync(rideId, UserId, targetUserId);
        return r.Success ? Ok(r) : BadRequest(r);
    }
}

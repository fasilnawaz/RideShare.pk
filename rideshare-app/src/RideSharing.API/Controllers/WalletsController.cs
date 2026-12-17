using System.Security.Claims;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RideSharing.Application.DTOs.Payments;
using RideSharing.Application.Interfaces;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/wallets")]
[Route("api/v{version:apiVersion}/wallet")]
[Authorize]
public class WalletsController : ControllerBase
{
    private readonly IWalletService _wallets;
    public WalletsController(IWalletService wallets) => _wallets = wallets;
    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet("me")]
    public async Task<IActionResult> Me() => Ok(await _wallets.GetOrCreateAsync(UserId));

    [HttpGet("balance")]
    public async Task<IActionResult> Balance()
    {
        var w = await _wallets.GetOrCreateAsync(UserId);
        return Ok(new { balance = w.Data?.Balance ?? 0m, currency = "PKR" });
    }

    [HttpPost("deposit")]
    public async Task<IActionResult> Deposit([FromBody] DepositRequest body)
    {
        var r = await _wallets.DepositAsync(UserId, body);
        return r.Success ? Ok(r) : BadRequest(r);
    }

    [HttpGet("transactions")]
    [HttpGet("me/transactions")]
    public async Task<IActionResult> Transactions([FromQuery] int take = 50)
        => Ok(await _wallets.GetTransactionsAsync(UserId, take));
}

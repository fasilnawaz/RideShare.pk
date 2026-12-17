using System.Security.Claims;
using System.Text.Json;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Admin;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.API.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/admin/team")]
[Authorize(Roles = "Admin")]
public class AdminTeamController : ControllerBase
{
    private readonly RideSharingDbContext _db;
    private readonly IAuditLogService _audit;
    private readonly ILogger<AdminTeamController> _logger;

    public AdminTeamController(RideSharingDbContext db, IAuditLogService audit, ILogger<AdminTeamController> logger)
    {
        _db = db;
        _audit = audit;
        _logger = logger;
    }

    private Guid GetUserId() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;

    private string GetActorName() =>
        User.FindFirstValue(ClaimTypes.Name) ?? User.FindFirstValue(ClaimTypes.Email) ?? "SuperAdmin";

    private string? GetIp() => HttpContext.Connection.RemoteIpAddress?.ToString();

    private async Task<bool> IsCallerSuperAdminAsync()
    {
        var callerId = GetUserId();
        var caller = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == callerId && !u.IsDeleted);
        if (caller == null) return false;
        // Seed/initial admins or explicitly set SuperAdmin
        return caller.AdminLevel == null || caller.AdminLevel == AdminLevel.SuperAdmin;
    }

    // =============================================================
    // GET /api/v1/admin/team (List sub-admins, cap: 10)
    // =============================================================
    [HttpGet]
    public async Task<IActionResult> GetTeam()
    {
        if (!await IsCallerSuperAdminAsync())
        {
            return StatusCode(403, new { success = false, message = "Only Super Admins can manage admin team and roles." });
        }

        var adminUsers = await _db.Users
            .AsNoTracking()
            .Where(u => u.AdminLevel != null && !u.IsDeleted)
            .OrderBy(u => u.AdminLevel)
            .ThenByDescending(u => u.CreatedAt)
            .ToListAsync();

        var dtoList = adminUsers.Select(u =>
        {
            var modules = new List<string>();
            if (!string.IsNullOrWhiteSpace(u.AllowedModulesJson))
            {
                try
                {
                    modules = JsonSerializer.Deserialize<List<string>>(u.AllowedModulesJson) ?? new();
                }
                catch
                {
                    modules = u.AllowedModulesJson.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();
                }
            }

            return new SubAdminDto
            {
                Id = u.Id,
                FullName = $"{u.FirstName} {u.LastName}".Trim(),
                Email = u.Email,
                PhoneNumber = u.PhoneNumber,
                AdminLevel = u.AdminLevel?.ToString() ?? "SubAdmin",
                AllowedModules = modules,
                IsActive = u.IsActive,
                CreatedAt = u.CreatedAt
            };
        }).ToList();

        var response = new SubAdminListResponse
        {
            TotalCount = dtoList.Count,
            MaxLimit = 10,
            SubAdmins = dtoList
        };

        return Ok(ApiResponse<SubAdminListResponse>.SuccessResponse(response));
    }

    // =============================================================
    // POST /api/v1/admin/team (Create Sub-Admin, hard limit: 10)
    // =============================================================
    [HttpPost]
    public async Task<IActionResult> CreateSubAdmin([FromBody] CreateSubAdminRequest request)
    {
        if (!await IsCallerSuperAdminAsync())
        {
            return StatusCode(403, new { success = false, message = "Only Super Admins can create sub-admin users." });
        }

        if (string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrWhiteSpace(request.Password))
        {
            return BadRequest(ApiResponse<object>.FailureResponse("Email and temporary password are required."));
        }

        if (string.IsNullOrWhiteSpace(request.FullName))
        {
            return BadRequest(ApiResponse<object>.FailureResponse("Full name is required."));
        }

        // Hard Limit: Max 10 Sub-Admins
        var activeSubAdminCount = await _db.Users.CountAsync(u => u.AdminLevel == AdminLevel.SubAdmin && !u.IsDeleted);
        if (activeSubAdminCount >= 10)
        {
            return BadRequest(ApiResponse<object>.FailureResponse("Maximum limit of 10 sub-admin users reached."));
        }

        var normalizedEmail = request.Email.Trim().ToLowerInvariant();
        var emailExists = await _db.Users.AnyAsync(u => u.Email.ToLower() == normalizedEmail && !u.IsDeleted);
        if (emailExists)
        {
            return BadRequest(ApiResponse<object>.FailureResponse("An account with this email address already exists."));
        }

        // Split Full Name into First and Last Name
        var names = request.FullName.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        var firstName = names.Length > 0 ? names[0] : "Admin";
        var lastName = names.Length > 1 ? names[1] : string.Empty;

        var adminRole = await _db.Roles.FirstOrDefaultAsync(r => r.Name.ToLower() == "admin");
        if (adminRole == null)
        {
            adminRole = new Role { Id = Guid.NewGuid(), Name = "Admin", Description = "System Administrator" };
            _db.Roles.Add(adminRole);
            await _db.SaveChangesAsync();
        }

        var parsedLevel = Enum.TryParse<AdminLevel>(request.AdminLevel, true, out var lvl)
            ? lvl
            : AdminLevel.SubAdmin;

        var newSubAdmin = new User
        {
            Id = Guid.NewGuid(),
            FirstName = firstName,
            LastName = lastName,
            Email = normalizedEmail,
            PhoneNumber = request.PhoneNumber?.Trim(),
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            AdminLevel = parsedLevel,
            AllowedModulesJson = JsonSerializer.Serialize(request.AllowedModules ?? new List<string>()),
            IsActive = true,
            IsVerified = true,
            CreatedAt = DateTime.UtcNow
        };

        _db.Users.Add(newSubAdmin);
        _db.UserRoles.Add(new UserRole
        {
            Id = Guid.NewGuid(),
            UserId = newSubAdmin.Id,
            RoleId = adminRole.Id,
            CreatedAt = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        await _audit.LogAsync(
            GetUserId(), GetActorName(), "SuperAdmin",
            "CreateAdmin", "team", "AdminUser", newSubAdmin.Id.ToString(),
            newSubAdmin.Email, null,
            new { newSubAdmin.Email, AdminLevel = parsedLevel.ToString(), request.AllowedModules },
            "Admin account created", GetIp());

        _logger.LogInformation("Super Admin {CallerId} created {AdminLevel} {NewId} ({Email}) with modules: {Modules}",
            GetUserId(), parsedLevel, newSubAdmin.Id, newSubAdmin.Email, newSubAdmin.AllowedModulesJson);

        var dto = new SubAdminDto
        {
            Id = newSubAdmin.Id,
            FullName = $"{newSubAdmin.FirstName} {newSubAdmin.LastName}".Trim(),
            Email = newSubAdmin.Email,
            PhoneNumber = newSubAdmin.PhoneNumber,
            AdminLevel = parsedLevel.ToString(),
            AllowedModules = request.AllowedModules ?? new(),
            IsActive = true,
            CreatedAt = newSubAdmin.CreatedAt
        };

        return Ok(ApiResponse<SubAdminDto>.SuccessResponse(dto, "Sub-admin user created successfully."));
    }

    // =============================================================
    // PUT /api/v1/admin/team/{id}/permissions (Update modules)
    // =============================================================
    [HttpPut("{id:guid}/permissions")]
    public async Task<IActionResult> UpdatePermissions(Guid id, [FromBody] UpdateSubAdminPermissionsRequest request)
    {
        if (!await IsCallerSuperAdminAsync())
        {
            return StatusCode(403, new { success = false, message = "Only Super Admins can update module permissions." });
        }

        var subAdmin = await _db.Users.FirstOrDefaultAsync(u => u.Id == id && u.AdminLevel != null && !u.IsDeleted);
        if (subAdmin == null) return NotFound(ApiResponse<object>.FailureResponse("Admin account not found."));

        var before = new { AdminLevel = subAdmin.AdminLevel?.ToString(), subAdmin.AllowedModulesJson };
        if (!string.IsNullOrWhiteSpace(request.AdminLevel) && Enum.TryParse<AdminLevel>(request.AdminLevel, true, out var newLvl))
        {
            subAdmin.AdminLevel = newLvl;
        }
        subAdmin.AllowedModulesJson = JsonSerializer.Serialize(request.AllowedModules ?? new List<string>());
        subAdmin.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        await _audit.LogAsync(
            GetUserId(), GetActorName(), "SuperAdmin",
            "UpdateAdminPermissions", "team", "AdminUser", id.ToString(),
            subAdmin.Email, before,
            new { AdminLevel = subAdmin.AdminLevel?.ToString(), request.AllowedModules },
            request.Reason, GetIp());

        _logger.LogInformation("Updated permissions for Admin {SubAdminId}: {Modules}", id, subAdmin.AllowedModulesJson);
        return Ok(ApiResponse<object>.SuccessResponse(new { id, adminLevel = subAdmin.AdminLevel?.ToString(), allowedModules = request.AllowedModules }, "Permissions updated successfully."));
    }

    // =============================================================
    // PUT /api/v1/admin/team/{id}/status (Toggle activate / deactivate)
    // =============================================================
    [HttpPut("{id:guid}/status")]
    public async Task<IActionResult> UpdateStatus(Guid id, [FromBody] UpdateSubAdminStatusRequest request)
    {
        if (!await IsCallerSuperAdminAsync())
        {
            return StatusCode(403, new { success = false, message = "Only Super Admins can change admin status." });
        }

        var subAdmin = await _db.Users.FirstOrDefaultAsync(u => u.Id == id && u.AdminLevel != null && !u.IsDeleted);
        if (subAdmin == null) return NotFound(ApiResponse<object>.FailureResponse("Admin account not found."));
        if (subAdmin.Id == GetUserId() && !request.IsActive)
        {
            return BadRequest(ApiResponse<object>.FailureResponse("You cannot disable your own account."));
        }

        var before = new { subAdmin.IsActive };
        subAdmin.IsActive = request.IsActive;
        subAdmin.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        await _audit.LogAsync(
            GetUserId(), GetActorName(), "SuperAdmin",
            request.IsActive ? "EnableAdmin" : "DisableAdmin", "team", "AdminUser", id.ToString(),
            subAdmin.Email, before, new { subAdmin.IsActive },
            request.Reason, GetIp());

        return Ok(ApiResponse<object>.SuccessResponse(new { id, isActive = subAdmin.IsActive }, $"Admin {(subAdmin.IsActive ? "activated" : "deactivated")} successfully."));
    }

    // =============================================================
    // DELETE /api/v1/admin/team/{id} (Soft-delete sub-admin)
    // =============================================================
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> DeleteSubAdmin(Guid id)
    {
        if (!await IsCallerSuperAdminAsync())
        {
            return StatusCode(403, new { success = false, message = "Only Super Admins can remove sub-admin accounts." });
        }

        var subAdmin = await _db.Users.FirstOrDefaultAsync(u => u.Id == id && u.AdminLevel == AdminLevel.SubAdmin && !u.IsDeleted);
        if (subAdmin == null) return NotFound(ApiResponse<object>.FailureResponse("Sub-admin account not found."));

        subAdmin.IsDeleted = true;
        subAdmin.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        _logger.LogInformation("Sub-Admin {SubAdminId} was deleted by Super Admin {CallerId}", id, GetUserId());
        return Ok(ApiResponse<object>.SuccessResponse(null, "Sub-admin removed successfully."));
    }
}

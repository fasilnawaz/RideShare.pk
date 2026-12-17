using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Users;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class UserService : IUserService
{
    private readonly RideSharingDbContext _db;

    public UserService(RideSharingDbContext db) => _db = db;

    public async Task<ApiResponse<UserProfileDto>> GetMyProfileAsync(Guid userId)
    {
        var user = await _db.Users
            .Include(u => u.Institution)
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);

        if (user == null)
            return ApiResponse<UserProfileDto>.FailureResponse("User not found.");

        var totalRides = await _db.Rides
            .CountAsync(r => r.Participants.Any(p => p.UserId == userId && !p.IsDeleted) && r.Status == RideStatus.Completed);

        return ApiResponse<UserProfileDto>.SuccessResponse(Map(user, totalRides));
    }

    public async Task<ApiResponse<UserProfileDto>> UpdateMyProfileAsync(Guid userId, UpdateProfileRequest request)
    {
        var user = await _db.Users
            .Include(u => u.Institution)
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);

        if (user == null)
            return ApiResponse<UserProfileDto>.FailureResponse("User not found.");

        if (!string.IsNullOrWhiteSpace(request.Email) && !string.Equals(user.Email, request.Email.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            var emailExists = await _db.Users.AnyAsync(u => u.Email == request.Email.Trim() && u.Id != userId && !u.IsDeleted);
            if (emailExists)
                return ApiResponse<UserProfileDto>.FailureResponse("Email is already in use.");
            user.Email = request.Email.Trim();
        }

        if (request.InstitutionId.HasValue)
        {
            var exists = await _db.Institutions.AnyAsync(i => i.Id == request.InstitutionId.Value && !i.IsDeleted);
            if (!exists)
                return ApiResponse<UserProfileDto>.FailureResponse("Institution not found.");
            user.InstitutionId = request.InstitutionId;
        }

        user.FirstName = request.FirstName.Trim();
        user.LastName = request.LastName.Trim();
        // Phone number is locked after registration and never modified here

        if (!string.IsNullOrWhiteSpace(request.Gender))
        {
            var g = request.Gender.Trim();
            if (int.TryParse(g, out var gInt) && Enum.IsDefined(typeof(Gender), gInt))
                user.Gender = (Gender)gInt;
            else if (Enum.TryParse<Gender>(g, true, out var gEnum))
                user.Gender = gEnum;
        }

        if (request.DateOfBirth.HasValue)
            user.DateOfBirth = request.DateOfBirth;

        if (request.Bio != null)
            user.Bio = request.Bio.Trim();

        if (request.HomeArea != null)
            user.HomeArea = request.HomeArea.Trim();

        if (request.WorkArea != null)
            user.WorkArea = request.WorkArea.Trim();

        if (request.WhatsAppNumber != null)
            user.WhatsAppNumber = string.IsNullOrWhiteSpace(request.WhatsAppNumber) ? null : request.WhatsAppNumber.Trim();

        if (request.InstitutionName != null)
            user.InstitutionName = request.InstitutionName.Trim();

        if (request.WomenOnlyPreference.HasValue)
            user.WomenOnlyPreference = request.WomenOnlyPreference.Value;

        if (request.RequireChatRequest.HasValue)
            user.RequireChatRequest = request.RequireChatRequest.Value;

        user.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync();

        // reload institution name
        if (user.InstitutionId.HasValue)
            await _db.Entry(user).Reference(u => u.Institution).LoadAsync();

        var totalRides = await _db.Rides
            .CountAsync(r => r.Participants.Any(p => p.UserId == userId && !p.IsDeleted) && r.Status == RideStatus.Completed);

        return ApiResponse<UserProfileDto>.SuccessResponse(Map(user, totalRides), "Profile updated.");
    }

    public async Task<ApiResponse<UserProfileDto>> UpdateProfileImageAsync(Guid userId, string imageUrl)
    {
        var user = await _db.Users
            .Include(u => u.Institution)
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);

        if (user == null)
            return ApiResponse<UserProfileDto>.FailureResponse("User not found.");

        user.ProfileImageUrl = imageUrl;
        user.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        var totalRides = await _db.Rides
            .CountAsync(r => r.Participants.Any(p => p.UserId == userId && !p.IsDeleted) && r.Status == RideStatus.Completed);

        return ApiResponse<UserProfileDto>.SuccessResponse(Map(user, totalRides), "Profile image updated.");
    }

    public async Task<ApiResponse<UserProfileDto>> RemoveAvatarAsync(Guid userId)
    {
        var user = await _db.Users
            .Include(u => u.Institution)
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);

        if (user == null)
            return ApiResponse<UserProfileDto>.FailureResponse("User not found.");

        user.ProfileImageUrl = null;
        user.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        var totalRides = await _db.Rides
            .CountAsync(r => r.Participants.Any(p => p.UserId == userId && !p.IsDeleted) && r.Status == RideStatus.Completed);

        return ApiResponse<UserProfileDto>.SuccessResponse(Map(user, totalRides), "Profile image removed.");
    }

    public async Task<ApiResponse<UserProfileDto>> UpdatePreferencesAsync(Guid userId, bool? womenOnlyPreference, bool? requireChatRequest = null)
    {
        var user = await _db.Users
            .Include(u => u.Institution)
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);

        if (user == null)
            return ApiResponse<UserProfileDto>.FailureResponse("User not found.");

        if (womenOnlyPreference.HasValue)
        {
            if (womenOnlyPreference.Value && user.Gender != Gender.Female)
                return ApiResponse<UserProfileDto>.FailureResponse("Women-only preference is only available for female accounts.");
            user.WomenOnlyPreference = womenOnlyPreference.Value;
        }

        if (requireChatRequest.HasValue)
        {
            user.RequireChatRequest = requireChatRequest.Value;
        }

        user.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        var totalRides = await _db.Rides
            .CountAsync(r => r.Participants.Any(p => p.UserId == userId && !p.IsDeleted) && r.Status == RideStatus.Completed);

        return ApiResponse<UserProfileDto>.SuccessResponse(Map(user, totalRides), "Preference saved");
    }

    private static UserProfileDto Map(Domain.Entities.User user, int totalRides = 0) => new()
    {
        Id = user.Id,
        FirstName = user.FirstName,
        LastName = user.LastName,
        Email = user.Email,
        PhoneNumber = user.PhoneNumber,
        WhatsAppNumber = user.WhatsAppNumber,
        Gender = user.Gender.ToString(),
        DateOfBirth = user.DateOfBirth,
        ProfileImageUrl = user.ProfileImageUrl,
        IsVerified = user.IsVerified,
        IsActive = user.IsActive,
        InstitutionId = user.InstitutionId,
        InstitutionName = !string.IsNullOrWhiteSpace(user.InstitutionName) ? user.InstitutionName : user.Institution?.Name,
        Bio = user.Bio,
        HomeArea = user.HomeArea,
        WorkArea = user.WorkArea,
        WomenOnlyPreference = user.WomenOnlyPreference,
        RequireChatRequest = user.RequireChatRequest,
        TotalRides = totalRides,
        CreatedAt = user.CreatedAt,
        Roles = user.UserRoles?.Select(ur => ur.Role.Name).ToList() ?? new()
    };
}

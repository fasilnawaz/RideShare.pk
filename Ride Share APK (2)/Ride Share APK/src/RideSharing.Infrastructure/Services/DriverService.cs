using Microsoft.EntityFrameworkCore;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Drivers;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class DriverService : IDriverService
{
    private readonly RideSharingDbContext _db;

    public DriverService(RideSharingDbContext db) => _db = db;

    public async Task<ApiResponse<DriverProfileDto>> GetMyDriverProfileAsync(Guid userId)
    {
        var user = await _db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);

        if (user == null)
            return ApiResponse<DriverProfileDto>.FailureResponse("User not found.");

        var isDriver = user.UserRoles.Any(ur => ur.Role.Name == "Driver" || ur.Role.Name == "Admin");
        if (!isDriver)
            return ApiResponse<DriverProfileDto>.FailureResponse("Only drivers can access driver profile.");

        var profile = await _db.DriverProfiles.FirstOrDefaultAsync(d => d.UserId == userId && !d.IsDeleted);
        var vehicle = await _db.Vehicles.Include(v => v.VehicleType).FirstOrDefaultAsync(v => v.DriverId == userId && !v.IsDeleted);
        var completedRides = await _db.Rides.CountAsync(r => r.Participants.Any(p => p.UserId == userId && p.Role == ParticipantRole.Driver && !p.IsDeleted) && r.Status == RideStatus.Completed);

        if (profile == null)
        {
            // return empty shell
            return ApiResponse<DriverProfileDto>.SuccessResponse(new DriverProfileDto
            {
                UserId = userId,
                FullName = $"{user.FirstName} {user.LastName}",
                FirstName = user.FirstName,
                LastName = user.LastName,
                Email = user.Email,
                PhoneNumber = user.PhoneNumber,
                ProfileImageUrl = user.ProfileImageUrl,
                Gender = user.Gender.ToString(),
                VerificationStatus = user.IsVerified ? "Verified" : VerificationStatus.Pending.ToString(),
                IsVerified = user.IsVerified,
                WomenOnlyPreference = user.WomenOnlyPreference,
                IsAvailable = true,
                VehicleType = vehicle?.VehicleType?.Name ?? vehicle?.Make,
                VehicleRegistrationNumber = vehicle?.RegistrationNumber,
                TotalRidesCompleted = completedRides,
                AverageRating = user.AverageRating ?? 5.0m,
                CreatedAt = user.CreatedAt
            });
        }

        return ApiResponse<DriverProfileDto>.SuccessResponse(Map(profile, user, vehicle, completedRides));
    }

    public async Task<ApiResponse<DriverProfileDto>> UpsertMyDriverProfileAsync(Guid userId, UpdateDriverProfileRequest request)
    {
        var user = await _db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);

        if (user == null)
            return ApiResponse<DriverProfileDto>.FailureResponse("User not found.");

        var isDriver = user.UserRoles.Any(ur => ur.Role.Name == "Driver" || ur.Role.Name == "Admin");
        if (!isDriver)
            return ApiResponse<DriverProfileDto>.FailureResponse("Only drivers can update driver profile.");

        if (!string.IsNullOrWhiteSpace(request.FirstName)) user.FirstName = request.FirstName.Trim();
        if (!string.IsNullOrWhiteSpace(request.LastName)) user.LastName = request.LastName.Trim();
        if (!string.IsNullOrWhiteSpace(request.Email) && !string.Equals(user.Email, request.Email.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            var emailExists = await _db.Users.AnyAsync(u => u.Email == request.Email.Trim() && u.Id != userId && !u.IsDeleted);
            if (emailExists)
                return ApiResponse<DriverProfileDto>.FailureResponse("Email is already in use.");
            user.Email = request.Email.Trim();
        }
        if (request.WomenOnlyPreference.HasValue)
            user.WomenOnlyPreference = request.WomenOnlyPreference.Value;

        var profile = await _db.DriverProfiles.FirstOrDefaultAsync(d => d.UserId == userId && !d.IsDeleted);
        if (profile == null)
        {
            profile = new DriverProfile
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                CreatedAt = DateTime.UtcNow
            };
            _db.DriverProfiles.Add(profile);
        }

        profile.LicenseNumber = request.LicenseNumber;
        profile.LicenseExpiryDate = request.LicenseExpiryDate;
        profile.YearsOfExperience = request.YearsOfExperience;
        profile.IsAvailable = request.IsAvailable;
        profile.Notes = request.Notes;
        if (request.Bio != null) profile.Bio = request.Bio.Trim();
        if (request.PreferredCorridor != null) profile.PreferredCorridor = request.PreferredCorridor.Trim();
        if (!string.IsNullOrWhiteSpace(request.AllowedGender))
        {
            if (Enum.TryParse<RideSharing.Domain.Enums.GenderPreference>(request.AllowedGender, true, out var ag))
            {
                if (user.Gender == RideSharing.Domain.Enums.Gender.Male &&
                    (ag == RideSharing.Domain.Enums.GenderPreference.FemaleOnly || ag == RideSharing.Domain.Enums.GenderPreference.WomenOnly))
                {
                    return ApiResponse<DriverProfileDto>.FailureResponse("Male drivers cannot select women-only preference.");
                }
                profile.AllowedGender = ag;
            }
        }
        profile.UpdatedAt = DateTime.UtcNow;
        user.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync();

        var vehicle = await _db.Vehicles.Include(v => v.VehicleType).FirstOrDefaultAsync(v => v.DriverId == userId && !v.IsDeleted);
        var completedRides = await _db.Rides.CountAsync(r => r.Participants.Any(p => p.UserId == userId && p.Role == ParticipantRole.Driver && !p.IsDeleted) && r.Status == RideStatus.Completed);

        return ApiResponse<DriverProfileDto>.SuccessResponse(Map(profile, user, vehicle, completedRides), "Driver profile saved.");
    }

    public async Task<ApiResponse<DriverProfileDto>> SetAvailabilityAsync(Guid userId, bool isAvailable)
    {
        var user = await _db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted);

        if (user == null)
            return ApiResponse<DriverProfileDto>.FailureResponse("User not found.");

        var isDriver = user.UserRoles.Any(ur => ur.Role.Name == "Driver" || ur.Role.Name == "Admin");
        if (!isDriver)
            return ApiResponse<DriverProfileDto>.FailureResponse("Only drivers can update availability.");

        var profile = await _db.DriverProfiles.FirstOrDefaultAsync(d => d.UserId == userId && !d.IsDeleted);
        if (profile == null)
        {
            profile = new DriverProfile
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                IsAvailable = isAvailable,
                CreatedAt = DateTime.UtcNow
            };
            _db.DriverProfiles.Add(profile);
        }
        else
        {
            profile.IsAvailable = isAvailable;
            profile.UpdatedAt = DateTime.UtcNow;
        }

        await _db.SaveChangesAsync();

        var vehicle = await _db.Vehicles.Include(v => v.VehicleType).FirstOrDefaultAsync(v => v.DriverId == userId && !v.IsDeleted);
        var completedRides = await _db.Rides.CountAsync(r => r.Participants.Any(p => p.UserId == userId && p.Role == ParticipantRole.Driver && !p.IsDeleted) && r.Status == RideStatus.Completed);

        return ApiResponse<DriverProfileDto>.SuccessResponse(
            Map(profile, user, vehicle, completedRides),
            isAvailable ? "You are now online and accepting ride requests." : "You are now offline.");
    }

    private static DriverProfileDto Map(DriverProfile p, User user, Vehicle? vehicle = null, int completedRides = 0) => new()
    {
        Id = p.Id,
        UserId = p.UserId,
        LicenseNumber = p.LicenseNumber,
        LicenseExpiryDate = p.LicenseExpiryDate,
        YearsOfExperience = p.YearsOfExperience,
        VerificationStatus = user.IsVerified ? "Verified" : p.VerificationStatus.ToString(),
        IsAvailable = p.IsAvailable,
        Notes = p.Notes,
        Bio = p.Bio ?? user.Bio,
        PreferredCorridor = p.PreferredCorridor,
        AllowedGender = p.AllowedGender.ToString(),
        AverageRating = user.AverageRating ?? 5.0m,
        TotalRidesCompleted = completedRides,
        FullName = $"{user.FirstName} {user.LastName}",
        FirstName = user.FirstName,
        LastName = user.LastName,
        Email = user.Email,
        PhoneNumber = user.PhoneNumber,
        ProfileImageUrl = user.ProfileImageUrl,
        Gender = user.Gender.ToString(),
        VehicleType = vehicle?.VehicleType?.Name ?? vehicle?.Make,
        VehicleRegistrationNumber = vehicle?.RegistrationNumber,
        IsVerified = user.IsVerified,
        WomenOnlyPreference = user.WomenOnlyPreference,
        CreatedAt = user.CreatedAt
    };
}

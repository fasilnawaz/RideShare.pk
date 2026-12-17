using RideSharing.Domain.Common;
using RideSharing.Domain.Enums;

namespace RideSharing.Domain.Entities;

public class User : BaseEntity
{
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? PhoneNumber { get; set; }
    public string? WhatsAppNumber { get; set; }
    public string? GoogleId { get; set; }
    public bool PhoneVerified { get; set; } = false;
    public string PasswordHash { get; set; } = string.Empty;
    public Gender Gender { get; set; }
    public DateOnly? DateOfBirth { get; set; }
    public string? ProfileImageUrl { get; set; }
    public bool IsVerified { get; set; } = false;
    public bool IsActive { get; set; } = true;

    /// <summary>When true, matching only with women (Female gender).</summary>
    public bool WomenOnlyPreference { get; set; } = false;

    /// <summary>When true, require chat request from passengers before 1st message.</summary>
    public bool RequireChatRequest { get; set; } = false;

    public decimal? AverageRating { get; set; }
    public int RatingCount { get; set; }
    public bool IsFlaggedForReview { get; set; }
    public string? FlagReason { get; set; }
    public DateTime? FlaggedAt { get; set; }

    // Profile additions
    public string? Bio { get; set; }
    public string? HomeArea { get; set; }
    public string? WorkArea { get; set; }
    public string? InstitutionName { get; set; }

    // Notification preferences
    public bool PrefMatchAlerts { get; set; } = true;
    public bool PrefChatMessages { get; set; } = true;
    public bool PrefRideStatusUpdates { get; set; } = true;
    public bool PrefPaymentAlerts { get; set; } = true;
    public bool PrefSosAlerts { get; set; } = true;

    // Institution (optional – for student/employee verification)
    public Guid? InstitutionId { get; set; }
    public Institution? Institution { get; set; }

    /// <summary>Campus/employee id number (not a password).</summary>
    public string? StudentOrEmployeeId { get; set; }

    /// <summary>Last 4 of CNIC for display; full CNIC only on verification requests.</summary>
    public string? CnicLast4 { get; set; }

    // Admin Level & RBAC permissions (Max 10 sub-admins)
    public AdminLevel? AdminLevel { get; set; }
    public string? AllowedModulesJson { get; set; }

    // Moderation & Activity
    public string ModerationStatus { get; set; } = "Active"; // Active, Suspended, Banned
    public string AccountStatus { get; set; } = "Active"; // Active, PendingVerification, Rejected, Suspended, Terminated, Removed
    public string? CnicHash { get; set; }
    public string? CnicDocumentPath { get; set; }
    public string? CnicBackDocumentPath { get; set; }
    public string? RestrictionReason { get; set; }
    public DateTime? RestrictedAt { get; set; }
    public int TokenVersion { get; set; } = 0;
    public DateTime? SuspendedUntil { get; set; }
    public string? City { get; set; }
    public DateTime? LastActiveAt { get; set; }


    // Navigation
    public ICollection<UserRole> UserRoles { get; set; } = new List<UserRole>();
    public ICollection<Vehicle> Vehicles { get; set; } = new List<Vehicle>();
    public ICollection<Route> Routes { get; set; } = new List<Route>();
    public ICollection<RideSchedule> RideSchedules { get; set; } = new List<RideSchedule>();
}

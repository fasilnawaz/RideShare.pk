namespace RideSharing.Application.DTOs.Users;

public class UserProfileDto
{
    public Guid Id { get; set; }
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? PhoneNumber { get; set; }
    public string? WhatsAppNumber { get; set; }
    public string Gender { get; set; } = string.Empty;
    public DateOnly? DateOfBirth { get; set; }
    public string? ProfileImageUrl { get; set; }
    public string? ProfilePictureUrl => ProfileImageUrl;
    public bool IsVerified { get; set; }
    public bool IsActive { get; set; }
    public Guid? InstitutionId { get; set; }
    public string? InstitutionName { get; set; }
    public string? Bio { get; set; }
    public string? HomeArea { get; set; }
    public string? WorkArea { get; set; }
    public bool WomenOnlyPreference { get; set; }
    public bool RequireChatRequest { get; set; }
    public int TotalRides { get; set; }
    public DateTime CreatedAt { get; set; }
    public List<string> Roles { get; set; } = new();
}

public class UpdateProfileRequest
{
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string? Email { get; set; }
    public string? PhoneNumber { get; set; }
    public string? WhatsAppNumber { get; set; }
    public string? Gender { get; set; }
    public DateOnly? DateOfBirth { get; set; }
    public Guid? InstitutionId { get; set; }
    public string? InstitutionName { get; set; }
    public string? Bio { get; set; }
    public string? HomeArea { get; set; }
    public string? WorkArea { get; set; }
    public bool? WomenOnlyPreference { get; set; }
    public bool? RequireChatRequest { get; set; }
}

public class UpdatePreferencesRequest
{
    public bool? WomenOnlyPreference { get; set; }
    public bool? RequireChatRequest { get; set; }
}

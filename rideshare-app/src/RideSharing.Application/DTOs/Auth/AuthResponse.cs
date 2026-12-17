namespace RideSharing.Application.DTOs.Auth;

public class AuthResponse
{
    public string AccessToken { get; set; } = string.Empty;
    public string RefreshToken { get; set; } = string.Empty;
    public DateTime AccessTokenExpiration { get; set; }
    public UserDto User { get; set; } = null!;
}

public class UserDto
{
    public Guid Id { get; set; }
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? PhoneNumber { get; set; }
    public string Gender { get; set; } = string.Empty;
    public bool IsVerified { get; set; }
    public string AccountStatus { get; set; } = "Active";
    public string? RestrictionReason { get; set; }
    public List<string> Roles { get; set; } = new();
    public string? AdminLevel { get; set; }
    public List<string> AllowedModules { get; set; } = new();
}

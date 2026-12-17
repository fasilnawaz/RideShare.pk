using System.Text.Json.Serialization;

namespace RideSharing.Application.DTOs.Admin;

public class SubAdminDto
{
    public Guid Id { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? PhoneNumber { get; set; }
    public string AdminLevel { get; set; } = "SubAdmin";
    public List<string> AllowedModules { get; set; } = new();
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; }
}

public class CreateSubAdminRequest
{
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string? PhoneNumber { get; set; }
    public string AdminLevel { get; set; } = "SubAdmin"; // SuperAdmin, SubAdmin, SupportAgent
    public List<string> AllowedModules { get; set; } = new();
}

public class UpdateSubAdminPermissionsRequest
{
    public string? AdminLevel { get; set; }
    public List<string> AllowedModules { get; set; } = new();
    public string? Reason { get; set; }
}

public class UpdateSubAdminStatusRequest
{
    public bool IsActive { get; set; }
    public string? Reason { get; set; }
}

public class SubAdminListResponse
{
    public int TotalCount { get; set; }
    public int MaxLimit { get; set; } = 10;
    public List<SubAdminDto> SubAdmins { get; set; } = new();
}

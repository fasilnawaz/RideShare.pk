using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace RideSharing.API.Controllers;

[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method, AllowMultiple = true)]
public class RequireAdminModuleAttribute : Attribute, IAsyncActionFilter
{
    private readonly string _module;

    public RequireAdminModuleAttribute(string module)
    {
        _module = module;
    }

    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var user = context.HttpContext.User;
        if (!user.Identity?.IsAuthenticated ?? true)
        {
            context.Result = new UnauthorizedResult();
            return;
        }

        // Must be in Admin role
        if (!user.IsInRole("Admin"))
        {
            context.Result = new ForbidResult();
            return;
        }

        // SuperAdmin has full unrestricted access across all modules
        var adminLevel = user.FindFirst("AdminLevel")?.Value;
        if (string.Equals(adminLevel, "SuperAdmin", StringComparison.OrdinalIgnoreCase))
        {
            await next();
            return;
        }

        // SupportAgent: allowed support_faq (read/write), and read-only on passengers, reviews_reports
        if (string.Equals(adminLevel, "SupportAgent", StringComparison.OrdinalIgnoreCase))
        {
            var isReadMethod = HttpMethods.IsGet(context.HttpContext.Request.Method);
            var supportReadOnlyModules = new[] { "passengers", "reviews_reports", "live_operations" };
            if (string.Equals(_module, "support_faq", StringComparison.OrdinalIgnoreCase) ||
                (isReadMethod && supportReadOnlyModules.Contains(_module, StringComparer.OrdinalIgnoreCase)))
            {
                await next();
                return;
            }
            context.Result = new ObjectResult(new
            {
                success = false,
                code = "FORBIDDEN_SUPPORT_AGENT",
                message = $"Support agents do not have write/access permission for '{_module}'."
            })
            {
                StatusCode = 403
            };
            return;
        }

        // SubAdmin must possess the specific module permission
        var modulesClaim = user.FindFirst("AllowedModules")?.Value;
        var allowed = false;

        if (!string.IsNullOrWhiteSpace(modulesClaim))
        {
            try
            {
                var list = JsonSerializer.Deserialize<List<string>>(modulesClaim);
                if (list != null && list.Contains(_module, StringComparer.OrdinalIgnoreCase))
                {
                    allowed = true;
                }
            }
            catch
            {
                var parts = modulesClaim.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                if (parts.Contains(_module, StringComparer.OrdinalIgnoreCase))
                {
                    allowed = true;
                }
            }
        }

        if (allowed)
        {
            await next();
            return;
        }

        context.Result = new ObjectResult(new
        {
            success = false,
            code = "FORBIDDEN_MODULE",
            message = $"Access denied: You do not have permission for the '{_module}' module."
        })
        {
            StatusCode = 403
        };
    }
}

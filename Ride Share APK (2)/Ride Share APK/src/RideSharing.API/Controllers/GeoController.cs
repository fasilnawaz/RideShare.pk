using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using RideSharing.Application.Interfaces;

namespace RideSharing.API.Controllers;

[ApiController]
[Route("api/v1/geo")]
public class GeoController : ControllerBase
{
    private readonly IGeocodingService _geo;
    private readonly IMemoryCache _cache;
    private readonly IHttpClientFactory _httpClientFactory;

    public GeoController(IGeocodingService geo, IMemoryCache cache, IHttpClientFactory httpClientFactory)
    {
        _geo = geo;
        _cache = cache;
        _httpClientFactory = httpClientFactory;
    }

    [HttpGet("search")]
    [AllowAnonymous]
    public async Task<IActionResult> Search([FromQuery] string q, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(q)) return BadRequest(new { success = false, message = "Query required" });
        return Ok(new { success = true, data = await _geo.SearchAsync(q, ct) });
    }

    [HttpGet("reverse")]
    [AllowAnonymous]
    public async Task<IActionResult> Reverse([FromQuery] double lat, [FromQuery] double lng, CancellationToken ct)
        => Ok(new { success = true, data = await _geo.ReverseGeocodeAsync(lat, lng, ct) });

    [HttpGet("route")]
    [AllowAnonymous]
    public async Task<IActionResult> GetRoute(
        [FromQuery] double fromLat, [FromQuery] double fromLng,
        [FromQuery] double toLat, [FromQuery] double toLng,
        CancellationToken ct)
    {
        // Cache key: round coordinates to 3 decimals
        var key = $"route_{fromLat:F3}_{fromLng:F3}_{toLat:F3}_{toLng:F3}";

        if (_cache.TryGetValue(key, out string? cachedJson) && !string.IsNullOrEmpty(cachedJson))
        {
            var cachedObj = JsonSerializer.Deserialize<JsonElement>(cachedJson);
            return Ok(new { success = true, data = cachedObj, source = "cache" });
        }

        var client = _httpClientFactory.CreateClient();
        client.Timeout = TimeSpan.FromSeconds(10);
        var url = $"https://router.project-osrm.org/route/v1/driving/{fromLng.ToString(System.Globalization.CultureInfo.InvariantCulture)},{fromLat.ToString(System.Globalization.CultureInfo.InvariantCulture)};{toLng.ToString(System.Globalization.CultureInfo.InvariantCulture)},{toLat.ToString(System.Globalization.CultureInfo.InvariantCulture)}?overview=full&geometries=geojson";

        try
        {
            var response = await client.GetStringAsync(url, ct);
            using var doc = JsonDocument.Parse(response);
            if (doc.RootElement.TryGetProperty("routes", out var routes) && routes.GetArrayLength() > 0)
            {
                var routeJson = routes[0].GetRawText();
                // Cache for 24 hours (corridor routes rarely change)
                _cache.Set(key, routeJson, TimeSpan.FromHours(24));
                var routeObj = JsonSerializer.Deserialize<JsonElement>(routeJson);
                return Ok(new { success = true, data = routeObj, source = "osrm" });
            }
        }
        catch
        {
            // OSRM unavailable
        }

        return Ok(new { success = true, data = (object?)null, source = "fallback" });
    }
}

using System.Text.RegularExpressions;

namespace RideSharing.Application.Common;

public static class ServiceAreaValidator
{
    public const double MinLat = 33.4200;
    public const double MaxLat = 33.8500;
    public const double MinLng = 72.7500;
    public const double MaxLng = 73.4000;

    public const string OutOfAreaMessage =
        "Our service is currently available only for Pindi / Islamabad. We are not providing service for other areas yet.";

    public const string SameLocationMessage =
        "Pickup and destination cannot be the same location. Please select two different locations.";

    private static readonly string[] OutOfRegionCities =
    {
        "lahore", "karachi", "peshawar", "multan", "faisalabad",
        "sialkot", "gujranwala", "quetta", "murree", "hyderabad",
        "abbottabad", "bahawalpur", "sargodha", "sukkur", "mardan", "muzaffarabad"
    };

    public static bool IsWithinPindiIslamabad(double? lat, double? lng, string? addressText = null)
    {
        if (!string.IsNullOrWhiteSpace(addressText))
        {
            var lower = addressText.ToLowerInvariant();
            foreach (var city in OutOfRegionCities)
            {
                if (lower.Contains(city))
                    return false;
            }
        }

        if (lat.HasValue && lng.HasValue && (lat.Value != 0 || lng.Value != 0))
        {
            return lat.Value >= MinLat && lat.Value <= MaxLat &&
                   lng.Value >= MinLng && lng.Value <= MaxLng;
        }

        return true;
    }

    public static string NormalizeLocationName(string? name)
    {
        if (string.IsNullOrWhiteSpace(name))
            return string.Empty;

        var s = name.Trim().ToLowerInvariant();

        // Strip common trailing city suffixes when comparing canonical place names
        s = Regex.Replace(s, @",\s*(islamabad|rawalpindi|pakistan|ict|punjab)\b", "");
        s = s.Replace("khanapul", "khanna pul")
             .Replace("khana pul", "khanna pul")
             .Replace("khana", "khanna");
        s = Regex.Replace(s, @"\b(interchange|chowk|stop|station|bus stop|addah)\b", "");
        s = Regex.Replace(s, @"[^a-z0-9\s-]", " ");
        s = Regex.Replace(s, @"\s+", " ").Trim();
        return s;
    }

    public static double HaversineKm(double lat1, double lng1, double lat2, double lng2)
    {
        const double r = 6371.0;
        var dLat = (lat2 - lat1) * Math.PI / 180.0;
        var dLng = (lng2 - lng1) * Math.PI / 180.0;
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(lat1 * Math.PI / 180.0) * Math.Cos(lat2 * Math.PI / 180.0) *
                Math.Sin(dLng / 2) * Math.Sin(dLng / 2);
        return r * 2.0 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1.0 - a));
    }

    /// <summary>
    /// Rejects identical locations by location ID, coordinates (&lt; 150m),
    /// or canonical normalized name when coordinates are absent or within 2.5 km.
    /// Does not falsely merge two genuinely different geographical locations (&gt; 2.5 km apart).
    /// </summary>
    public static bool IsSameLocation(
        double? lat1, double? lng1, string? addr1,
        double? lat2, double? lng2, string? addr2,
        Guid? locId1 = null, Guid? locId2 = null)
    {
        if (locId1.HasValue && locId2.HasValue && locId1.Value != Guid.Empty && locId1.Value == locId2.Value)
            return true;

        var hasCoords1 = lat1.HasValue && lng1.HasValue && lat1.Value != 0 && lng1.Value != 0;
        var hasCoords2 = lat2.HasValue && lng2.HasValue && lat2.Value != 0 && lng2.Value != 0;

        var norm1 = NormalizeLocationName(addr1);
        var norm2 = NormalizeLocationName(addr2);
        var namesEqual = !string.IsNullOrEmpty(norm1) &&
                         !string.IsNullOrEmpty(norm2) &&
                         norm1 != "current location" &&
                         norm1 == norm2;

        if (hasCoords1 && hasCoords2)
        {
            var distKm = HaversineKm(lat1!.Value, lng1!.Value, lat2!.Value, lng2!.Value);
            if (distKm < 0.15)
                return true;
            if (namesEqual && distKm <= 2.5)
                return true;
            return false;
        }

        return namesEqual;
    }
}

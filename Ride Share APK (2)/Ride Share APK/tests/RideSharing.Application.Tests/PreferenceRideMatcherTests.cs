using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Trips;
using RideSharing.Infrastructure.Matching;
using Xunit;

namespace RideSharing.Application.Tests;

public class PreferenceRideMatcherTests
{
    private readonly RouteCorridorMatcher _corridorMatcher = new();
    private readonly PreferenceRideMatcher _sut;

    // Saddar -> Khanna Pul
    private const double SaddarLat = 33.5984, SaddarLng = 73.0487;
    private const double CommercialLat = 33.6406, CommercialLng = 73.0715;
    private const double FaizabadLat = 33.6625, FaizabadLng = 73.0844;
    private const double KhannaLat = 33.6275, KhannaLng = 73.1128;
    private const double F10Lat = 33.6938, F10Lng = 73.0163;
    private const double G11Lat = 33.6685, G11Lng = 73.0012;

    public PreferenceRideMatcherTests()
    {
        _sut = new PreferenceRideMatcher(_corridorMatcher);
    }

    [Fact]
    public void ModeA_Flexible_Matches_Exact_Intermediate_And_ServiceArea_Requests()
    {
        var polyline = _corridorMatcher.ParsePolyline(null, SaddarLat, SaddarLng, KhannaLat, KhannaLng);

        // 1. Saddar -> Khanna Pul
        var exact = _sut.Evaluate("Saddar, Rawalpindi", SaddarLat, SaddarLng, "Khanna Pul", KhannaLat, KhannaLng,
            null, polyline, SaddarLat, SaddarLng, "Saddar", SaddarLat, SaddarLng, "Khanna Pul", KhannaLat, KhannaLng);
        Assert.True(exact.IsEligible);
        Assert.Equal("Flexible", exact.MatchingMode);
        Assert.Equal("Exact Route Match", exact.MatchType);

        // 2. Commercial -> Faizabad (no custom stops configured -> still eligible in Flexible Mode!)
        var commToFaiz = _sut.Evaluate("Saddar, Rawalpindi", SaddarLat, SaddarLng, "Khanna Pul", KhannaLat, KhannaLng,
            null, polyline, SaddarLat, SaddarLng, "Commercial Market", CommercialLat, CommercialLng, "Faizabad", FaizabadLat, FaizabadLng);
        Assert.True(commToFaiz.IsEligible);
        Assert.Equal("Flexible", commToFaiz.MatchingMode);

        // 3. F-10 -> G-11 (off-corridor, inside Pindi-Islamabad -> Flexible Area Match or Near Route)
        var offRoute = _sut.Evaluate("Saddar, Rawalpindi", SaddarLat, SaddarLng, "Khanna Pul", KhannaLat, KhannaLng,
            null, polyline, SaddarLat, SaddarLng, "F-10 Markaz", F10Lat, F10Lng, "G-11 Markaz", G11Lat, G11Lng);
        Assert.True(offRoute.IsEligible);
        Assert.Equal("Flexible", offRoute.MatchingMode);
        Assert.True(offRoute.MatchType is "Near Route / Detour Required" or "Flexible Area Match");
    }

    [Fact]
    public void ModeA_Rejects_Outside_Service_Area()
    {
        var polyline = _corridorMatcher.ParsePolyline(null, SaddarLat, SaddarLng, KhannaLat, KhannaLng);
        var lahore = _sut.Evaluate("Saddar, Rawalpindi", SaddarLat, SaddarLng, "Khanna Pul", KhannaLat, KhannaLng,
            null, polyline, SaddarLat, SaddarLng, "Lahore", 31.5204, 74.3587, "Khanna Pul", KhannaLat, KhannaLng);
        Assert.False(lahore.IsEligible);
        Assert.Equal("Outside Service Area", lahore.MatchType);
    }

    [Fact]
    public void ModeB_StrictCustom_Enforces_Configured_Stops_And_Forward_Order()
    {
        var stops = new List<DriverCustomStopDto>
        {
            new() { Name = "Commercial Market", Address = "Commercial Market, Rawalpindi", Lat = CommercialLat, Lng = CommercialLng, OrderIndex = 0 },
            new() { Name = "Faizabad", Address = "Faizabad Interchange, Islamabad", Lat = FaizabadLat, Lng = FaizabadLng, OrderIndex = 1 }
        };
        var polyline = _corridorMatcher.ParsePolyline(null, SaddarLat, SaddarLng, KhannaLat, KhannaLng);

        // Saddar -> Faizabad (eligible)
        var r1 = _sut.Evaluate("Saddar, Rawalpindi", SaddarLat, SaddarLng, "Khanna Pul", KhannaLat, KhannaLng,
            stops, polyline, SaddarLat, SaddarLng, "Saddar", SaddarLat, SaddarLng, "Faizabad", FaizabadLat, FaizabadLng);
        Assert.True(r1.IsEligible);
        Assert.Equal("StrictCustom", r1.MatchingMode);
        Assert.Equal("Custom Stop Match", r1.MatchType);

        // Commercial -> Khanna Pul (eligible)
        var r2 = _sut.Evaluate("Saddar, Rawalpindi", SaddarLat, SaddarLng, "Khanna Pul", KhannaLat, KhannaLng,
            stops, polyline, SaddarLat, SaddarLng, "Commercial", CommercialLat, CommercialLng, "Khanapul", KhannaLat, KhannaLng);
        Assert.True(r2.IsEligible);
        Assert.Equal("Custom Stop Match", r2.MatchType);

        // Commercial -> Faizabad (eligible)
        var r3 = _sut.Evaluate("Saddar, Rawalpindi", SaddarLat, SaddarLng, "Khanna Pul", KhannaLat, KhannaLng,
            stops, polyline, SaddarLat, SaddarLng, "Commercial Market", CommercialLat, CommercialLng, "Faizabad Interchange", FaizabadLat, FaizabadLng);
        Assert.True(r3.IsEligible);

        // Unconfigured F-10 -> Faizabad (rejected in StrictCustom)
        var unconfigured = _sut.Evaluate("Saddar, Rawalpindi", SaddarLat, SaddarLng, "Khanna Pul", KhannaLat, KhannaLng,
            stops, polyline, SaddarLat, SaddarLng, "F-10 Markaz", F10Lat, F10Lng, "Faizabad", FaizabadLat, FaizabadLng);
        Assert.False(unconfigured.IsEligible);
        Assert.Equal("Outside Custom Stops", unconfigured.MatchType);

        // Reverse order: Faizabad -> Commercial (rejected)
        var reverse = _sut.Evaluate("Saddar, Rawalpindi", SaddarLat, SaddarLng, "Khanna Pul", KhannaLat, KhannaLng,
            stops, polyline, SaddarLat, SaddarLng, "Faizabad", FaizabadLat, FaizabadLng, "Commercial", CommercialLat, CommercialLng);
        Assert.False(reverse.IsEligible);
        Assert.Equal("Invalid Direction", reverse.MatchType);
    }

    [Fact]
    public void SameLocation_Validation_Catches_Aliases_And_Coordinates_But_Not_Different_Places()
    {
        Assert.True(ServiceAreaValidator.IsSameLocation(KhannaLat, KhannaLng, "Khana", KhannaLat, KhannaLng, "Khana"));
        Assert.True(ServiceAreaValidator.IsSameLocation(FaizabadLat, FaizabadLng, "Faizabad", FaizabadLat + 0.0002, FaizabadLng, "Faizabad Interchange"));
        Assert.True(ServiceAreaValidator.IsSameLocation(null, null, "Khana", null, null, "Khanna"));
        Assert.True(ServiceAreaValidator.IsSameLocation(null, null, "Khanapul", null, null, "Khanna Pul"));
        // Different geographical locations > 2.5km apart must NOT be treated as the same location
        Assert.False(ServiceAreaValidator.IsSameLocation(SaddarLat, SaddarLng, "Sector A", F10Lat, F10Lng, "Sector A"));
    }
}

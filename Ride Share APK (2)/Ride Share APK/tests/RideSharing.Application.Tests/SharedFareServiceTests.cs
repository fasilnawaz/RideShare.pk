using Microsoft.Extensions.Options;
using RideSharing.Application.DTOs.Payments;
using RideSharing.Application.Interfaces;
using RideSharing.Infrastructure.Payment;
using Xunit;

namespace RideSharing.Application.Tests;

public class SharedFareServiceTests
{
    [Fact]
    public void FareCalculator_Uses_PKR_80_Base_Fare_And_Divides_Pool()
    {
        var calc = new FareCalculator(Microsoft.Extensions.Options.Options.Create(new FareSettings { BaseFare = 80m, PerKmRate = 22m, Currency = "PKR" }));
        // 10 km * 22 = 220 + 80 = 300 pool
        var one = calc.Calculate(10, 1);
        var two = calc.Calculate(10, 2);
        var three = calc.Calculate(10, 3);

        Assert.Equal(80m, one.BaseFare);
        Assert.Equal(300m, one.TotalFare);
        Assert.Equal(300m, one.SharedFarePerPassenger);
        Assert.Equal(150m, two.SharedFarePerPassenger);
        Assert.Equal(100m, three.SharedFarePerPassenger);
    }

    [Fact]
    public void ComputePoolShares_Distributes_Equally_For_1_2_3_Passengers()
    {
        var svc = new SharedFareService(null!, null!);
        var p1 = Guid.NewGuid();
        var p2 = Guid.NewGuid();
        var p3 = Guid.NewGuid();

        var r1 = svc.ComputePoolShares(300m, new[] { new SharedSegmentInput { Id = p1, StartT = 0, EndT = 1 } });
        Assert.Equal(300m, r1.Allocations[p1]);

        var r2 = svc.ComputePoolShares(300m, new[]
        {
            new SharedSegmentInput { Id = p1, StartT = 0, EndT = 1 },
            new SharedSegmentInput { Id = p2, StartT = 0, EndT = 1 }
        });
        Assert.Equal(150m, r2.Allocations[p1]);
        Assert.Equal(150m, r2.Allocations[p2]);

        var r3 = svc.ComputePoolShares(300m, new[]
        {
            new SharedSegmentInput { Id = p1, StartT = 0, EndT = 1 },
            new SharedSegmentInput { Id = p2, StartT = 0, EndT = 1 },
            new SharedSegmentInput { Id = p3, StartT = 0, EndT = 1 }
        });
        Assert.Equal(100m, r3.Allocations[p1]);
        Assert.Equal(100m, r3.Allocations[p2]);
        Assert.Equal(100m, r3.Allocations[p3]);
    }

    [Fact]
    public void ComputePoolShares_Allocates_Different_Segments_Fairly_And_Sums_Exact()
    {
        var svc = new SharedFareService(null!, null!);
        var p1 = Guid.NewGuid(); // [0, 0.5]
        var p2 = Guid.NewGuid(); // [0.25, 1.0]

        var res = svc.ComputePoolShares(300m, new[]
        {
            new SharedSegmentInput { Id = p1, StartT = 0.0, EndT = 0.5 },
            new SharedSegmentInput { Id = p2, StartT = 0.25, EndT = 1.0 }
        });

        Assert.Equal(300m, res.Allocations.Values.Sum());
        Assert.True(res.Allocations[p2] > res.Allocations[p1]);
    }
}

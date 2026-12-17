using RideSharing.Application.Common;
using RideSharing.Domain.Enums;
using Xunit;

namespace RideSharing.Application.Tests;

public class WomenOnlyPolicyTests
{
    [Fact]
    public void NormalMode_AllowsMaleAndFemaleCombinations()
    {
        var res = WomenOnlyPolicy.Evaluate(
            passengerGender: Gender.Male,
            passengerRequestPref: GenderPreference.Any,
            passengerWomenOnlyFlag: false,
            driverGender: Gender.Female,
            driverTripPref: PassengerGenderPreference.Anyone,
            driverAllowedGender: GenderPreference.Any,
            driverWomenOnlyFlag: false,
            corridorGenderFilter: null);

        Assert.True(res.IsEligible);
        Assert.False(res.WomenOnlyActive);
    }

    [Fact]
    public void PassengerWomenOnly_AllowsFemaleDriver_ExcludesMaleDriver()
    {
        var femaleDriver = WomenOnlyPolicy.Evaluate(
            passengerGender: Gender.Female,
            passengerRequestPref: GenderPreference.FemaleOnly,
            passengerWomenOnlyFlag: false,
            driverGender: Gender.Female,
            driverTripPref: PassengerGenderPreference.Anyone,
            driverAllowedGender: GenderPreference.Any,
            driverWomenOnlyFlag: false);

        var maleDriver = WomenOnlyPolicy.Evaluate(
            passengerGender: Gender.Female,
            passengerRequestPref: GenderPreference.FemaleOnly,
            passengerWomenOnlyFlag: true,
            driverGender: Gender.Male,
            driverTripPref: PassengerGenderPreference.Anyone,
            driverAllowedGender: GenderPreference.Any,
            driverWomenOnlyFlag: false);

        Assert.True(femaleDriver.IsEligible);
        Assert.True(femaleDriver.WomenOnlyActive);
        Assert.False(maleDriver.IsEligible);
        Assert.True(maleDriver.WomenOnlyActive);
    }

    [Fact]
    public void DriverWomenOnly_AllowsFemalePassenger_ExcludesMalePassenger()
    {
        var femalePassenger = WomenOnlyPolicy.Evaluate(
            passengerGender: Gender.Female,
            passengerRequestPref: GenderPreference.Any,
            passengerWomenOnlyFlag: false,
            driverGender: Gender.Female,
            driverTripPref: PassengerGenderPreference.WomenOnly,
            driverAllowedGender: GenderPreference.WomenOnly,
            driverWomenOnlyFlag: true,
            corridorGenderFilter: "WomenOnly");

        var malePassenger = WomenOnlyPolicy.Evaluate(
            passengerGender: Gender.Male,
            passengerRequestPref: GenderPreference.Any,
            passengerWomenOnlyFlag: false,
            driverGender: Gender.Female,
            driverTripPref: PassengerGenderPreference.Anyone,
            driverAllowedGender: GenderPreference.Any,
            driverWomenOnlyFlag: false,
            corridorGenderFilter: "WomenOnly");

        Assert.True(femalePassenger.IsEligible);
        Assert.True(femalePassenger.WomenOnlyActive);
        Assert.False(malePassenger.IsEligible);
        Assert.True(malePassenger.WomenOnlyActive);
    }

    [Fact]
    public void BothWomenOnly_RequiresFemaleDriverAndFemalePassenger()
    {
        var bothFemale = WomenOnlyPolicy.Evaluate(
            passengerGender: Gender.Female,
            passengerRequestPref: GenderPreference.WomenOnly,
            passengerWomenOnlyFlag: true,
            driverGender: Gender.Female,
            driverTripPref: PassengerGenderPreference.WomenOnly,
            driverAllowedGender: GenderPreference.WomenOnly,
            driverWomenOnlyFlag: true);

        Assert.True(bothFemale.IsEligible);
        Assert.True(bothFemale.WomenOnlyActive);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(Gender.PreferNotToSay)]
    [InlineData(Gender.Other)]
    public void MissingOrUnknownGender_IsExcluded_WhenWomenOnlyActive(Gender? unknownGender)
    {
        var passengerUnknown = WomenOnlyPolicy.Evaluate(
            passengerGender: unknownGender,
            passengerRequestPref: GenderPreference.Any,
            passengerWomenOnlyFlag: false,
            driverGender: Gender.Female,
            driverTripPref: PassengerGenderPreference.WomenOnly,
            driverAllowedGender: GenderPreference.WomenOnly,
            driverWomenOnlyFlag: true);

        var driverUnknown = WomenOnlyPolicy.Evaluate(
            passengerGender: Gender.Female,
            passengerRequestPref: GenderPreference.FemaleOnly,
            passengerWomenOnlyFlag: true,
            driverGender: unknownGender,
            driverTripPref: PassengerGenderPreference.Anyone,
            driverAllowedGender: GenderPreference.Any,
            driverWomenOnlyFlag: false);

        Assert.False(passengerUnknown.IsEligible);
        Assert.False(driverUnknown.IsEligible);
    }
}

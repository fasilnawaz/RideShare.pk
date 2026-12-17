using RideSharing.Domain.Enums;

namespace RideSharing.Application.Common;

public sealed record WomenOnlyEvaluation(bool IsEligible, bool WomenOnlyActive, string? RejectionReason);

/// <summary>
/// Centralized, authoritative Women Only gender-matching policy.
/// Only accounts explicitly registered as Gender.Female qualify as female.
/// Missing, Unknown, or PreferNotToSay genders are never treated as eligible for Women Only.
/// </summary>
public static class WomenOnlyPolicy
{
    public static bool IsVerifiedFemale(Gender? gender) => gender == Gender.Female;

    public static bool IsWomenOnly(GenderPreference pref) =>
        pref == GenderPreference.FemaleOnly || pref == GenderPreference.WomenOnly;

    public static bool IsWomenOnly(PassengerGenderPreference pref) =>
        pref == PassengerGenderPreference.WomenOnly;

    public static bool IsWomenOnlyText(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var norm = raw.Trim().Replace(" ", "").Replace("_", "").Replace("-", "").ToLowerInvariant();
        return norm is "womenonly" or "femaleonly" or "women" or "female";
    }

    public static bool IsMaleOnlyText(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var norm = raw.Trim().Replace(" ", "").Replace("_", "").Replace("-", "").ToLowerInvariant();
        return norm is "menonly" or "maleonly" or "men" or "male";
    }

    public static GenderPreference ParseGenderPreference(string? raw, bool userWomenOnlyFlag = false)
    {
        if (IsWomenOnlyText(raw)) return GenderPreference.FemaleOnly;
        if (IsMaleOnlyText(raw)) return GenderPreference.MaleOnly;
        return userWomenOnlyFlag ? GenderPreference.FemaleOnly : GenderPreference.Any;
    }

    public static PassengerGenderPreference ParseDriverPassengerPreference(string? raw, bool driverWomenOnlyFlag = false)
    {
        if (IsWomenOnlyText(raw)) return PassengerGenderPreference.WomenOnly;
        if (IsMaleOnlyText(raw)) return PassengerGenderPreference.MenOnly;
        return driverWomenOnlyFlag ? PassengerGenderPreference.WomenOnly : PassengerGenderPreference.Anyone;
    }

    public static WomenOnlyEvaluation Evaluate(
        Gender? passengerGender,
        GenderPreference passengerRequestPref,
        bool passengerWomenOnlyFlag,
        Gender? driverGender,
        PassengerGenderPreference driverTripPref,
        GenderPreference driverAllowedGender,
        bool driverWomenOnlyFlag,
        string? corridorGenderFilter = null)
    {
        bool passengerWantsWomenOnly = IsWomenOnly(passengerRequestPref) || passengerWomenOnlyFlag;
        bool passengerWantsMaleOnly = passengerRequestPref == GenderPreference.MaleOnly && !passengerWomenOnlyFlag;

        bool driverWantsWomenOnly =
            IsWomenOnly(driverTripPref) ||
            IsWomenOnly(driverAllowedGender) ||
            driverWomenOnlyFlag ||
            IsWomenOnlyText(corridorGenderFilter);

        bool driverWantsMaleOnly =
            !driverWantsWomenOnly &&
            (driverTripPref == PassengerGenderPreference.MenOnly ||
             driverAllowedGender == GenderPreference.MaleOnly ||
             IsMaleOnlyText(corridorGenderFilter));

        bool womenOnlyActive = passengerWantsWomenOnly || driverWantsWomenOnly;

        if (passengerWantsWomenOnly && !IsVerifiedFemale(driverGender))
        {
            return new WomenOnlyEvaluation(false, true, "Women Only ride requires an eligible female driver.");
        }

        if (driverWantsWomenOnly && !IsVerifiedFemale(passengerGender))
        {
            return new WomenOnlyEvaluation(false, true, "Driver Women Only preference accepts eligible female passengers only.");
        }

        if (passengerWantsMaleOnly && driverGender != Gender.Male)
        {
            return new WomenOnlyEvaluation(false, false, "Men Only ride requires a male driver.");
        }

        if (driverWantsMaleOnly && passengerGender != Gender.Male)
        {
            return new WomenOnlyEvaluation(false, false, "Driver Men Only preference accepts male passengers only.");
        }

        return new WomenOnlyEvaluation(true, womenOnlyActive, null);
    }
}

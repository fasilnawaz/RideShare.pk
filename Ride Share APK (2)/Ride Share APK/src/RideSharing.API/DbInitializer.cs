using System.Text.Json;
using BCrypt.Net;
using Microsoft.EntityFrameworkCore;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;
using Route = RideSharing.Domain.Entities.Route;

namespace RideSharing.API;

public static class DbInitializer
{
    public static async Task SeedAsync(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RideSharingDbContext>();

        // 1. Roles
        var adminRole = await db.Roles.FirstOrDefaultAsync(r => r.Name == "Admin");
        if (adminRole == null)
        {
            adminRole = new Role { Name = "Admin", Description = "System Administrator", CreatedAt = DateTime.UtcNow };
            db.Roles.Add(adminRole);
        }

        var driverRole = await db.Roles.FirstOrDefaultAsync(r => r.Name == "Driver");
        if (driverRole == null)
        {
            driverRole = new Role { Name = "Driver", Description = "Driver Role", CreatedAt = DateTime.UtcNow };
            db.Roles.Add(driverRole);
        }

        var passengerRole = await db.Roles.FirstOrDefaultAsync(r => r.Name == "Passenger");
        if (passengerRole == null)
        {
            passengerRole = new Role { Name = "Passenger", Description = "Passenger Role", CreatedAt = DateTime.UtcNow };
            db.Roles.Add(passengerRole);
        }
        await db.SaveChangesAsync();

        // 2. Vehicle Types
        var carType = await db.VehicleTypes.FirstOrDefaultAsync(v => v.Name == "Car");
        if (carType == null)
        {
            carType = new VehicleType { Name = "Car", Description = "Sedan / Hatchback", CreatedAt = DateTime.UtcNow };
            db.VehicleTypes.Add(carType);
        }
        var bikeType = await db.VehicleTypes.FirstOrDefaultAsync(v => v.Name == "Bike");
        if (bikeType == null)
        {
            bikeType = new VehicleType { Name = "Bike", Description = "Motorcycle", CreatedAt = DateTime.UtcNow };
            db.VehicleTypes.Add(bikeType);
        }
        await db.SaveChangesAsync();

        // 3. Institutions
        if (!await db.Institutions.AnyAsync())
        {
            db.Institutions.AddRange(
                new Institution { Name = "FAST-NUCES Islamabad", Type = InstitutionType.University, Address = "A.K. Brohi Road, H-11/4, Islamabad", VerificationStatus = VerificationStatus.Verified, CreatedAt = DateTime.UtcNow },
                new Institution { Name = "NUST Islamabad", Type = InstitutionType.University, Address = "H-12, Islamabad", VerificationStatus = VerificationStatus.Verified, CreatedAt = DateTime.UtcNow },
                new Institution { Name = "COMSATS University Islamabad", Type = InstitutionType.University, Address = "Park Road, Tarlai Kalan, Islamabad", VerificationStatus = VerificationStatus.Verified, CreatedAt = DateTime.UtcNow }
            );
            await db.SaveChangesAsync();
        }

        // 4. Fare Settings
        var fareSettings = await db.FareSettings.FirstOrDefaultAsync();
        if (fareSettings == null)
        {
            fareSettings = new FareSettings
            {
                BaseFare = 80m,
                PricePerKm = 22m,
                MinimumFare = 80m,
                Currency = "PKR",
                CreatedAt = DateTime.UtcNow
            };
            db.FareSettings.Add(fareSettings);
            await db.SaveChangesAsync();
        }
        else if (fareSettings.BaseFare < 80m)
        {
            fareSettings.BaseFare = 80m;
            fareSettings.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
        }

        // 4B. System Settings
        var sysSettings = await db.SystemSettings.FirstOrDefaultAsync();
        if (sysSettings == null)
        {
            sysSettings = new SystemSettings
            {
                SearchRadiusKm = 6.0,
                DriverOfferTimeoutSeconds = 30,
                WalletEnabled = true,
                WalletEnabledForPassengers = true,
                AdvanceBookingEnabled = false,
                TestingModeEnabled = true,
                AdminEasyPaisaNumber = "0300-1234567",
                AdminEasyPaisaAccountTitle = "RideShare.pk Administration",
                DriverCommissionPercent = 5.0m,
                InitialDriverWalletBalancePkr = 500.0m,
                PerKmRatePkr = 22.0m,
                BaseFarePkr = 80.0m,
                FixedBaseFarePerPersonPkr = 80.0m,
                MinimumFarePkr = 80.0m,
                CreatedAt = DateTime.UtcNow
            };
            db.SystemSettings.Add(sysSettings);
            await db.SaveChangesAsync();
        }
        else
        {
            sysSettings.AdminEasyPaisaNumber = string.IsNullOrWhiteSpace(sysSettings.AdminEasyPaisaNumber) ? "0300-1234567" : sysSettings.AdminEasyPaisaNumber;
            sysSettings.PerKmRatePkr = sysSettings.PerKmRatePkr <= 0 ? 22.0m : sysSettings.PerKmRatePkr;
            sysSettings.BaseFarePkr = sysSettings.BaseFarePkr < 80.0m ? 80.0m : sysSettings.BaseFarePkr;
            sysSettings.FixedBaseFarePerPersonPkr = sysSettings.FixedBaseFarePerPersonPkr < 80.0m ? 80.0m : sysSettings.FixedBaseFarePerPersonPkr;
            sysSettings.MinimumFarePkr = sysSettings.MinimumFarePkr <= 0 ? 80.0m : sysSettings.MinimumFarePkr;
            sysSettings.DriverCommissionPercent = sysSettings.DriverCommissionPercent <= 0 ? 5.0m : sysSettings.DriverCommissionPercent;
            sysSettings.TestingModeEnabled = true;
            await db.SaveChangesAsync();
        }

        // 4C. Seed FAQ Items
        if (!await db.FaqItems.AnyAsync())
        {
            db.FaqItems.AddRange(
                new FaqItem
                {
                    Question = "How does shared commute fare calculation work?",
                    Answer = "Fares are based on standard route distance and corridor capacity. Fuel and car costs are shared equally among riders traveling along the same corridor.",
                    Category = "Fares",
                    DisplayOrder = 1,
                    IsActive = true,
                    CreatedAt = DateTime.UtcNow
                },
                new FaqItem
                {
                    Question = "How do I cancel or reschedule an active ride?",
                    Answer = "Navigate to your History page, locate your active ride card at the top, and tap \"Cancel ride\". Please cancel at least 30 minutes in advance so other commuters can plan.",
                    Category = "Rides",
                    DisplayOrder = 2,
                    IsActive = true,
                    CreatedAt = DateTime.UtcNow
                },
                new FaqItem
                {
                    Question = "What is the Women-Only commute filter?",
                    Answer = "Female drivers and passengers can select \"Women only\" in their booking filter to ensure they are matched exclusively with verified female commuter peers.",
                    Category = "Safety",
                    DisplayOrder = 3,
                    IsActive = true,
                    CreatedAt = DateTime.UtcNow
                },
                new FaqItem
                {
                    Question = "What should I do in an emergency?",
                    Answer = "Tap the SOS button in the top bar immediately. This instantly broadcasts your coordinates to our safety dispatch and provides one-tap connection to Police 15 and Rescue 1122.",
                    Category = "Emergency",
                    DisplayOrder = 4,
                    IsActive = true,
                    Highlight = true,
                    CreatedAt = DateTime.UtcNow
                }
            );
            await db.SaveChangesAsync();
        }

        // 5. Default Admin & Driver
        var adminUser = await db.Users.FirstOrDefaultAsync(u => u.Email == "admin@rideshare.pk");
        if (adminUser == null)
        {
            adminUser = new User
            {
                FirstName = "System",
                LastName = "Admin",
                Email = "admin@rideshare.pk",
                PhoneNumber = "03001112233",
                PhoneVerified = true,
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("Admin@123"),
                Gender = Gender.Male,
                IsVerified = true,
                IsActive = true,
                CreatedAt = DateTime.UtcNow
            };
            db.Users.Add(adminUser);
            db.UserRoles.Add(new UserRole { UserId = adminUser.Id, RoleId = adminRole.Id, CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }

        // 6. Test Passenger Fatima Noor (passenger@rideshare.pk / Passenger@123)
        var fatima = await db.Users.FirstOrDefaultAsync(u => u.Email == "passenger@rideshare.pk");
        if (fatima == null)
        {
            fatima = new User
            {
                FirstName = "Fatima",
                LastName = "Noor",
                Email = "passenger@rideshare.pk",
                PhoneNumber = "03007654321",
                PhoneVerified = true,
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("Passenger@123"),
                Gender = Gender.Female,
                City = "Islamabad",
                HomeArea = "I-8 Markaz, Islamabad",
                WorkArea = "Faizabad Interchange, Islamabad",
                IsVerified = true,
                IsActive = true,
                WomenOnlyPreference = false,
                RequireChatRequest = false,
                CreatedAt = DateTime.UtcNow.AddDays(-30)
            };
            db.Users.Add(fatima);
            db.UserRoles.Add(new UserRole { UserId = fatima.Id, RoleId = passengerRole.Id, CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }

        // 7. Fatima Emergency Contact (FIX 10B)
        if (!await db.EmergencyContacts.AnyAsync(c => c.UserId == fatima.Id))
        {
            db.EmergencyContacts.Add(new EmergencyContact
            {
                Id = Guid.NewGuid(),
                UserId = fatima.Id,
                Name = "Ammi Jan",
                PhoneNumber = "03211234567",
                Relationship = "Family",
                IsPrimary = true,
                CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
        }

        // 8. Fatima Wallet & Transactions (FIX 7A)
        var fatimaWallet = await db.Wallets.FirstOrDefaultAsync(w => w.UserId == fatima.Id);
        if (fatimaWallet == null)
        {
            fatimaWallet = new Wallet
            {
                UserId = fatima.Id,
                Balance = 3856m,
                Currency = "PKR",
                IsActive = true,
                CreatedAt = DateTime.UtcNow.AddDays(-10)
            };
            db.Wallets.Add(fatimaWallet);
            await db.SaveChangesAsync();
        }
        else
        {
            fatimaWallet.Balance = 3856m;
            await db.SaveChangesAsync();
        }

        if (!await db.WalletTransactions.AnyAsync(t => t.WalletId == fatimaWallet.Id))
        {
            db.WalletTransactions.AddRange(
                new WalletTransaction
                {
                    WalletId = fatimaWallet.Id,
                    Type = WalletTransactionType.Deposit,
                    Amount = 2000m,
                    BalanceAfter = 2000m,
                    Description = "Initial deposit",
                    CreatedAt = DateTime.UtcNow.AddDays(-10)
                },
                new WalletTransaction
                {
                    WalletId = fatimaWallet.Id,
                    Type = WalletTransactionType.Deposit,
                    Amount = 500m,
                    BalanceAfter = 2500m,
                    Description = "JazzCash deposit",
                    CreatedAt = DateTime.UtcNow.AddDays(-8)
                },
                new WalletTransaction
                {
                    WalletId = fatimaWallet.Id,
                    Type = WalletTransactionType.Payment,
                    Amount = -144m,
                    BalanceAfter = 2356m,
                    Description = "Wallet payment for Ride (I-8 → Blue Area)",
                    CreatedAt = DateTime.UtcNow.AddDays(-5)
                },
                new WalletTransaction
                {
                    WalletId = fatimaWallet.Id,
                    Type = WalletTransactionType.Deposit,
                    Amount = 1500m,
                    BalanceAfter = 3856m,
                    Description = "EasyPaisa deposit",
                    CreatedAt = DateTime.UtcNow.AddDays(-1)
                }
            );
            await db.SaveChangesAsync();
        }

        // 9. Drivers for the 4 Seeded Rides
        // Driver 1: Muhammad Ali (Car, ABC-1234)
        var driver1 = await EnsureDriverAsync(db, "driver1@rideshare.pk", "Muhammad", "Ali", "03001234561", Gender.Male, driverRole.Id);
        var veh1 = await EnsureVehicleAsync(db, driver1.Id, carType.Id, "Toyota", "Corolla", "ABC-1234", "White", 4);

        // Driver 2: Ahmad Hassan (Bike, LHR-567)
        var driver2 = await EnsureDriverAsync(db, "driver2@rideshare.pk", "Ahmad", "Hassan", "03001234562", Gender.Male, driverRole.Id);
        var veh2 = await EnsureVehicleAsync(db, driver2.Id, bikeType.Id, "Honda", "CD 70", "LHR-567", "Black", 1);

        // Driver 3: Bilal Shah (Car, ISB-890)
        var driver3 = await EnsureDriverAsync(db, "driver3@rideshare.pk", "Bilal", "Shah", "03001234563", Gender.Male, driverRole.Id);
        var veh3 = await EnsureVehicleAsync(db, driver3.Id, carType.Id, "Suzuki", "Alto", "ISB-890", "Silver", 4);

        // Driver 4: Sara Ahmed (Car, RWP-234)
        var driver4 = await EnsureDriverAsync(db, "driver4@rideshare.pk", "Sara", "Ahmed", "03001234564", Gender.Female, driverRole.Id);
        var veh4 = await EnsureVehicleAsync(db, driver4.Id, carType.Id, "Honda", "City", "RWP-234", "Grey", 4);

        // Driver 5: Kamil Khan (Car, BRV050 - White Suzuki Alto, 5.00 rating)
        var driver5 = await EnsureDriverAsync(db, "kamil@rideshare.pk", "Kamil", "Khan", "03001234565", Gender.Male, driverRole.Id);
        var veh5 = await EnsureVehicleAsync(db, driver5.Id, carType.Id, "Suzuki", "Alto", "BRV050", "White", 4);
        var kamilProfile = await db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == driver5.Id);
        if (kamilProfile != null)
        {
            kamilProfile.AverageRating = 5.0m;
            kamilProfile.IsAvailable = true;
        }

        // 10. Seed 4 Rides for Fatima (FIX 3A)
        var existingFatimaRides = await db.Rides
            .Where(r => r.Participants.Any(p => p.UserId == fatima.Id && !p.IsDeleted))
            .ToListAsync();

        if (existingFatimaRides.Count < 4)
        {
            // Clean out incomplete past seed if any
            if (existingFatimaRides.Any())
            {
                db.Rides.RemoveRange(existingFatimaRides);
                await db.SaveChangesAsync();
            }

            // Ride 1: Faizabad -> F-10 Markaz (Completed, Sat 14 Nov 2026, 08:15 AM PKT, 7.6 km, PKR 187, Cash, Rating 4)
            var r1Route = new Route
            {
                UserId = driver1.Id,
                SourceLatitude = 33.6625m,
                SourceLongitude = 73.0844m,
                SourceAddress = "Faizabad Interchange, Islamabad",
                DestinationLatitude = 33.6934m,
                DestinationLongitude = 73.0135m,
                DestinationAddress = "F-10 Markaz, Islamabad",
                DistanceKm = 7.6,
                PreferredDepartureTime = TimeOnly.Parse("08:15"),
                IsDriverRoute = true,
                AvailableSeats = 3,
                CreatedAt = new DateTime(2026, 11, 14, 3, 15, 0, DateTimeKind.Utc)
            };
            db.Routes.Add(r1Route);

            var ride1 = new Ride
            {
                Id = Guid.NewGuid(),
                RouteId = r1Route.Id,
                VehicleId = veh1.Id,
                TravelDate = new DateOnly(2026, 11, 14),
                ScheduledDepartureTime = TimeOnly.Parse("08:15"),
                Status = RideStatus.Completed,
                DistanceKm = 7.6m,
                FareAmount = 187m,
                ConfirmedAt = new DateTime(2026, 11, 14, 3, 20, 0, DateTimeKind.Utc),
                StartedAt = new DateTime(2026, 11, 14, 3, 25, 0, DateTimeKind.Utc),
                CompletedAt = new DateTime(2026, 11, 14, 3, 40, 0, DateTimeKind.Utc),
                CreatedAt = new DateTime(2026, 11, 14, 3, 15, 0, DateTimeKind.Utc),
                Participants = new List<RideParticipant>
                {
                    new() { UserId = driver1.Id, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = new DateTime(2026, 11, 14, 3, 15, 0, DateTimeKind.Utc) },
                    new() { UserId = fatima.Id, Role = ParticipantRole.Passenger, HasConfirmed = true, CreatedAt = new DateTime(2026, 11, 14, 3, 15, 0, DateTimeKind.Utc) }
                }
            };
            db.Rides.Add(ride1);

            // Ride 2: I-8 Markaz -> Blue Area (Completed, Thu 12 Nov 2026, 08:30 AM PKT, 5.2 km, PKR 144, MockWallet, Rating 5)
            var r2Route = new Route
            {
                UserId = driver2.Id,
                SourceLatitude = 33.6698m,
                SourceLongitude = 73.0754m,
                SourceAddress = "I-8 Markaz, Islamabad",
                DestinationLatitude = 33.7153m,
                DestinationLongitude = 73.0601m,
                DestinationAddress = "Blue Area, Islamabad",
                DistanceKm = 5.2,
                PreferredDepartureTime = TimeOnly.Parse("08:30"),
                IsDriverRoute = true,
                AvailableSeats = 1,
                CreatedAt = new DateTime(2026, 11, 12, 3, 30, 0, DateTimeKind.Utc)
            };
            db.Routes.Add(r2Route);

            var ride2 = new Ride
            {
                Id = Guid.NewGuid(),
                RouteId = r2Route.Id,
                VehicleId = veh2.Id,
                TravelDate = new DateOnly(2026, 11, 12),
                ScheduledDepartureTime = TimeOnly.Parse("08:30"),
                Status = RideStatus.Completed,
                DistanceKm = 5.2m,
                FareAmount = 144m,
                ConfirmedAt = new DateTime(2026, 11, 12, 3, 35, 0, DateTimeKind.Utc),
                StartedAt = new DateTime(2026, 11, 12, 3, 40, 0, DateTimeKind.Utc),
                CompletedAt = new DateTime(2026, 11, 12, 3, 55, 0, DateTimeKind.Utc),
                CreatedAt = new DateTime(2026, 11, 12, 3, 30, 0, DateTimeKind.Utc),
                Participants = new List<RideParticipant>
                {
                    new() { UserId = driver2.Id, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = new DateTime(2026, 11, 12, 3, 30, 0, DateTimeKind.Utc) },
                    new() { UserId = fatima.Id, Role = ParticipantRole.Passenger, HasConfirmed = true, CreatedAt = new DateTime(2026, 11, 12, 3, 30, 0, DateTimeKind.Utc) }
                }
            };
            db.Rides.Add(ride2);

            // Ride 3: Saddar, Rawalpindi -> Secretariat, Islamabad (Cancelled, Tue 10 Nov 2026, 09:00 AM PKT, 11.3 km, PKR 0)
            var r3Route = new Route
            {
                UserId = driver3.Id,
                SourceLatitude = 33.5973m,
                SourceLongitude = 73.0479m,
                SourceAddress = "Saddar, Rawalpindi",
                DestinationLatitude = 33.7383m,
                DestinationLongitude = 73.0931m,
                DestinationAddress = "Secretariat, Islamabad",
                DistanceKm = 11.3,
                PreferredDepartureTime = TimeOnly.Parse("09:00"),
                IsDriverRoute = true,
                AvailableSeats = 3,
                CreatedAt = new DateTime(2026, 11, 10, 4, 0, 0, DateTimeKind.Utc)
            };
            db.Routes.Add(r3Route);

            var ride3 = new Ride
            {
                Id = Guid.NewGuid(),
                RouteId = r3Route.Id,
                VehicleId = veh3.Id,
                TravelDate = new DateOnly(2026, 11, 10),
                ScheduledDepartureTime = TimeOnly.Parse("09:00"),
                Status = RideStatus.Cancelled,
                DistanceKm = 11.3m,
                FareAmount = 0m,
                CancellationReason = "Cancelled by passenger",
                CancelledAt = new DateTime(2026, 11, 10, 4, 10, 0, DateTimeKind.Utc),
                CreatedAt = new DateTime(2026, 11, 10, 4, 0, 0, DateTimeKind.Utc),
                Participants = new List<RideParticipant>
                {
                    new() { UserId = driver3.Id, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = new DateTime(2026, 11, 10, 4, 0, 0, DateTimeKind.Utc) },
                    new() { UserId = fatima.Id, Role = ParticipantRole.Passenger, HasConfirmed = true, CreatedAt = new DateTime(2026, 11, 10, 4, 0, 0, DateTimeKind.Utc) }
                }
            };
            db.Rides.Add(ride3);

            // Ride 4: G-11/4, Islamabad -> COMSATS University (Completed, Sun 8 Nov 2026, 08:00 AM PKT, 3.8 km, PKR 118, Cash, Rating 4)
            var r4Route = new Route
            {
                UserId = driver4.Id,
                SourceLatitude = 33.6685m,
                SourceLongitude = 72.9981m,
                SourceAddress = "G-11/4, Islamabad",
                DestinationLatitude = 33.6517m,
                DestinationLongitude = 73.1566m,
                DestinationAddress = "COMSATS University, Islamabad",
                DistanceKm = 3.8,
                PreferredDepartureTime = TimeOnly.Parse("08:00"),
                IsDriverRoute = true,
                AvailableSeats = 3,
                CreatedAt = new DateTime(2026, 11, 8, 3, 0, 0, DateTimeKind.Utc)
            };
            db.Routes.Add(r4Route);

            var ride4 = new Ride
            {
                Id = Guid.NewGuid(),
                RouteId = r4Route.Id,
                VehicleId = veh4.Id,
                TravelDate = new DateOnly(2026, 11, 8),
                ScheduledDepartureTime = TimeOnly.Parse("08:00"),
                Status = RideStatus.Completed,
                DistanceKm = 3.8m,
                FareAmount = 118m,
                ConfirmedAt = new DateTime(2026, 11, 8, 3, 5, 0, DateTimeKind.Utc),
                StartedAt = new DateTime(2026, 11, 8, 3, 12, 0, DateTimeKind.Utc),
                CompletedAt = new DateTime(2026, 11, 8, 3, 30, 0, DateTimeKind.Utc),
                CreatedAt = new DateTime(2026, 11, 8, 3, 0, 0, DateTimeKind.Utc),
                Participants = new List<RideParticipant>
                {
                    new() { UserId = driver4.Id, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = new DateTime(2026, 11, 8, 3, 0, 0, DateTimeKind.Utc) },
                    new() { UserId = fatima.Id, Role = ParticipantRole.Passenger, HasConfirmed = true, CreatedAt = new DateTime(2026, 11, 8, 3, 0, 0, DateTimeKind.Utc) }
                }
            };
            db.Rides.Add(ride4);

            // Ride 5: G-9 Markaz -> Blue Area (Completed, 6 days ago)
            var ride5 = new Ride
            {
                Id = Guid.NewGuid(),
                RouteId = r2Route.Id,
                VehicleId = veh2.Id,
                TravelDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-6)),
                ScheduledDepartureTime = TimeOnly.Parse("08:15"),
                Status = RideStatus.Completed,
                DistanceKm = 6.2m,
                FareAmount = 160m,
                CompletedAt = DateTime.UtcNow.AddDays(-6).AddHours(1),
                CreatedAt = DateTime.UtcNow.AddDays(-6),
                Participants = new List<RideParticipant>
                {
                    new() { UserId = driver2.Id, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = DateTime.UtcNow.AddDays(-6) },
                    new() { UserId = fatima.Id, Role = ParticipantRole.Passenger, HasConfirmed = true, CreatedAt = DateTime.UtcNow.AddDays(-6) }
                }
            };
            db.Rides.Add(ride5);

            // Ride 6: PWD -> Zero Point (Completed, 7 days ago)
            var ride6 = new Ride
            {
                Id = Guid.NewGuid(),
                RouteId = r1Route.Id,
                VehicleId = veh1.Id,
                TravelDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-7)),
                ScheduledDepartureTime = TimeOnly.Parse("09:00"),
                Status = RideStatus.Completed,
                DistanceKm = 8.5m,
                FareAmount = 210m,
                CompletedAt = DateTime.UtcNow.AddDays(-7).AddHours(1),
                CreatedAt = DateTime.UtcNow.AddDays(-7),
                Participants = new List<RideParticipant>
                {
                    new() { UserId = driver1.Id, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = DateTime.UtcNow.AddDays(-7) },
                    new() { UserId = fatima.Id, Role = ParticipantRole.Passenger, HasConfirmed = true, CreatedAt = DateTime.UtcNow.AddDays(-7) }
                }
            };
            db.Rides.Add(ride6);

            // Ride 7: DHA Phase 2 -> Saddar (Completed, 8 days ago)
            var ride7 = new Ride
            {
                Id = Guid.NewGuid(),
                RouteId = r3Route.Id,
                VehicleId = veh3.Id,
                TravelDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-8)),
                ScheduledDepartureTime = TimeOnly.Parse("07:45"),
                Status = RideStatus.Completed,
                DistanceKm = 12.0m,
                FareAmount = 280m,
                CompletedAt = DateTime.UtcNow.AddDays(-8).AddHours(1),
                CreatedAt = DateTime.UtcNow.AddDays(-8),
                Participants = new List<RideParticipant>
                {
                    new() { UserId = driver3.Id, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = DateTime.UtcNow.AddDays(-8) },
                    new() { UserId = fatima.Id, Role = ParticipantRole.Passenger, HasConfirmed = true, CreatedAt = DateTime.UtcNow.AddDays(-8) }
                }
            };
            db.Rides.Add(ride7);

            // Ride 8: Bahria Town -> F-6 (Completed, 10 days ago)
            var ride8 = new Ride
            {
                Id = Guid.NewGuid(),
                RouteId = r4Route.Id,
                VehicleId = veh4.Id,
                TravelDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-10)),
                ScheduledDepartureTime = TimeOnly.Parse("08:30"),
                Status = RideStatus.Completed,
                DistanceKm = 15.0m,
                FareAmount = 320m,
                CompletedAt = DateTime.UtcNow.AddDays(-10).AddHours(1),
                CreatedAt = DateTime.UtcNow.AddDays(-10),
                Participants = new List<RideParticipant>
                {
                    new() { UserId = driver4.Id, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = DateTime.UtcNow.AddDays(-10) },
                    new() { UserId = fatima.Id, Role = ParticipantRole.Passenger, HasConfirmed = true, CreatedAt = DateTime.UtcNow.AddDays(-10) }
                }
            };
            db.Rides.Add(ride8);

            await db.SaveChangesAsync();

            // 11. Payments for Rides 1, 2, 4 (FIX 7A)
            db.Payments.AddRange(
                new Payment
                {
                    RideId = ride1.Id,
                    PayerUserId = fatima.Id,
                    PayeeUserId = driver1.Id,
                    Method = PaymentMethodType.Cash,
                    Status = PaymentStatus.Completed,
                    Amount = 187m,
                    BaseFare = 50m,
                    DistanceKm = 7.6m,
                    DistanceFare = 137m,
                    ParticipantCount = 1,
                    SharedFare = 187m,
                    CompletedAt = new DateTime(2026, 11, 14, 3, 40, 0, DateTimeKind.Utc),
                    CreatedAt = new DateTime(2026, 11, 14, 3, 40, 0, DateTimeKind.Utc)
                },
                new Payment
                {
                    RideId = ride2.Id,
                    PayerUserId = fatima.Id,
                    PayeeUserId = driver2.Id,
                    Method = PaymentMethodType.MockWallet,
                    Status = PaymentStatus.Completed,
                    Amount = 144m,
                    BaseFare = 50m,
                    DistanceKm = 5.2m,
                    DistanceFare = 94m,
                    ParticipantCount = 1,
                    SharedFare = 144m,
                    CompletedAt = new DateTime(2026, 11, 12, 3, 55, 0, DateTimeKind.Utc),
                    CreatedAt = new DateTime(2026, 11, 12, 3, 55, 0, DateTimeKind.Utc)
                },
                new Payment
                {
                    RideId = ride4.Id,
                    PayerUserId = fatima.Id,
                    PayeeUserId = driver4.Id,
                    Method = PaymentMethodType.Cash,
                    Status = PaymentStatus.Completed,
                    Amount = 118m,
                    BaseFare = 50m,
                    DistanceKm = 3.8m,
                    DistanceFare = 68m,
                    ParticipantCount = 1,
                    SharedFare = 118m,
                    CompletedAt = new DateTime(2026, 11, 8, 3, 30, 0, DateTimeKind.Utc),
                    CreatedAt = new DateTime(2026, 11, 8, 3, 30, 0, DateTimeKind.Utc)
                }
            );

            // 12. Ratings for Rides 1, 2, 4
            db.Ratings.AddRange(
                new Rating
                {
                    RideId = ride1.Id,
                    FromUserId = fatima.Id,
                    ToUserId = driver1.Id,
                    Stars = 4,
                    Review = "Great smooth ride",
                    CreatedAt = new DateTime(2026, 11, 14, 3, 42, 0, DateTimeKind.Utc)
                },
                new Rating
                {
                    RideId = ride2.Id,
                    FromUserId = fatima.Id,
                    ToUserId = driver2.Id,
                    Stars = 5,
                    Review = "Fast and on time bike ride!",
                    CreatedAt = new DateTime(2026, 11, 12, 3, 58, 0, DateTimeKind.Utc)
                },
                new Rating
                {
                    RideId = ride4.Id,
                    FromUserId = fatima.Id,
                    ToUserId = driver4.Id,
                    Stars = 4,
                    Review = "Good ride, slight delay at pickup",
                    CreatedAt = new DateTime(2026, 11, 8, 3, 32, 0, DateTimeKind.Utc)
                }
            );

            // 13. Chat messages (FIX 8A)
            // Chat 1 with Muhammad Ali on Ride 1
            db.ChatMessages.AddRange(
                new ChatMessage
                {
                    RideId = ride1.Id,
                    SenderId = driver1.Id,
                    ReceiverId = fatima.Id,
                    Message = "Assalamu Alaikum, I'm on my way. I'll be there in about 10 minutes.",
                    SentAt = DateTime.UtcNow.AddDays(-3).AddMinutes(-25),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-3).AddMinutes(-25)
                },
                new ChatMessage
                {
                    RideId = ride1.Id,
                    SenderId = fatima.Id,
                    ReceiverId = driver1.Id,
                    Message = "Ok, I'm waiting at the Faizabad interchange signal.",
                    SentAt = DateTime.UtcNow.AddDays(-3).AddMinutes(-23),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-3).AddMinutes(-23)
                },
                new ChatMessage
                {
                    RideId = ride1.Id,
                    SenderId = driver1.Id,
                    ReceiverId = fatima.Id,
                    Message = "I'm almost there, 2 minutes.",
                    SentAt = DateTime.UtcNow.AddDays(-3).AddMinutes(-17),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-3).AddMinutes(-17)
                },
                new ChatMessage
                {
                    RideId = ride1.Id,
                    SenderId = fatima.Id,
                    ReceiverId = driver1.Id,
                    Message = "Okay, I can see you! Coming.",
                    SentAt = DateTime.UtcNow.AddDays(-3).AddMinutes(-15),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-3).AddMinutes(-15)
                },
                new ChatMessage
                {
                    RideId = ride1.Id,
                    SenderId = driver1.Id,
                    ReceiverId = fatima.Id,
                    Message = "Reached your destination. Have a good day!",
                    SentAt = DateTime.UtcNow.AddDays(-3).AddMinutes(7),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-3).AddMinutes(7)
                }
            );

            // Chat 2 with Ahmad Hassan on Ride 2
            db.ChatMessages.AddRange(
                new ChatMessage
                {
                    RideId = ride2.Id,
                    SenderId = fatima.Id,
                    ReceiverId = driver2.Id,
                    Message = "Hi, what is your exact location?",
                    SentAt = DateTime.UtcNow.AddDays(-5).AddMinutes(-25),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-5).AddMinutes(-25)
                },
                new ChatMessage
                {
                    RideId = ride2.Id,
                    SenderId = driver2.Id,
                    ReceiverId = fatima.Id,
                    Message = "Near I-8 Chowk, coming from Khanna.",
                    SentAt = DateTime.UtcNow.AddDays(-5).AddMinutes(-24),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-5).AddMinutes(-24)
                },
                new ChatMessage
                {
                    RideId = ride2.Id,
                    SenderId = fatima.Id,
                    ReceiverId = driver2.Id,
                    Message = "Thank you for the ride!",
                    SentAt = DateTime.UtcNow.AddDays(-5).AddMinutes(10),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-5).AddMinutes(10)
                },
                new ChatMessage
                {
                    RideId = ride2.Id,
                    SenderId = driver2.Id,
                    ReceiverId = fatima.Id,
                    Message = "Welcome! Rate 5 stars please",
                    SentAt = DateTime.UtcNow.AddDays(-5).AddMinutes(11),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-5).AddMinutes(11)
                },
                new ChatMessage
                {
                    RideId = ride4.Id,
                    SenderId = driver4.Id,
                    ReceiverId = fatima.Id,
                    Message = "Arrived at G-11 gate.",
                    SentAt = DateTime.UtcNow.AddDays(-6),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-6)
                },
                new ChatMessage
                {
                    RideId = ride5.Id,
                    SenderId = driver2.Id,
                    ReceiverId = fatima.Id,
                    Message = "See you tomorrow at 8:15 AM.",
                    SentAt = DateTime.UtcNow.AddDays(-6),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-6)
                },
                new ChatMessage
                {
                    RideId = ride6.Id,
                    SenderId = driver1.Id,
                    ReceiverId = fatima.Id,
                    Message = "Thanks for the punctual commute!",
                    SentAt = DateTime.UtcNow.AddDays(-7),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-7)
                },
                new ChatMessage
                {
                    RideId = ride7.Id,
                    SenderId = driver3.Id,
                    ReceiverId = fatima.Id,
                    Message = "Highway route was smooth today.",
                    SentAt = DateTime.UtcNow.AddDays(-8),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-8)
                },
                new ChatMessage
                {
                    RideId = ride8.Id,
                    SenderId = driver4.Id,
                    ReceiverId = fatima.Id,
                    Message = "Dropped off at F-6. Have a great day!",
                    SentAt = DateTime.UtcNow.AddDays(-10),
                    IsRead = true,
                    CreatedAt = DateTime.UtcNow.AddDays(-10)
                }
            );

            // 14. Seed Notifications for Fatima (FIX 9)
            db.Notifications.AddRange(
                new AppNotification
                {
                    UserId = fatima.Id,
                    Type = NotificationType.RideConfirmed,
                    Title = "Ride confirmed!",
                    Body = "Muhammad Ali has accepted your ride request. He'll be at Faizabad by 08:00 AM.",
                    IsRead = true,
                    RelatedEntityId = ride1.Id,
                    LinkUrl = "/app/rides/lifecycle",
                    CreatedAt = DateTime.UtcNow.AddDays(-3)
                },
                new AppNotification
                {
                    UserId = fatima.Id,
                    Type = NotificationType.DriverArriving,
                    Title = "Your driver is arriving",
                    Body = "Muhammad Ali is 2 minutes away from your pickup point in a White Toyota Corolla ABC-1234.",
                    IsRead = true,
                    RelatedEntityId = ride1.Id,
                    LinkUrl = "/app/rides/lifecycle",
                    CreatedAt = DateTime.UtcNow.AddDays(-3)
                },
                new AppNotification
                {
                    UserId = fatima.Id,
                    Type = NotificationType.RideCompleted,
                    Title = "Ride completed",
                    Body = "Your ride from Faizabad to F-10 Markaz is complete. PKR 187 paid. Rate your experience?",
                    IsRead = true,
                    RelatedEntityId = ride1.Id,
                    LinkUrl = "/app/rides/lifecycle",
                    CreatedAt = DateTime.UtcNow.AddDays(-3)
                },
                new AppNotification
                {
                    UserId = fatima.Id,
                    Type = NotificationType.PaymentStatus,
                    Title = "Payment confirmed",
                    Body = "PKR 144 deducted from your wallet for your ride with Ahmad Hassan.",
                    IsRead = true,
                    RelatedEntityId = ride2.Id,
                    LinkUrl = "/app/payments",
                    CreatedAt = DateTime.UtcNow.AddDays(-5)
                },
                new AppNotification
                {
                    UserId = fatima.Id,
                    Type = NotificationType.General,
                    Title = "Save more on your commute!",
                    Body = "Share your daily Faizabad corridor with 2+ passengers and save up to 30%. Book now!",
                    IsRead = false,
                    LinkUrl = "/app/rides/find",
                    CreatedAt = DateTime.UtcNow.AddDays(-1)
                },
                new AppNotification
                {
                    UserId = fatima.Id,
                    Type = NotificationType.General,
                    Title = "New driver in your corridor",
                    Body = "A new verified driver is now available on the Faizabad → Blue Area corridor.",
                    IsRead = false,
                    LinkUrl = "/app/rides/find",
                    CreatedAt = DateTime.UtcNow.AddHours(-2)
                }
            );

            // 15. Driver Ratings for Driver 1 (Muhammad Ali) — realistic reviews
            if (await db.Ratings.CountAsync(r => r.ToUserId == driver1.Id) < 5)
            {
                var extraRiders = new[]
                {
                    ("Bilal", "Qureshi", 5, "Smooth ride, arrived on time! Car was very clean.", DateTime.UtcNow.AddDays(-6)),
                    ("Usman", "Tariq", 5, "Very professional driver, safe driving on Islamabad expressway.", DateTime.UtcNow.AddDays(-9)),
                    ("Zainab", "Bibi", 5, "Very respectful and punctual. Highly recommended for daily office commutes!", DateTime.UtcNow.AddDays(-12)),
                    ("Hamza", "Malik", 4, "Good commute, reached office on time without any hassle.", DateTime.UtcNow.AddDays(-15)),
                    ("Ayesha", "Siddiqui", 5, "Excellent driving in morning peak traffic. Very calm and polite.", DateTime.UtcNow.AddDays(-18))
                };

                foreach (var (fn, ln, stars, rev, dt) in extraRiders)
                {
                    var rider = new User
                    {
                        FirstName = fn,
                        LastName = ln,
                        Email = $"{fn.ToLower()}.{ln.ToLower()}@example.com",
                        PhoneNumber = $"0300{Random.Shared.Next(1000000, 9999999)}",
                        PhoneVerified = true,
                        PasswordHash = BCrypt.Net.BCrypt.HashPassword("Rider@123"),
                        Gender = fn is "Zainab" or "Ayesha" ? Gender.Female : Gender.Male,
                        IsVerified = true,
                        IsActive = true,
                        CreatedAt = dt.AddDays(-10)
                    };
                    db.Users.Add(rider);

                    db.Ratings.Add(new Rating
                    {
                        RideId = ride1.Id,
                        FromUserId = rider.Id,
                        ToUserId = driver1.Id,
                        Stars = stars,
                        Review = rev,
                        CreatedAt = dt
                    });
                }
            }

            // 16. Support Messages (1 New, 1 Resolved)
            if (!await db.SupportMessages.AnyAsync())
            {
                db.SupportMessages.AddRange(
                    new SupportMessage
                    {
                        Id = Guid.NewGuid(),
                        UserId = fatima.Id,
                        UserName = "Fatima Noor",
                        UserPhone = "03007654321",
                        UserEmail = "passenger@rideshare.pk",
                        Subject = "Booking issue",
                        Message = "I tried to book a ride this morning near F-10 Markaz and the driver did not show up. Please help refund my wallet balance.",
                        Status = "New",
                        CreatedAt = DateTime.UtcNow.AddHours(-3)
                    },
                    new SupportMessage
                    {
                        Id = Guid.NewGuid(),
                        UserId = driver3.Id,
                        UserName = "Bilal Shah",
                        UserPhone = "03001234563",
                        UserEmail = "driver3@rideshare.pk",
                        Subject = "Account issue",
                        Message = "My vehicle registration documents were pending review for 2 days. Kindly check and approve.",
                        Status = "Resolved",
                        AdminNotes = "Vehicle documents inspected and verified. Account fully activated.",
                        ResolvedAt = DateTime.UtcNow.AddDays(-1),
                        ResolvedByAdminId = adminUser.Id,
                        CreatedAt = DateTime.UtcNow.AddDays(-2)
                    }
                );
            }

            // 17. Sample SOS Alert (1 Resolved)
            if (!await db.SosAlerts.AnyAsync())
            {
                var sampleSos = new SosAlert
                {
                    Id = Guid.NewGuid(),
                    UserId = fatima.Id,
                    UserName = "Fatima Noor",
                    UserPhone = "03007654321",
                    UserRole = "Passenger",
                    RideId = ride1.Id,
                    InitialLatitude = 33.6934,
                    InitialLongitude = 73.0135,
                    AccuracyMeters = 8.5,
                    Status = "Resolved",
                    TriggeredAt = DateTime.UtcNow.AddDays(-4),
                    AcknowledgedAt = DateTime.UtcNow.AddDays(-4).AddMinutes(1),
                    AcknowledgedByAdminId = adminUser.Id,
                    ResolvedAt = DateTime.UtcNow.AddDays(-4).AddMinutes(12),
                    ResolvedByAdminId = adminUser.Id,
                    ResolutionNotes = "Passenger accidentally pressed SOS during commute. Called and confirmed safe."
                };
                db.SosAlerts.Add(sampleSos);

                db.SosLocationPings.AddRange(
                    new SosLocationPing
                    {
                        Id = Guid.NewGuid(),
                        SosAlertId = sampleSos.Id,
                        Latitude = 33.6934,
                        Longitude = 73.0135,
                        AccuracyMeters = 8.5,
                        RecordedAt = sampleSos.TriggeredAt
                    },
                    new SosLocationPing
                    {
                        Id = Guid.NewGuid(),
                        SosAlertId = sampleSos.Id,
                        Latitude = 33.6942,
                        Longitude = 73.0148,
                        AccuracyMeters = 6.2,
                        RecordedAt = sampleSos.TriggeredAt.AddSeconds(20)
                    }
                );
            }

            await db.SaveChangesAsync();
        }

        // 12. Seed PlatformSettings & DriverWallets (CHANGE 2 & 5)
        var platformSettings = await db.PlatformSettings.FirstOrDefaultAsync();
        if (platformSettings == null)
        {
            platformSettings = new PlatformSettings
            {
                Id = Guid.NewGuid(),
                CommissionPercent = 5.0m,
                LowBalanceThreshold = 200.0m,
                MinTopUpAmount = 200.0m,
                InitialDriverWalletBonusPkr = 200.0m,
                AdminEasyPaisaNumber = "0300-1234567",
                AdminAccountTitle = "RideShare.pk Admin",
                RechargeInstructions = "Send the amount to this number via EasyPaisa, then enter the details below.",
                UpdatedAt = DateTime.UtcNow
            };
            db.PlatformSettings.Add(platformSettings);
            await db.SaveChangesAsync();
        }

        var driver1User = await db.Users.FirstOrDefaultAsync(u => u.Email == "driver1@rideshare.pk");
        var driver2User = await db.Users.FirstOrDefaultAsync(u => u.Email == "driver2@rideshare.pk");
        var adminUserObj = await db.Users.FirstOrDefaultAsync(u => u.Email == "admin@rideshare.pk");

        if (driver1User != null)
        {
            var aliWallet = await db.DriverWallets.FirstOrDefaultAsync(w => w.DriverId == driver1User.Id);
            if (aliWallet == null)
            {
                aliWallet = new DriverWallet
                {
                    Id = Guid.NewGuid(),
                    DriverId = driver1User.Id,
                    Balance = 1000m,
                    TotalCommissionPaid = 28m,
                    UpdatedAt = DateTime.UtcNow
                };
                db.DriverWallets.Add(aliWallet);
                await db.SaveChangesAsync();

                var approvedTopUp = new TopUpRequest
                {
                    Id = Guid.NewGuid(),
                    DriverId = driver1User.Id,
                    Amount = 1000m,
                    SenderPhone = "03001234561",
                    TransactionId = "EP-9876543210",
                    ScreenshotUrl = null,
                    Status = TopUpRequestStatus.Approved,
                    AdminNote = "Verified in EasyPaisa account.",
                    CreatedAt = DateTime.UtcNow.AddDays(-2),
                    ReviewedAt = DateTime.UtcNow.AddDays(-2),
                    ReviewedByAdminId = adminUserObj?.Id
                };
                db.TopUpRequests.Add(approvedTopUp);

                db.DriverWalletTransactions.Add(new DriverWalletTransaction
                {
                    Id = Guid.NewGuid(),
                    DriverId = driver1User.Id,
                    Type = DriverWalletTransactionType.TopUp,
                    Amount = 1000m,
                    BalanceAfter = 1028m,
                    Reference = approvedTopUp.Id.ToString(),
                    Description = "EasyPaisa Top-Up #EP-9876543210 approved",
                    CreatedAt = DateTime.UtcNow.AddDays(-2)
                });

                db.DriverWalletTransactions.AddRange(
                    new DriverWalletTransaction
                    {
                        Id = Guid.NewGuid(),
                        DriverId = driver1User.Id,
                        Type = DriverWalletTransactionType.Commission,
                        Amount = -9m,
                        BalanceAfter = 1019m,
                        Description = "Platform fee 5% · Faizabad → F-10 · −PKR 9",
                        CreatedAt = DateTime.UtcNow.AddDays(-1)
                    },
                    new DriverWalletTransaction
                    {
                        Id = Guid.NewGuid(),
                        DriverId = driver1User.Id,
                        Type = DriverWalletTransactionType.Commission,
                        Amount = -10m,
                        BalanceAfter = 1009m,
                        Description = "Platform fee 5% · I-8 → Blue Area · −PKR 10",
                        CreatedAt = DateTime.UtcNow.AddHours(-12)
                    },
                    new DriverWalletTransaction
                    {
                        Id = Guid.NewGuid(),
                        DriverId = driver1User.Id,
                        Type = DriverWalletTransactionType.Commission,
                        Amount = -9m,
                        BalanceAfter = 1000m,
                        Description = "Platform fee 5% · Saddar → Zero Point · −PKR 9",
                        CreatedAt = DateTime.UtcNow.AddHours(-2)
                    }
                );
                await db.SaveChangesAsync();
            }
        }

        if (driver2User != null)
        {
            var ahmadWallet = await db.DriverWallets.FirstOrDefaultAsync(w => w.DriverId == driver2User.Id);
            if (ahmadWallet == null)
            {
                ahmadWallet = new DriverWallet
                {
                    Id = Guid.NewGuid(),
                    DriverId = driver2User.Id,
                    Balance = 0m,
                    TotalCommissionPaid = 0m,
                    UpdatedAt = DateTime.UtcNow
                };
                db.DriverWallets.Add(ahmadWallet);
                await db.SaveChangesAsync();
            }

            if (!await db.TopUpRequests.AnyAsync(r => r.Status == TopUpRequestStatus.Pending))
            {
                db.TopUpRequests.Add(new TopUpRequest
                {
                    Id = Guid.NewGuid(),
                    DriverId = driver2User.Id,
                    Amount = 500m,
                    SenderPhone = "03001234562",
                    TransactionId = "EP-4455667788",
                    Status = TopUpRequestStatus.Pending,
                    CreatedAt = DateTime.UtcNow.AddMinutes(-25)
                });
                await db.SaveChangesAsync();
            }
        }

        // 13. Seed Driver Trips & Matching Edge Cases (Development flag)
        await SeedDriverTripsAndEdgeCasesAsync(db);

        // 14. Seed Admin Panel Roles, Reports, Support SLA, Resolved SOS & Audit Log (Development)
        await SeedAdminPanelDataAsync(db);

        // 15. Clean up any invalid DriverProfiles attached to Admin users or duplicate UserIds
        var allProfiles = await db.DriverProfiles
            .Include(p => p.User)
                .ThenInclude(u => u.UserRoles)
                    .ThenInclude(ur => ur.Role)
            .Where(p => !p.IsDeleted)
            .OrderByDescending(p => p.UpdatedAt ?? p.CreatedAt)
            .ToListAsync();
        var seenProfileUsers = new HashSet<Guid>();
        var cleaned = 0;
        foreach (var p in allProfiles)
        {
            var roles = p.User?.UserRoles.Where(ur => !ur.IsDeleted && ur.Role != null).Select(ur => ur.Role.Name).ToList() ?? new List<string>();
            bool isAdminNonDriver = p.User == null || p.User.AdminLevel != null ||
                                    roles.Contains("Admin", StringComparer.OrdinalIgnoreCase) ||
                                    !roles.Contains("Driver", StringComparer.OrdinalIgnoreCase);
            if (isAdminNonDriver || !seenProfileUsers.Add(p.UserId))
            {
                p.IsAvailable = false;
                p.IsDeleted = true;
                p.UpdatedAt = DateTime.UtcNow;
                cleaned++;
            }
        }
        if (cleaned > 0)
            await db.SaveChangesAsync();

        var logger = scope.ServiceProvider.GetService<ILoggerFactory>()?.CreateLogger("DbInitializer");
        logger?.LogInformation(
            "Seed ready — Default Test Accounts | Passenger 1: passenger@rideshare.pk / Passenger@123 (Fatima Noor) | Passenger 2: ali.passenger@rideshare.pk / Passenger@123 (Ali Raza) | Driver: kamil@rideshare.pk / Driver@123 (Kamil Khan, White Suzuki Alto BRV050, 4 seats, 4.92 rating, PKR 500 wallet) | Super Admin: admin@rideshare.pk / Admin@123");
    }

    private static async Task<User> EnsureDriverAsync(RideSharingDbContext db, string email, string first, string last, string phone, Gender gender, Guid driverRoleId)
    {
        var driver = await db.Users.FirstOrDefaultAsync(u => u.Email == email);
        if (driver == null)
        {
            driver = new User
            {
                FirstName = first,
                LastName = last,
                Email = email,
                PhoneNumber = phone,
                PhoneVerified = true,
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("Driver@123"),
                Gender = gender,
                IsVerified = true,
                IsActive = true,
                CreatedAt = DateTime.UtcNow.AddDays(-60)
            };
            db.Users.Add(driver);
            db.UserRoles.Add(new UserRole { UserId = driver.Id, RoleId = driverRoleId, CreatedAt = DateTime.UtcNow });

            db.DriverProfiles.Add(new DriverProfile
            {
                UserId = driver.Id,
                LicenseNumber = $"ISB-{phone[^4..]}",
                YearsOfExperience = 4,
                VerificationStatus = VerificationStatus.Verified,
                IsAvailable = true,
                AllowedGender = GenderPreference.Any,
                AverageRating = 4.8m,
                TotalRidesCompleted = 35,
                CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
        }
        else
        {
            if (!await db.UserRoles.AnyAsync(ur => ur.UserId == driver.Id && ur.RoleId == driverRoleId))
            {
                db.UserRoles.Add(new UserRole { UserId = driver.Id, RoleId = driverRoleId, CreatedAt = DateTime.UtcNow });
                await db.SaveChangesAsync();
            }
        }
        return driver;
    }

    private static async Task<Vehicle> EnsureVehicleAsync(RideSharingDbContext db, Guid driverId, Guid vehicleTypeId, string make, string model, string regNum, string color, int seats)
    {
        var veh = await db.Vehicles.FirstOrDefaultAsync(v => v.RegistrationNumber == regNum);
        if (veh == null)
        {
            veh = new Vehicle
            {
                DriverId = driverId,
                VehicleTypeId = vehicleTypeId,
                Make = make,
                Model = model,
                RegistrationNumber = regNum,
                Color = color,
                SeatingCapacity = seats,
                IsActive = true,
                CreatedAt = DateTime.UtcNow
            };
            db.Vehicles.Add(veh);
            await db.SaveChangesAsync();
        }
        return veh;
    }

    private static async Task SeedDriverTripsAndEdgeCasesAsync(RideSharingDbContext db)
    {
        var driver1 = await db.Users.FirstOrDefaultAsync(u => u.Email == "driver1@rideshare.pk");
        if (driver1 == null) return;

        var vehicle = await db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == driver1.Id && !v.IsDeleted);
        if (vehicle == null) return;

        // Ensure vehicle has TotalSeats = 4
        vehicle.SeatingCapacity = 4;

        // Ensure driver1 has active trip: Faizabad -> Khanna Pul via Islamabad Expressway
        var activeTrip = await db.DriverTrips.FirstOrDefaultAsync(t => t.DriverId == driver1.Id && (t.Status == DriverTripStatus.Active || t.Status == DriverTripStatus.InProgress) && !t.IsDeleted);
        var coords = new List<double[]>
        {
            new[] { 73.0844, 33.6625 }, // Faizabad
            new[] { 73.0900, 33.6550 }, // I-8
            new[] { 73.1020, 33.6400 }, // Sohan
            new[] { 73.1130, 33.6280 }, // Kurri Road
            new[] { 73.1250, 33.6120 }  // Khanna Pul
        };

        if (activeTrip == null)
        {
            activeTrip = new DriverTrip
            {
                Id = Guid.NewGuid(),
                DriverId = driver1.Id,
                VehicleId = vehicle.Id,
                SourceAddress = "Faizabad Interchange, Islamabad",
                SourceLatitude = 33.6625m,
                SourceLongitude = 73.0844m,
                DestinationAddress = "Khanna Pul, Islamabad Expressway",
                DestinationLatitude = 33.6120m,
                DestinationLongitude = 73.1250m,
                ViaRoads = "[\"Islamabad Expressway\"]",
                RouteGeometry = JsonSerializer.Serialize(coords),
                DistanceKm = 7.2,
                DurationMin = 14,
                DepartureTime = DateTime.UtcNow.AddMinutes(15),
                TotalSeats = 4,
                PassengerGenderPreference = PassengerGenderPreference.Anyone,
                Status = DriverTripStatus.Active,
                CreatedAt = DateTime.UtcNow
            };
            db.DriverTrips.Add(activeTrip);
        }
        else
        {
            // Keep active trip departure time fresh for development testing without overwriting saved route geometry
            activeTrip.DepartureTime = DateTime.UtcNow.AddMinutes(15);
            activeTrip.Status = DriverTripStatus.Active;
        }
        await db.SaveChangesAsync();

        var passengerRole = await db.Roles.FirstOrDefaultAsync(r => r.Name == "Passenger");
        var roleId = passengerRole?.Id ?? Guid.NewGuid();

        async Task<User> EnsurePassenger(string email, string first, string last, Gender gender)
        {
            var u = await db.Users.FirstOrDefaultAsync(x => x.Email == email);
            if (u == null)
            {
                u = new User
                {
                    FirstName = first,
                    LastName = last,
                    Email = email,
                    PasswordHash = BCrypt.Net.BCrypt.HashPassword("Passenger@123"),
                    Gender = gender,
                    IsActive = true,
                    IsVerified = true,
                    CreatedAt = DateTime.UtcNow
                };
                db.Users.Add(u);
                db.UserRoles.Add(new UserRole { UserId = u.Id, RoleId = roleId, CreatedAt = DateTime.UtcNow });
                await db.SaveChangesAsync();
            }
            return u;
        }

        var tariq = await EnsurePassenger("tariq.commuter@rideshare.pk", "Tariq", "Mahmood", Gender.Male);
        var hamza = await EnsurePassenger("hamza.parallel@rideshare.pk", "Hamza", "Ali", Gender.Male);
        var usman = await EnsurePassenger("usman.beyond@rideshare.pk", "Usman", "Ghani", Gender.Male);
        var zainab = await EnsurePassenger("zainab.womenonly@rideshare.pk", "Zainab", "Bibi", Gender.Female);

        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var depTime = TimeOnly.FromDateTime(DateTime.UtcNow.AddMinutes(15));

        // Request A: MATCH (Kurri Road -> Khanna Pul along Expressway, 1 seat, departure within 5 min)
        if (!await db.RideRequests.AnyAsync(r => r.UserId == tariq.Id && r.Status == RideRequestStatus.Open && r.SeatsNeeded == 1))
        {
            var rA = new Domain.Entities.Route
            {
                UserId = tariq.Id,
                SourceAddress = "Kurri Road Interchange, Islamabad Expressway",
                SourceLatitude = 33.6280m,
                SourceLongitude = 73.1130m,
                DestinationAddress = "Khanna Pul, Islamabad Expressway",
                DestinationLatitude = 33.6120m,
                DestinationLongitude = 73.1250m,
                DistanceKm = 2.4,
                DurationMinutes = 5,
                PreferredDepartureTime = depTime,
                IsActive = true
            };
            db.Routes.Add(rA);
            await db.SaveChangesAsync();

            db.RideRequests.Add(new RideRequest
            {
                UserId = tariq.Id,
                RouteId = rA.Id,
                TravelDate = today,
                PreferredDepartureTime = depTime,
                SeatsNeeded = 1,
                GenderPreference = GenderPreference.Any,
                Status = RideRequestStatus.Open,
                Notes = "Request A (Matches active trip on Expressway)"
            });
            await db.SaveChangesAsync();
        }
        else
        {
            var reqA = await db.RideRequests.Include(r => r.Route).FirstOrDefaultAsync(r => r.UserId == tariq.Id);
            if (reqA != null)
            {
                reqA.TravelDate = today;
                reqA.PreferredDepartureTime = depTime;
                reqA.Status = RideRequestStatus.Open;
                if (reqA.Route != null)
                {
                    reqA.Route.PreferredDepartureTime = depTime;
                }
                await db.SaveChangesAsync();
            }
        }

        // Request B: PARALLEL ROAD, NO MATCH (Lehtrar Road pickup -> dropoff)
        if (!await db.RideRequests.AnyAsync(r => r.UserId == hamza.Id && r.Status == RideRequestStatus.Open))
        {
            var rB = new Domain.Entities.Route
            {
                UserId = hamza.Id,
                SourceAddress = "Al-Huda Chowk, Lehtrar Road",
                SourceLatitude = 33.6450m,
                SourceLongitude = 73.1450m,
                DestinationAddress = "Tarlai Kalan, Lehtrar Road",
                DestinationLatitude = 33.6200m,
                DestinationLongitude = 73.1600m,
                DistanceKm = 3.5,
                DurationMinutes = 8,
                PreferredDepartureTime = depTime,
                IsActive = true
            };
            db.Routes.Add(rB);
            await db.SaveChangesAsync();

            db.RideRequests.Add(new RideRequest
            {
                UserId = hamza.Id,
                RouteId = rB.Id,
                TravelDate = today,
                PreferredDepartureTime = depTime,
                SeatsNeeded = 1,
                GenderPreference = GenderPreference.Any,
                Status = RideRequestStatus.Open,
                Notes = "Request B (Parallel road - Lehtrar Road)"
            });
            await db.SaveChangesAsync();
        }

        // Request C: BEYOND END, NO MATCH (Faizabad -> T-Chowk Rawat)
        if (!await db.RideRequests.AnyAsync(r => r.UserId == usman.Id && r.Status == RideRequestStatus.Open))
        {
            var rC = new Domain.Entities.Route
            {
                UserId = usman.Id,
                SourceAddress = "Faizabad Interchange, Islamabad",
                SourceLatitude = 33.6625m,
                SourceLongitude = 73.0844m,
                DestinationAddress = "T-Chowk, G.T Road / Rawat",
                DestinationLatitude = 33.5150m,
                DestinationLongitude = 73.1950m,
                DistanceKm = 18.0,
                DurationMinutes = 25,
                PreferredDepartureTime = depTime,
                IsActive = true
            };
            db.Routes.Add(rC);
            await db.SaveChangesAsync();

            db.RideRequests.Add(new RideRequest
            {
                UserId = usman.Id,
                RouteId = rC.Id,
                TravelDate = today,
                PreferredDepartureTime = depTime,
                SeatsNeeded = 1,
                GenderPreference = GenderPreference.Any,
                Status = RideRequestStatus.Open,
                Notes = "Request C (Destination beyond trip end)"
            });
            await db.SaveChangesAsync();
        }

        // Request E: WRONG GENDER, NO MATCH (Women-only request for male driver)
        if (!await db.RideRequests.AnyAsync(r => r.UserId == zainab.Id && r.Status == RideRequestStatus.Open))
        {
            var rE = new Domain.Entities.Route
            {
                UserId = zainab.Id,
                SourceAddress = "Kurri Road Interchange, Islamabad Expressway",
                SourceLatitude = 33.6280m,
                SourceLongitude = 73.1130m,
                DestinationAddress = "Khanna Pul, Islamabad Expressway",
                DestinationLatitude = 33.6120m,
                DestinationLongitude = 73.1250m,
                DistanceKm = 2.4,
                DurationMinutes = 5,
                PreferredDepartureTime = depTime,
                IsActive = true
            };
            db.Routes.Add(rE);
            await db.SaveChangesAsync();

            db.RideRequests.Add(new RideRequest
            {
                UserId = zainab.Id,
                RouteId = rE.Id,
                TravelDate = today,
                PreferredDepartureTime = depTime,
                SeatsNeeded = 1,
                GenderPreference = GenderPreference.WomenOnly,
                Status = RideRequestStatus.Open,
                Notes = "Request E (Women-only driver required)"
            });
            await db.SaveChangesAsync();
        }

        var bilal = await EnsurePassenger("bilal.behind@rideshare.pk", "Bilal", "Khan", Gender.Male);
        var farhan = await EnsurePassenger("farhan.excessseats@rideshare.pk", "Farhan", "Raza", Gender.Male);

        // Request D: BEHIND START / BACKTRACKING REQUIRED (Zero Point -> Faizabad)
        if (!await db.RideRequests.AnyAsync(r => r.UserId == bilal.Id && r.Status == RideRequestStatus.Open))
        {
            var rD = new Domain.Entities.Route
            {
                UserId = bilal.Id,
                SourceAddress = "Zero Point Interchange, Islamabad",
                SourceLatitude = 33.6931m,
                SourceLongitude = 73.0683m,
                DestinationAddress = "Faizabad Interchange, Islamabad",
                DestinationLatitude = 33.6625m,
                DestinationLongitude = 73.0844m,
                DistanceKm = 4.2,
                DurationMinutes = 7,
                PreferredDepartureTime = depTime,
                IsActive = true
            };
            db.Routes.Add(rD);
            await db.SaveChangesAsync();

            db.RideRequests.Add(new RideRequest
            {
                UserId = bilal.Id,
                RouteId = rD.Id,
                TravelDate = today,
                PreferredDepartureTime = depTime,
                SeatsNeeded = 1,
                GenderPreference = GenderPreference.Any,
                Status = RideRequestStatus.Open,
                Notes = "Request D (Pickup behind trip origin - backtracking)"
            });
            await db.SaveChangesAsync();
        }

        // Request F: SEATS INSUFFICIENT (5 seats needed when vehicle has 4)
        if (!await db.RideRequests.AnyAsync(r => r.UserId == farhan.Id && r.Status == RideRequestStatus.Open))
        {
            var rF = new Domain.Entities.Route
            {
                UserId = farhan.Id,
                SourceAddress = "Kurri Road Interchange, Islamabad Expressway",
                SourceLatitude = 33.6280m,
                SourceLongitude = 73.1130m,
                DestinationAddress = "Khanna Pul, Islamabad Expressway",
                DestinationLatitude = 33.6120m,
                DestinationLongitude = 73.1250m,
                DistanceKm = 2.4,
                DurationMinutes = 5,
                PreferredDepartureTime = depTime,
                IsActive = true
            };
            db.Routes.Add(rF);
            await db.SaveChangesAsync();

            db.RideRequests.Add(new RideRequest
            {
                UserId = farhan.Id,
                RouteId = rF.Id,
                TravelDate = today,
                PreferredDepartureTime = depTime,
                SeatsNeeded = 5,
                GenderPreference = GenderPreference.Any,
                Status = RideRequestStatus.Open,
                Notes = "Request F (5 seats needed when 4 seats max)"
            });
            await db.SaveChangesAsync();
        }
    }

    private static async Task SeedAdminPanelDataAsync(RideSharingDbContext db)
    {
        var adminRole = await db.Roles.FirstOrDefaultAsync(r => r.Name == "Admin");
        if (adminRole == null) return;

        // 1. Seed Ops Admin (SubAdmin) & SupportAgent accounts
        if (!await db.Users.AnyAsync(u => u.Email == "opsadmin@rideshare.pk"))
        {
            var opsAdmin = new User
            {
                Id = Guid.NewGuid(),
                FirstName = "Usman",
                LastName = "Operations",
                Email = "opsadmin@rideshare.pk",
                PhoneNumber = "03009990001",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("Admin@123"),
                Gender = Gender.Male,
                City = "Islamabad",
                IsVerified = true,
                IsActive = true,
                AdminLevel = AdminLevel.SubAdmin,
                AllowedModulesJson = "[\"live_operations\",\"passengers\",\"drivers\",\"rides_dispatch\",\"sos_command\",\"support_faq\",\"payments_commission\",\"wallets_topups\",\"reviews_reports\",\"insights\",\"broadcast\"]",
                CreatedAt = DateTime.UtcNow.AddDays(-20)
            };
            db.Users.Add(opsAdmin);
            db.UserRoles.Add(new UserRole { Id = Guid.NewGuid(), UserId = opsAdmin.Id, RoleId = adminRole.Id, CreatedAt = DateTime.UtcNow });
        }

        if (!await db.Users.AnyAsync(u => u.Email == "support@rideshare.pk"))
        {
            var supportAgent = new User
            {
                Id = Guid.NewGuid(),
                FirstName = "Ayesha",
                LastName = "Support",
                Email = "support@rideshare.pk",
                PhoneNumber = "03009990002",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("Admin@123"),
                Gender = Gender.Female,
                City = "Rawalpindi",
                IsVerified = true,
                IsActive = true,
                AdminLevel = AdminLevel.SupportAgent,
                AllowedModulesJson = "[\"support_faq\",\"passengers\",\"reviews_reports\"]",
                CreatedAt = DateTime.UtcNow.AddDays(-15)
            };
            db.Users.Add(supportAgent);
            db.UserRoles.Add(new UserRole { Id = Guid.NewGuid(), UserId = supportAgent.Id, RoleId = adminRole.Id, CreatedAt = DateTime.UtcNow });
        }
        await db.SaveChangesAsync();

        var superAdmin = await db.Users.FirstOrDefaultAsync(u => u.Email == "admin@rideshare.pk");
        var anyPassenger = await db.Users.FirstOrDefaultAsync(u => u.UserRoles.Any(ur => ur.Role.Name == "Passenger") && !u.IsDeleted);
        var anyDriver = await db.DriverProfiles.FirstOrDefaultAsync(d => !d.IsDeleted);
        var anyRide = await db.Rides.FirstOrDefaultAsync(r => !r.IsDeleted);

        // 2. Seed sample Reports
        if (!await db.Reports.AnyAsync() && anyPassenger != null && anyDriver != null)
        {
            db.Reports.AddRange(
                new Report
                {
                    ReporterUserId = anyPassenger.Id,
                    TargetType = "Ride",
                    TargetId = anyRide?.Id ?? anyDriver.UserId,
                    RideId = anyRide?.Id,
                    Category = "Late pickup",
                    Description = "Driver arrived 15 minutes after scheduled departure window at Faizabad.",
                    Status = "New",
                    CreatedAt = DateTime.UtcNow.AddHours(-6)
                },
                new Report
                {
                    ReporterUserId = anyPassenger.Id,
                    TargetType = "User",
                    TargetId = anyDriver.UserId,
                    Category = "Fare dispute",
                    Description = "Requested clarification on shared seat discount calculation.",
                    Status = "InProgress",
                    AssignedAdminId = superAdmin?.Id,
                    CreatedAt = DateTime.UtcNow.AddDays(-1)
                }
            );
            await db.SaveChangesAsync();
        }

        // 3. Seed an overdue (>24h) support ticket for SLA demonstration
        if (!await db.SupportMessages.AnyAsync(m => m.Subject == "Wallet top-up receipt verification") && anyPassenger != null)
        {
            db.SupportMessages.Add(new SupportMessage
            {
                UserId = anyPassenger.Id,
                UserName = $"{anyPassenger.FirstName} {anyPassenger.LastName}".Trim(),
                UserPhone = anyPassenger.PhoneNumber ?? "03001234567",
                UserEmail = anyPassenger.Email,
                Subject = "Wallet top-up receipt verification",
                Message = "I uploaded my EasyPaisa receipt yesterday morning; please confirm when balance updates.",
                Status = "New",
                CreatedAt = DateTime.UtcNow.AddHours(-29)
            });
            await db.SaveChangesAsync();
        }

        // 4. Seed a resolved SOS alert for history
        if (!await db.SosAlerts.AnyAsync(s => s.Status == "Resolved") && anyPassenger != null)
        {
            db.SosAlerts.Add(new SosAlert
            {
                UserId = anyPassenger.Id,
                UserName = $"{anyPassenger.FirstName} {anyPassenger.LastName}".Trim(),
                UserPhone = anyPassenger.PhoneNumber ?? "03001234567",
                UserRole = "Passenger",
                RideId = anyRide?.Id,
                InitialLatitude = 33.6844,
                InitialLongitude = 73.0479,
                Status = "Resolved",
                TriggeredAt = DateTime.UtcNow.AddDays(-2),
                AcknowledgedAt = DateTime.UtcNow.AddDays(-2).AddMinutes(1),
                ResolvedAt = DateTime.UtcNow.AddDays(-2).AddMinutes(12),
                ResolvedByAdminId = superAdmin?.Id,
                ResolutionNotes = "Confirmed passenger safe via phone call; minor flat tire resolved."
            });
            await db.SaveChangesAsync();
        }

        // 5. Seed initial immutable AuditLog entries
        if (!await db.AuditLogs.AnyAsync() && superAdmin != null)
        {
            db.AuditLogs.AddRange(
                new AuditLog
                {
                    ActorUserId = superAdmin.Id,
                    ActorName = "Super Admin",
                    ActorRole = "SuperAdmin",
                    Action = "SeedPlatformSettings",
                    Module = "system_settings",
                    TargetType = "SystemSettings",
                    TargetLabel = "Default Fare & Commission",
                    AfterJson = "{\"commissionPercent\":5,\"minFarePkr\":80}",
                    Reason = "Initial platform configuration",
                    IpAddress = "127.0.0.1",
                    CreatedAt = DateTime.UtcNow.AddDays(-3)
                },
                new AuditLog
                {
                    ActorUserId = superAdmin.Id,
                    ActorName = "Super Admin",
                    ActorRole = "SuperAdmin",
                    Action = "CreateAdmin",
                    Module = "team",
                    TargetType = "AdminUser",
                    TargetLabel = "support@rideshare.pk",
                    AfterJson = "{\"adminLevel\":\"SupportAgent\"}",
                    Reason = "Support desk onboarding",
                    IpAddress = "127.0.0.1",
                    CreatedAt = DateTime.UtcNow.AddDays(-1)
                }
            );
            await db.SaveChangesAsync();
        }

        // 6. Ensure Ali Raza (Male Passenger) + Kamil Khan rich wallet/ledger/feedback seed
        var paxRole = await db.Roles.FirstOrDefaultAsync(r => r.Name == "Passenger");
        var ali = await db.Users.FirstOrDefaultAsync(u => u.Email == "ali.passenger@rideshare.pk");
        if (ali == null && paxRole != null)
        {
            ali = new User
            {
                Id = Guid.NewGuid(),
                FirstName = "Ali",
                LastName = "Raza",
                Email = "ali.passenger@rideshare.pk",
                PhoneNumber = "03005551234",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("Passenger@123"),
                Gender = Gender.Male,
                City = "Islamabad",
                HomeArea = "I-8 Markaz, Islamabad",
                WorkArea = "F-10 Markaz, Islamabad",
                IsVerified = true,
                IsActive = true,
                CreatedAt = DateTime.UtcNow.AddDays(-18)
            };
            db.Users.Add(ali);
            db.UserRoles.Add(new UserRole { Id = Guid.NewGuid(), UserId = ali.Id, RoleId = paxRole.Id, CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }

        var kamil = await db.Users.FirstOrDefaultAsync(u => u.Email == "kamil@rideshare.pk");
        if (kamil != null)
        {
            var kp = await db.DriverProfiles.FirstOrDefaultAsync(p => p.UserId == kamil.Id);
            if (kp != null)
            {
                kp.AverageRating = 4.92m;
                kp.LicenseNumber ??= "ISB-DL-88412";
                kp.TotalRidesCompleted = Math.Max(kp.TotalRidesCompleted, 4);
            }

            var kw = await db.DriverWallets.FirstOrDefaultAsync(w => w.DriverId == kamil.Id);
            if (kw == null)
            {
                kw = new DriverWallet { Id = Guid.NewGuid(), DriverId = kamil.Id, Balance = 500m, CreatedAt = DateTime.UtcNow.AddDays(-14) };
                db.DriverWallets.Add(kw);
                await db.SaveChangesAsync();
            }

            if (!await db.TopUpRequests.AnyAsync(t => t.DriverId == kamil.Id && t.Status == TopUpRequestStatus.Approved))
            {
                db.TopUpRequests.Add(new TopUpRequest
                {
                    Id = Guid.NewGuid(),
                    DriverId = kamil.Id,
                    Amount = 500m,
                    SenderPhone = "03001234565",
                    TransactionId = "EP-9988776655",
                    Status = TopUpRequestStatus.Approved,
                    ReviewedAt = DateTime.UtcNow.AddDays(-7),
                    ReviewedByAdminId = superAdmin?.Id,
                    CreatedAt = DateTime.UtcNow.AddDays(-7)
                });
            }

            if (!await db.DriverWalletTransactions.AnyAsync(t => t.DriverWalletId == kw.Id))
            {
                db.DriverWalletTransactions.AddRange(
                    new DriverWalletTransaction { Id = Guid.NewGuid(), DriverWalletId = kw.Id, Type = DriverWalletTransactionType.TopUp, Amount = 500m, BalanceAfter = 540m, Description = "Approved EasyPaisa top-up (EP-9988776655)", CreatedAt = DateTime.UtcNow.AddDays(-7) },
                    new DriverWalletTransaction { Id = Guid.NewGuid(), DriverWalletId = kw.Id, Type = DriverWalletTransactionType.Commission, Amount = -10m, BalanceAfter = 530m, Description = "5% platform fee — Faizabad to I-8 Markaz", CreatedAt = DateTime.UtcNow.AddDays(-5) },
                    new DriverWalletTransaction { Id = Guid.NewGuid(), DriverWalletId = kw.Id, Type = DriverWalletTransactionType.Commission, Amount = -10m, BalanceAfter = 520m, Description = "5% platform fee — I-8 Markaz to Blue Area", CreatedAt = DateTime.UtcNow.AddDays(-4) },
                    new DriverWalletTransaction { Id = Guid.NewGuid(), DriverWalletId = kw.Id, Type = DriverWalletTransactionType.Commission, Amount = -10m, BalanceAfter = 510m, Description = "5% platform fee — Taramri to Barakahu", CreatedAt = DateTime.UtcNow.AddDays(-2) },
                    new DriverWalletTransaction { Id = Guid.NewGuid(), DriverWalletId = kw.Id, Type = DriverWalletTransactionType.Commission, Amount = -10m, BalanceAfter = 500m, Description = "5% platform fee — Khanna Pul to F-10 Markaz", CreatedAt = DateTime.UtcNow.AddDays(-1) }
                );
            }

            if (!await db.Ratings.AnyAsync(r => r.ToUserId == kamil.Id) && anyPassenger != null && anyRide != null)
            {
                db.Ratings.AddRange(
                    new Rating { Id = Guid.NewGuid(), RideId = anyRide.Id, FromUserId = anyPassenger.Id, ToUserId = kamil.Id, Stars = 5, Review = "Very punctual, clean Suzuki Alto, and smooth drive on Islamabad Expressway.", CreatedAt = DateTime.UtcNow.AddDays(-3) },
                    new Rating { Id = Guid.NewGuid(), RideId = anyRide.Id, FromUserId = ali?.Id ?? anyPassenger.Id, ToUserId = kamil.Id, Stars = 5, Review = "Polite driver, safe speed, and exact pickup timing at Faizabad.", CreatedAt = DateTime.UtcNow.AddDays(-1) }
                );
            }

            // Ensure Kamil Khan has 4 past completed rides for /driver/my-rides
            var kamilCompletedCount = await db.Rides.CountAsync(r =>
                r.Status == RideStatus.Completed &&
                !r.IsDeleted &&
                r.Participants.Any(p => p.UserId == kamil.Id && p.Role == ParticipantRole.Driver && !p.IsDeleted));

            if (kamilCompletedCount < 4)
            {
                var kamilVehicle = await db.Vehicles.FirstOrDefaultAsync(v => v.DriverId == kamil.Id && !v.IsDeleted);
                var riderUser = ali ?? anyPassenger;
                if (kamilVehicle != null && riderUser != null)
                {
                    var kamilSeedTrips = new[]
                    {
                        new { Src = "Faizabad Interchange, Islamabad", SrcLat = 33.6625m, SrcLng = 73.0844m, Dst = "I-8 Markaz, Islamabad", DstLat = 33.6685m, DstLng = 73.0748m, Km = 4.2, Fare = 200m, DaysAgo = 5 },
                        new { Src = "I-8 Markaz, Islamabad", SrcLat = 33.6685m, SrcLng = 73.0748m, Dst = "Blue Area, Islamabad", DstLat = 33.7077m, DstLng = 73.0501m, Km = 6.1, Fare = 200m, DaysAgo = 4 },
                        new { Src = "Taramri Chowk, Islamabad", SrcLat = 33.6494m, SrcLng = 73.1538m, Dst = "Barakahu, Islamabad", DstLat = 33.7436m, DstLng = 73.1920m, Km = 8.0, Fare = 200m, DaysAgo = 2 },
                        new { Src = "Khanna Pul, Islamabad", SrcLat = 33.6285m, SrcLng = 73.1128m, Dst = "F-10 Markaz, Islamabad", DstLat = 33.6934m, DstLng = 73.0135m, Km = 10.4, Fare = 200m, DaysAgo = 1 }
                    };

                    for (int idx = kamilCompletedCount; idx < kamilSeedTrips.Length; idx++)
                    {
                        var t = kamilSeedTrips[idx];
                        var ts = DateTime.UtcNow.AddDays(-t.DaysAgo);
                        var kRoute = new Route
                        {
                            Id = Guid.NewGuid(),
                            UserId = kamil.Id,
                            SourceAddress = t.Src,
                            SourceLatitude = t.SrcLat,
                            SourceLongitude = t.SrcLng,
                            DestinationAddress = t.Dst,
                            DestinationLatitude = t.DstLat,
                            DestinationLongitude = t.DstLng,
                            DistanceKm = t.Km,
                            PreferredDepartureTime = TimeOnly.FromDateTime(ts),
                            IsDriverRoute = true,
                            AvailableSeats = 4,
                            CreatedAt = ts
                        };
                        db.Routes.Add(kRoute);

                        var kRideId = Guid.NewGuid();
                        var kRide = new Ride
                        {
                            Id = kRideId,
                            RouteId = kRoute.Id,
                            VehicleId = kamilVehicle.Id,
                            TravelDate = DateOnly.FromDateTime(ts),
                            ScheduledDepartureTime = TimeOnly.FromDateTime(ts),
                            Status = RideStatus.Completed,
                            DistanceKm = (decimal)t.Km,
                            FareAmount = t.Fare,
                            Notes = "PaymentMethod:Cash",
                            ConfirmedAt = ts.AddMinutes(2),
                            StartedAt = ts.AddMinutes(5),
                            CompletedAt = ts.AddMinutes(25),
                            CreatedAt = ts,
                            Participants = new List<RideParticipant>
                            {
                                new() { Id = Guid.NewGuid(), RideId = kRideId, UserId = kamil.Id, Role = ParticipantRole.Driver, HasConfirmed = true, CreatedAt = ts },
                                new() { Id = Guid.NewGuid(), RideId = kRideId, UserId = riderUser.Id, Role = ParticipantRole.Passenger, HasConfirmed = true, CreatedAt = ts }
                            }
                        };
                        db.Rides.Add(kRide);

                        db.Payments.Add(new Payment
                        {
                            Id = Guid.NewGuid(),
                            RideId = kRideId,
                            PayerUserId = riderUser.Id,
                            PayeeUserId = kamil.Id,
                            Amount = t.Fare,
                            BaseFare = 30m,
                            DistanceFare = t.Fare - 30m,
                            Currency = "PKR",
                            Method = PaymentMethodType.Cash,
                            Status = PaymentStatus.Completed,
                            CompletedAt = ts.AddMinutes(25),
                            CreatedAt = ts
                        });
                    }
                }
            }

            await db.SaveChangesAsync();
        }
    }
}

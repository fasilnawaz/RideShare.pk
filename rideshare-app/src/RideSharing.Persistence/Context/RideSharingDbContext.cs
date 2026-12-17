using Microsoft.EntityFrameworkCore;
using RideSharing.Domain.Entities;
using RideSharing.Persistence.Mongo;

namespace RideSharing.Persistence.Context;

public class RideSharingDbContext : DbContext
{
    private readonly MongoStore? _mongoStore;

    public RideSharingDbContext(DbContextOptions<RideSharingDbContext> options, MongoStore? mongoStore = null)
        : base(options)
    {
        _mongoStore = mongoStore;
    }

    /// <summary>When true (default) every SaveChanges is written to MongoDB.</summary>
    internal bool MongoSyncEnabled { get; set; } = true;

    public DbSet<User> Users => Set<User>();
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<UserRole> UserRoles => Set<UserRole>();
    public DbSet<Institution> Institutions => Set<Institution>();
    public DbSet<VehicleType> VehicleTypes => Set<VehicleType>();
    public DbSet<Vehicle> Vehicles => Set<Vehicle>();
    public DbSet<Route> Routes => Set<Route>();
    public DbSet<RideSchedule> RideSchedules => Set<RideSchedule>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<DriverProfile> DriverProfiles => Set<DriverProfile>();
    public DbSet<RideRequest> RideRequests => Set<RideRequest>();
    public DbSet<RideMatch> RideMatches => Set<RideMatch>();
    public DbSet<Ride> Rides => Set<Ride>();
    public DbSet<RideParticipant> RideParticipants => Set<RideParticipant>();
    public DbSet<RideHistory> RideHistories => Set<RideHistory>();
    public DbSet<UserLocation> UserLocations => Set<UserLocation>();
    public DbSet<ChatMessage> ChatMessages => Set<ChatMessage>();
    public DbSet<AppNotification> Notifications => Set<AppNotification>();
    public DbSet<Wallet> Wallets => Set<Wallet>();
    public DbSet<WalletTransaction> WalletTransactions => Set<WalletTransaction>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Rating> Ratings => Set<Rating>();
    public DbSet<EmergencyContact> EmergencyContacts => Set<EmergencyContact>();
    public DbSet<EmergencyAlert> EmergencyAlerts => Set<EmergencyAlert>();
    public DbSet<MessageRequest> MessageRequests => Set<MessageRequest>();

    // Phase 13 — verification
    public DbSet<VerificationRequest> VerificationRequests => Set<VerificationRequest>();
    public DbSet<DriverDocument> DriverDocuments => Set<DriverDocument>();
    public DbSet<FareSettings> FareSettings => Set<FareSettings>();

    // Support and SOS
    public DbSet<SupportMessage> SupportMessages => Set<SupportMessage>();
    public DbSet<SosAlert> SosAlerts => Set<SosAlert>();
    public DbSet<SosLocationPing> SosLocationPings => Set<SosLocationPing>();
    public DbSet<SystemSettings> SystemSettings => Set<SystemSettings>();
    public DbSet<FaqItem> FaqItems => Set<FaqItem>();

    // Driver Wallet, Top-ups & Platform Settings
    public DbSet<DriverWallet> DriverWallets => Set<DriverWallet>();
    public DbSet<DriverWalletTransaction> DriverWalletTransactions => Set<DriverWalletTransaction>();
    public DbSet<TopUpRequest> TopUpRequests => Set<TopUpRequest>();
    public DbSet<PlatformSettings> PlatformSettings => Set<PlatformSettings>();

    // Driver Trips & Route Declarations
    public DbSet<DriverTrip> DriverTrips => Set<DriverTrip>();

    // Admin Panel & Moderation
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<AdminNote> AdminNotes => Set<AdminNote>();
    public DbSet<UserModeration> UserModerations => Set<UserModeration>();
    public DbSet<Report> Reports => Set<Report>();
    public DbSet<Broadcast> Broadcasts => Set<Broadcast>();
    public DbSet<AccountAppeal> AccountAppeals => Set<AccountAppeal>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.ApplyConfigurationsFromAssembly(typeof(RideSharingDbContext).Assembly);

        modelBuilder.Entity<User>().HasIndex(u => u.Email);
        modelBuilder.Entity<User>().HasIndex(u => u.PhoneNumber);
        modelBuilder.Entity<User>().HasIndex(u => u.ModerationStatus);
        modelBuilder.Entity<AuditLog>().HasIndex(a => a.ActorUserId);
        modelBuilder.Entity<AuditLog>().HasIndex(a => a.Module);
        modelBuilder.Entity<AuditLog>().HasIndex(a => a.CreatedAt);
        modelBuilder.Entity<AdminNote>().HasIndex(n => n.TargetId);
        modelBuilder.Entity<UserModeration>().HasIndex(m => m.UserId);
        modelBuilder.Entity<Report>().HasIndex(r => r.Status);
        modelBuilder.Entity<Report>().HasIndex(r => r.TargetId);
        modelBuilder.Entity<Broadcast>().HasIndex(b => b.CreatedAt);

        var carId = Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
        var bikeId = Guid.Parse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");
        var vanId = Guid.Parse("cccccccc-cccc-cccc-cccc-cccccccccccc");

        modelBuilder.Entity<VehicleType>().HasData(
            new VehicleType
            {
                Id = carId,
                Name = "Car",
                Description = "Standard car",
                DefaultSeatingCapacity = 4,
                CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc)
            },
            new VehicleType
            {
                Id = bikeId,
                Name = "Bike",
                Description = "Motorcycle / bike",
                DefaultSeatingCapacity = 1,
                CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc)
            },
            new VehicleType
            {
                Id = vanId,
                Name = "Van",
                Description = "Van / minibus",
                DefaultSeatingCapacity = 8,
                CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc)
            }
        );
    }

    public override Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        foreach (var entry in ChangeTracker.Entries<Domain.Common.BaseEntity>())
        {
            if (entry.State == EntityState.Modified)
            {
                entry.Entity.UpdatedAt = DateTime.UtcNow;
            }
        }

        if (_mongoStore == null || !MongoSyncEnabled)
            return base.SaveChangesAsync(cancellationToken);

        return SaveToMongoAndMemoryAsync(cancellationToken);
    }

    private async Task<int> SaveToMongoAndMemoryAsync(CancellationToken cancellationToken)
    {
        // 1) Persist the changes to MongoDB (durable database) ...
        ChangeTracker.DetectChanges();
        var writes = MongoStore.CapturePendingWrites(this);
        await _mongoStore!.ApplyAsync(writes, cancellationToken);

        // 2) ... then commit them to the in-process query store.
        return await base.SaveChangesAsync(cancellationToken);
    }

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        foreach (var entry in ChangeTracker.Entries<Domain.Common.BaseEntity>())
        {
            if (entry.State == EntityState.Modified)
            {
                entry.Entity.UpdatedAt = DateTime.UtcNow;
            }
        }

        if (_mongoStore != null && MongoSyncEnabled)
        {
            ChangeTracker.DetectChanges();
            _mongoStore.Apply(MongoStore.CapturePendingWrites(this));
        }

        return base.SaveChanges(acceptAllChangesOnSuccess);
    }
}

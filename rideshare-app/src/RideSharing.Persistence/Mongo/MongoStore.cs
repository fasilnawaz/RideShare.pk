using System.Collections;
using System.Globalization;
using System.Reflection;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using MongoDB.Bson;
using MongoDB.Driver;
using RideSharing.Persistence.Context;

namespace RideSharing.Persistence.Mongo;

/// <summary>
/// MongoDB persistence layer for <see cref="RideSharingDbContext"/>.
///
/// How it works:
///  * MongoDB is the real, durable database – every entity type is stored in its own
///    collection (Users, Rides, Routes, Payments, ...).
///  * At startup all collections are loaded into the EF Core in-memory query engine so
///    every existing LINQ query (Include, GroupBy, navigation filters, ...) keeps working
///    exactly as before – no service code had to be rewritten.
///  * Every SaveChanges() first writes the added / modified / deleted entities to MongoDB
///    and only then commits them to the in-process store.
/// </summary>
public sealed class MongoStore
{
    private readonly IMongoDatabase _database;
    private readonly ILogger<MongoStore>? _logger;

    public MongoStore(MongoDbSettings settings, ILogger<MongoStore>? logger = null)
    {
        Settings = settings;
        _logger = logger;
        var client = new MongoClient(settings.ConnectionString);
        _database = client.GetDatabase(settings.DatabaseName);
    }

    public MongoDbSettings Settings { get; }

    public IMongoDatabase Database => _database;

    // ------------------------------------------------------------------
    // Collection naming
    // ------------------------------------------------------------------

    public static string GetCollectionName(IEntityType entityType)
        => entityType.GetTableName() ?? entityType.ClrType.Name;

    private static IEnumerable<IEntityType> PersistableTypes(IModel model)
        => model.GetEntityTypes()
            .Where(t => !t.IsOwned()
                        && t.FindPrimaryKey() != null
                        && !t.HasSharedClrType
                        && t.BaseType == null);

    // ------------------------------------------------------------------
    // Write path (called from RideSharingDbContext.SaveChanges)
    // ------------------------------------------------------------------

    internal sealed record PendingWrite(string Collection, BsonValue Id, BsonDocument? Document);

    internal static List<PendingWrite> CapturePendingWrites(DbContext context)
    {
        var writes = new List<PendingWrite>();

        foreach (var entry in context.ChangeTracker.Entries())
        {
            if (entry.State is not (EntityState.Added or EntityState.Modified or EntityState.Deleted))
                continue;

            var entityType = RootType(entry.Metadata);
            if (entityType.IsOwned() || entityType.FindPrimaryKey() == null)
                continue;

            var collection = GetCollectionName(entityType);
            var id = KeyToBson(entry, entityType);

            writes.Add(entry.State == EntityState.Deleted
                ? new PendingWrite(collection, id, null)
                : new PendingWrite(collection, id, ToDocument(entry, entityType)));
        }

        return writes;
    }

    internal async Task ApplyAsync(IReadOnlyList<PendingWrite> writes, CancellationToken ct)
    {
        if (writes.Count == 0) return;

        foreach (var group in writes.GroupBy(w => w.Collection))
        {
            var models = new List<WriteModel<BsonDocument>>();
            foreach (var w in group)
            {
                var filter = Builders<BsonDocument>.Filter.Eq("_id", w.Id);
                models.Add(w.Document == null
                    ? new DeleteOneModel<BsonDocument>(filter)
                    : new ReplaceOneModel<BsonDocument>(filter, w.Document) { IsUpsert = true });
            }

            await _database.GetCollection<BsonDocument>(group.Key)
                .BulkWriteAsync(models, new BulkWriteOptions { IsOrdered = true }, ct);
        }
    }

    internal void Apply(IReadOnlyList<PendingWrite> writes)
        => ApplyAsync(writes, CancellationToken.None).GetAwaiter().GetResult();

    // ------------------------------------------------------------------
    // Startup: load MongoDB → in-memory query store
    // ------------------------------------------------------------------

    /// <summary>
    /// Loads every MongoDB collection into the in-process store and pushes any seed data
    /// (e.g. default vehicle types) that is not yet in MongoDB.
    /// </summary>
    public static async Task InitializeAsync(IServiceProvider services, CancellationToken ct = default)
    {
        using var scope = services.CreateScope();
        var store = scope.ServiceProvider.GetRequiredService<MongoStore>();
        var db = scope.ServiceProvider.GetRequiredService<RideSharingDbContext>();

        await store.LoadIntoAsync(db, ct);
    }

    private async Task LoadIntoAsync(RideSharingDbContext db, CancellationToken ct)
    {
        // Verify the MongoDB server is reachable (fails fast with a clear message).
        await _database.RunCommandAsync<BsonDocument>(new BsonDocument("ping", 1), cancellationToken: ct);

        db.MongoSyncEnabled = false;
        try
        {
            // Creates the in-memory store and applies HasData() seed rows.
            await db.Database.EnsureCreatedAsync(ct);

            var loadedKeys = new Dictionary<IEntityType, HashSet<string>>();
            var total = 0;

            foreach (var entityType in PersistableTypes(db.Model))
            {
                var keys = new HashSet<string>();
                loadedKeys[entityType] = keys;

                var collection = _database.GetCollection<BsonDocument>(GetCollectionName(entityType));
                var documents = await collection.Find(FilterDefinition<BsonDocument>.Empty).ToListAsync(ct);

                foreach (var doc in documents)
                {
                    var keyValues = KeyFromBson(doc, entityType);
                    keys.Add(KeyString(keyValues));

                    var existing = db.Find(entityType.ClrType, keyValues);
                    if (existing != null)
                    {
                        var existingEntry = db.Entry(existing);
                        ApplyDocument(existingEntry, entityType, doc);
                        if (existingEntry.State == EntityState.Unchanged)
                            existingEntry.State = EntityState.Modified;
                    }
                    else
                    {
                        var instance = CreateInstance(entityType.ClrType);
                        var entry = db.Entry(instance);
                        ApplyDocument(entry, entityType, doc);
                        entry.State = EntityState.Added;
                    }

                    total++;
                }
            }

            await db.SaveChangesAsync(ct);
            db.ChangeTracker.Clear();

            // Push rows that exist in memory (seed data) but not yet in MongoDB.
            var seedWrites = new List<PendingWrite>();
            foreach (var (entityType, keys) in loadedKeys)
            {
                foreach (var entity in QueryAll(db, entityType.ClrType))
                {
                    var entry = db.Entry(entity);
                    var keyValues = entityType.FindPrimaryKey()!.Properties
                        .Select(p => entry.Property(p.Name).CurrentValue).ToArray();
                    if (keys.Contains(KeyString(keyValues))) continue;

                    seedWrites.Add(new PendingWrite(
                        GetCollectionName(entityType),
                        KeyToBson(entry, entityType),
                        ToDocument(entry, entityType)));
                }
            }

            await ApplyAsync(seedWrites, ct);
            db.ChangeTracker.Clear();

            _logger?.LogInformation(
                "MongoDB '{Database}' loaded: {Count} documents, {Seeded} seed documents written.",
                Settings.DatabaseName, total, seedWrites.Count);
        }
        finally
        {
            db.MongoSyncEnabled = true;
        }
    }

    private static readonly MethodInfo SetMethod = typeof(DbContext)
        .GetMethods()
        .Single(m => m.Name == nameof(DbContext.Set) && m.IsGenericMethodDefinition && m.GetParameters().Length == 0);

    private static readonly MethodInfo IgnoreFiltersMethod = typeof(EntityFrameworkQueryableExtensions)
        .GetMethod(nameof(EntityFrameworkQueryableExtensions.IgnoreQueryFilters))!;

    private static IEnumerable<object> QueryAll(DbContext db, Type clrType)
    {
        var set = SetMethod.MakeGenericMethod(clrType).Invoke(db, null)!;
        var query = IgnoreFiltersMethod.MakeGenericMethod(clrType).Invoke(null, new[] { set })!;
        return ((IEnumerable)query).Cast<object>().ToList();
    }

    private static object CreateInstance(Type type)
        => Activator.CreateInstance(type, nonPublic: true)
           ?? throw new InvalidOperationException($"Cannot create instance of {type.Name}.");

    private static IEntityType RootType(IEntityType type)
    {
        while (type.BaseType != null) type = type.BaseType;
        return type;
    }

    // ------------------------------------------------------------------
    // Entity <-> BSON mapping
    // ------------------------------------------------------------------

    private static BsonDocument ToDocument(EntityEntry entry, IEntityType entityType)
    {
        var doc = new BsonDocument { { "_id", KeyToBson(entry, entityType) } };
        var keyProps = entityType.FindPrimaryKey()!.Properties;

        foreach (var property in entry.Metadata.GetProperties())
        {
            if (keyProps.Count == 1 && keyProps.Contains(property)) continue;
            doc[property.Name] = ToBson(entry.Property(property.Name).CurrentValue);
        }

        return doc;
    }

    private static void ApplyDocument(EntityEntry entry, IEntityType entityType, BsonDocument doc)
    {
        var keyProps = entityType.FindPrimaryKey()!.Properties;

        foreach (var property in entry.Metadata.GetProperties())
        {
            BsonValue? value;
            if (keyProps.Count == 1 && keyProps.Contains(property))
            {
                value = doc.GetValue("_id", BsonNull.Value);
            }
            else if (!doc.TryGetValue(property.Name, out value))
            {
                continue; // field not present yet → keep CLR default
            }

            if (keyProps.Contains(property) && entry.State != EntityState.Detached)
                continue; // never change the key of a tracked entity

            entry.Property(property.Name).CurrentValue = FromBson(value, property.ClrType);
        }
    }

    private static BsonValue KeyToBson(EntityEntry entry, IEntityType entityType)
    {
        var keyProps = entityType.FindPrimaryKey()!.Properties;
        if (keyProps.Count == 1)
            return ToBson(entry.Property(keyProps[0].Name).CurrentValue);

        var composite = new BsonDocument();
        foreach (var p in keyProps)
            composite[p.Name] = ToBson(entry.Property(p.Name).CurrentValue);
        return composite;
    }

    private static object?[] KeyFromBson(BsonDocument doc, IEntityType entityType)
    {
        var keyProps = entityType.FindPrimaryKey()!.Properties;
        var id = doc.GetValue("_id", BsonNull.Value);

        if (keyProps.Count == 1)
            return new[] { FromBson(id, keyProps[0].ClrType) };

        var composite = id.IsBsonDocument ? id.AsBsonDocument : doc;
        return keyProps
            .Select(p => FromBson(composite.GetValue(p.Name, BsonNull.Value), p.ClrType))
            .ToArray();
    }

    private static string KeyString(object?[] values)
        => string.Join("|", values.Select(v => Convert.ToString(v, CultureInfo.InvariantCulture)));

    private static BsonValue ToBson(object? value)
    {
        switch (value)
        {
            case null: return BsonNull.Value;
            case Guid g: return new BsonBinaryData(g, GuidRepresentation.Standard);
            case string s: return new BsonString(s);
            case bool b: return BsonBoolean.Create(b);
            case int i: return new BsonInt32(i);
            case long l: return new BsonInt64(l);
            case short sh: return new BsonInt32(sh);
            case byte by: return new BsonInt32(by);
            case double d: return new BsonDouble(d);
            case float f: return new BsonDouble(f);
            case decimal m: return new BsonDecimal128(m);
            case DateTime dt:
                return new BsonDateTime(dt.Kind == DateTimeKind.Unspecified
                    ? DateTime.SpecifyKind(dt, DateTimeKind.Utc)
                    : dt.ToUniversalTime());
            case DateTimeOffset dto: return new BsonDateTime(dto.UtcDateTime);
            case DateOnly d: return new BsonString(d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
            case TimeOnly t: return new BsonString(t.ToString("HH:mm:ss.FFFFFFF", CultureInfo.InvariantCulture));
            case TimeSpan ts: return new BsonString(ts.ToString("c", CultureInfo.InvariantCulture));
            case byte[] bytes: return new BsonBinaryData(bytes);
            case Enum e: return new BsonInt32(Convert.ToInt32(e, CultureInfo.InvariantCulture));
            default: return new BsonString(Convert.ToString(value, CultureInfo.InvariantCulture));
        }
    }

    private static object? FromBson(BsonValue value, Type targetType)
    {
        if (value.IsBsonNull)
            return null;

        var type = Nullable.GetUnderlyingType(targetType) ?? targetType;

        if (type == typeof(Guid))
        {
            if (value.IsBsonBinaryData)
            {
                var bin = value.AsBsonBinaryData;
                return bin.SubType == BsonBinarySubType.UuidLegacy
                    ? bin.ToGuid(GuidRepresentation.CSharpLegacy)
                    : bin.ToGuid(GuidRepresentation.Standard);
            }
            return Guid.Parse(value.ToString()!);
        }
        if (type == typeof(string)) return value.IsString ? value.AsString : value.ToString();
        if (type == typeof(bool)) return value.ToBoolean();
        if (type == typeof(int)) return value.ToInt32();
        if (type == typeof(long)) return value.ToInt64();
        if (type == typeof(short)) return (short)value.ToInt32();
        if (type == typeof(byte)) return (byte)value.ToInt32();
        if (type == typeof(double)) return value.ToDouble();
        if (type == typeof(float)) return (float)value.ToDouble();
        if (type == typeof(decimal)) return value.ToDecimal();
        if (type == typeof(DateTime))
            return value.IsValidDateTime
                ? DateTime.SpecifyKind(value.ToUniversalTime(), DateTimeKind.Utc)
                : DateTime.Parse(value.ToString()!, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal);
        if (type == typeof(DateTimeOffset))
            return new DateTimeOffset(DateTime.SpecifyKind(value.ToUniversalTime(), DateTimeKind.Utc));
        if (type == typeof(DateOnly))
            return value.IsValidDateTime
                ? DateOnly.FromDateTime(value.ToUniversalTime())
                : DateOnly.Parse(value.AsString, CultureInfo.InvariantCulture);
        if (type == typeof(TimeOnly)) return TimeOnly.Parse(value.AsString, CultureInfo.InvariantCulture);
        if (type == typeof(TimeSpan)) return TimeSpan.Parse(value.AsString, CultureInfo.InvariantCulture);
        if (type == typeof(byte[])) return value.AsByteArray;
        if (type.IsEnum)
            return value.IsString
                ? Enum.Parse(type, value.AsString, ignoreCase: true)
                : Enum.ToObject(type, value.ToInt32());

        return Convert.ChangeType(value.ToString(), type, CultureInfo.InvariantCulture);
    }
}

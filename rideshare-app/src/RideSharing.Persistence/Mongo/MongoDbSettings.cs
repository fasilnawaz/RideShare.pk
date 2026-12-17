namespace RideSharing.Persistence.Mongo;

/// <summary>
/// MongoDB connection settings (appsettings.json → "MongoDb" section).
/// </summary>
public class MongoDbSettings
{
    public string ConnectionString { get; set; } = "mongodb://localhost:27017";
    public string DatabaseName { get; set; } = "RideSharingDb";
}



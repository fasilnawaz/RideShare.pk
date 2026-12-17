# Build stage
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src

# Copy csproj files and restore dependencies first for better layer caching
COPY src/RideSharing.Domain/RideSharing.Domain.csproj src/RideSharing.Domain/
COPY src/RideSharing.Application/RideSharing.Application.csproj src/RideSharing.Application/
COPY src/RideSharing.Persistence/RideSharing.Persistence.csproj src/RideSharing.Persistence/
COPY src/RideSharing.Infrastructure/RideSharing.Infrastructure.csproj src/RideSharing.Infrastructure/
COPY src/RideSharing.API/RideSharing.API.csproj src/RideSharing.API/

RUN dotnet restore src/RideSharing.API/RideSharing.API.csproj

# Copy source code and publish
COPY src/ src/
RUN dotnet publish src/RideSharing.API/RideSharing.API.csproj -c Release -o /app/publish --no-restore

# Runtime stage
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS runtime
WORKDIR /app

COPY --from=build /app/publish .

EXPOSE 8080

# Render injects PORT at runtime; default to 8080 for local runs
CMD ["sh", "-c", "dotnet RideSharing.API.dll --urls http://0.0.0.0:${PORT:-8080}"]

using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Testcontainers.MsSql;
using TicketDesk.Api.Data;

namespace TicketDesk.Api.Tests;

public class SqlServerFixture : IAsyncLifetime
{
    private readonly MsSqlContainer _container = new MsSqlBuilder("mcr.microsoft.com/mssql/server:2022-latest").Build();

    public async Task InitializeAsync()
    {
        await _container.StartAsync();
        await using var db = CreateContext();
        await db.Database.MigrateAsync();
    }

    // Base propia, no master: EF le activa READ_COMMITTED_SNAPSHOT al crearla, como a la de la aplicación.
    public string ConnectionString
        => new SqlConnectionStringBuilder(_container.GetConnectionString()) { InitialCatalog = "TicketDesk" }.ConnectionString;

    public async Task DisposeAsync() => await _container.DisposeAsync();

    public AppDbContext CreateContext()
        => new(new DbContextOptionsBuilder<AppDbContext>().UseSqlServer(ConnectionString).Options);
}

[CollectionDefinition(Name)]
public class SqlServerDefinition : ICollectionFixture<SqlServerFixture>
{
    public const string Name = "SqlServer";
}

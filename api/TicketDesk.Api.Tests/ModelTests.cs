using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using TicketDesk.Api.Data;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Tests;

[Collection(SqlServerDefinition.Name)]
public class ModelTests(SqlServerFixture fixture)
{
    private static User NewUser(string email) => new()
    {
        Name = "Ana Pérez",
        Email = email,
        PasswordHash = "hash",
        Role = Role.Cliente,
        Company = "Acme",
        CreatedAt = DateTimeOffset.UtcNow,
    };

    private static Ticket NewTicket(int systemId, int createdById) => new()
    {
        Title = "No carga la facturación",
        Description = "Al abrir el módulo de facturación queda cargando para siempre.",
        Priority = TicketPriority.Alta,
        SystemId = systemId,
        CreatedById = createdById,
        CreatedAt = DateTimeOffset.UtcNow,
        UpdatedAt = DateTimeOffset.UtcNow,
    };

    private static readonly int[] UniqueViolationNumbers = [2601, 2627];

    private static string Unique() => Guid.NewGuid().ToString("N")[..6].ToUpperInvariant();

    [Fact]
    public async Task GuardaUsuarioSistemaYTicketValidos()
    {
        await using var db = fixture.CreateContext();
        var user = NewUser($"{Unique()}@example.com");
        var system = new AffectedSystem { Code = Unique(), Name = "Facturación" };
        db.AddRange(user, system);
        await db.SaveChangesAsync();
        var ticket = NewTicket(system.Id, user.Id);
        db.Tickets.Add(ticket);

        await db.SaveChangesAsync();

        await using var check = fixture.CreateContext();
        var saved = await check.Tickets.SingleAsync(t => t.Id == ticket.Id);
        Assert.Equal(TicketStatus.Abierto, saved.Status);
        Assert.Equal(TicketPriority.Alta, saved.Priority);
        Assert.NotEmpty(saved.RowVersion);
    }

    // Sin esto las lecturas esperan a las escrituras sin confirmar, y los tests probarían otra cosa que la base real.
    [Fact]
    public async Task LaBaseTieneReadCommittedSnapshot()
    {
        await using var db = fixture.CreateContext();

        var enabled = await db.Database
            .SqlQuery<bool>($"SELECT is_read_committed_snapshot_on AS Value FROM sys.databases WHERE database_id = DB_ID()")
            .SingleAsync();

        Assert.True(enabled);
    }

    [Fact]
    public async Task EmailDuplicadoFallaPorRestriccion()
    {
        var email = $"{Unique()}@example.com";
        await using var db = fixture.CreateContext();
        db.Users.Add(NewUser(email));
        await db.SaveChangesAsync();
        await using var other = fixture.CreateContext();
        other.Users.Add(NewUser(email));

        var ex = await Assert.ThrowsAsync<DbUpdateException>(() => other.SaveChangesAsync());

        var sql = Assert.IsType<SqlException>(ex.InnerException);
        Assert.Contains(sql.Number, UniqueViolationNumbers);
        Assert.Contains("IX_Users_Email", sql.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CodigoDeSistemaDuplicadoFallaPorRestriccion()
    {
        var code = Unique();
        await using var db = fixture.CreateContext();
        db.Systems.Add(new AffectedSystem { Code = code, Name = "Uno" });
        await db.SaveChangesAsync();
        await using var other = fixture.CreateContext();
        other.Systems.Add(new AffectedSystem { Code = code, Name = "Dos" });

        var ex = await Assert.ThrowsAsync<DbUpdateException>(() => other.SaveChangesAsync());

        var sql = Assert.IsType<SqlException>(ex.InnerException);
        Assert.Contains(sql.Number, UniqueViolationNumbers);
        Assert.Contains("IX_Systems_Code", sql.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TicketConSistemaInexistenteFallaPorClaveForanea()
    {
        await using var db = fixture.CreateContext();
        var user = NewUser($"{Unique()}@example.com");
        db.Users.Add(user);
        await db.SaveChangesAsync();
        db.Tickets.Add(NewTicket(systemId: int.MaxValue, createdById: user.Id));

        var ex = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());

        var sql = Assert.IsType<SqlException>(ex.InnerException);
        Assert.Equal(547, sql.Number);
        Assert.Contains("FK_Tickets_Systems_SystemId", sql.Message, StringComparison.Ordinal);
    }
}

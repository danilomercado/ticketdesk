using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using TicketDesk.Api.Data;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Tests;

[Collection(SqlServerDefinition.Name)]
public class SeedTests(SqlServerFixture fixture) : IAsyncLifetime
{
    // Valor de prueba generado en cada corrida; no es ninguna credencial real.
    private readonly string _password = "Test-" + Guid.NewGuid().ToString("N");

    private static readonly string[] SeedCodes = ["FACT", "RRHH", "STK", "PORT", "TES"];

    private static readonly string[] SeedEmails =
    [
        "pablo.gimenez@paranasur.test",
        "tomas.rinaldi@ticketdesk.test",
        "martin.acosta@ticketdesk.test",
        "lucia.ferreyra@ticketdesk.test",
        "sofia.benitez@ticketdesk.test",
        "carla.medina@transportesribera.test",
        "diego.sosa@agrovial.test",
    ];

    // Borra solo lo del seed (y los tickets que lo referencian); no toca datos de otros tests.
    public async Task InitializeAsync()
    {
        await using var db = fixture.CreateContext();
        await db.Tickets
            .Where(t => SeedCodes.Contains(t.System!.Code) || SeedEmails.Contains(t.CreatedBy!.Email)
                || (t.AssignedTo != null && SeedEmails.Contains(t.AssignedTo.Email)))
            .ExecuteDeleteAsync();
        await db.Users.Where(u => SeedEmails.Contains(u.Email)).ExecuteDeleteAsync();
        await db.Systems.Where(s => SeedCodes.Contains(s.Code)).ExecuteDeleteAsync();
    }

    private static Task<int> CountSystemsAsync(AppDbContext db) => db.Systems.CountAsync(s => SeedCodes.Contains(s.Code));

    private static Task<int> CountUsersAsync(AppDbContext db) => db.Users.CountAsync(u => SeedEmails.Contains(u.Email));

    // El seed puede dejar tickets de demo en la base compartida: se borran también al salir.
    public Task DisposeAsync() => InitializeAsync();

    private static IConfiguration Config(string? password) => new ConfigurationBuilder()
        .AddInMemoryCollection(password is null ? [] : new Dictionary<string, string?> { [Seed.PasswordKey] = password })
        .Build();

    private static FakeEnv Env(string name) => new FakeEnv(name);

    private async Task RunAsync(string env, string? password)
    {
        await using var db = fixture.CreateContext();
        await Seed.RunAsync(db, Env(env), Config(password), NullLogger.Instance);
    }

    [Fact]
    public async Task CorrerloDosVecesNoDuplica()
    {
        await RunAsync(Environments.Development, _password);
        await RunAsync(Environments.Development, _password);

        await using var db = fixture.CreateContext();
        Assert.Equal(5, await CountSystemsAsync(db));
        Assert.Equal(7, await CountUsersAsync(db));
        var users = await db.Users.Where(u => SeedEmails.Contains(u.Email)).ToListAsync();
        Assert.Equal(3, users.Select(u => u.Role).Distinct().Count());
        Assert.All(users, u => Assert.True(u.IsActive));
        Assert.Equal(
            ["Cooperativa Agrovial", "Distribuidora Paraná Sur", "Transportes Ribera"],
            users.Where(u => u.Role == Role.Cliente).Select(u => u.Company).Order());
    }

    [Fact]
    public async Task NoPisaCambiosExistentes()
    {
        await RunAsync(Environments.Development, _password);
        await using (var db = fixture.CreateContext())
        {
            await db.Systems.Where(s => s.Code == "FACT").ExecuteUpdateAsync(s => s.SetProperty(x => x.Name, "Editado"));
        }

        await RunAsync(Environments.Development, _password);

        await using var check = fixture.CreateContext();
        Assert.Equal("Editado", (await check.Systems.SingleAsync(s => s.Code == "FACT")).Name);
    }

    [Theory]
    [InlineData("Production")]
    [InlineData("Staging")]
    [InlineData("Testing")]
    public async Task FueraDeDevelopmentNoCorre(string env)
    {
        await RunAsync(env, _password);

        await using var db = fixture.CreateContext();
        Assert.Equal(0, await CountSystemsAsync(db));
        Assert.Equal(0, await CountUsersAsync(db));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("corta123")]
    public async Task SinContrasenaValidaCreaSistemasPeroNoUsuarios(string? password)
    {
        await RunAsync(Environments.Development, password);

        await using var db = fixture.CreateContext();
        Assert.Equal(5, await CountSystemsAsync(db));
        Assert.Equal(0, await CountUsersAsync(db));
    }

    [Fact]
    public async Task LaContrasenaSeGuardaHasheadaYVerifica()
    {
        await RunAsync(Environments.Development, _password);

        await using var db = fixture.CreateContext();
        var hasher = new PasswordHasher<User>();
        foreach (var user in await db.Users.Where(u => SeedEmails.Contains(u.Email)).ToListAsync())
        {
            Assert.NotEqual(_password, user.PasswordHash);
            Assert.DoesNotContain(_password, user.PasswordHash, StringComparison.Ordinal);
            Assert.Equal(PasswordVerificationResult.Success, hasher.VerifyHashedPassword(user, user.PasswordHash, _password));
            Assert.Equal(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(user, user.PasswordHash, _password + "x"));
        }
    }

    [Fact]
    public async Task NoTocaDatosAjenosAlSeed()
    {
        var email = $"ajeno-{Guid.NewGuid():N}@example.com";
        var code = Guid.NewGuid().ToString("N")[..6].ToUpperInvariant();
        int ticketId;
        await using (var db = fixture.CreateContext())
        {
            var user = new User { Name = "Ajeno", Email = email, PasswordHash = "hash", Role = Role.Cliente, Company = "Otra", CreatedAt = DateTimeOffset.UtcNow };
            var system = new AffectedSystem { Code = code, Name = "Ajeno" };
            db.AddRange(user, system);
            await db.SaveChangesAsync();
            var ticket = new Ticket
            {
                Title = "Ticket ajeno",
                Description = "Ticket que el seed no debe tocar.",
                Priority = TicketPriority.Baja,
                SystemId = system.Id,
                CreatedById = user.Id,
                CreatedAt = DateTimeOffset.UtcNow,
                UpdatedAt = DateTimeOffset.UtcNow,
            };
            db.Tickets.Add(ticket);
            await db.SaveChangesAsync();
            ticketId = ticket.Id;
        }

        await RunAsync(Environments.Development, _password);

        await using var check = fixture.CreateContext();
        Assert.Equal(5, await CountSystemsAsync(check));
        Assert.Equal(7, await CountUsersAsync(check));
        Assert.True(await check.Tickets.AnyAsync(t => t.Id == ticketId));
        Assert.True(await check.Users.AnyAsync(u => u.Email == email));
        Assert.True(await check.Systems.AnyAsync(s => s.Code == code));
    }

    private sealed class FakeEnv(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "Test";
        public string ContentRootPath { get; set; } = "";
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } = null!;
    }
}

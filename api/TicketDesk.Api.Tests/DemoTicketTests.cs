using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using TicketDesk.Api.Data;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Tests;

// Los tickets de demo solo se cargan en una base sin tickets: cada test usa la suya.
[Collection(SqlServerDefinition.Name)]
public sealed class DemoTicketTests(SqlServerFixture fixture) : IAsyncLifetime
{
    private readonly string _connection = new SqlConnectionStringBuilder(fixture.ConnectionString)
    {
        InitialCatalog = "Demo_" + Guid.NewGuid().ToString("N"),
    }.ConnectionString;

    // Valor de prueba generado en cada corrida; no es ninguna credencial real.
    private readonly string _password = "Test-" + Guid.NewGuid().ToString("N");

    private AppDbContext CreateContext()
        => new(new DbContextOptionsBuilder<AppDbContext>().UseSqlServer(_connection).Options);

    public async Task InitializeAsync()
    {
        await using var db = CreateContext();
        await db.Database.MigrateAsync();
    }

    public async Task DisposeAsync()
    {
        await using var db = CreateContext();
        await db.Database.EnsureDeletedAsync();
    }

    private async Task RunAsync(string env, string? password)
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { [Seed.PasswordKey] = password })
            .Build();
        await using var db = CreateContext();
        await Seed.RunAsync(db, new FakeEnv(env), config, NullLogger.Instance);
    }

    [Fact]
    public async Task CorrerloDosVecesNoDuplica()
    {
        await RunAsync(Environments.Development, _password);
        await RunAsync(Environments.Development, _password);

        await using var db = CreateContext();
        Assert.Equal(12, await db.Tickets.CountAsync());
        Assert.Equal(12, await db.Tickets.Select(t => t.Title).Distinct().CountAsync());
        Assert.Equal(7, await db.Users.CountAsync());
    }

    [Fact]
    public async Task ConUnTicketCargadoNoAgregaNada()
    {
        await using (var db = CreateContext())
        {
            var user = new User { Name = "Ajeno", Email = "ajeno@example.com", PasswordHash = "hash", Role = Role.Cliente, Company = "Otra" };
            var system = new AffectedSystem { Code = "OTRO", Name = "Otro" };
            db.Tickets.Add(new Ticket
            {
                Title = "Ticket cargado",
                Description = "Ticket que ya estaba en la base.",
                System = system,
                CreatedBy = user,
            });
            await db.SaveChangesAsync();
        }

        await RunAsync(Environments.Development, _password);

        await using var check = CreateContext();
        Assert.Equal(1, await check.Tickets.CountAsync());
        Assert.Equal(0, await check.Comments.CountAsync());
        Assert.Equal(0, await check.TicketStatusChanges.CountAsync());
    }

    [Theory]
    [InlineData("Production")]
    [InlineData("Testing")]
    public async Task FueraDeDevelopmentNoCorre(string env)
    {
        await RunAsync(env, _password);

        await using var db = CreateContext();
        Assert.Equal(0, await db.Tickets.CountAsync());
    }

    [Fact]
    public async Task SinContrasenaNiUsuariosNoCargaTicketsNiFalla()
    {
        await RunAsync(Environments.Development, password: null);

        await using var db = CreateContext();
        Assert.Equal(0, await db.Tickets.CountAsync());
    }

    [Fact]
    public async Task ElHistorialRespetaLasTransicionesYTerminaEnElEstadoActual()
    {
        await RunAsync(Environments.Development, _password);

        // Los cambios que permite TicketService, más el registro del alta.
        (TicketStatus, TicketStatus)[] allowed =
        [
            (TicketStatus.Abierto, TicketStatus.EnProgreso),
            (TicketStatus.Abierto, TicketStatus.EnEspera),
            (TicketStatus.Abierto, TicketStatus.Resuelto),
            (TicketStatus.EnProgreso, TicketStatus.EnEspera),
            (TicketStatus.EnProgreso, TicketStatus.Resuelto),
            (TicketStatus.EnEspera, TicketStatus.EnProgreso),
            (TicketStatus.EnEspera, TicketStatus.Resuelto),
            (TicketStatus.Resuelto, TicketStatus.Cerrado),
            (TicketStatus.Resuelto, TicketStatus.Abierto),
        ];
        await using var db = CreateContext();
        var history = (await db.TicketStatusChanges.OrderBy(c => c.ChangedAt).ThenBy(c => c.Id).ToListAsync())
            .ToLookup(c => c.TicketId);
        foreach (var ticket in await db.Tickets.ToListAsync())
        {
            var changes = history[ticket.Id].ToList();
            Assert.Equal((TicketStatus.Abierto, TicketStatus.Abierto, ticket.CreatedById, ticket.CreatedAt),
                (changes[0].From, changes[0].To, changes[0].ChangedById, changes[0].ChangedAt));
            Assert.All(changes.Zip(changes.Skip(1)), pair =>
            {
                Assert.Equal(pair.First.To, pair.Second.From);
                Assert.Contains((pair.Second.From, pair.Second.To), allowed);
            });
            Assert.Equal(ticket.Status, changes[^1].To);
        }
    }

    [Fact]
    public async Task TextosYFechasDeRespuestaSonCoherentes()
    {
        var start = DateTimeOffset.UtcNow;
        await RunAsync(Environments.Development, _password);

        await using var db = CreateContext();
        var comments = (await db.Comments.Include(c => c.Author).ToListAsync()).ToLookup(c => c.TicketId);
        foreach (var ticket in await db.Tickets.ToListAsync())
        {
            Assert.InRange(ticket.Title.Length, 8, 120);
            Assert.InRange(ticket.Description.Length, 20, 4000);
            Assert.All(comments[ticket.Id], c =>
            {
                Assert.InRange(c.Body.Length, 1, 2000);
                Assert.InRange(c.CreatedAt, ticket.CreatedAt, DateTimeOffset.UtcNow);
            });
            var replies = comments[ticket.Id].Where(c => !c.IsInternal && c.Author!.Role != Role.Cliente)
                .Select(c => (DateTimeOffset?)c.CreatedAt)
                .ToList();
            Assert.Equal(replies.Max(), ticket.LastClientReplyAt);
            Assert.Equal(replies.Min(), ticket.FirstResponseAt);
            Assert.True(ticket.CreatedAt < start);
            Assert.InRange(ticket.UpdatedAt, ticket.LastClientReplyAt ?? ticket.CreatedAt, DateTimeOffset.UtcNow);
        }

        Assert.Single(await db.Comments.Where(c => c.IsInternal).ToListAsync());
    }

    // Con los plazos reales de la API tiene que haber tickets en plazo, por vencer y vencidos.
    [Fact]
    public async Task QuedanTicketsEnPlazoPorVencerYVencidos()
    {
        await RunAsync(Environments.Development, _password);

        await using var db = CreateContext();
        var now = DateTimeOffset.UtcNow;
        // Plazos de docs/arquitectura.md, en minutos.
        var sla = new Dictionary<TicketPriority, int>
        {
            [TicketPriority.Critica] = 60,
            [TicketPriority.Alta] = 120,
            [TicketPriority.Media] = 1440,
            [TicketPriority.Baja] = 4320,
        };
        var used = (await db.Tickets.ToListAsync())
            .Where(t => t.Status is TicketStatus.Abierto or TicketStatus.EnProgreso or TicketStatus.EnEspera)
            .Select(t => (now - (t.LastClientReplyAt ?? t.CreatedAt)).TotalMinutes / sla[t.Priority])
            .ToList();
        Assert.Equal(9, used.Count);
        Assert.Equal(3, used.Count(f => f >= 1));
        Assert.Contains(used, f => f < 0.75);
        Assert.Contains(used, f => f is >= 0.75 and < 1);
    }

    private sealed class FakeEnv(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "Test";
        public string ContentRootPath { get; set; } = "";
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } = null!;
    }
}

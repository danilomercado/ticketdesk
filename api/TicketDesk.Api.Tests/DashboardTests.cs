using System.Data.Common;
using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Tests;

[Collection(SqlServerDefinition.Name)]
public sealed class DashboardTests : TicketTestBase
{
    private readonly QueryCounter _queries;

    public DashboardTests(SqlServerFixture fixture)
        : this(fixture, new QueryCounter())
    {
    }

    private DashboardTests(SqlServerFixture fixture, QueryCounter queries)
        : base(fixture, queries) => _queries = queries;

    // El tablero mira toda la base: cada test arranca sin tickets y sin técnicos ni sistemas activos de otros.
    // La colección corre en serie, así que no le saca datos a un test en curso.
    public override async Task InitializeAsync()
    {
        await using (var db = Fixture.CreateContext())
        {
            await db.Tickets.ExecuteDeleteAsync();
            await db.Users.Where(u => u.Role == Role.Tecnico)
                .ExecuteUpdateAsync(s => s.SetProperty(u => u.IsActive, false));
            await db.Systems.ExecuteUpdateAsync(s => s.SetProperty(x => x.IsActive, false));
        }

        await base.InitializeAsync();
    }

    private async Task<JsonElement> SummaryAsync(string query = "")
        => await ReadAsync(
            await SendAsync(HttpMethod.Get, $"/api/dashboard/summary{query}", await CreateUserAsync(Role.Admin)),
            HttpStatusCode.OK);

    private Task<User> NamedAsync(string name, Role role = Role.Tecnico, bool isActive = true) => SaveAsync(new User
    {
        Name = name,
        Email = $"{Guid.NewGuid():N}@example.com",
        PasswordHash = "hash",
        Role = role,
        IsActive = isActive,
        CreatedAt = Clock.Now,
    });

    private Task<AffectedSystem> SystemAsync(string name, bool isActive = true)
        => SaveAsync(new AffectedSystem { Code = Guid.NewGuid().ToString("N")[..6].ToUpperInvariant(), Name = name, IsActive = isActive });

    private Task<TicketStatusChange> ChangeAsync(Ticket ticket, TicketStatus from, TicketStatus to, DateTimeOffset at)
        => SaveAsync(new TicketStatusChange { TicketId = ticket.Id, From = from, To = to, ChangedById = ticket.CreatedById, ChangedAt = at });

    private async Task RespondedAsync(User author, DateTimeOffset firstResponseAt, double minutesAfterCreation)
    {
        var ticket = await CreateTicketAsync(
            author, status: TicketStatus.Cerrado, createdAt: firstResponseAt.AddMinutes(-minutesAfterCreation));
        await using var db = Fixture.CreateContext();
        await db.Tickets.Where(t => t.Id == ticket.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.FirstResponseAt, firstResponseAt));
    }

    private static int Int(JsonElement element, string name) => element.GetProperty(name).GetInt32();

    private static (int, int, int) Statuses(JsonElement row) => (Int(row, "abierto"), Int(row, "enProgreso"), Int(row, "enEspera"));

    private static int[] Ids(JsonElement items) => [.. items.EnumerateArray().Select(i => Int(i, "id"))];

    [Theory]
    [InlineData(Role.Cliente)]
    [InlineData(Role.Tecnico)]
    [InlineData(Role.Admin)]
    public async Task SistemasListaSoloLosActivosPorNombre(Role role)
    {
        var zeta = await SystemAsync("Zeta");
        var alfa = await SystemAsync("Alfa");
        await SystemAsync("Baja", isActive: false);

        var list = await ReadAsync(
            await SendAsync(HttpMethod.Get, "/api/systems", await CreateUserAsync(role)), HttpStatusCode.OK);

        // Sys se llama "Facturación".
        Assert.Equal([alfa.Id, Sys.Id, zeta.Id], Ids(list));
        Assert.All(list.EnumerateArray(), s => Assert.Equal(["id", "code", "name"], s.EnumerateObject().Select(p => p.Name)));
    }

    [Theory]
    [InlineData(Role.Cliente)]
    [InlineData(Role.Tecnico)]
    public async Task TableroSoloParaAdmin(Role role)
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/dashboard/summary", await CreateUserAsync(role));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Theory]
    [InlineData("/api/systems")]
    [InlineData("/api/dashboard/summary")]
    public async Task SinTokenDa401(string url)
    {
        using var response = await SendAsync(HttpMethod.Get, url, null);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Theory]
    [InlineData("0")]
    [InlineData("8")]
    [InlineData("31")]
    [InlineData("-7")]
    [InlineData("mes")]
    public async Task PeriodoInvalidoDa400(string days)
    {
        var admin = await CreateUserAsync(Role.Admin);

        await FieldErrorAsync(await SendAsync(HttpMethod.Get, $"/api/dashboard/summary?days={days}", admin), "days");
    }

    [Theory]
    [InlineData("", 30)]
    [InlineData("?days=30", 30)]
    [InlineData("?days=7", 7)]
    public async Task SinDatosDevuelveCerosYNulos(string query, int days)
    {
        var tech = await NamedAsync("Lucía");

        var summary = await SummaryAsync(query);

        Assert.Equal(Clock.Now, summary.GetProperty("generatedAt").GetDateTimeOffset());
        Assert.Equal(days, Int(summary, "days"));
        var overdue = summary.GetProperty("overdue");
        Assert.Equal(0, Int(overdue, "count"));
        Assert.Empty(overdue.GetProperty("items").EnumerateArray());
        Assert.Equal(
            [("Critica", 0), ("Alta", 0), ("Media", 0), ("Baja", 0)],
            overdue.GetProperty("byPriority").EnumerateArray().Select(p => (p.GetProperty("priority").GetString()!, Int(p, "count"))));
        var unassigned = summary.GetProperty("unassigned");
        Assert.Equal(0, Int(unassigned, "count"));
        Assert.Equal(JsonValueKind.Null, unassigned.GetProperty("oldestCreatedAt").ValueKind);
        Assert.Equal(JsonValueKind.Null, summary.GetProperty("medianFirstResponseMinutes").ValueKind);
        Assert.Equal((0, 0), (Int(summary, "resolved"), Int(summary, "reopened")));
        var row = Assert.Single(summary.GetProperty("systems").EnumerateArray());
        Assert.Equal((Sys.Id, Sys.Code, Sys.Name), (Int(row, "systemId"), row.GetProperty("code").GetString(), row.GetProperty("name").GetString()));
        Assert.Equal((0, 0, 0, 0), (Int(row, "abierto"), Int(row, "enProgreso"), Int(row, "enEspera"), Int(row, "resuelto")));
        var load = Assert.Single(summary.GetProperty("load").EnumerateArray());
        Assert.Equal((tech.Id, (0, 0, 0)), (Int(load, "id"), Statuses(load)));
    }

    [Fact]
    public async Task VencidosCoincidenConLaBandeja()
    {
        var client = await CreateUserAsync();
        var tech = await CreateUserAsync(Role.Tecnico);
        // 8 críticos, 3 altos y 1 de cada otra prioridad vencidos: 13, y la lista corta en 10.
        for (var i = 0; i < 8; i++)
        {
            await CreateTicketAsync(client, 70 + (i * 30), TicketPriority.Critica);
        }

        for (var i = 0; i < 3; i++)
        {
            await CreateTicketAsync(client, 130 + i, TicketPriority.Alta, TicketStatus.EnProgreso, tech);
        }

        await CreateTicketAsync(client, 1440, TicketPriority.Media, TicketStatus.EnEspera);
        await CreateTicketAsync(client, 5000, TicketPriority.Baja);
        // No vencidos: en plazo, respondido hace poco y ya resuelto.
        await CreateTicketAsync(client, 59, TicketPriority.Critica);
        await CreateTicketAsync(client, 900, TicketPriority.Critica, lastReplyAt: Ago(10));
        await CreateTicketAsync(client, 900, TicketPriority.Critica, TicketStatus.Resuelto);

        var overdue = (await SummaryAsync()).GetProperty("overdue");
        var inbox = await ReadAsync(
            await SendAsync(HttpMethod.Get, "/api/tickets?view=Overdue&pageSize=50", tech), HttpStatusCode.OK);

        Assert.Equal(13, Int(overdue, "count"));
        Assert.Equal(13, Int(inbox, "total"));
        Assert.Equal(Ids(inbox.GetProperty("items"))[..10], Ids(overdue.GetProperty("items")));
        Assert.Equal(
            inbox.GetProperty("items").EnumerateArray().Take(10).Select(i => i.GetRawText()),
            overdue.GetProperty("items").EnumerateArray().Select(i => i.GetRawText()));
        Assert.Equal([8, 3, 1, 1], overdue.GetProperty("byPriority").EnumerateArray().Select(p => Int(p, "count")));
    }

    [Fact]
    public async Task CargaYSinAsignar()
    {
        var client = await CreateUserAsync();
        var lucia = await NamedAsync("Lucía");
        var tomas = await NamedAsync("Tomás");
        var bruno = await NamedAsync("Bruno");
        var gone = await NamedAsync("Ana", isActive: false);
        var goneIdle = await NamedAsync("Dado de baja", isActive: false);
        var admin = await NamedAsync("Martín", Role.Admin);
        var idleAdmin = await NamedAsync("Admin sin tickets", Role.Admin);
        foreach (var status in new[] { TicketStatus.Abierto, TicketStatus.EnProgreso, TicketStatus.EnProgreso, TicketStatus.EnEspera })
        {
            await CreateTicketAsync(client, status: status, assignee: tomas);
        }

        // Asignado y más viejo que cualquiera sin asignar: no tiene que contar como "el más viejo".
        await CreateTicketAsync(client, 6000, assignee: gone);
        await CreateTicketAsync(client, status: TicketStatus.EnEspera, assignee: admin);
        // Resueltos y cerrados no cargan a nadie.
        await CreateTicketAsync(client, status: TicketStatus.Resuelto, assignee: goneIdle);
        await CreateTicketAsync(client, status: TicketStatus.Cerrado, assignee: lucia);
        await CreateTicketAsync(client, 50);
        await CreateTicketAsync(client, 4000, status: TicketStatus.EnEspera);
        await CreateTicketAsync(client, 9000, status: TicketStatus.Resuelto);

        var summary = await SummaryAsync();

        var load = summary.GetProperty("load").EnumerateArray().ToList();
        // Más carga primero; a igual carga, por nombre.
        Assert.Equal([tomas.Id, gone.Id, admin.Id, bruno.Id, lucia.Id], load.Select(l => Int(l, "id")));
        Assert.Equal([(1, 2, 1), (1, 0, 0), (0, 0, 1), (0, 0, 0), (0, 0, 0)], load.Select(Statuses));
        Assert.DoesNotContain(idleAdmin.Id, load.Select(l => Int(l, "id")));
        Assert.All(load, l => Assert.Equal(["id", "name", "abierto", "enProgreso", "enEspera"], l.EnumerateObject().Select(p => p.Name)));
        var unassigned = summary.GetProperty("unassigned");
        Assert.Equal((2, (1, 0, 1)), (Int(unassigned, "count"), Statuses(unassigned)));
        Assert.Equal(Ago(4000), unassigned.GetProperty("oldestCreatedAt").GetDateTimeOffset());
        Assert.DoesNotContain("@example.com", summary.GetProperty("load").GetRawText(), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(new[] { 38.0 }, 38)]
    [InlineData(new[] { 90.0, 10.0, 40.0 }, 40)]
    [InlineData(new[] { 100.0, 10.0, 30.0, 20.0 }, 25)]
    // 10,5 minutos: se cuentan los cumplidos.
    [InlineData(new[] { 10.0, 11.0 }, 10)]
    public async Task MedianaDePrimeraRespuesta(double[] minutes, int expected)
    {
        var client = await CreateUserAsync();
        foreach (var value in minutes)
        {
            await RespondedAsync(client, Ago(5), value);
        }

        // Sin respuesta: no entra.
        await CreateTicketAsync(client, 9000);

        Assert.Equal(expected, Int(await SummaryAsync(), "medianFirstResponseMinutes"));
    }

    [Theory]
    [InlineData(7)]
    [InlineData(30)]
    public async Task MedianaTomaLasRespuestasDelPeriodoConLosExtremos(int days)
    {
        var client = await CreateUserAsync();
        var from = Clock.Now.AddDays(-days);
        await RespondedAsync(client, from, 10);
        await RespondedAsync(client, Clock.Now, 30);
        await RespondedAsync(client, from.AddTicks(-1), 5000);
        await RespondedAsync(client, Clock.Now.AddTicks(1), 5000);

        Assert.Equal(20, Int(await SummaryAsync($"?days={days}"), "medianFirstResponseMinutes"));
    }

    [Theory]
    [InlineData(7, 3, 1)]
    [InlineData(30, 4, 2)]
    public async Task ResueltosYReabiertosDelPeriodo(int days, int resolved, int reopened)
    {
        var client = await CreateUserAsync();
        Task<Ticket> NewAsync() => CreateTicketAsync(client, status: TicketStatus.Cerrado);
        var from = Clock.Now.AddDays(-7);

        // Resuelto, reabierto y vuelto a resolver: cuenta una vez en cada número.
        var twice = await NewAsync();
        await ChangeAsync(twice, TicketStatus.Abierto, TicketStatus.Resuelto, Ago(60));
        await ChangeAsync(twice, TicketStatus.Resuelto, TicketStatus.Abierto, Ago(50));
        await ChangeAsync(twice, TicketStatus.Abierto, TicketStatus.Resuelto, Ago(40));
        await ChangeAsync(twice, TicketStatus.Resuelto, TicketStatus.Abierto, Ago(30));
        // Justo en los límites de 7 días.
        await ChangeAsync(await NewAsync(), TicketStatus.EnProgreso, TicketStatus.Resuelto, from);
        await ChangeAsync(await NewAsync(), TicketStatus.EnEspera, TicketStatus.Resuelto, Clock.Now);
        // Un tick antes: solo entra en 30 días.
        var older = await NewAsync();
        await ChangeAsync(older, TicketStatus.Abierto, TicketStatus.Resuelto, from.AddTicks(-1));
        await ChangeAsync(older, TicketStatus.Resuelto, TicketStatus.Abierto, from.AddTicks(-1));
        // Fuera de los dos, cierre sin resolver en el período y el registro del alta.
        var other = await NewAsync();
        await ChangeAsync(other, TicketStatus.Abierto, TicketStatus.Resuelto, Clock.Now.AddDays(-31));
        await ChangeAsync(other, TicketStatus.Resuelto, TicketStatus.Cerrado, Ago(5));
        await ChangeAsync(other, TicketStatus.Abierto, TicketStatus.Abierto, Ago(5));

        var summary = await SummaryAsync($"?days={days}");

        Assert.Equal((resolved, reopened), (Int(summary, "resolved"), Int(summary, "reopened")));
    }

    [Theory]
    [InlineData(7, 1)]
    [InlineData(30, 2)]
    public async Task MatrizPorSistemaYEstado(int days, int resolved)
    {
        var client = await CreateUserAsync();
        var empty = await SystemAsync("Zeta sin tickets");
        var retired = await SystemAsync("Alfa dado de baja", isActive: false);
        var retiredDone = await SystemAsync("Baja sin nada que contar", isActive: false);
        foreach (var status in new[] { TicketStatus.Abierto, TicketStatus.Abierto, TicketStatus.EnProgreso, TicketStatus.EnEspera })
        {
            // Los activos cuentan aunque sean anteriores al período.
            await CreateTicketAsync(client, 60 * 24 * 90, status: status);
        }

        async Task ResolvedAsync(int daysAgo, TicketStatus current, int systemId)
        {
            var ticket = await CreateTicketAsync(client, status: current, systemId: systemId);
            await ChangeAsync(ticket, TicketStatus.Abierto, TicketStatus.Resuelto, Clock.Now.AddDays(-daysAgo));
        }

        await ResolvedAsync(1, TicketStatus.Resuelto, Sys.Id);
        await ResolvedAsync(10, TicketStatus.Resuelto, Sys.Id);
        await ResolvedAsync(40, TicketStatus.Resuelto, Sys.Id);
        await ResolvedAsync(1, TicketStatus.Cerrado, Sys.Id);
        await ResolvedAsync(1, TicketStatus.Cerrado, retiredDone.Id);
        await CreateTicketAsync(client, systemId: retired.Id);

        var rows = (await SummaryAsync($"?days={days}")).GetProperty("systems").EnumerateArray().ToList();

        Assert.Equal([retired.Id, Sys.Id, empty.Id], rows.Select(r => Int(r, "systemId")));
        Assert.Equal([(1, 0, 0), (2, 1, 1), (0, 0, 0)], rows.Select(Statuses));
        Assert.Equal([0, resolved, 0], rows.Select(r => Int(r, "resuelto")));
    }

    // Con el circuito real: el historial que escribe la API es el que se cuenta.
    [Fact]
    public async Task CambiosHechosPorLaApiSeCuentan()
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        foreach (var status in new[] { "Resuelto", "Abierto", "Resuelto" })
        {
            using var response = await SendAsync(
                HttpMethod.Patch, $"/api/tickets/{ticket.Id}/status", tech, JsonSerializer.Serialize(new { status }));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

        var summary = await SummaryAsync();

        Assert.Equal((1, 1), (Int(summary, "resolved"), Int(summary, "reopened")));
        Assert.Equal(1, Int(Assert.Single(summary.GetProperty("systems").EnumerateArray()), "resuelto"));
    }

    [Fact]
    public async Task LaCantidadDeConsultasNoDependeDeLosDatos()
    {
        var admin = await CreateUserAsync(Role.Admin);
        async Task<int> CountAsync()
        {
            _queries.Count = 0;
            await ReadAsync(await SendAsync(HttpMethod.Get, "/api/dashboard/summary", admin), HttpStatusCode.OK);
            return _queries.Count;
        }

        var empty = await CountAsync();
        for (var i = 0; i < 4; i++)
        {
            var system = await SystemAsync($"Sistema {i}");
            await CreateTicketAsync(
                await CreateUserAsync(), 9000, assignee: await CreateUserAsync(Role.Tecnico), systemId: system.Id);
        }

        Assert.Equal(9, empty);
        Assert.Equal(empty, await CountAsync());
    }

    private sealed class QueryCounter : DbCommandInterceptor
    {
        public int Count { get; set; }

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            Count++;
            return ValueTask.FromResult(result);
        }
    }
}

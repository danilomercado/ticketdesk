using System.Data.Common;
using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using TicketDesk.Api.Data;
using TicketDesk.Api.Entities;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Tests;

// La base se comparte: cada test crea sus usuarios y su sistema, y el personal filtra por ese sistema.
[Collection(SqlServerDefinition.Name)]
public sealed class TicketListTests : IAsyncLifetime
{
    private readonly SqlServerFixture _fixture;
    private readonly FixedClock _clock = new(DateTimeOffset.UtcNow);
    private readonly QueryCounter _queries = new();
    private readonly WebApplicationFactory<Program> _factory;
    private readonly HttpClient _client;
    private AffectedSystem _system = null!;

    public TicketListTests(SqlServerFixture fixture)
    {
        _fixture = fixture;
        _factory = new WebApplicationFactory<Program>()
            .WithWebHostBuilder(builder => builder.UseEnvironment("Testing")
                .UseSetting("ConnectionStrings:Default", fixture.ConnectionString)
                .UseSetting("Jwt:Key", Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N"))
                .ConfigureTestServices(services =>
                {
                    services.AddSingleton<TimeProvider>(_clock);
                    services.ConfigureDbContext<AppDbContext>(options => options.AddInterceptors(_queries));
                }));
        _client = _factory.CreateClient();
    }

    public async Task InitializeAsync() => _system = await CreateSystemAsync();

    public Task DisposeAsync()
    {
        _client.Dispose();
        _factory.Dispose();
        return Task.CompletedTask;
    }

    private DateTimeOffset Ago(int minutes) => _clock.Now.AddMinutes(-minutes);

    private async Task<T> SaveAsync<T>(T entity)
        where T : class
    {
        await using var db = _fixture.CreateContext();
        db.Add(entity);
        await db.SaveChangesAsync();
        return entity;
    }

    private Task<AffectedSystem> CreateSystemAsync()
        => SaveAsync(new AffectedSystem { Code = Guid.NewGuid().ToString("N")[..6].ToUpperInvariant(), Name = "Facturación" });

    private Task<User> CreateUserAsync(Role role = Role.Cliente, string company = "Acme") => SaveAsync(new User
    {
        Name = $"Persona {role}",
        Email = $"{Guid.NewGuid():N}@example.com",
        PasswordHash = "hash",
        Role = role,
        Company = role == Role.Cliente ? company : null,
        CreatedAt = _clock.Now,
    });

    private Task<Ticket> CreateTicketAsync(
        User author,
        int minutesAgo = 10,
        TicketPriority priority = TicketPriority.Media,
        TicketStatus status = TicketStatus.Abierto,
        User? assignee = null,
        string title = "No carga el módulo",
        DateTimeOffset? createdAt = null,
        DateTimeOffset? lastReplyAt = null,
        DateTimeOffset? updatedAt = null,
        int? systemId = null) => SaveAsync(new Ticket
        {
            Title = title,
            Description = "Al abrir el módulo queda cargando para siempre.",
            Priority = priority,
            Status = status,
            SystemId = systemId ?? _system.Id,
            CreatedById = author.Id,
            AssignedToId = assignee?.Id,
            CreatedAt = createdAt ?? Ago(minutesAgo),
            UpdatedAt = updatedAt ?? createdAt ?? Ago(minutesAgo),
            LastClientReplyAt = lastReplyAt,
        });

    private async Task<HttpResponseMessage> GetAsync(User? user, string query = "")
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, $"/api/tickets?{query}");
        if (user is not null)
        {
            var (token, _) = _factory.Services.GetRequiredService<TokenService>().Create(user);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        return await _client.SendAsync(request);
    }

    private async Task<JsonElement> ListAsync(User user, string query = "")
    {
        using var response = await GetAsync(user, query);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.Clone();
    }

    private static int[] Ids(JsonElement page)
        => [.. page.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetInt32())];

    private static int Total(JsonElement page) => page.GetProperty("total").GetInt32();

    private static void AssertTickets(JsonElement page, params Ticket[] expected)
    {
        Assert.Equal(expected.Select(t => t.Id).Order(), Ids(page).Order());
        Assert.Equal(expected.Length, Total(page));
    }

    [Theory]
    [InlineData("all")]
    [InlineData("mine")]
    [InlineData("unassigned")]
    [InlineData("overdue")]
    [InlineData("waiting")]
    [InlineData("resolved")]
    public async Task ClienteNoVeTicketsAjenosEnNingunaVista(string view)
    {
        var mine = await CreateUserAsync(company: "Misma SA");
        var other = await CreateUserAsync(company: "Misma SA");
        async Task<Ticket[]> Seed(User author) =>
        [
            await CreateTicketAsync(author, minutesAgo: 5000),
            await CreateTicketAsync(author, status: TicketStatus.EnEspera),
            await CreateTicketAsync(author, status: TicketStatus.Resuelto),
        ];
        var own = await Seed(mine);
        await Seed(other);
        var expected = view switch
        {
            "unassigned" => own[..2],
            "overdue" => own[..1],
            "waiting" => own[1..2],
            "resolved" => own[2..],
            _ => own,
        };

        AssertTickets(await ListAsync(mine, $"view={view}"), expected);
        AssertTickets(await ListAsync(mine, $"view={view}&systemId={_system.Id}&q=Misma"), expected);
    }

    [Fact]
    public async Task ClienteNoEncuentraAjenosPorIdTituloNiEmpresa()
    {
        var mine = await CreateUserAsync(company: "Propia SA");
        var other = await CreateUserAsync(company: "Ajena SA");
        var foreign = await CreateTicketAsync(other, title: "Secreto del vecino");

        foreach (var q in new[] { $"{foreign.Id}", $"%23{foreign.Id}", "Secreto", "Ajena" })
        {
            AssertTickets(await ListAsync(mine, $"q={q}"));
        }
    }

    [Theory]
    [InlineData(Role.Tecnico)]
    [InlineData(Role.Admin)]
    public async Task PersonalVeTicketsDeTodos(Role role)
    {
        var first = await CreateTicketAsync(await CreateUserAsync());
        var second = await CreateTicketAsync(await CreateUserAsync());

        AssertTickets(await ListAsync(await CreateUserAsync(role), $"systemId={_system.Id}"), first, second);
    }

    [Fact]
    public async Task RolDesconocidoQuedaLimitadoALoPropio()
    {
        await CreateTicketAsync(await CreateUserAsync());
        var user = await CreateUserAsync(Role.Tecnico);
        user.Role = (Role)99;

        AssertTickets(await ListAsync(user, $"systemId={_system.Id}"));
    }

    [Fact]
    public async Task SinTokenOConIdInvalidoDa401()
    {
        using var anonymous = await GetAsync(null);
        using var badId = await GetAsync(new User { Id = -1, Name = "x", Role = Role.Admin });

        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, badId.StatusCode);
    }

    [Fact]
    public async Task CadaVistaDelPersonalFiltraLoSuyo()
    {
        var client = await CreateUserAsync();
        var tech = await CreateUserAsync(Role.Tecnico);
        var free = await CreateTicketAsync(client);
        var late = await CreateTicketAsync(client, minutesAgo: 2000, assignee: tech);
        var waiting = await CreateTicketAsync(client, status: TicketStatus.EnEspera);
        var resolved = await CreateTicketAsync(client, minutesAgo: 9000, status: TicketStatus.Resuelto, assignee: tech);
        var closed = await CreateTicketAsync(client, minutesAgo: 9000, status: TicketStatus.Cerrado);
        var scope = $"systemId={_system.Id}&view=";

        AssertTickets(await ListAsync(tech, scope + "all"), free, late, waiting, resolved, closed);
        AssertTickets(await ListAsync(tech, scope + "mine"), late, resolved);
        AssertTickets(await ListAsync(tech, scope + "unassigned"), free, waiting);
        AssertTickets(await ListAsync(tech, scope + "overdue"), late);
        AssertTickets(await ListAsync(tech, scope + "waiting"), waiting);
        AssertTickets(await ListAsync(tech, scope + "resolved"), resolved);
    }

    [Fact]
    public async Task EstadosPrioridadSistemaTextoYVistaSeCombinan()
    {
        var client = await CreateUserAsync();
        var otherSystem = await CreateSystemAsync();
        const TicketPriority High = TicketPriority.Alta;
        var open = await CreateTicketAsync(client, priority: High, title: "Error de remito");
        var progress = await CreateTicketAsync(client, priority: High, status: TicketStatus.EnProgreso, title: "Error de remito");
        await CreateTicketAsync(client, priority: High, status: TicketStatus.Resuelto, title: "Error de remito");
        await CreateTicketAsync(client, title: "Error de remito");
        await CreateTicketAsync(client, priority: High, title: "Otra cosa");
        await CreateTicketAsync(client, priority: High, title: "Error de remito", systemId: otherSystem.Id);
        var filters = $"status=Abierto&status=EnProgreso&priority=Alta&systemId={_system.Id}&q=remito";

        AssertTickets(await ListAsync(client, filters), open, progress);
        AssertTickets(await ListAsync(client, filters + "&view=waiting"));
    }

    [Fact]
    public async Task OrdenPorUrgenciaUsaLaFraccionDelPlazoYDejaLosNoActivosAlFinal()
    {
        var client = await CreateUserAsync();
        var oldLow = await CreateTicketAsync(client, 2000, TicketPriority.Baja);
        var critical = await CreateTicketAsync(client, 50, TicketPriority.Critica);
        var late = await CreateTicketAsync(client, 180, TicketPriority.Alta);
        var fresh = await CreateTicketAsync(client, 100);
        var closed = await CreateTicketAsync(client, 600, status: TicketStatus.Cerrado, updatedAt: Ago(500));
        var resolved = await CreateTicketAsync(client, 900, TicketPriority.Critica, TicketStatus.Resuelto, updatedAt: Ago(5));

        var byUrgency = await ListAsync(client);
        var newest = await ListAsync(client, "sort=newest");

        Assert.Equal([late.Id, critical.Id, oldLow.Id, fresh.Id, resolved.Id, closed.Id], Ids(byUrgency));
        Assert.Equal([critical.Id, fresh.Id, late.Id, closed.Id, resolved.Id, oldLow.Id], Ids(newest));
    }

    [Fact]
    public async Task ElPlazoSeCumpleExactoEnElBorde()
    {
        var client = await CreateUserAsync();
        Dictionary<TicketPriority, int> slas = new()
        {
            [TicketPriority.Critica] = 60,
            [TicketPriority.Alta] = 120,
            [TicketPriority.Media] = 1440,
            [TicketPriority.Baja] = 4320,
        };
        List<Ticket> due = [];
        foreach (var (priority, sla) in slas)
        {
            due.Add(await CreateTicketAsync(client, priority: priority, createdAt: Ago(sla)));
            await CreateTicketAsync(client, priority: priority, createdAt: Ago(sla).AddTicks(1));
        }

        var overdue = await ListAsync(client, "view=overdue");
        var all = await ListAsync(client);

        AssertTickets(overdue, [.. due]);
        foreach (var item in all.GetProperty("items").EnumerateArray())
        {
            var sla = item.GetProperty("slaMinutes").GetInt32();
            var isDue = due.Any(t => t.Id == item.GetProperty("id").GetInt32());
            Assert.Equal(slas[Enum.Parse<TicketPriority>(item.GetProperty("priority").GetString()!)], sla);
            Assert.Equal(isDue ? sla : sla - 1, item.GetProperty("waitingMinutes").GetInt32());
        }

        Assert.Equal(due.Select(t => t.Id).Order(), Ids(all)[..4].Order());
    }

    [Fact]
    public async Task LaRespuestaPublicaReiniciaElReloj()
    {
        var client = await CreateUserAsync();
        var answered = await CreateTicketAsync(client, 500, TicketPriority.Critica, lastReplyAt: Ago(10));
        var waiting = await CreateTicketAsync(client, 9000, status: TicketStatus.EnEspera, lastReplyAt: Ago(1500));
        var resolved = await CreateTicketAsync(client, 9000, status: TicketStatus.Resuelto);

        AssertTickets(await ListAsync(client, "view=overdue"), waiting);
        var items = (await ListAsync(client)).GetProperty("items").EnumerateArray()
            .ToDictionary(i => i.GetProperty("id").GetInt32());
        Assert.Equal(10, items[answered.Id].GetProperty("waitingMinutes").GetInt32());
        Assert.Equal(Ago(10), items[answered.Id].GetProperty("lastReplyAt").GetDateTimeOffset());
        Assert.Equal(1500, items[waiting.Id].GetProperty("waitingMinutes").GetInt32());
        Assert.Equal(JsonValueKind.Null, items[resolved.Id].GetProperty("waitingMinutes").ValueKind);
        Assert.Equal(JsonValueKind.Null, items[resolved.Id].GetProperty("lastReplyAt").ValueKind);
    }

    [Theory]
    [InlineData("urgency")]
    [InlineData("newest")]
    public async Task PaginarConEmpatesNoRepiteNiSaltea(string sort)
    {
        var client = await CreateUserAsync();
        List<Ticket> created = [];
        for (var i = 0; i < 7; i++)
        {
            created.Add(await CreateTicketAsync(client, createdAt: Ago(30)));
        }

        List<int> seen = [];
        for (var page = 1; page <= 3; page++)
        {
            var result = await ListAsync(client, $"sort={sort}&pageSize=3&page={page}");
            Assert.Equal(7, Total(result));
            Assert.Equal(page, result.GetProperty("page").GetInt32());
            Assert.Equal(3, result.GetProperty("pageSize").GetInt32());
            seen.AddRange(Ids(result));
        }

        Assert.Equal(created.Select(t => t.Id).OrderDescending(), seen);
        var beyond = await ListAsync(client, $"sort={sort}&pageSize=3&page=4");
        Assert.Empty(Ids(beyond));
        Assert.Equal(7, Total(beyond));
    }

    [Fact]
    public async Task SinParametrosDevuelveDiezYAceptaLosTopes()
    {
        var client = await CreateUserAsync();
        for (var i = 0; i < 11; i++)
        {
            await CreateTicketAsync(client);
        }

        Assert.Equal(10, Ids(await ListAsync(client)).Length);
        Assert.Equal(11, Ids(await ListAsync(client, $"pageSize=50&q=&view=ALL")).Length);
        Assert.Empty(Ids(await ListAsync(client, $"pageSize=50&page={int.MaxValue / 50}&q={new string('a', 100)}")));
    }

    [Theory]
    [InlineData("pageSize=0")]
    [InlineData("pageSize=51")]
    [InlineData("pageSize=500")]
    [InlineData("page=0")]
    [InlineData("page=2147483647")]
    [InlineData("page=99999999999999")]
    [InlineData("view=otra")]
    [InlineData("view=99")]
    [InlineData("sort=otro")]
    [InlineData("sort=99")]
    [InlineData("status=Borrado")]
    [InlineData("status=99")]
    [InlineData("status=EnProgreso,Resuelto")]
    [InlineData("status[0]=Abierto,EnProgreso")]
    [InlineData("Filter.Status=Abierto,EnProgreso")]
    [InlineData("filter.status[0]=Abierto,EnProgreso")]
    [InlineData("STATUS=Abierto&STATUS=1")]
    [InlineData("status.index=a&status[a]=1")]
    [InlineData("status=1")]
    [InlineData("status=%2B1")]
    [InlineData("filter.priority=1")]
    [InlineData("priority=Media,Alta")]
    [InlineData("view=1")]
    [InlineData("view=Mine,Waiting")]
    [InlineData("sort=1")]
    [InlineData("priority=9")]
    [InlineData("systemId=abc")]
    public async Task ParametroInvalidoDa400(string query)
    {
        using var response = await GetAsync(await CreateUserAsync(), query);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Theory]
    [InlineData("status=Abierto&status=enespera")]
    [InlineData("status[0]=Abierto&status[1]=EnEspera")]
    [InlineData("filter.status=Abierto&filter.status=EnEspera&filter.systemId={0}")]
    [InlineData("status=Abierto&status=EnEspera&priority=&systemId={0}&page=1&pageSize=5")]
    public async Task VariosEstadosPorNombreSiguenFiltrando(string query)
    {
        var client = await CreateUserAsync();
        var open = await CreateTicketAsync(client);
        var waiting = await CreateTicketAsync(client, status: TicketStatus.EnEspera);
        await CreateTicketAsync(client, status: TicketStatus.Resuelto);

        AssertTickets(await ListAsync(client, string.Format(CultureInfo.InvariantCulture, query, _system.Id)), open, waiting);
    }

    [Fact]
    public async Task ElTextoPuedeLlevarComas()
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client, title: "Falla en altas, bajas y cambios");
        await CreateTicketAsync(client);

        AssertTickets(await ListAsync(client, $"q={Uri.EscapeDataString("altas, bajas")}"), ticket);
    }

    [Fact]
    public async Task TextoDe101CaracteresDa400()
    {
        using var response = await GetAsync(await CreateUserAsync(), $"q={new string('a', 101)}");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task ElTextoBuscaLiteralEnTituloEmpresaEId()
    {
        var client = await CreateUserAsync(company: "Cooperativa Zeta");
        var quote = await CreateTicketAsync(client, title: "Cliente O'Brien sin saldo");
        var percent = await CreateTicketAsync(client, title: "Descuento del 100% mal");
        await CreateTicketAsync(client, title: "Descuento del 1000 mal");
        var underscore = await CreateTicketAsync(client, title: "Falla la col_a del CSV");
        await CreateTicketAsync(client, title: "Falla la colXa del CSV");
        var bracket = await CreateTicketAsync(client, title: "Aviso [ab] repetido");

        async Task<int[]> Search(string q) => Ids(await ListAsync(client, $"q={Uri.EscapeDataString(q)}"));

        Assert.Equal([quote.Id], await Search("O'Brien"));
        Assert.Equal([percent.Id], await Search("100%"));
        Assert.Equal([underscore.Id], await Search("col_a"));
        Assert.Equal([bracket.Id], await Search("[ab]"));
        Assert.Equal([percent.Id], await Search("%"));
        Assert.Empty(await Search("' OR 1=1 --"));
        Assert.Equal(6, (await Search("  zeta  ")).Length);
        Assert.Equal(6, (await Search("   ")).Length);
        Assert.Contains(bracket.Id, await Search($"{bracket.Id}"));
        Assert.Contains(bracket.Id, await Search($" #{bracket.Id} "));
    }

    [Fact]
    public async Task LaFilaTraeNombresSinEmailsNiDescripcion()
    {
        var client = await CreateUserAsync();
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(client, status: TicketStatus.EnEspera, assignee: tech);

        using var response = await GetAsync(client);
        var body = await response.Content.ReadAsStringAsync();

        Assert.DoesNotContain("@", body, StringComparison.Ordinal);
        using var json = JsonDocument.Parse(body);
        var item = json.RootElement.GetProperty("items")[0];
        Assert.Equal(
            [
                "id", "title", "status", "priority", "systemCode", "systemName", "company", "createdByName",
                "assignedToId", "assignedToName", "createdAt", "updatedAt", "lastReplyAt", "waitingMinutes", "slaMinutes",
            ],
            item.EnumerateObject().Select(p => p.Name));
        Assert.Equal(ticket.Id, item.GetProperty("id").GetInt32());
        Assert.Equal("EnEspera", item.GetProperty("status").GetString());
        Assert.Equal("Media", item.GetProperty("priority").GetString());
        Assert.Equal(_system.Code, item.GetProperty("systemCode").GetString());
        Assert.Equal("Acme", item.GetProperty("company").GetString());
        Assert.Equal(client.Name, item.GetProperty("createdByName").GetString());
        Assert.Equal(tech.Id, item.GetProperty("assignedToId").GetInt32());
        Assert.Equal(tech.Name, item.GetProperty("assignedToName").GetString());
    }

    [Fact]
    public async Task LaCantidadDeConsultasNoCreceConLasFilas()
    {
        var admin = await CreateUserAsync(Role.Admin);
        await CreateTicketAsync(await CreateUserAsync(), assignee: admin);
        _queries.Count = 0;
        await ListAsync(admin, $"systemId={_system.Id}");
        var withOne = _queries.Count;

        for (var i = 0; i < 5; i++)
        {
            await CreateTicketAsync(await CreateUserAsync(), assignee: await CreateUserAsync(Role.Tecnico));
        }

        _queries.Count = 0;
        Assert.Equal(6, Ids(await ListAsync(admin, $"systemId={_system.Id}")).Length);

        Assert.Equal(2, withOne);
        Assert.Equal(2, _queries.Count);
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; } = now;

        public override DateTimeOffset GetUtcNow() => Now;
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

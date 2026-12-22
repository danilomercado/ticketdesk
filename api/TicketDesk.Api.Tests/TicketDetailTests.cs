using System.Buffers.Binary;
using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using TicketDesk.Api.Controllers;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Tests;

[Collection(SqlServerDefinition.Name)]
public sealed class TicketDetailTests : TicketTestBase
{
    private readonly SaveHook _hook;

    public TicketDetailTests(SqlServerFixture fixture)
        : this(fixture, new SaveHook())
    {
    }

    private TicketDetailTests(SqlServerFixture fixture, SaveHook hook)
        : base(fixture, hook) => _hook = hook;

    [Theory]
    [InlineData(Role.Cliente)]
    [InlineData(Role.Tecnico)]
    [InlineData(Role.Admin)]
    public async Task AltaValidaQuedaAbiertaConSuHistorial(Role role)
    {
        var author = await CreateUserAsync(role);
        var body = Body(title: "  No imprime remitos  ");
        // Campos que pone el servidor: se ignoran.
        body["status"] = "Cerrado";
        body["createdById"] = -5;
        body["createdAt"] = "2000-01-01T00:00:00Z";

        using var response = await PostAsync(author, body);
        var created = await ReadAsync(response, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetInt32();
        var read = await ReadAsync(await GetAsync(author, id), HttpStatusCode.OK);

        Assert.EndsWith($"/api/tickets/{id}", response.Headers.Location!.ToString(), StringComparison.OrdinalIgnoreCase);
        Assert.Equal(created.GetRawText(), read.GetRawText());
        Assert.Equal("No imprime remitos", read.GetProperty("title").GetString());
        Assert.Equal("Abierto", read.GetProperty("status").GetString());
        Assert.Equal(author.Id, read.GetProperty("createdById").GetInt32());
        Assert.Equal(Sys.Id, read.GetProperty("systemId").GetInt32());
        Assert.Equal(Clock.Now, read.GetProperty("createdAt").GetDateTimeOffset());
        Assert.Equal(Clock.Now, read.GetProperty("updatedAt").GetDateTimeOffset());
        Assert.Equal(0, read.GetProperty("waitingMinutes").GetInt32());
        Assert.Equal(1440, read.GetProperty("slaMinutes").GetInt32());
        Assert.Equal(JsonValueKind.Null, read.GetProperty("firstResponseAt").ValueKind);
        Assert.Equal(8, read.GetProperty("rowVersion").GetBytesFromBase64().Length);
        var change = Assert.Single(read.GetProperty("history").EnumerateArray());
        Assert.Equal("Abierto", change.GetProperty("from").GetString());
        Assert.Equal("Abierto", change.GetProperty("to").GetString());
        Assert.Equal(author.Name, change.GetProperty("changedByName").GetString());
        Assert.Equal(Clock.Now, change.GetProperty("changedAt").GetDateTimeOffset());
        Assert.DoesNotContain("@", read.GetRawText(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task ElHistorialVieneEnOrdenCronologico()
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client, status: TicketStatus.Resuelto);
        foreach (var (from, to, minutes) in new[]
        {
            (TicketStatus.EnProgreso, TicketStatus.Resuelto, 1),
            (TicketStatus.Abierto, TicketStatus.EnProgreso, 5),
        })
        {
            await SaveAsync(new TicketStatusChange { TicketId = ticket.Id, From = from, To = to, ChangedById = client.Id, ChangedAt = Ago(minutes) });
        }

        var read = await ReadAsync(await GetAsync(client, ticket.Id), HttpStatusCode.OK);

        Assert.Equal(["EnProgreso", "Resuelto"], read.GetProperty("history").EnumerateArray().Select(c => c.GetProperty("to").GetString()));
    }

    [Fact]
    public async Task ClienteConTicketAjenoRecibeElMismo404QueUnoInexistente()
    {
        var mine = await CreateUserAsync();
        var foreign = await CreateTicketAsync(await CreateUserAsync(), status: TicketStatus.EnProgreso);
        var body = Body(rowVersion: new byte[8], assignedToId: mine.Id, systemId: int.MaxValue);

        var readForeign = await ProblemAsync(await GetAsync(mine, foreign.Id), HttpStatusCode.NotFound);
        var readMissing = await ProblemAsync(await GetAsync(mine, int.MaxValue), HttpStatusCode.NotFound);
        var editForeign = await ProblemAsync(await PutAsync(mine, foreign.Id, body), HttpStatusCode.NotFound);
        var editMissing = await ProblemAsync(await PutAsync(mine, int.MaxValue, body), HttpStatusCode.NotFound);

        Assert.Equal(readMissing, readForeign);
        Assert.Equal(readMissing, editForeign);
        Assert.Equal(readMissing, editMissing);
        Assert.Equal(foreign.Title, (await FindAsync(foreign.Id)).Title);
    }

    [Theory]
    [InlineData(TicketStatus.EnProgreso)]
    [InlineData(TicketStatus.EnEspera)]
    [InlineData(TicketStatus.Resuelto)]
    [InlineData(TicketStatus.Cerrado)]
    public async Task ClienteNoEditaSiNoEstaAbiertoYPersonalSi(TicketStatus status)
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client, status: status);
        // El 403 gana sobre la referencia inválida y sobre la versión vieja.
        var bad = Body(rowVersion: new byte[8], systemId: int.MaxValue);

        await ProblemAsync(await PutAsync(client, ticket.Id, bad), HttpStatusCode.Forbidden);
        Assert.Equal(ticket.Title, (await FindAsync(ticket.Id)).Title);

        using var staff = await PutAsync(await CreateUserAsync(Role.Tecnico), ticket.Id, Body(ticket.RowVersion));
        Assert.Equal(status.ToString(), (await ReadAsync(staff, HttpStatusCode.OK)).GetProperty("status").GetString());
    }

    [Fact]
    public async Task ClienteEditaElPropioAbiertoYConservaElAsignado()
    {
        var client = await CreateUserAsync();
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(client, minutesAgo: 30, assignee: tech);

        var edited = await ReadAsync(
            await PutAsync(client, ticket.Id, Body(ticket.RowVersion, title: "Título corregido", priority: "Alta")),
            HttpStatusCode.OK);

        Assert.Equal("Título corregido", edited.GetProperty("title").GetString());
        Assert.Equal("Alta", edited.GetProperty("priority").GetString());
        Assert.Equal(tech.Id, edited.GetProperty("assignedToId").GetInt32());
        Assert.Equal(client.Id, edited.GetProperty("createdById").GetInt32());
        Assert.Equal(ticket.CreatedAt, edited.GetProperty("createdAt").GetDateTimeOffset());
        Assert.Equal(Clock.Now, edited.GetProperty("updatedAt").GetDateTimeOffset());
        Assert.NotEqual(Convert.ToBase64String(ticket.RowVersion), edited.GetProperty("rowVersion").GetString());
    }

    [Fact]
    public async Task ClienteNoPuedeAsignar()
    {
        var client = await CreateUserAsync();
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(client);

        await ProblemAsync(await PostAsync(client, Body(assignedToId: tech.Id, systemId: int.MaxValue)), HttpStatusCode.Forbidden);
        await ProblemAsync(await PutAsync(client, ticket.Id, Body(ticket.RowVersion, assignedToId: tech.Id)), HttpStatusCode.Forbidden);

        await using var db = Fixture.CreateContext();
        var saved = Assert.Single(await db.Tickets.Where(t => t.CreatedById == client.Id).ToListAsync());
        Assert.Null(saved.AssignedToId);
        Assert.Equal(ticket.RowVersion, saved.RowVersion);
    }

    [Theory]
    [InlineData(Role.Tecnico)]
    [InlineData(Role.Admin)]
    public async Task PersonalAsignaReasignaYDesasigna(Role role)
    {
        var staff = await CreateUserAsync(role);
        var tech = await CreateUserAsync(Role.Tecnico);
        var current = await ReadAsync(await PostAsync(staff, Body(assignedToId: tech.Id)), HttpStatusCode.Created);
        var id = current.GetProperty("id").GetInt32();
        Assert.Equal(tech.Id, current.GetProperty("assignedToId").GetInt32());

        foreach (var assignee in new[] { staff.Id, (int?)null })
        {
            var body = Body(current.GetProperty("rowVersion").GetBytesFromBase64(), assignedToId: assignee);
            current = await ReadAsync(await PutAsync(staff, id, body), HttpStatusCode.OK);
            Assert.Equal(assignee, (await FindAsync(id)).AssignedToId);
        }
    }

    [Theory]
    [InlineData("cliente")]
    [InlineData("inactivo")]
    [InlineData("inexistente")]
    public async Task AsignadoInvalidoDa400(string kind)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        var assignee = kind switch
        {
            "cliente" => (await CreateUserAsync()).Id,
            "inactivo" => (await CreateInactiveTechAsync()).Id,
            _ => int.MaxValue,
        };

        await FieldErrorAsync(await PostAsync(admin, Body(assignedToId: assignee)), "AssignedToId");
        await FieldErrorAsync(await PutAsync(admin, ticket.Id, Body(ticket.RowVersion, assignedToId: assignee)), "AssignedToId");
        Assert.Null((await FindAsync(ticket.Id)).AssignedToId);
    }

    [Fact]
    public async Task LoQueNoCambiaNoSeRevalida()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var tech = await CreateInactiveTechAsync();
        var retired = await SaveAsync(new AffectedSystem { Code = Guid.NewGuid().ToString("N")[..6].ToUpperInvariant(), Name = "Viejo", IsActive = false });
        var ticket = await CreateTicketAsync(await CreateUserAsync(), assignee: tech, systemId: retired.Id);

        using var response = await PutAsync(admin, ticket.Id, Body(ticket.RowVersion, assignedToId: tech.Id, systemId: retired.Id));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SistemaInexistenteOInactivoDa400(bool exists)
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client);
        var systemId = exists
            ? (await SaveAsync(new AffectedSystem { Code = Guid.NewGuid().ToString("N")[..6].ToUpperInvariant(), Name = "Viejo", IsActive = false })).Id
            : int.MaxValue;

        await FieldErrorAsync(await PostAsync(client, Body(systemId: systemId)), "SystemId");
        // Con versión vieja también: las referencias se informan antes que el conflicto.
        await FieldErrorAsync(await PutAsync(client, ticket.Id, Body(new byte[8], systemId: systemId)), "SystemId");
        await using var db = Fixture.CreateContext();
        Assert.Equal(1, await db.Tickets.CountAsync(t => t.CreatedById == client.Id));
    }

    [Theory]
    [InlineData("title", null)]
    [InlineData("title", "\"Corto12\"")]
    [InlineData("title", "\"        \"")]
    [InlineData("title", "\"  Corto12  \"")]
    [InlineData("description", null)]
    [InlineData("description", "\"                         \"")]
    [InlineData("description", "\"diecinueve letras..\"")]
    [InlineData("priority", null)]
    [InlineData("priority", "2")]
    [InlineData("priority", "\"2\"")]
    [InlineData("priority", "\"Urgente\"")]
    [InlineData("priority", "\"Media,Alta\"")]
    [InlineData("systemId", null)]
    [InlineData("rowVersion", null)]
    [InlineData("rowVersion", "\"no es base64\"")]
    [InlineData("rowVersion", "\"AAAA\"")]
    [InlineData("rowVersion", "\"AAAAAAAAAAAA\"")]
    public async Task CampoInvalidoOAusenteDa400(string field, string? json)
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client);

        // json null = el campo no viaja.
        JsonObject Invalid(JsonObject body)
        {
            body.Remove(field);
            if (json is not null)
            {
                body[field] = JsonNode.Parse(json);
            }

            return body;
        }

        await FieldErrorAsync(await PutAsync(client, ticket.Id, Invalid(Body(ticket.RowVersion))), field);
        if (field != "rowVersion")
        {
            await FieldErrorAsync(await PostAsync(client, Invalid(Body())), field);
        }

        await using var db = Fixture.CreateContext();
        Assert.Equal(ticket.RowVersion, Assert.Single(await db.Tickets.Where(t => t.CreatedById == client.Id).ToListAsync()).RowVersion);
    }

    [Fact]
    public async Task TituloDe121YDescripcionDe4001Dan400()
    {
        var client = await CreateUserAsync();

        await FieldErrorAsync(await PostAsync(client, Body(title: new string('a', 121))), "title");
        await FieldErrorAsync(await PostAsync(client, Body(description: new string('a', 4001))), "description");
    }

    [Theory]
    [InlineData(8, 20)]
    [InlineData(120, 4000)]
    public async Task LosLimitesExactosSeAceptanYaRecortados(int title, int description)
    {
        var client = await CreateUserAsync();
        var body = Body(title: $"  {new string('t', title)}  ", description: $"\n{new string('d', description)}\n");

        var created = await ReadAsync(await PostAsync(client, body), HttpStatusCode.Created);

        Assert.Equal(title, created.GetProperty("title").GetString()!.Length);
        Assert.Equal(description, created.GetProperty("description").GetString()!.Length);
    }

    [Fact]
    public async Task SinTokenDa401()
    {
        using var get = await GetAsync(null, 1);
        using var post = await PostAsync(null, Body());
        using var put = await PutAsync(null, 1, Body(new byte[8]));

        Assert.All([get, post, put], r => Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode));
    }

    [Theory]
    [InlineData(Role.Cliente)]
    [InlineData(Role.Admin)]
    public async Task VersionViejaDa409SinPisarDatos(Role role)
    {
        var client = await CreateUserAsync();
        var editor = role == Role.Cliente ? client : await CreateUserAsync(role);
        var ticket = await CreateTicketAsync(client);
        using var first = await PutAsync(editor, ticket.Id, Body(ticket.RowVersion, title: "Primera edición"));
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);

        await ProblemAsync(await PutAsync(editor, ticket.Id, Body(ticket.RowVersion, title: "Segunda edición")), HttpStatusCode.Conflict);

        Assert.Equal("Primera edición", (await FindAsync(ticket.Id)).Title);
    }

    [Fact]
    public async Task CambioDeEstadoEntreLecturaYGuardadoDelClienteDa409()
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client);
        _hook.BeforeSave = async () =>
        {
            await using var db = Fixture.CreateContext();
            await db.Tickets.Where(t => t.Id == ticket.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.Status, TicketStatus.EnProgreso));
        };

        await ProblemAsync(await PutAsync(client, ticket.Id, Body(ticket.RowVersion, title: "Llega tarde")), HttpStatusCode.Conflict);

        var saved = await FindAsync(ticket.Id);
        Assert.Equal(TicketStatus.EnProgreso, saved.Status);
        Assert.Equal(ticket.Title, saved.Title);
    }

    // Las versiones son un contador de la base: se puede adivinar la que va a tener el próximo cambio.
    [Theory]
    [InlineData(Role.Cliente)]
    [InlineData(Role.Tecnico)]
    public async Task VersionAdivinadaConCambioEnElMedioDa409(Role role)
    {
        var client = await CreateUserAsync();
        var editor = role == Role.Cliente ? client : await CreateUserAsync(role);
        var ticket = await CreateTicketAsync(client);
        // @@DBTS es de toda la base: sirve porque los tests que la usan corren de a uno (misma colección).
        await using var reader = Fixture.CreateContext();
        var last = await reader.Database
            .SqlQuery<long>($"SELECT CAST(@@DBTS AS bigint) AS Value")
            .SingleAsync();
        var guess = new byte[8];
        BinaryPrimitives.WriteInt64BigEndian(guess, last + 1);
        _hook.BeforeSave = async () =>
        {
            await using var db = Fixture.CreateContext();
            await db.Tickets.Where(t => t.Id == ticket.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.Status, TicketStatus.EnProgreso));
        };

        await ProblemAsync(await PutAsync(editor, ticket.Id, Body(guess, title: "Versión adivinada")), HttpStatusCode.Conflict);

        Assert.Equal(ticket.Title, (await FindAsync(ticket.Id)).Title);
    }

    [Fact]
    public async Task DosEdicionesSimultaneasDanUn200YUn409()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        // Los dos requests leen antes de que alguno guarde.
        var arrived = 0;
        var both = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        _hook.BeforeSave = () =>
        {
            if (Interlocked.Increment(ref arrived) == 2)
            {
                both.SetResult();
            }

            return both.Task.WaitAsync(TimeSpan.FromSeconds(30));
        };

        var responses = await Task.WhenAll(
            PutAsync(admin, ticket.Id, Body(ticket.RowVersion, title: "Edición uno")),
            PutAsync(admin, ticket.Id, Body(ticket.RowVersion, title: "Edición dos")));

        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.Conflict], responses.Select(r => r.StatusCode).Order());
        var winner = await ReadAsync(responses.Single(r => r.StatusCode == HttpStatusCode.OK), HttpStatusCode.OK);
        Assert.Equal(winner.GetProperty("title").GetString(), (await FindAsync(ticket.Id)).Title);
        responses.Single(r => r.StatusCode == HttpStatusCode.Conflict).Dispose();
    }

    [Fact]
    public void ElConversorDeEnumsSoloLeeUnNombre()
    {
        var options = new JsonSerializerOptions { Converters = { new EnumNameJsonConverter() } };

        foreach (var json in new[] { "\"EnProgreso,EnEspera\"", "1", "\"1\"" })
        {
            Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<TicketStatus>(json, options));
        }

        Assert.Equal(TicketStatus.EnEspera, JsonSerializer.Deserialize<TicketStatus?>("\"enespera\"", options));
        Assert.Equal("\"EnProgreso\"", JsonSerializer.Serialize(TicketStatus.EnProgreso, options));
    }

    private Task<User> CreateInactiveTechAsync() => SaveAsync(new User
    {
        Name = "Técnico de baja",
        Email = $"{Guid.NewGuid():N}@example.com",
        PasswordHash = "hash",
        Role = Role.Tecnico,
        IsActive = false,
        CreatedAt = Clock.Now,
    });

    private JsonObject Body(
        byte[]? rowVersion = null,
        string title = "No carga el módulo",
        string description = "Al abrir el módulo queda cargando para siempre.",
        string priority = "Media",
        int? systemId = null,
        int? assignedToId = null)
    {
        var body = new JsonObject
        {
            ["title"] = title,
            ["description"] = description,
            ["priority"] = priority,
            ["systemId"] = systemId ?? Sys.Id,
            ["assignedToId"] = assignedToId,
        };
        if (rowVersion is not null)
        {
            body["rowVersion"] = Convert.ToBase64String(rowVersion);
        }

        return body;
    }

    private Task<HttpResponseMessage> GetAsync(User? user, int id) => SendAsync(HttpMethod.Get, $"/api/tickets/{id}", user);

    private Task<HttpResponseMessage> PostAsync(User? user, JsonObject body)
        => SendAsync(HttpMethod.Post, "/api/tickets", user, body.ToJsonString());

    private Task<HttpResponseMessage> PutAsync(User? user, int id, JsonObject body)
        => SendAsync(HttpMethod.Put, $"/api/tickets/{id}", user, body.ToJsonString());

    private async Task<Ticket> FindAsync(int id)
    {
        await using var db = Fixture.CreateContext();
        return await db.Tickets.SingleAsync(t => t.Id == id);
    }

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(expected == response.StatusCode, $"{(int)response.StatusCode}: {body}");
        using var json = JsonDocument.Parse(body);
        return json.RootElement.Clone();
    }

    // ProblemDetails sin el traceId, que cambia en cada request.
    private static async Task<string> ProblemAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        using (response)
        {
            var problem = await ReadAsync(response, expected);
            Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
            return string.Join(';', problem.EnumerateObject().Where(p => p.Name != "traceId").Select(p => $"{p.Name}={p.Value}"));
        }
    }

    // Las claves llegan como "Title" (validación) o "$.priority" (lectura del JSON).
    private static async Task FieldErrorAsync(HttpResponseMessage response, string field)
    {
        using (response)
        {
            var problem = await ReadAsync(response, HttpStatusCode.BadRequest);
            Assert.Contains(
                problem.GetProperty("errors").EnumerateObject(),
                e => e.Name.EndsWith(field, StringComparison.OrdinalIgnoreCase));
        }
    }

    private sealed class SaveHook : SaveChangesInterceptor
    {
        public Func<Task>? BeforeSave { get; set; }

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (BeforeSave is { } hook)
            {
                await hook();
            }

            return result;
        }
    }
}

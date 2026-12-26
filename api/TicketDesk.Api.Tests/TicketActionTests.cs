using System.Data.Common;
using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Tests;

[Collection(SqlServerDefinition.Name)]
public sealed class TicketActionTests : TicketTestBase
{
    private readonly SaveHook _hook;
    private readonly ReadHook _reads;

    public TicketActionTests(SqlServerFixture fixture)
        : this(fixture, new SaveHook(), new ReadHook())
    {
    }

    private TicketActionTests(SqlServerFixture fixture, SaveHook hook, ReadHook reads)
        : base(fixture, hook, reads)
    {
        _hook = hook;
        _reads = reads;
    }

    // La tabla esperada se escribe acá aparte de la del servicio: desde => destinos válidos.
    [Theory]
    [InlineData(TicketStatus.Abierto, "EnProgreso EnEspera Resuelto")]
    [InlineData(TicketStatus.EnProgreso, "EnEspera Resuelto")]
    [InlineData(TicketStatus.EnEspera, "EnProgreso Resuelto")]
    [InlineData(TicketStatus.Resuelto, "Cerrado Abierto")]
    [InlineData(TicketStatus.Cerrado, "")]
    public async Task TecnicoSoloHaceLasTransicionesDeLaTabla(TicketStatus from, string allowed)
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var client = await CreateUserAsync();

        foreach (var to in Enum.GetValues<TicketStatus>())
        {
            var expected = allowed.Split(' ').Contains(to.ToString()) ? HttpStatusCode.OK : HttpStatusCode.BadRequest;
            await CheckTransitionAsync(tech, client, from, to, expected);
        }
    }

    [Theory]
    [InlineData(TicketStatus.Abierto, "")]
    [InlineData(TicketStatus.EnProgreso, "")]
    [InlineData(TicketStatus.EnEspera, "")]
    [InlineData(TicketStatus.Resuelto, "Cerrado Abierto")]
    [InlineData(TicketStatus.Cerrado, "")]
    public async Task ClienteSoloCierraOReabreLoResuelto(TicketStatus from, string allowed)
    {
        var client = await CreateUserAsync();

        foreach (var to in Enum.GetValues<TicketStatus>())
        {
            var expected = allowed.Split(' ').Contains(to.ToString()) ? HttpStatusCode.OK : HttpStatusCode.Forbidden;
            await CheckTransitionAsync(client, client, from, to, expected);
        }
    }

    [Fact]
    public async Task ElHistorialQuedaEnOrdenConSuAutor()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client);

        using var first = await StatusAsync(admin, ticket.Id, "Resuelto");
        Clock.Now = Clock.Now.AddMinutes(1);
        var read = await ReadAsync(await StatusAsync(client, ticket.Id, "Cerrado"), HttpStatusCode.OK);

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(
            [$"Abierto>Resuelto:{admin.Name}", $"Resuelto>Cerrado:{client.Name}"],
            read.GetProperty("history").EnumerateArray().Select(c => $"{c.GetProperty("from")}>{c.GetProperty("to")}:{c.GetProperty("changedByName")}"));
        Assert.Equal(Clock.Now, read.GetProperty("updatedAt").GetDateTimeOffset());
        await using var db = Fixture.CreateContext();
        Assert.Equal(
            [admin.Id, client.Id],
            await db.TicketStatusChanges.Where(c => c.TicketId == ticket.Id).OrderBy(c => c.ChangedAt).Select(c => c.ChangedById).ToListAsync());
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"status":null}""")]
    [InlineData("""{"status":1}""")]
    [InlineData("""{"status":"1"}""")]
    [InlineData("""{"status":"EnProgreso,Resuelto"}""")]
    [InlineData("""{"status":"Pausado"}""")]
    public async Task EstadoAusenteOInvalidoDa400(string json)
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync());

        await FieldErrorAsync(await SendAsync(HttpMethod.Patch, $"/api/tickets/{ticket.Id}/status", tech, json), "status");

        await AssertUntouchedAsync(ticket);
    }

    [Theory]
    [InlineData(Role.Tecnico)]
    [InlineData(Role.Admin)]
    public async Task PersonalAsignaReasignaYDesasignaEnCualquierEstadoSinHistorial(Role role)
    {
        var staff = await CreateUserAsync(role);
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync(), status: TicketStatus.Cerrado);

        foreach (var assignee in new[] { tech.Id, staff.Id, (int?)null })
        {
            Clock.Now = Clock.Now.AddMinutes(1);
            var read = await ReadAsync(await AssignAsync(staff, ticket.Id, assignee), HttpStatusCode.OK);

            var saved = await FindAsync(ticket.Id);
            Assert.Equal(assignee, saved.AssignedToId);
            Assert.Equal(Clock.Now, saved.UpdatedAt);
            Assert.Equal(TicketStatus.Cerrado, saved.Status);
            Assert.Empty(read.GetProperty("history").EnumerateArray());
        }
    }

    [Theory]
    [InlineData("cliente")]
    [InlineData("inactivo")]
    [InlineData("inexistente")]
    public async Task AsignarAAlguienInvalidoDa400(string kind)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        var assignee = kind switch
        {
            "cliente" => (await CreateUserAsync()).Id,
            "inactivo" => (await SaveAsync(new User
            {
                Name = "Técnico de baja",
                Email = $"{Guid.NewGuid():N}@example.com",
                PasswordHash = "hash",
                Role = Role.Tecnico,
                IsActive = false,
                CreatedAt = Clock.Now,
            })).Id,
            _ => int.MaxValue,
        };

        await FieldErrorAsync(await AssignAsync(admin, ticket.Id, assignee), "AssignedToId");

        await AssertUntouchedAsync(ticket);
    }

    [Fact]
    public async Task ReasignarAlMismoQueYaEstaInactivoDa400()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync(), assignee: tech);
        await using var db = Fixture.CreateContext();
        await db.Users.Where(u => u.Id == tech.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsActive, false));

        await FieldErrorAsync(await AssignAsync(admin, ticket.Id, tech.Id), "AssignedToId");

        await AssertUntouchedAsync(ticket);
    }

    [Fact]
    public async Task SiFallaElHistorialElEstadoNoCambia()
    {
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        // Token de un usuario que no está en la base: el UPDATE pasa y el INSERT del historial viola la clave foránea.
        var ghost = new User { Id = int.MaxValue, Name = "Fantasma", Email = "fantasma@example.com", Role = Role.Tecnico };

        using var response = await StatusAsync(ghost, ticket.Id, "Resuelto");

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        // El 500 tiene que venir del INSERT del historial, o sea después del UPDATE.
        Assert.Contains(Logs.Entries, e => e.Contains(nameof(DbUpdateException), StringComparison.Ordinal)
            && e.Contains("FK_TicketStatusChanges", StringComparison.Ordinal));

        var saved = await FindAsync(ticket.Id);
        Assert.Equal(TicketStatus.Abierto, saved.Status);
        Assert.Equal(ticket.RowVersion, saved.RowVersion);
    }

    // Mismo orden de bloqueo que el DELETE (ticket, después historial): al revés hay deadlock.
    [Fact]
    public async Task ElTicketSeActualizaAntesDeInsertarElHistorial()
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        var commands = new List<string>();
        _reads.BeforeRead = command =>
        {
            commands.Add(command);
            return Task.CompletedTask;
        };

        using var response = await StatusAsync(tech, ticket.Id, "Resuelto");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var update = commands.FindIndex(c => c.Contains("UPDATE [Tickets]", StringComparison.Ordinal));
        var insert = commands.FindIndex(c => c.Contains("INSERT INTO [TicketStatusChanges]", StringComparison.Ordinal));
        Assert.True(update >= 0 && insert > update, $"UPDATE en {update}, INSERT en {insert}");
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"otro":1}""")]
    [InlineData("""{"assignedToId":"nadie"}""")]
    public async Task AsignadoAusenteOIlegibleDa400SinDesasignar(string json)
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync(), assignee: tech);

        await FieldErrorAsync(await SendAsync(HttpMethod.Patch, $"/api/tickets/{ticket.Id}/assignee", tech, json), "AssignedToId");

        await AssertUntouchedAsync(ticket);
    }

    [Fact]
    public async Task ClienteNoAsignaElPropio()
    {
        var client = await CreateUserAsync();
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(client, assignee: tech);

        await ProblemAsync(await AssignAsync(client, ticket.Id, null), HttpStatusCode.Forbidden);
        // El 403 gana sobre un asignado inválido.
        await ProblemAsync(await AssignAsync(client, ticket.Id, int.MaxValue), HttpStatusCode.Forbidden);

        await AssertUntouchedAsync(ticket);
    }

    [Fact]
    public async Task ClienteSobreAjenoRecibeElMismo404QueUnoInexistente()
    {
        var mine = await CreateUserAsync();
        var foreign = await CreateTicketAsync(await CreateUserAsync(), status: TicketStatus.Resuelto);

        var missing = await ProblemAsync(await StatusAsync(mine, int.MaxValue, "Cerrado"), HttpStatusCode.NotFound);
        Assert.Equal(missing, await ProblemAsync(await StatusAsync(mine, foreign.Id, "Cerrado"), HttpStatusCode.NotFound));
        Assert.Equal(missing, await ProblemAsync(await StatusAsync(mine, foreign.Id, "EnProgreso"), HttpStatusCode.NotFound));
        Assert.Equal(missing, await ProblemAsync(await AssignAsync(mine, int.MaxValue, mine.Id), HttpStatusCode.NotFound));
        Assert.Equal(missing, await ProblemAsync(await AssignAsync(mine, foreign.Id, mine.Id), HttpStatusCode.NotFound));

        await AssertUntouchedAsync(foreign);
    }

    [Fact]
    public async Task AdminBorraElTicketConSusComentariosEHistorialYNadaMas()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var client = await CreateUserAsync();
        var doomed = await CreateTicketAsync(client);
        var other = await CreateTicketAsync(client);
        foreach (var ticket in new[] { doomed, other })
        {
            await SaveAsync(new Comment { TicketId = ticket.Id, AuthorId = client.Id, Body = "Sigue igual", CreatedAt = Clock.Now });
            await SaveAsync(new TicketStatusChange { TicketId = ticket.Id, ChangedById = client.Id, ChangedAt = Clock.Now });
        }

        using var first = await DeleteAsync(admin, doomed.Id);
        var second = await DeleteAsync(admin, doomed.Id);

        Assert.Equal(HttpStatusCode.NoContent, first.StatusCode);
        await ProblemAsync(second, HttpStatusCode.NotFound);
        int[] ids = [doomed.Id, other.Id];
        await using var db = Fixture.CreateContext();
        Assert.Equal([other.Id], await db.Tickets.Where(t => ids.Contains(t.Id)).Select(t => t.Id).ToListAsync());
        Assert.Equal([other.Id], await db.Comments.Where(c => ids.Contains(c.TicketId)).Select(c => c.TicketId).ToListAsync());
        Assert.Equal([other.Id], await db.TicketStatusChanges.Where(c => ids.Contains(c.TicketId)).Select(c => c.TicketId).ToListAsync());
    }

    [Theory]
    [InlineData(Role.Tecnico)]
    [InlineData(Role.Cliente)]
    public async Task SoloAdminPuedeBorrar(Role role)
    {
        var user = await CreateUserAsync(role);
        var ticket = await CreateTicketAsync(role == Role.Cliente ? user : await CreateUserAsync());

        using var existing = await DeleteAsync(user, ticket.Id);
        using var missing = await DeleteAsync(user, int.MaxValue);

        Assert.Equal(HttpStatusCode.Forbidden, existing.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, missing.StatusCode);
        await AssertUntouchedAsync(ticket);
    }

    // El token sigue diciendo Admin, pero la base ya no.
    [Theory]
    [InlineData(Role.Admin, false)]
    [InlineData(Role.Tecnico, true)]
    [InlineData(Role.Cliente, true)]
    public async Task AdminDadoDeBajaODegradadoNoPuedeBorrar(Role role, bool isActive)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        await using (var db = Fixture.CreateContext())
        {
            await db.Users.Where(u => u.Id == admin.Id).ExecuteUpdateAsync(s => s
                .SetProperty(u => u.Role, role)
                .SetProperty(u => u.IsActive, isActive));
        }

        var existing = await ProblemAsync(await DeleteAsync(admin, ticket.Id), HttpStatusCode.Forbidden);
        var missing = await ProblemAsync(await DeleteAsync(admin, int.MaxValue), HttpStatusCode.Forbidden);

        Assert.Contains("title=Tu usuario ya no es un admin activo.", existing);
        Assert.Equal(existing, missing);
        await AssertUntouchedAsync(ticket);
    }

    [Fact]
    public async Task SinTokenDa401()
    {
        var ticket = await CreateTicketAsync(await CreateUserAsync());

        using var status = await StatusAsync(null, ticket.Id, "Resuelto");
        using var assignee = await AssignAsync(null, ticket.Id, null);
        using var delete = await DeleteAsync(null, ticket.Id);

        Assert.All([status, assignee, delete], r => Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode));
        await AssertUntouchedAsync(ticket);
    }

    [Fact]
    public async Task DosCambiosDeEstadoSimultaneosDanUn200YUn409()
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        // Los dos requests leen Abierto antes de que alguno guarde.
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
            StatusAsync(tech, ticket.Id, "EnProgreso"),
            StatusAsync(tech, ticket.Id, "EnEspera"));

        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.Conflict], responses.Select(r => r.StatusCode).Order());
        var winner = await ReadAsync(responses.Single(r => r.StatusCode == HttpStatusCode.OK), HttpStatusCode.OK);
        await using var db = Fixture.CreateContext();
        var change = Assert.Single(await db.TicketStatusChanges.Where(c => c.TicketId == ticket.Id).ToListAsync());
        Assert.Equal(winner.GetProperty("status").GetString(), change.To.ToString());
        Assert.Equal(change.To, (await FindAsync(ticket.Id)).Status);
        foreach (var response in responses)
        {
            response.Dispose();
        }
    }

    [Theory]
    [InlineData("status")]
    [InlineData("assignee")]
    public async Task CambioEntreLecturaYGuardadoDa409(string action)
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        _hook.BeforeSave = async () =>
        {
            await using var db = Fixture.CreateContext();
            await db.Tickets.Where(t => t.Id == ticket.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.Title, "Cambiado en el medio"));
        };

        await ProblemAsync(await PatchAsync(action, tech, ticket.Id), HttpStatusCode.Conflict);

        var saved = await FindAsync(ticket.Id);
        Assert.Equal(TicketStatus.Abierto, saved.Status);
        Assert.Null(saved.AssignedToId);
        await using var check = Fixture.CreateContext();
        Assert.False(await check.TicketStatusChanges.AnyAsync(c => c.TicketId == ticket.Id));
    }

    [Theory]
    [InlineData("status")]
    [InlineData("assignee")]
    public async Task BorradoEntreLecturaYGuardadoDa409(string action)
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        _hook.BeforeSave = async () =>
        {
            await using var db = Fixture.CreateContext();
            await db.Tickets.Where(t => t.Id == ticket.Id).ExecuteDeleteAsync();
        };

        await ProblemAsync(await PatchAsync(action, tech, ticket.Id), HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task BorradoEntreLasDosLecturasDelDetalleDa404()
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client);
        var reads = 0;
        _reads.BeforeRead = async _ =>
        {
            if (++reads == 2)
            {
                await using var db = Fixture.CreateContext();
                await db.Tickets.Where(t => t.Id == ticket.Id).ExecuteDeleteAsync();
            }
        };

        await ProblemAsync(await SendAsync(HttpMethod.Get, $"/api/tickets/{ticket.Id}", client), HttpStatusCode.NotFound);

        // La segunda lectura existió: el 404 no salió de la primera.
        Assert.Equal(2, reads);
    }

    private async Task CheckTransitionAsync(User actor, User author, TicketStatus from, TicketStatus to, HttpStatusCode expected)
    {
        var replied = Ago(5);
        var ticket = await CreateTicketAsync(author, status: from, lastReplyAt: replied);

        using var response = await StatusAsync(actor, ticket.Id, to.ToString());
        var body = await ReadAsync(response, expected);

        var saved = await FindAsync(ticket.Id);
        await using var db = Fixture.CreateContext();
        var history = await db.TicketStatusChanges.Where(c => c.TicketId == ticket.Id).ToListAsync();
        if (expected == HttpStatusCode.OK)
        {
            Assert.Equal(to.ToString(), body.GetProperty("status").GetString());
            Assert.Equal(to, saved.Status);
            Assert.Equal(Clock.Now, saved.UpdatedAt);
            Assert.Equal(replied, saved.LastClientReplyAt);
            Assert.Null(saved.FirstResponseAt);
            var change = Assert.Single(history);
            Assert.Equal((from, to, actor.Id, Clock.Now), (change.From, change.To, change.ChangedById, change.ChangedAt));
            return;
        }

        if (expected == HttpStatusCode.BadRequest)
        {
            Assert.Contains(body.GetProperty("errors").EnumerateObject(), e => e.Name.Equals("Status", StringComparison.OrdinalIgnoreCase));
        }

        Assert.Equal(from, saved.Status);
        Assert.Equal(ticket.RowVersion, saved.RowVersion);
        Assert.Empty(history);
    }

    private async Task AssertUntouchedAsync(Ticket ticket) => Assert.Equal(ticket.RowVersion, (await FindAsync(ticket.Id)).RowVersion);

    private Task<HttpResponseMessage> StatusAsync(User? user, int id, string status)
        => SendAsync(HttpMethod.Patch, $"/api/tickets/{id}/status", user, JsonSerializer.Serialize(new { status }));

    private Task<HttpResponseMessage> AssignAsync(User? user, int id, int? assignedToId)
        => SendAsync(HttpMethod.Patch, $"/api/tickets/{id}/assignee", user, JsonSerializer.Serialize(new { assignedToId }));

    private Task<HttpResponseMessage> PatchAsync(string action, User user, int id)
        => action == "status" ? StatusAsync(user, id, "EnProgreso") : AssignAsync(user, id, user.Id);

    private Task<HttpResponseMessage> DeleteAsync(User? user, int id) => SendAsync(HttpMethod.Delete, $"/api/tickets/{id}", user);

    private sealed class ReadHook : DbCommandInterceptor
    {
        public Func<string, Task>? BeforeRead { get; set; }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            if (BeforeRead is { } hook)
            {
                await hook(command.CommandText);
            }

            return result;
        }
    }
}

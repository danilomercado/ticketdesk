using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Tests;

[Collection(SqlServerDefinition.Name)]
public sealed class CommentTests : TicketTestBase
{
    private readonly SaveHook _hook;

    public CommentTests(SqlServerFixture fixture)
        : this(fixture, new SaveHook())
    {
    }

    private CommentTests(SqlServerFixture fixture, SaveHook hook)
        : base(fixture, hook) => _hook = hook;

    [Theory]
    [InlineData(Role.Cliente)]
    [InlineData(Role.Tecnico)]
    [InlineData(Role.Admin)]
    public async Task ComentaConAutorYFechaDelServidorEIgnoraCamposDeMas(Role role)
    {
        var user = await CreateUserAsync(role);
        var ticket = await CreateTicketAsync(role == Role.Cliente ? user : await CreateUserAsync());

        var created = await ReadAsync(
            await SendAsync(
                HttpMethod.Post,
                Url(ticket.Id),
                user,
                """{"body":"  Sigue igual  ","id":999999,"authorId":1,"authorName":"Otro","createdAt":"2000-01-01T00:00:00Z","ticketId":1}"""),
            HttpStatusCode.Created);

        Assert.Equal("Sigue igual", created.GetProperty("body").GetString());
        Assert.False(created.GetProperty("isInternal").GetBoolean());
        Assert.Equal(user.Id, created.GetProperty("authorId").GetInt32());
        Assert.Equal(user.Name, created.GetProperty("authorName").GetString());
        Assert.Equal(role.ToString(), created.GetProperty("authorRole").GetString());
        Assert.Equal(Clock.Now, created.GetProperty("createdAt").GetDateTimeOffset());
        var saved = Assert.Single(await SavedCommentsAsync(ticket.Id));
        Assert.Equal((created.GetProperty("id").GetInt32(), user.Id, "Sigue igual", Clock.Now), (saved.Id, saved.AuthorId, saved.Body, saved.CreatedAt));
    }

    [Theory]
    [InlineData("""{"body":""}""")]
    [InlineData("""{"body":"   "}""")]
    [InlineData("""{"body":null}""")]
    [InlineData("""{"isInternal":false}""")]
    public async Task CuerpoVacioOAusenteDa400(string json)
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client);

        await FieldErrorAsync(await SendAsync(HttpMethod.Post, Url(ticket.Id), client, json), "Body");

        Assert.Empty(await SavedCommentsAsync(ticket.Id));
    }

    [Theory]
    [InlineData(1, HttpStatusCode.Created)]
    [InlineData(2000, HttpStatusCode.Created)]
    [InlineData(2001, HttpStatusCode.BadRequest)]
    public async Task LargoDelCuerpoRecortado(int length, HttpStatusCode expected)
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client);

        using var response = await CommentAsync(client, ticket.Id, $"  {new string('a', length)}  ");

        Assert.Equal(expected, response.StatusCode);
        Assert.Equal(expected == HttpStatusCode.Created ? [length] : Array.Empty<int>(), (await SavedCommentsAsync(ticket.Id)).Select(c => c.Body.Length));
    }

    [Fact]
    public async Task ClienteSobreAjenoRecibeElMismo404QueUnoInexistente()
    {
        var mine = await CreateUserAsync();
        // Cerrado: el 404 tiene que ganarle al 403 y al 409.
        var foreign = await CreateTicketAsync(await CreateUserAsync(), status: TicketStatus.Cerrado);

        var missing = await ProblemAsync(await ListAsync(mine, int.MaxValue), HttpStatusCode.NotFound);
        Assert.Equal(missing, await ProblemAsync(await ListAsync(mine, foreign.Id), HttpStatusCode.NotFound));
        foreach (var isInternal in new[] { false, true })
        {
            Assert.Equal(missing, await ProblemAsync(await CommentAsync(mine, int.MaxValue, "Hola", isInternal), HttpStatusCode.NotFound));
            Assert.Equal(missing, await ProblemAsync(await CommentAsync(mine, foreign.Id, "Hola", isInternal), HttpStatusCode.NotFound));
        }

        Assert.Empty(await SavedCommentsAsync(foreign.Id));
    }

    [Theory]
    [InlineData(TicketStatus.Abierto)]
    [InlineData(TicketStatus.Cerrado)]
    public async Task ClienteConNotaInternaRecibe403SinGuardar(TicketStatus status)
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client, status: status);

        await ProblemAsync(await CommentAsync(client, ticket.Id, "Nota", isInternal: true), HttpStatusCode.Forbidden);

        Assert.Empty(await SavedCommentsAsync(ticket.Id));
        await AssertUntouchedAsync(ticket);
    }

    [Fact]
    public async Task ClienteNoNotaLasNotasInternasYElPersonalLasVe()
    {
        var client = await CreateUserAsync();
        var tech = await CreateUserAsync(Role.Tecnico);
        var admin = await CreateUserAsync(Role.Admin);
        var ticket = await CreateTicketAsync(client);
        var detail = await RawAsync($"/api/tickets/{ticket.Id}", client);
        var list = await RawAsync("/api/tickets", client);
        var comments = await RawAsync(Url(ticket.Id), client);

        Clock.Now = Clock.Now.AddSeconds(30);
        using var note = await CommentAsync(tech, ticket.Id, "Secreto del equipo", isInternal: true);
        Clock.Now = Clock.Now.AddSeconds(-30);

        Assert.Equal(HttpStatusCode.Created, note.StatusCode);
        Assert.Equal(detail, await RawAsync($"/api/tickets/{ticket.Id}", client));
        Assert.Equal(list, await RawAsync("/api/tickets", client));
        Assert.Equal(comments, await RawAsync(Url(ticket.Id), client));
        await AssertUntouchedAsync(ticket);
        foreach (var staff in new[] { tech, admin })
        {
            var seen = Assert.Single((await ReadAsync(await ListAsync(staff, ticket.Id), HttpStatusCode.OK)).EnumerateArray());
            Assert.True(seen.GetProperty("isInternal").GetBoolean());
            Assert.Equal("Secreto del equipo", seen.GetProperty("body").GetString());
        }
    }

    [Theory]
    [InlineData(Role.Tecnico)]
    [InlineData(Role.Admin)]
    public async Task LaRespuestaPublicaDelPersonalReiniciaElReloj(Role role)
    {
        var client = await CreateUserAsync();
        var staff = await CreateUserAsync(role);
        var ticket = await CreateTicketAsync(client, minutesAgo: 100);
        Assert.Equal(100, await WaitingAsync(client));
        var first = Clock.Now;

        using var one = await CommentAsync(staff, ticket.Id, "Lo estamos viendo");

        var saved = await FindAsync(ticket.Id);
        Assert.Equal((first, first, first), (saved.FirstResponseAt, saved.LastClientReplyAt, saved.UpdatedAt));
        Assert.Equal(TicketStatus.Abierto, saved.Status);
        Assert.Equal(0, await WaitingAsync(client));

        Clock.Now = first.AddMinutes(7);
        using var two = await CommentAsync(staff, ticket.Id, "Ya está");

        saved = await FindAsync(ticket.Id);
        Assert.Equal((first, Clock.Now, Clock.Now), (saved.FirstResponseAt, saved.LastClientReplyAt, saved.UpdatedAt));
        Assert.Equal(0, await WaitingAsync(client));
    }

    [Fact]
    public async Task ElComentarioDelClienteYLaNotaInternaNoMuevenElReloj()
    {
        var client = await CreateUserAsync();
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(client, minutesAgo: 100, status: TicketStatus.EnEspera);

        using var fromClient = await CommentAsync(client, ticket.Id, "¿Novedades?");

        var saved = await FindAsync(ticket.Id);
        Assert.Equal(Clock.Now, saved.UpdatedAt);
        Assert.Null(saved.FirstResponseAt);
        Assert.Null(saved.LastClientReplyAt);
        Assert.Equal(TicketStatus.EnEspera, saved.Status);
        Assert.Equal(100, await WaitingAsync(client));

        Clock.Now = Clock.Now.AddMinutes(1);
        using var note = await CommentAsync(tech, ticket.Id, "Nota", isInternal: true);

        Assert.Equal(HttpStatusCode.Created, note.StatusCode);
        Assert.Equal(saved.RowVersion, (await FindAsync(ticket.Id)).RowVersion);
        Assert.Equal(101, await WaitingAsync(client));
    }

    [Theory]
    [InlineData(Role.Cliente, false)]
    [InlineData(Role.Tecnico, false)]
    [InlineData(Role.Tecnico, true)]
    [InlineData(Role.Admin, false)]
    [InlineData(Role.Admin, true)]
    public async Task CerradoNoAdmiteComentarios(Role role, bool isInternal)
    {
        var user = await CreateUserAsync(role);
        var ticket = await CreateTicketAsync(role == Role.Cliente ? user : await CreateUserAsync(), status: TicketStatus.Cerrado);

        var problem = await ProblemAsync(await CommentAsync(user, ticket.Id, "Tarde", isInternal), HttpStatusCode.Conflict);

        Assert.Contains("title=El ticket está Cerrado y no admite comentarios.", problem, StringComparison.Ordinal);
        Assert.Empty(await SavedCommentsAsync(ticket.Id));
        await AssertUntouchedAsync(ticket);
    }

    [Fact]
    public async Task ResueltoSiAdmiteComentarios()
    {
        var client = await CreateUserAsync();
        var ticket = await CreateTicketAsync(client, status: TicketStatus.Resuelto);

        using var response = await CommentAsync(client, ticket.Id, "Volvió a pasar");

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    [Fact]
    public async Task ListaEnOrdenConEmpatesSinEmailsYConElHtmlComoTexto()
    {
        const string Html = "<script>alert(1)</script><b>hola</b>";
        var client = await CreateUserAsync();
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(client);
        // Se guardan desordenados: el primero es el más nuevo; los otros dos empatan.
        await SaveCommentAsync(ticket, client, "tercero", Clock.Now);
        await SaveCommentAsync(ticket, tech, Html, Ago(5));
        await SaveCommentAsync(ticket, client, "segundo", Ago(5));

        var read = await ReadAsync(await ListAsync(client, ticket.Id), HttpStatusCode.OK);

        Assert.Equal([Html, "segundo", "tercero"], read.EnumerateArray().Select(c => c.GetProperty("body").GetString()));
        Assert.Equal(
            ["id", "body", "isInternal", "authorId", "authorName", "authorRole", "createdAt"],
            read[0].EnumerateObject().Select(p => p.Name));
        Assert.DoesNotContain("@example.com", read.GetRawText(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task SinTokenDa401()
    {
        var ticket = await CreateTicketAsync(await CreateUserAsync());

        using var list = await ListAsync(null, ticket.Id);
        using var create = await CommentAsync(null, ticket.Id, "Hola");

        Assert.All([list, create], r => Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode));
        Assert.Empty(await SavedCommentsAsync(ticket.Id));
    }

    [Fact]
    public async Task DosRespuestasSimultaneasSeGuardanYLaPrimeraRespuestaEsLaPrimera()
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync());
        var first = Clock.Now;

        // Se adelanta con la segunda ya esperando: su hora tiene que tomarse después del bloqueo.
        var (one, two, waited) = await WhileSavingAsync(
            () => CommentAsync(tech, ticket.Id, "Primera"),
            () => CommentAsync(tech, ticket.Id, "Segunda"),
            whileWaiting: () => Clock.Now = first.AddMinutes(1));

        using (one)
        using (two)
        {
            Assert.True(waited, "La segunda no esperó a la primera.");
            Assert.All([one, two], r => Assert.Equal(HttpStatusCode.Created, r.StatusCode));
        }

        var saved = await FindAsync(ticket.Id);
        Assert.Equal((first, first.AddMinutes(1)), (saved.FirstResponseAt, saved.LastClientReplyAt));
        Assert.Equal(
            [("Primera", first), ("Segunda", first.AddMinutes(1))],
            (await SavedCommentsAsync(ticket.Id)).OrderBy(c => c.Id).Select(c => (c.Body, c.CreatedAt)));
    }

    // El cierre no puede pasar mientras hay un comentario guardándose.
    [Theory]
    [InlineData(false, HttpStatusCode.Conflict)]
    [InlineData(true, HttpStatusCode.OK)]
    public async Task ElCierreEsperaAlComentarioEnCurso(bool isInternal, HttpStatusCode closing)
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync(), status: TicketStatus.Resuelto);

        var (comment, close, waited) = await WhileSavingAsync(
            () => CommentAsync(tech, ticket.Id, "Antes del cierre", isInternal),
            () => CloseAsync(tech, ticket.Id));

        using (comment)
        using (close)
        {
            Assert.True(waited, "El cierre no esperó al comentario.");
            Assert.Equal(HttpStatusCode.Created, comment.StatusCode);
            // La respuesta pública cambia la versión del ticket, así que el cierre que leyó antes da 409.
            Assert.Equal(closing, close.StatusCode);
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ElComentarioQueLlegaDuranteElCierreDa409(bool isInternal)
    {
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync(), status: TicketStatus.Resuelto);

        // El segundo guardado del cierre es el del historial: el ticket ya está Cerrado, sin confirmar.
        var (close, comment, waited) = await WhileSavingAsync(
            () => CloseAsync(tech, ticket.Id),
            () => CommentAsync(tech, ticket.Id, "Tarde", isInternal),
            save: 2);

        using (close)
        using (comment)
        {
            Assert.True(waited, "El comentario no esperó al cierre.");
            Assert.Equal(HttpStatusCode.OK, close.StatusCode);
            await ProblemAsync(comment, HttpStatusCode.Conflict);
        }

        Assert.Empty(await SavedCommentsAsync(ticket.Id));
    }

    // Frena a "first" justo antes de un guardado, lanza "second" y anota si quedó esperando.
    private async Task<(HttpResponseMessage First, HttpResponseMessage Second, bool Waited)> WhileSavingAsync(
        Func<Task<HttpResponseMessage>> first,
        Func<Task<HttpResponseMessage>> second,
        int save = 1,
        Action? whileWaiting = null)
    {
        var saves = 0;
        var waited = false;
        Task<HttpResponseMessage>? other = null;
        _hook.BeforeSave = async () =>
        {
            if (Interlocked.Increment(ref saves) == save)
            {
                other = second();
                await Task.WhenAny(other, Task.Delay(TimeSpan.FromSeconds(1)));
                waited = !other.IsCompleted;
                whileWaiting?.Invoke();
            }
        };

        var response = await first();
        return (response, await other!, waited);
    }

    private static string Url(int ticketId) => $"/api/tickets/{ticketId}/comments";

    private Task<HttpResponseMessage> ListAsync(User? user, int ticketId) => SendAsync(HttpMethod.Get, Url(ticketId), user);

    private Task<HttpResponseMessage> CommentAsync(User? user, int ticketId, string body, bool isInternal = false)
        => SendAsync(HttpMethod.Post, Url(ticketId), user, JsonSerializer.Serialize(new { body, isInternal }));

    private Task<HttpResponseMessage> CloseAsync(User user, int ticketId)
        => SendAsync(HttpMethod.Patch, $"/api/tickets/{ticketId}/status", user, """{"status":"Cerrado"}""");

    private async Task<string> RawAsync(string url, User user) => (await ReadAsync(await SendAsync(HttpMethod.Get, url, user), HttpStatusCode.OK)).GetRawText();

    private async Task<int> WaitingAsync(User client)
    {
        var read = await ReadAsync(await SendAsync(HttpMethod.Get, "/api/tickets", client), HttpStatusCode.OK);
        return read.GetProperty("items")[0].GetProperty("waitingMinutes").GetInt32();
    }

    private Task<Comment> SaveCommentAsync(Ticket ticket, User author, string body, DateTimeOffset at)
        => SaveAsync(new Comment { TicketId = ticket.Id, AuthorId = author.Id, Body = body, CreatedAt = at });

    private async Task<List<Comment>> SavedCommentsAsync(int ticketId)
    {
        await using var db = Fixture.CreateContext();
        return await db.Comments.Where(c => c.TicketId == ticketId).ToListAsync();
    }

    private async Task AssertUntouchedAsync(Ticket ticket) => Assert.Equal(ticket.RowVersion, (await FindAsync(ticket.Id)).RowVersion);
}

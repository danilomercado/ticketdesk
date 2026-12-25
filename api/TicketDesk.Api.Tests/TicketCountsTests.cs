using System.Net;
using System.Text.Json;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Tests;

[Collection(SqlServerDefinition.Name)]
public sealed class TicketCountsTests(SqlServerFixture fixture) : TicketTestBase(fixture)
{
    private const string Active = "status=Abierto&status=EnProgreso&status=EnEspera";

    private async Task<JsonElement> GetJsonAsync(User user, string url)
    {
        using var response = await SendAsync(HttpMethod.Get, url, user);
        return await ReadAsync(response, HttpStatusCode.OK);
    }

    private Task<JsonElement> CountsAsync(User user) => GetJsonAsync(user, "/api/tickets/counts");

    private static int Number(JsonElement counts, string name) => counts.GetProperty(name).GetInt32();

    private static Dictionary<int, int> Systems(JsonElement counts) => counts.GetProperty("systems").EnumerateArray()
        .ToDictionary(s => s.GetProperty("systemId").GetInt32(), s => s.GetProperty("count").GetInt32());

    private async Task<int> TotalAsync(User user, string query)
        => (await GetJsonAsync(user, $"/api/tickets?{query}")).GetProperty("total").GetInt32();

    // Un ticket de cada clase: cinco activos (uno vencido, dos en espera), un resuelto y un cerrado.
    private async Task SeedAsync(User author, User assignee)
    {
        await CreateTicketAsync(author, minutesAgo: 5000);
        await CreateTicketAsync(author, status: TicketStatus.EnProgreso, assignee: assignee);
        await CreateTicketAsync(author, status: TicketStatus.EnEspera);
        await CreateTicketAsync(author, status: TicketStatus.EnEspera, assignee: assignee);
        // Respondido hace poco: no está vencido aunque sea viejo.
        await CreateTicketAsync(author, minutesAgo: 5000, lastReplyAt: Ago(1));
        await CreateTicketAsync(author, minutesAgo: 5000, status: TicketStatus.Resuelto, assignee: assignee);
        await CreateTicketAsync(author, minutesAgo: 5000, status: TicketStatus.Cerrado);
    }

    private static void AssertNumbers(
        JsonElement counts, int active, int mine, int unassigned, int overdue, int waiting, int resolved)
    {
        Assert.Equal(active, Number(counts, "active"));
        Assert.Equal(mine, Number(counts, "mine"));
        Assert.Equal(unassigned, Number(counts, "unassigned"));
        Assert.Equal(overdue, Number(counts, "overdue"));
        Assert.Equal(waiting, Number(counts, "waiting"));
        Assert.Equal(resolved, Number(counts, "resolved"));
    }

    [Theory]
    [InlineData(Role.Cliente)]
    [InlineData(Role.Tecnico)]
    [InlineData(Role.Admin)]
    public async Task CadaNumeroCoincideConElTotalDelListado(Role role)
    {
        var client = await CreateUserAsync();
        var user = role == Role.Cliente ? client : await CreateUserAsync(role);
        var assignee = role == Role.Cliente ? await CreateUserAsync(Role.Tecnico) : user;
        await SeedAsync(client, assignee);

        var counts = await CountsAsync(user);

        Assert.Equal(await TotalAsync(user, Active), Number(counts, "active"));
        Assert.Equal(await TotalAsync(user, $"view=mine&{Active}"), Number(counts, "mine"));
        Assert.Equal(await TotalAsync(user, "view=unassigned"), Number(counts, "unassigned"));
        Assert.Equal(await TotalAsync(user, "view=overdue"), Number(counts, "overdue"));
        Assert.Equal(await TotalAsync(user, "view=waiting"), Number(counts, "waiting"));
        Assert.Equal(await TotalAsync(user, "view=resolved"), Number(counts, "resolved"));
        foreach (var (systemId, count) in Systems(counts))
        {
            Assert.Equal(await TotalAsync(user, $"{Active}&systemId={systemId}"), count);
        }

        Assert.Equal(5, Systems(counts)[Sys.Id]);
    }

    [Fact]
    public async Task ClienteNoCuentaTicketsAjenos()
    {
        var mine = await CreateUserAsync(company: "Misma SA");
        var other = await CreateUserAsync(company: "Misma SA");
        var technician = await CreateUserAsync(Role.Tecnico);
        await SeedAsync(mine, technician);
        await SeedAsync(other, technician);
        var foreignSystem = await CreateSystemAsync();
        await CreateTicketAsync(other, systemId: foreignSystem.Id);

        var counts = await CountsAsync(mine);

        AssertNumbers(counts, active: 5, mine: 5, unassigned: 3, overdue: 1, waiting: 2, resolved: 1);
        Assert.Equal(5, Systems(counts)[Sys.Id]);
        Assert.Equal(0, Systems(counts)[foreignSystem.Id]);
        Assert.Equal(5, Systems(counts).Values.Sum());
    }

    [Fact]
    public async Task MineDelTecnicoSonSoloSusActivos()
    {
        var client = await CreateUserAsync();
        var technician = await CreateUserAsync(Role.Tecnico);
        await SeedAsync(client, technician);

        Assert.Equal(2, Number(await CountsAsync(technician), "mine"));
    }

    [Fact]
    public async Task SistemaSinTicketsDaCeroYElInactivoNoAparece()
    {
        var client = await CreateUserAsync();
        var inactive = await SaveAsync(new AffectedSystem
        {
            Code = Guid.NewGuid().ToString("N")[..6].ToUpperInvariant(),
            Name = "Viejo",
            IsActive = false,
        });
        await CreateTicketAsync(client, systemId: inactive.Id);

        var counts = await CountsAsync(client);

        Assert.Equal(0, Systems(counts)[Sys.Id]);
        Assert.False(Systems(counts).ContainsKey(inactive.Id));
        // El ticket sigue contando como activo aunque su sistema esté dado de baja.
        Assert.Equal(1, Number(counts, "active"));
    }

    [Fact]
    public async Task SinTokenDa401()
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/tickets/counts", user: null);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}

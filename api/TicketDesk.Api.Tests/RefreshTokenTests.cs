using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Net.Http.Headers;
using TicketDesk.Api.Data;
using TicketDesk.Api.Entities;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Tests;

[Collection(SqlServerDefinition.Name)]
public sealed class RefreshTokenTests : IDisposable
{
    private const string CookieName = "refreshToken";

    // Valor de prueba generado en cada corrida; no es una credencial real.
    private readonly string _password = "Test-" + Guid.NewGuid().ToString("N");

    private readonly SqlServerFixture _fixture;
    private readonly WebApplicationFactory<Program> _factory;
    private readonly HttpClient _client;

    public RefreshTokenTests(SqlServerFixture fixture)
    {
        _fixture = fixture;
        _factory = new WebApplicationFactory<Program>()
            .WithWebHostBuilder(builder => builder.UseEnvironment("Testing")
                .UseSetting("ConnectionStrings:Default", _fixture.ConnectionString)
                .UseSetting("Jwt:Key", Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N")));
        _client = CreateClient(_factory);
    }

    // La cookie se maneja a mano para poder reenviar tokens viejos.
    private static HttpClient CreateClient(WebApplicationFactory<Program> factory)
        => factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://localhost"),
            HandleCookies = false,
        });

    private HttpClient CreateClient(IInterceptor interceptor, CancellationToken? requestAborted = null)
        => CreateClient(_factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.ConfigureDbContext<AppDbContext>(options => options.AddInterceptors(interceptor));
            if (requestAborted is { } token)
            {
                services.AddSingleton<IStartupFilter>(new AbortableRequest(token));
            }
        })));

    public void Dispose()
    {
        _client.Dispose();
        _factory.Dispose();
    }

    private static string Sha256(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    private async Task<User> CreateUserAsync(bool isActive = true)
    {
        var user = new User
        {
            Name = "Ana Pérez",
            Email = $"{Guid.NewGuid():N}@example.com",
            Role = Role.Tecnico,
            IsActive = isActive,
            CreatedAt = DateTimeOffset.UtcNow,
        };
        user.PasswordHash = new PasswordHasher<User>().HashPassword(user, _password);
        await using var db = _fixture.CreateContext();
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return user;
    }

    // Carga un token directo en la base: no gasta intentos del límite de login.
    private async Task<string> IssueAsync(User user, DateTimeOffset? expiresAt = null, DateTimeOffset? revokedAt = null)
    {
        var token = TokenService.CreateRefreshToken();
        await using var db = _fixture.CreateContext();
        db.RefreshTokens.Add(new RefreshToken
        {
            UserId = user.Id,
            TokenHash = Sha256(token),
            ExpiresAt = expiresAt ?? DateTimeOffset.UtcNow.AddDays(7),
            RevokedAt = revokedAt,
        });
        await db.SaveChangesAsync();
        return token;
    }

    private async Task<List<RefreshToken>> TokensAsync(User user)
    {
        await using var db = _fixture.CreateContext();
        return await db.RefreshTokens.Where(t => t.UserId == user.Id).OrderBy(t => t.Id).ToListAsync();
    }

    private async Task<HttpResponseMessage> PostAsync(string action, string? token, HttpClient? client = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/auth/{action}");
        if (token is not null)
        {
            request.Headers.Add(HeaderNames.Cookie, $"{CookieName}={token}");
        }

        return await (client ?? _client).SendAsync(request);
    }

    // Espera a que haya esa cantidad de consultas frenadas por un bloqueo.
    private async Task WaitForBlockedAsync(int expected)
    {
        await using var monitor = _fixture.CreateContext();
        var blocked = 0;
        for (var i = 0; i < 200 && blocked < expected; i++)
        {
            await Task.Delay(50);
            blocked = await monitor.Database
                .SqlQuery<int>($"SELECT COUNT(*) AS Value FROM sys.dm_exec_requests WHERE blocking_session_id <> 0")
                .SingleAsync();
        }

        Assert.Equal(expected, blocked);
    }

    private static SetCookieHeaderValue Cookie(HttpResponseMessage response)
        => SetCookieHeaderValue.Parse(Assert.Single(response.Headers.GetValues(HeaderNames.SetCookie)));

    private static void AssertAttributes(SetCookieHeaderValue cookie)
    {
        Assert.Equal(CookieName, cookie.Name.Value);
        Assert.True(cookie.HttpOnly);
        Assert.True(cookie.Secure);
        Assert.Equal(Microsoft.Net.Http.Headers.SameSiteMode.Strict, cookie.SameSite);
        Assert.Equal("/api/auth", cookie.Path.Value);
        Assert.False(cookie.Domain.HasValue);
    }

    private static void AssertDeleted(HttpResponseMessage response)
    {
        var cookie = Cookie(response);
        AssertAttributes(cookie);
        Assert.Equal("", cookie.Value.Value);
        Assert.True(cookie.Expires < DateTimeOffset.UtcNow);
    }

    private static async Task<string> RejectedAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        AssertDeleted(response);
        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
        // traceId cambia en cada request.
        return string.Join('|', json.EnumerateObject().Where(p => p.Name != "traceId").Select(p => $"{p.Name}={p.Value}"));
    }

    private async Task<string> RotateAsync(string token)
    {
        using var response = await PostAsync("refresh", token);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return Cookie(response).Value.Value!;
    }

    [Fact]
    public async Task LoginSeteaLaCookieYEnLaBaseQuedaSoloElHash()
    {
        var user = await CreateUserAsync();

        using var response = await _client.PostAsJsonAsync("/api/auth/login", new { email = user.Email, password = _password });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var cookie = Cookie(response);
        AssertAttributes(cookie);
        var token = cookie.Value.Value!;
        Assert.Equal(32, System.Buffers.Text.Base64Url.DecodeFromChars(token).Length);
        Assert.DoesNotContain(token, await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);

        var saved = Assert.Single(await TokensAsync(user));
        Assert.Equal(Sha256(token), saved.TokenHash);
        Assert.Null(saved.RevokedAt);
        Assert.Null(saved.ReplacedById);
        Assert.InRange(saved.ExpiresAt, DateTimeOffset.UtcNow.AddDays(7).AddMinutes(-1), DateTimeOffset.UtcNow.AddDays(7));
        // La fecha de la cookie no lleva fracciones de segundo.
        Assert.InRange(saved.ExpiresAt - cookie.Expires!.Value, TimeSpan.Zero, TimeSpan.FromSeconds(1));
    }

    [Fact]
    public async Task LoginRechazadoNoSeteaCookieNiCreaToken()
    {
        var user = await CreateUserAsync();

        using var response = await _client.PostAsJsonAsync("/api/auth/login", new { email = user.Email, password = _password + "x" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.False(response.Headers.Contains(HeaderNames.SetCookie));
        Assert.Empty(await TokensAsync(user));
    }

    [Fact]
    public async Task RefreshRotaElTokenYDaUnAccessTokenQueSirve()
    {
        var user = await CreateUserAsync();
        var token = await IssueAsync(user);

        using var response = await PostAsync("refresh", token);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var cookie = Cookie(response);
        AssertAttributes(cookie);
        var next = cookie.Value.Value!;
        Assert.NotEqual(token, next);
        var body = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain(next, body, StringComparison.Ordinal);
        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(["accessToken", "expiresAt", "user"], json.EnumerateObject().Select(p => p.Name));
        Assert.Equal(user.Id, json.GetProperty("user").GetProperty("id").GetInt32());

        using var me = new HttpRequestMessage(HttpMethod.Get, "/api/auth/me");
        me.Headers.Authorization = new AuthenticationHeaderValue("Bearer", json.GetProperty("accessToken").GetString());
        using var meResponse = await _client.SendAsync(me);
        Assert.Equal(HttpStatusCode.OK, meResponse.StatusCode);

        var saved = await TokensAsync(user);
        Assert.Equal(2, saved.Count);
        Assert.NotNull(saved[0].RevokedAt);
        Assert.Equal(saved[1].Id, saved[0].ReplacedById);
        Assert.Equal(Sha256(next), saved[1].TokenHash);
        Assert.Null(saved[1].RevokedAt);
        Assert.InRange(saved[1].ExpiresAt, DateTimeOffset.UtcNow.AddDays(7).AddMinutes(-1), DateTimeOffset.UtcNow.AddDays(7));
    }

    [Fact]
    public async Task SinCookieDesconocidoVencidoRevocadoEInactivoDevuelvenElMismo401()
    {
        var active = await CreateUserAsync();
        var inactive = await CreateUserAsync(isActive: false);
        string?[] tokens =
        [
            null,
            TokenService.CreateRefreshToken(),
            await IssueAsync(active, DateTimeOffset.UtcNow.AddSeconds(-1)),
            await IssueAsync(inactive),
            await IssueAsync(active, revokedAt: DateTimeOffset.UtcNow),
        ];
        var bodies = new List<string>();

        foreach (var token in tokens)
        {
            using var response = await PostAsync("refresh", token);
            bodies.Add(await RejectedAsync(response));
        }

        Assert.Single(bodies.Distinct());
        Assert.Equal(2, (await TokensAsync(active)).Count);
        Assert.Single(await TokensAsync(inactive));
    }

    [Fact]
    public async Task ReusoRevocaTodaLaCadenaSinTocarOtraSesion()
    {
        var user = await CreateUserAsync();
        var first = await IssueAsync(user);
        var other = await IssueAsync(user);
        var second = await RotateAsync(first);
        var third = await RotateAsync(second);
        // Vencido además de rotado: el reuso se detecta igual.
        await using (var db = _fixture.CreateContext())
        {
            await db.RefreshTokens.Where(t => t.TokenHash == Sha256(first))
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.ExpiresAt, DateTimeOffset.UtcNow.AddDays(-1)));
        }

        using var reuse = await PostAsync("refresh", first);
        await RejectedAsync(reuse);

        var saved = await TokensAsync(user);
        Assert.Equal(4, saved.Count);
        Assert.Equal(Sha256(other), Assert.Single(saved, t => t.RevokedAt is null).TokenHash);
        using var latest = await PostAsync("refresh", third);
        await RejectedAsync(latest);
        await RotateAsync(other);
    }

    // El test retiene un bloqueo sobre la fila hasta que los dos requests la leyeron y quedaron
    // esperando para rotarla: la carrera ocurre siempre, no depende de la suerte.
    [Fact]
    public async Task DosRefreshQueLeenElTokenAntesDeRotarloDejanUnSoloGanador()
    {
        var user = await CreateUserAsync();
        var token = await IssueAsync(user);
        var id = Assert.Single(await TokensAsync(user)).Id;

        await using var db = _fixture.CreateContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        await db.Database.SqlQuery<int>($"SELECT Id AS Value FROM RefreshTokens WITH (UPDLOCK, ROWLOCK) WHERE Id = {id}").ToListAsync();
        var requests = new[] { PostAsync("refresh", token), PostAsync("refresh", token) };

        await WaitForBlockedAsync(2);
        await transaction.CommitAsync();

        await AssertOneWinnerAsync(user, await Task.WhenAll(requests));
    }

    [Fact]
    public async Task DosRefreshSimultaneosRepetidosNuncaDejanTokensActivos()
    {
        var user = await CreateUserAsync();
        var client = _client;
        for (var i = 0; i < 20; i++)
        {
            // Un host nuevo a la mitad: cada uno admite 30 refresh por minuto.
            if (i == 10)
            {
                client = CreateClient(_factory.WithWebHostBuilder(_ => { }));
            }

            await using (var db = _fixture.CreateContext())
            {
                await db.RefreshTokens.Where(t => t.UserId == user.Id)
                    .ExecuteUpdateAsync(s => s.SetProperty(t => t.ReplacedById, (int?)null));
                await db.RefreshTokens.Where(t => t.UserId == user.Id).ExecuteDeleteAsync();
            }

            var token = await IssueAsync(user);
            var responses = await Task.WhenAll(PostAsync("refresh", token, client), PostAsync("refresh", token, client));

            await AssertOneWinnerAsync(user, responses);
        }
    }

    private async Task AssertOneWinnerAsync(User user, HttpResponseMessage[] responses)
    {
        Assert.Equal(
            [HttpStatusCode.OK, HttpStatusCode.Unauthorized],
            responses.Select(r => r.StatusCode).Order());
        var saved = await TokensAsync(user);
        Assert.Equal(2, saved.Count);
        Assert.All(saved, t => Assert.NotNull(t.RevokedAt));
        foreach (var response in responses)
        {
            response.Dispose();
        }
    }

    [Fact]
    public async Task LogoutBorraLaCookieYRevocaLaSesion()
    {
        var user = await CreateUserAsync();
        var token = await IssueAsync(user);
        var other = await IssueAsync(user);

        using var logout = await PostAsync("logout", token);

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        AssertDeleted(logout);
        using var refresh = await PostAsync("refresh", token);
        await RejectedAsync(refresh);
        await RotateAsync(other);
    }

    [Fact]
    public async Task LogoutSinCookieOConTokenDesconocidoDevuelve204()
    {
        foreach (var token in new[] { null, TokenService.CreateRefreshToken() })
        {
            using var response = await PostAsync("logout", token);

            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
            AssertDeleted(response);
        }
    }

    [Fact]
    public async Task LogoutConUnTokenYaRotadoRevocaLaCadena()
    {
        var user = await CreateUserAsync();
        var first = await IssueAsync(user);
        var third = await RotateAsync(await RotateAsync(first));

        using var logout = await PostAsync("logout", first);

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.All(await TokensAsync(user), t => Assert.NotNull(t.RevokedAt));
        using var refresh = await PostAsync("refresh", third);
        await RejectedAsync(refresh);
    }

    [Fact]
    public async Task ReusoRevocaLaCadenaAunqueElClienteCorteLaConexion()
    {
        var user = await CreateUserAsync();
        var first = await IssueAsync(user);
        await RotateAsync(first);
        using var aborted = new CancellationTokenSource();
        using var client = CreateClient(new CancelWhenNothingUpdated(aborted), aborted.Token);

        using var reuse = await PostAsync("refresh", first, client);

        Assert.True(aborted.IsCancellationRequested);
        Assert.All(await TokensAsync(user), t => Assert.NotNull(t.RevokedAt));
    }

    // El test hace de ganador de la carrera: el request queda esperando para rotar, el cliente corta
    // y recién entonces se confirma la otra rotación.
    [Fact]
    public async Task PerdedorQueCortaMientrasEsperaIgualRevocaLaCadena()
    {
        var user = await CreateUserAsync();
        var token = await IssueAsync(user);
        var id = Assert.Single(await TokensAsync(user)).Id;
        using var aborted = new CancellationTokenSource();
        using var client = CreateClient(new CancelWhenNothingUpdated(aborted), aborted.Token);

        await using var db = _fixture.CreateContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        await db.Database.SqlQuery<int>($"SELECT Id AS Value FROM RefreshTokens WITH (UPDLOCK, ROWLOCK) WHERE Id = {id}").ToListAsync();
        var request = PostAsync("refresh", token, client);
        await WaitForBlockedAsync(1);

        await aborted.CancelAsync();
        var next = new RefreshToken { UserId = user.Id, TokenHash = Sha256(token + "x"), ExpiresAt = DateTimeOffset.UtcNow.AddDays(7) };
        db.RefreshTokens.Add(next);
        await db.SaveChangesAsync();
        await db.RefreshTokens.Where(t => t.Id == id).ExecuteUpdateAsync(s => s
            .SetProperty(t => t.RevokedAt, DateTimeOffset.UtcNow)
            .SetProperty(t => t.ReplacedById, next.Id));
        await transaction.CommitAsync();
        using var response = await request;

        Assert.All(await TokensAsync(user), t => Assert.NotNull(t.RevokedAt));
    }

    [Theory]
    [InlineData("refresh", HttpStatusCode.Unauthorized)]
    [InlineData("logout", HttpStatusCode.NoContent)]
    public async Task ReusoOLogoutDuranteUnaRotacionPosteriorNoDejaTokensActivos(string action, HttpStatusCode expected)
    {
        var user = await CreateUserAsync();
        var first = await IssueAsync(user);
        var second = await RotateAsync(first);
        var pause = new PauseBeforeCommit();
        using var client = CreateClient(pause);
        var rotation = PostAsync("refresh", second, client);
        await pause.Reached.Task.WaitAsync(TimeSpan.FromSeconds(10));

        var attempt = PostAsync(action, first);
        await WaitForBlockedAsync(1);
        pause.Release.SetResult();

        using var rotated = await rotation;
        using var response = await attempt;
        Assert.Equal(HttpStatusCode.OK, rotated.StatusCode);
        Assert.Equal(expected, response.StatusCode);
        var saved = await TokensAsync(user);
        Assert.Equal(3, saved.Count);
        Assert.All(saved, t => Assert.NotNull(t.RevokedAt));
    }

    [Fact]
    public void ToStringDeLaSesionNoMuestraElRefreshToken()
    {
        var response = new Dtos.LoginResponse("token-de-prueba", DateTimeOffset.UtcNow, new(1, "Ana", "ana@example.com", "Admin", null));

        Assert.Equal(nameof(Session), new Session(response, "refresh-de-prueba", DateTimeOffset.UtcNow).ToString());
    }

    // Simula que el cliente corta justo cuando el UPDATE encuentra el token ya revocado.
    private sealed class CancelWhenNothingUpdated(CancellationTokenSource aborted) : DbCommandInterceptor
    {
        public override ValueTask<int> NonQueryExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, int result, CancellationToken cancellationToken = default)
        {
            if (result == 0)
            {
                aborted.Cancel();
            }

            return ValueTask.FromResult(result);
        }
    }

    private sealed class PauseBeforeCommit : DbTransactionInterceptor
    {
        public TaskCompletionSource Reached { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override async ValueTask<InterceptionResult> TransactionCommittingAsync(
            DbTransaction transaction, TransactionEventData eventData, InterceptionResult result, CancellationToken cancellationToken = default)
        {
            Reached.TrySetResult();
            await Release.Task;
            return result;
        }
    }

    private sealed class AbortableRequest(CancellationToken aborted) : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use((context, nextMiddleware) =>
            {
                context.RequestAborted = aborted;
                return nextMiddleware(context);
            });
            next(app);
        };
    }
}

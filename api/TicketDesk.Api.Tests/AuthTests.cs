using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Entities;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Tests;

// xUnit crea una instancia por test: cada uno tiene su propia app y, por lo tanto, su propio rate limiter.
[Collection(SqlServerDefinition.Name)]
public sealed class AuthTests : IDisposable
{
    // Valores de prueba generados en cada corrida; no son credenciales reales.
    private readonly string _key = Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N");
    private readonly string _password = "Test-" + Guid.NewGuid().ToString("N");

    private readonly SqlServerFixture _fixture;
    private readonly WebApplicationFactory<Program> _factory;
    private readonly HttpClient _client;

    public AuthTests(SqlServerFixture fixture)
    {
        _fixture = fixture;
        _factory = CreateFactory(_key);
        _client = _factory.CreateClient();
    }

    public void Dispose()
    {
        _client.Dispose();
        _factory.Dispose();
    }

    private WebApplicationFactory<Program> CreateFactory(string key) => new WebApplicationFactory<Program>()
        .WithWebHostBuilder(builder => builder.UseEnvironment("Testing")
            .UseSetting("ConnectionStrings:Default", _fixture.ConnectionString)
            .UseSetting("Jwt:Key", key));

    private async Task<User> CreateUserAsync(bool isActive = true, PasswordHasher<User>? hasher = null)
    {
        var user = new User
        {
            Name = "Ana Pérez",
            Email = $"{Guid.NewGuid():N}@example.com",
            Role = Role.Cliente,
            Company = "Acme",
            IsActive = isActive,
            CreatedAt = DateTimeOffset.UtcNow,
        };
        user.PasswordHash = (hasher ?? new PasswordHasher<User>()).HashPassword(user, _password);
        await using var db = _fixture.CreateContext();
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return user;
    }

    private Task<HttpResponseMessage> LoginAsync(string? email, string? password)
        => _client.PostAsJsonAsync("/api/auth/login", new { email, password });

    private async Task<HttpResponseMessage> MeAsync(string? token)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/auth/me");
        if (token is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        return await _client.SendAsync(request);
    }

    private static async Task<JsonElement> JsonAsync(HttpResponseMessage response)
        => await response.Content.ReadFromJsonAsync<JsonElement>();

    private string Token(
        int userId,
        string? key = null,
        string issuer = TokenService.Issuer,
        string audience = TokenService.Audience,
        string algorithm = SecurityAlgorithms.HmacSha256,
        int expiresInMinutes = 15,
        bool signed = true)
    {
        var expires = DateTime.UtcNow.AddMinutes(expiresInMinutes);
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = issuer,
            Audience = audience,
            IssuedAt = expires.AddMinutes(-15),
            NotBefore = expires.AddMinutes(-15),
            Expires = expires,
            Claims = new Dictionary<string, object> { ["sub"] = $"{userId}", ["role"] = "Cliente" },
            SigningCredentials = signed
                ? new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key ?? _key)), algorithm)
                : null,
        });
    }

    private static void AssertUser(User expected, JsonElement actual)
    {
        Assert.Equal(expected.Id, actual.GetProperty("id").GetInt32());
        Assert.Equal(expected.Name, actual.GetProperty("name").GetString());
        Assert.Equal(expected.Email, actual.GetProperty("email").GetString());
        Assert.Equal("Cliente", actual.GetProperty("role").GetString());
        Assert.Equal("Acme", actual.GetProperty("company").GetString());
        Assert.Equal(5, actual.EnumerateObject().Count());
    }

    [Fact]
    public async Task LoginCorrectoDevuelveTokenDe15MinutosQueSirveEnMe()
    {
        var user = await CreateUserAsync();

        using var response = await LoginAsync(user.Email, _password);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("passwordHash", body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(user.PasswordHash, body, StringComparison.Ordinal);
        var json = await JsonAsync(response);
        AssertUser(user, json.GetProperty("user"));

        var token = json.GetProperty("accessToken").GetString()!;
        var jwt = new JsonWebToken(token);
        Assert.Equal(SecurityAlgorithms.HmacSha256, jwt.Alg);
        Assert.Equal($"{user.Id}", jwt.Subject);
        Assert.Equal(user.Name, jwt.GetClaim("name").Value);
        Assert.Equal("Cliente", jwt.GetClaim("role").Value);
        Assert.Equal(TimeSpan.FromMinutes(15), jwt.ValidTo - jwt.IssuedAt);
        Assert.Equal(jwt.ValidTo, json.GetProperty("expiresAt").GetDateTimeOffset().UtcDateTime);
        Assert.InRange(jwt.ValidTo, DateTime.UtcNow.AddMinutes(14), DateTime.UtcNow.AddMinutes(15));

        // Con los parámetros de validación de la app, el claim role alimenta IsInRole.
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_key));
        var validation = await new JsonWebTokenHandler().ValidateTokenAsync(token, TokenService.ValidationParameters(key));
        Assert.True(validation.IsValid);
        Assert.True(new ClaimsPrincipal(validation.ClaimsIdentity).IsInRole("Cliente"));

        using var me = await MeAsync(token);
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        Assert.DoesNotContain(user.PasswordHash, await me.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        AssertUser(user, await JsonAsync(me));

        await using var db = _fixture.CreateContext();
        var saved = await db.Users.SingleAsync(u => u.Id == user.Id);
        Assert.InRange(saved.LastLoginAt!.Value, DateTimeOffset.UtcNow.AddMinutes(-1), DateTimeOffset.UtcNow);
    }

    [Fact]
    public void ToStringDeLosDtosDeLoginNoMuestraEmailClaveNiToken()
    {
        var request = new LoginRequest { Email = "ana@example.com", Password = _password };
        var user = new UserResponse(1, "Ana", request.Email, "Cliente", "Acme");
        var response = new LoginResponse("token-de-prueba", DateTimeOffset.UtcNow, user);

        Assert.Equal(nameof(LoginRequest), request.ToString());
        Assert.Equal(nameof(LoginResponse), response.ToString());
    }

    [Fact]
    public async Task HashViejoQuePideRehashEntraIgual()
    {
        var old = new PasswordHasher<User>(Microsoft.Extensions.Options.Options.Create(
            new PasswordHasherOptions { IterationCount = 1000 }));
        var user = await CreateUserAsync(hasher: old);

        using var response = await LoginAsync(user.Email, _password);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task ClaveIncorrectaEmailInexistenteEInactivoDevuelvenElMismo401()
    {
        var active = await CreateUserAsync();
        var inactive = await CreateUserAsync(isActive: false);
        (string Email, string Password)[] attempts =
        [
            (active.Email, _password + "x"),
            ($"{Guid.NewGuid():N}@example.com", _password),
            (inactive.Email, _password),
        ];
        var bodies = new List<string>();

        foreach (var (email, password) in attempts)
        {
            using var response = await LoginAsync(email, password);

            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
            Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
            var json = await JsonAsync(response);
            // traceId cambia en cada request; el resto del cuerpo tiene que ser idéntico.
            bodies.Add(string.Join('|', json.EnumerateObject().Where(p => p.Name != "traceId").Select(p => $"{p.Name}={p.Value}")));
        }

        Assert.Single(bodies.Distinct());
        Assert.Contains("Email o contraseña incorrectos.", bodies[0], StringComparison.Ordinal);
        await using var db = _fixture.CreateContext();
        Assert.False(await db.Users.AnyAsync(u => (u.Id == active.Id || u.Id == inactive.Id) && u.LastLoginAt != null));
    }

    [Fact]
    public async Task SextoIntentoEnUnMinutoDevuelve429AunConXForwardedForDistinto()
    {
        var user = await CreateUserAsync();
        for (var i = 0; i < 5; i++)
        {
            using var attempt = await LoginAsync(user.Email, _password + "x");
            Assert.Equal(HttpStatusCode.Unauthorized, attempt.StatusCode);
        }

        _client.DefaultRequestHeaders.Add("X-Forwarded-For", "203.0.113.7");
        using var sixth = await LoginAsync(user.Email, _password);

        Assert.Equal(HttpStatusCode.TooManyRequests, sixth.StatusCode);

        // El límite es solo del login.
        using var me = await MeAsync(Token(user.Id));
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
    }

    [Theory]
    [InlineData(null, "clave")]
    [InlineData("", "clave")]
    [InlineData("ana@example.com", null)]
    [InlineData("ana@example.com", "")]
    public async Task DtoSinDatosDevuelve400(string? email, string? password)
    {
        using var response = await LoginAsync(email, password);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData(255, 10)]
    [InlineData(10, 129)]
    public async Task DtoDemasiadoLargoDevuelve400(int emailLength, int passwordLength)
    {
        using var response = await LoginAsync(new string('a', emailLength), new string('a', passwordLength));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task MeSinTokenOConTokenInvalidoDevuelve401()
    {
        var user = await CreateUserAsync();
        // Control: el token armado a mano es válido si no se le cambia nada.
        using var valid = await MeAsync(Token(user.Id));
        Assert.Equal(HttpStatusCode.OK, valid.StatusCode);

        string?[] invalid =
        [
            null,
            "no-es-un-jwt",
            Token(user.Id, expiresInMinutes: -2),
            Token(user.Id, key: Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N")),
            Token(user.Id, issuer: "otro"),
            Token(user.Id, audience: "otra"),
            Token(user.Id, algorithm: SecurityAlgorithms.HmacSha512),
            Token(user.Id, signed: false),
            Token(int.MaxValue),
        ];

        foreach (var token in invalid)
        {
            using var response = await MeAsync(token);
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }
    }

    [Fact]
    public async Task UsuarioDesactivadoDespuesDelLoginRecibe401EnMe()
    {
        var user = await CreateUserAsync();
        using var login = await LoginAsync(user.Email, _password);
        var token = (await JsonAsync(login)).GetProperty("accessToken").GetString();
        await using (var db = _fixture.CreateContext())
        {
            await db.Users.Where(u => u.Id == user.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsActive, false));
        }

        using var response = await MeAsync(token);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Theory]
    [InlineData("")]
    [InlineData("clave-de-31-bytes-no-alcanza-xx")]
    public void SinClaveOConClaveCortaNoArranca(string key)
    {
        Assert.True(Encoding.UTF8.GetByteCount(key) < TokenService.MinKeyBytes);
        using var factory = CreateFactory(key);

        var ex = Assert.Throws<InvalidOperationException>(() => factory.CreateClient());

        Assert.Contains("dotnet user-secrets set \"Jwt:Key\"", ex.Message, StringComparison.Ordinal);
        if (key.Length > 0)
        {
            Assert.DoesNotContain(key, ex.Message, StringComparison.Ordinal);
        }
    }
}

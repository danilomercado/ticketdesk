using System.Collections.Concurrent;
using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using TicketDesk.Api.Data;
using TicketDesk.Api.Entities;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Tests;

// Solo el test de Development usa la base; está en la colección por ese.
[Collection(SqlServerDefinition.Name)]
public sealed class SecurityTests(SqlServerFixture fixture) : IDisposable
{
    private const string Origin = "https://soporte.example.com";
    private const string Secret = "secreto-que-no-tiene-que-salir";
    private const string Csp = "default-src 'none'; frame-ancestors 'none'";

    private readonly List<IDisposable> _disposables = [];
    private readonly ThrowingConnection _database = new();
    private readonly Logs _logs = new();

    // Cadena falsa: fuera de Development nada abre la conexión salvo el test que la hace fallar.
    private WebApplicationFactory<Program> Factory(
        string environment = "Production", string? origin = Origin, string? connectionString = null)
    {
        var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment(environment)
                .UseSetting("ConnectionStrings:Default", connectionString ?? "Server=127.0.0.1,1;Database=Fake;TrustServerCertificate=True")
                .UseSetting("Jwt:Key", Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N"))
                .UseSetting("Seed:DemoPassword", "")
                .ConfigureTestServices(services =>
                {
                    services.AddSingleton<ILoggerProvider>(_logs);
                    services.ConfigureDbContext<AppDbContext>(options => options.AddInterceptors(_database));
                });
            if (origin is not null)
            {
                builder.UseSetting("Cors:AllowedOrigin", origin);
            }
        });
        _disposables.Add(factory);
        return factory;
    }

    public void Dispose() => _disposables.ForEach(d => d.Dispose());

    private static HttpClient Client(WebApplicationFactory<Program> factory, string baseAddress = "https://api.example.com")
        => factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri(baseAddress),
            HandleCookies = false,
            AllowAutoRedirect = false,
        });

    private static async Task<HttpResponseMessage> SendAsync(
        HttpClient client,
        WebApplicationFactory<Program> factory,
        HttpMethod method,
        string url,
        Role? role = null,
        string? json = null,
        string? origin = null)
    {
        using var request = new HttpRequestMessage(method, url);
        if (role is { } value)
        {
            var (token, _) = factory.Services.GetRequiredService<TokenService>()
                .Create(new User { Id = 1, Name = "Prueba", Role = value });
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        if (json is not null)
        {
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        }

        if (origin is not null)
        {
            request.Headers.Add("Origin", origin);
        }

        return await client.SendAsync(request);
    }

    // Login con datos válidos: llega a la base, que lanza.
    private Task<HttpResponseMessage> FailingAsync(HttpClient client, WebApplicationFactory<Program> factory, string? origin = null)
    {
        _database.Fail = true;
        return SendAsync(
            client, factory, HttpMethod.Post, "/api/auth/login", json: """{"email":"a@b.c","password":"una-clave-larga"}""", origin: origin);
    }

    // Un pedido por cada forma de responder.
    private async Task<HttpResponseMessage> CaseAsync(
        int status, HttpClient client, WebApplicationFactory<Program> factory, string? origin = null)
    {
        Task<HttpResponseMessage> Send(HttpMethod method, string url, Role? role = null, string? json = null)
            => SendAsync(client, factory, method, url, role, json, origin);

        switch (status)
        {
            case 200: return await Send(HttpMethod.Get, "/health");
            case 400: return await Send(HttpMethod.Post, "/api/auth/login", json: "{}");
            case 401: return await Send(HttpMethod.Get, "/api/tickets");
            case 403: return await Send(HttpMethod.Get, "/api/dashboard/summary", Role.Cliente);
            case 404: return await Send(HttpMethod.Get, "/api/nada", Role.Admin);
            case 405: return await Send(HttpMethod.Delete, "/api/systems", Role.Admin);
            case 415:
                using (var text = new StringContent("hola"))
                using (var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login") { Content = text })
                {
                    if (origin is not null)
                    {
                        request.Headers.Add("Origin", origin);
                    }

                    return await client.SendAsync(request);
                }

            case 429:
                for (var i = 0; i < 5; i++)
                {
                    (await Send(HttpMethod.Post, "/api/auth/login", json: "{}")).Dispose();
                }

                return await Send(HttpMethod.Post, "/api/auth/login", json: "{}");
            default: return await FailingAsync(client, factory, origin);
        }
    }

    private static string? Header(HttpResponseMessage response, string name)
        => response.Headers.TryGetValues(name, out var values) ? string.Join(",", values) : null;

    private static async Task<JsonElement> ProblemAsync(HttpResponseMessage response, int status)
    {
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(status == (int)response.StatusCode, $"{(int)response.StatusCode}: {body}");
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        using var json = JsonDocument.Parse(body);
        Assert.Equal(status, json.RootElement.GetProperty("status").GetInt32());
        return json.RootElement.Clone();
    }

    [Theory]
    [InlineData(200)]
    [InlineData(400)]
    [InlineData(401)]
    [InlineData(403)]
    [InlineData(404)]
    [InlineData(405)]
    [InlineData(415)]
    [InlineData(429)]
    [InlineData(500)]
    public async Task TodasLasRespuestasLlevanLosHeaders(int status)
    {
        var factory = Factory();
        using var client = Client(factory);

        using var response = await CaseAsync(status, client, factory, Origin);

        Assert.Equal(status, (int)response.StatusCode);
        Assert.Equal(Csp, Header(response, "Content-Security-Policy"));
        Assert.Equal("nosniff", Header(response, "X-Content-Type-Options"));
        Assert.Equal("no-referrer", Header(response, "Referrer-Policy"));
        Assert.Equal("max-age=31536000", Header(response, "Strict-Transport-Security"));
        // El middleware de health checks manda su propio Cache-Control.
        Assert.Equal(status == 200 ? "no-store, no-cache" : "no-store", Header(response, "Cache-Control"));
        Assert.Null(Header(response, "Server"));
        // Los errores también tienen que poder leerse desde el front.
        Assert.Equal(Origin, Header(response, "Access-Control-Allow-Origin"));
        Assert.Equal("true", Header(response, "Access-Control-Allow-Credentials"));
        Assert.Equal("Retry-After", Header(response, "Access-Control-Expose-Headers"));
    }

    [Theory]
    [InlineData(401, "Tenés que iniciar sesión.")]
    [InlineData(403, "No tenés permiso para hacer esto.")]
    [InlineData(404, "El recurso no existe.")]
    [InlineData(405, "Método no permitido.")]
    [InlineData(415, "El formato del contenido no está soportado.")]
    [InlineData(429, "Demasiados pedidos. Probá de nuevo en un rato.")]
    [InlineData(500, "Ocurrió un error inesperado.")]
    public async Task LosErroresSonProblemDetailsEnCastellano(int status, string title)
    {
        var factory = Factory();
        using var client = Client(factory);

        using var response = await CaseAsync(status, client, factory);

        Assert.Equal(title, (await ProblemAsync(response, status)).GetProperty("title").GetString());
        Assert.Equal(status == 401 ? "Bearer" : null, response.Headers.WwwAuthenticate.SingleOrDefault()?.Scheme);
        Assert.Equal(status == 429, response.Headers.RetryAfter is not null);
        if (status == 429)
        {
            Assert.InRange(response.Headers.RetryAfter!.Delta!.Value.TotalSeconds, 1, 60);
        }
    }

    [Fact]
    public async Task NoPisaElProblemDeUnController()
    {
        var factory = Factory();
        using var client = Client(factory);

        using var response = await SendAsync(client, factory, HttpMethod.Post, "/api/auth/refresh");

        Assert.Equal(
            "La sesión no es válida. Iniciá sesión de nuevo.",
            (await ProblemAsync(response, 401)).GetProperty("title").GetString());
    }

    [Fact]
    public async Task ExcepcionEnProductionNoFiltraDetalleYSeRegistra()
    {
        var factory = Factory();
        using var client = Client(factory);

        using var response = await FailingAsync(client, factory);

        var problem = await ProblemAsync(response, 500);
        var body = problem.GetRawText();
        Assert.False(problem.TryGetProperty("detail", out _));
        Assert.DoesNotContain(Secret, body, StringComparison.Ordinal);
        Assert.DoesNotContain("Exception", body, StringComparison.Ordinal);
        Assert.DoesNotContain("   at ", body, StringComparison.Ordinal);
        Assert.Contains(_logs.Entries, e => e.Contains(Secret, StringComparison.Ordinal));
    }

    [Fact]
    public async Task EnDevelopmentHayDetalleSinHstsYSeAdmiteOrigenHttp()
    {
        const string local = "http://localhost:4200";
        var factory = Factory("Development", local, fixture.ConnectionString);
        using var client = Client(factory);

        using var response = await FailingAsync(client, factory, local);

        Assert.Contains(Secret, (await ProblemAsync(response, 500)).GetProperty("detail").GetString(), StringComparison.Ordinal);
        Assert.Equal(Csp, Header(response, "Content-Security-Policy"));
        Assert.Null(Header(response, "Strict-Transport-Security"));
        Assert.Equal(local, Header(response, "Access-Control-Allow-Origin"));
    }

    [Theory]
    [InlineData("http://api.example.com")]
    [InlineData("https://localhost")]
    [InlineData("https://127.0.0.1")]
    public async Task SinHstsEnHttpNiEnLocalhost(string baseAddress)
    {
        var factory = Factory();
        using var client = Client(factory, baseAddress);

        using var response = await client.GetAsync("/health");

        Assert.Null(Header(response, "Strict-Transport-Security"));
        Assert.Equal(Csp, Header(response, "Content-Security-Policy"));
    }

    [Fact]
    public async Task HealthRespondeSinTokenYSinDetalles()
    {
        var factory = Factory();
        using var client = Client(factory);

        Assert.Equal("Healthy", await client.GetStringAsync("/health"));
    }

    // TestServer no usa Kestrel: para ver el header Server hay que levantarlo de verdad.
    [Fact]
    public async Task KestrelNoAnunciaElServidor()
    {
        var factory = Factory();
        factory.UseKestrel(0);
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Empty(response.Headers.Server);
        Assert.Equal(Csp, Header(response, "Content-Security-Policy"));
    }

    // Los rechaza Kestrel al leer el cuerpo, así que hace falta el servidor real y escribir el pedido a mano.
    [Theory]
    [InlineData("Content-Length: 40000000", "", 413, "El pedido es demasiado grande.")]
    [InlineData("Transfer-Encoding: chunked", "ZZ\r\n", 400, "El pedido no es válido.")]
    public async Task UnPedidoQueKestrelRechazaConservaSuStatus(string header, string body, int status, string title)
    {
        var factory = Factory();
        factory.UseKestrel(0);
        using var client = factory.CreateClient();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        using var socket = new TcpClient();
        await socket.ConnectAsync("localhost", client.BaseAddress!.Port, timeout.Token);
        await using var stream = socket.GetStream();

        await stream.WriteAsync(
            Encoding.ASCII.GetBytes(
                $"POST /api/auth/login HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n{header}\r\nConnection: close\r\n\r\n{body}"),
            timeout.Token);
        using var reader = new StreamReader(stream, Encoding.UTF8);
        var response = await reader.ReadToEndAsync(timeout.Token);

        Assert.StartsWith($"HTTP/1.1 {status} ", response, StringComparison.Ordinal);
        Assert.Contains("Content-Type: application/problem+json", response, StringComparison.OrdinalIgnoreCase);
        Assert.Contains($"Content-Security-Policy: {Csp}", response, StringComparison.OrdinalIgnoreCase);
        // El cuerpo puede llegar en partes (chunked); el JSON va en una.
        var json = response[response.IndexOf('{', StringComparison.Ordinal)..(response.LastIndexOf('}') + 1)];
        using var problem = JsonDocument.Parse(json);
        Assert.Equal(status, problem.RootElement.GetProperty("status").GetInt32());
        Assert.Equal(title, problem.RootElement.GetProperty("title").GetString());
        Assert.False(problem.RootElement.TryGetProperty("detail", out _));
        Assert.DoesNotContain("Exception", json, StringComparison.Ordinal);
    }

    // El tope lo pone Kestrel: con TestServer no se vería.
    [Theory]
    [InlineData(64 * 1024, false, 401)]
    [InlineData((64 * 1024) + 1, false, 413)]
    [InlineData((64 * 1024) + 1, true, 413)]
    public async Task UnCuerpoDeMasDe64KbDa413(int bytes, bool chunked, int status)
    {
        var factory = Factory("Testing", connectionString: fixture.ConnectionString);
        factory.UseKestrel(0);
        using var client = factory.CreateClient();
        const string start = """{"email":"nadie@example.com","password":"una-clave-larga","relleno":""" + "\"";
        using var content = new StringContent(
            start + new string('a', bytes - start.Length - 2) + "\"}", Encoding.UTF8, "application/json");
        Assert.Equal(bytes, content.Headers.ContentLength);
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login") { Content = content };
        request.Headers.TransferEncodingChunked = chunked;

        using var response = await client.SendAsync(request);

        var problem = await ProblemAsync(response, status);
        if (status == 413)
        {
            Assert.Equal("El pedido es demasiado grande.", problem.GetProperty("title").GetString());
        }
    }

    [Theory]
    [InlineData("""{"email":5,"password":"una-clave-larga"}""", "$.email")]
    [InlineData("""{"email":"a@b.c",""", "$")]
    [InlineData("no es json", "$")]
    public async Task UnJsonIlegibleNoNombraTiposInternos(string json, string field)
    {
        var factory = Factory();
        using var client = Client(factory);

        using var response = await SendAsync(client, factory, HttpMethod.Post, "/api/auth/login", json: json);

        var problem = await ProblemAsync(response, 400);
        Assert.True(problem.GetProperty("errors").TryGetProperty(field, out _), problem.GetRawText());
        foreach (var internalName in new[] { "TicketDesk", "System.", "Exception", "LineNumber", "BytePositionInLine" })
        {
            Assert.DoesNotContain(internalName, problem.GetRawText(), StringComparison.Ordinal);
        }
    }

    [Fact]
    public async Task UnEnumInvalidoNoNombraSuTipoYLaValidacionSigueDandoSuMensaje()
    {
        var factory = Factory();
        using var client = Client(factory);

        using var response = await SendAsync(
            client, factory, HttpMethod.Post, "/api/tickets", Role.Cliente, """{"priority":"Urgentisima"}""");
        using var invalid = await SendAsync(client, factory, HttpMethod.Post, "/api/auth/login", json: "{}");

        var body = (await ProblemAsync(response, 400)).GetRawText();
        Assert.Contains("$.priority", body, StringComparison.Ordinal);
        Assert.DoesNotContain("TicketDesk", body, StringComparison.Ordinal);
        var errors = (await ProblemAsync(invalid, 400)).GetProperty("errors");
        Assert.Contains("required", errors.GetProperty("Email")[0].GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task ElRefreshAdmiteTreintaPorMinutoYNoConfiaEnXForwardedFor()
    {
        var factory = Factory();
        using var client = Client(factory);
        async Task<int> PostAsync(string url, int forwarded = 0)
        {
            using var content = new StringContent("{}", Encoding.UTF8, "application/json");
            using var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = content };
            request.Headers.Add("X-Forwarded-For", $"10.0.0.{forwarded}");
            using var response = await client.SendAsync(request);
            return (int)response.StatusCode;
        }

        for (var i = 0; i < 30; i++)
        {
            Assert.Equal(401, await PostAsync("/api/auth/refresh", i));
        }

        Assert.Equal(429, await PostAsync("/api/auth/refresh", 99));
        // El cupo del login es otro y sigue entero: 5 y el sexto afuera.
        for (var i = 0; i < 5; i++)
        {
            Assert.Equal(400, await PostAsync("/api/auth/login"));
        }

        Assert.Equal(429, await PostAsync("/api/auth/login"));
    }

    [Fact]
    public async Task AgotarElLoginNoAfectaAlRefresh()
    {
        var factory = Factory();
        using var client = Client(factory);
        using var limited = await CaseAsync(429, client, factory);

        using var refresh = await SendAsync(client, factory, HttpMethod.Post, "/api/auth/refresh");

        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);
    }

    private static async Task<HttpResponseMessage> PreflightAsync(HttpClient client, string url, string origin, string method = "PATCH")
    {
        using var request = new HttpRequestMessage(HttpMethod.Options, url);
        request.Headers.Add("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", method);
        request.Headers.Add("Access-Control-Request-Headers", "authorization,content-type");
        return await client.SendAsync(request);
    }

    [Theory]
    [InlineData("GET")]
    [InlineData("POST")]
    [InlineData("PUT")]
    [InlineData("PATCH")]
    [InlineData("DELETE")]
    public async Task PreflightDelOrigenPermitidoNoPideToken(string method)
    {
        var factory = Factory();
        using var client = Client(factory);

        using var response = await PreflightAsync(client, "/api/tickets/1/status", Origin, method);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(Origin, Header(response, "Access-Control-Allow-Origin"));
        Assert.Equal("true", Header(response, "Access-Control-Allow-Credentials"));
        Assert.Equal("GET,POST,PUT,PATCH,DELETE", Header(response, "Access-Control-Allow-Methods"));
        Assert.Equal("Authorization,Content-Type", Header(response, "Access-Control-Allow-Headers"));
        Assert.Equal(Csp, Header(response, "Content-Security-Policy"));
    }

    [Fact]
    public async Task PreflightNoGastaCupo()
    {
        var factory = Factory();
        using var client = Client(factory);
        for (var i = 0; i < 40; i++)
        {
            using var preflight = await PreflightAsync(client, i % 2 == 0 ? "/api/auth/login" : "/api/auth/refresh", Origin, "POST");
            Assert.Equal(HttpStatusCode.NoContent, preflight.StatusCode);
        }

        using var login = await SendAsync(client, factory, HttpMethod.Post, "/api/auth/login", json: "{}");
        using var refresh = await SendAsync(client, factory, HttpMethod.Post, "/api/auth/refresh");

        Assert.Equal(HttpStatusCode.BadRequest, login.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);
    }

    [Theory]
    [InlineData(Origin, "https://otro.example.com")]
    [InlineData(Origin, "http://soporte.example.com")]
    [InlineData(Origin, "https://soporte.example.com:8443")]
    [InlineData(null, Origin)]
    [InlineData("", Origin)]
    public async Task SinPermisoNoHayHeadersDeCors(string? configured, string requested)
    {
        var factory = Factory(origin: configured);
        using var client = Client(factory);

        using var response = await CaseAsync(200, client, factory, requested);
        using var preflight = await PreflightAsync(client, "/api/tickets", requested);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        foreach (var answer in new[] { response, preflight })
        {
            Assert.DoesNotContain(answer.Headers, h => h.Key.StartsWith("Access-Control-", StringComparison.OrdinalIgnoreCase));
        }
    }

    [Theory]
    [InlineData("*")]
    [InlineData("https://*.example.com")]
    [InlineData("https://soporte.example.com/")]
    [InlineData("https://soporte.example.com/app")]
    [InlineData("https://soporte.example.com?x=1")]
    [InlineData("https://soporte.example.com:443")]
    [InlineData("https://usuario@soporte.example.com")]
    [InlineData("https://a.example.com,https://b.example.com")]
    [InlineData("soporte.example.com")]
    [InlineData("/soporte")]
    [InlineData("ftp://soporte.example.com")]
    [InlineData("http://soporte.example.com")]
    public void OrigenMalConfiguradoNoArranca(string origin)
    {
        var factory = Factory(origin: origin);

        var error = Assert.Throws<InvalidOperationException>(() => factory.CreateClient());

        Assert.Contains("Cors:AllowedOrigin", error.Message, StringComparison.Ordinal);
    }

    private sealed class ThrowingConnection : DbConnectionInterceptor
    {
        public bool Fail { get; set; }

        public override ValueTask<InterceptionResult> ConnectionOpeningAsync(
            DbConnection connection,
            ConnectionEventData eventData,
            InterceptionResult result,
            CancellationToken cancellationToken = default)
            => Fail ? throw new InvalidOperationException(Secret) : ValueTask.FromResult(result);
    }

    private sealed class Logs : ILoggerProvider, ILogger
    {
        public ConcurrentQueue<string> Entries { get; } = new();

        public ILogger CreateLogger(string categoryName) => this;

        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(
            LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
            => Entries.Enqueue($"{formatter(state, exception)} {exception}");

        public void Dispose()
        {
        }
    }
}

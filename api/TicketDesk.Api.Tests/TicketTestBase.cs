using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using TicketDesk.Api.Data;
using TicketDesk.Api.Entities;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Tests;

// La base se comparte: cada test crea sus usuarios y su sistema, y el personal filtra por ese sistema.
public abstract class TicketTestBase : IAsyncLifetime
{
    private readonly WebApplicationFactory<Program> _factory;
    private readonly HttpClient _client;

    protected TicketTestBase(SqlServerFixture fixture, params IInterceptor[] interceptors)
    {
        Fixture = fixture;
        _factory = new WebApplicationFactory<Program>()
            .WithWebHostBuilder(builder => builder.UseEnvironment("Testing")
                .UseSetting("ConnectionStrings:Default", fixture.ConnectionString)
                .UseSetting("Jwt:Key", Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N"))
                .ConfigureTestServices(services =>
                {
                    services.AddSingleton<TimeProvider>(Clock);
                    services.AddSingleton<ILoggerProvider>(Logs);
                    services.ConfigureDbContext<AppDbContext>(options => options.AddInterceptors(interceptors));
                }));
        _client = _factory.CreateClient();
    }

    protected SqlServerFixture Fixture { get; }

    protected FixedClock Clock { get; } = new(DateTimeOffset.UtcNow);

    protected AffectedSystem Sys { get; private set; } = null!;

    /// <summary>Todo lo que la API registra, con el texto de las excepciones.</summary>
    protected LogCapture Logs { get; } = new();

    public virtual async Task InitializeAsync() => Sys = await CreateSystemAsync();

    public Task DisposeAsync()
    {
        _client.Dispose();
        _factory.Dispose();
        return Task.CompletedTask;
    }

    protected DateTimeOffset Ago(int minutes) => Clock.Now.AddMinutes(-minutes);

    protected async Task<T> SaveAsync<T>(T entity)
        where T : class
    {
        await using var db = Fixture.CreateContext();
        db.Add(entity);
        await db.SaveChangesAsync();
        return entity;
    }

    protected Task<AffectedSystem> CreateSystemAsync()
        => SaveAsync(new AffectedSystem { Code = Guid.NewGuid().ToString("N")[..6].ToUpperInvariant(), Name = "Facturación" });

    protected Task<User> CreateUserAsync(Role role = Role.Cliente, string company = "Acme") => SaveAsync(new User
    {
        Name = $"Persona {role}",
        Email = $"{Guid.NewGuid():N}@example.com",
        PasswordHash = "hash",
        Role = role,
        Company = role == Role.Cliente ? company : null,
        CreatedAt = Clock.Now,
    });

    protected Task<Ticket> CreateTicketAsync(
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
            SystemId = systemId ?? Sys.Id,
            CreatedById = author.Id,
            AssignedToId = assignee?.Id,
            CreatedAt = createdAt ?? Ago(minutesAgo),
            UpdatedAt = updatedAt ?? createdAt ?? Ago(minutesAgo),
            LastClientReplyAt = lastReplyAt,
        });

    protected async Task<HttpResponseMessage> SendAsync(HttpMethod method, string url, User? user, string? json = null, string? cookie = null)
    {
        using var request = new HttpRequestMessage(method, url);
        if (user is not null)
        {
            var (token, _) = _factory.Services.GetRequiredService<TokenService>().Create(user);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        if (cookie is not null)
        {
            request.Headers.Add("Cookie", cookie);
        }

        if (json is not null)
        {
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        }

        return await _client.SendAsync(request);
    }

    protected async Task<Ticket> FindAsync(int id)
    {
        await using var db = Fixture.CreateContext();
        return await db.Tickets.SingleAsync(t => t.Id == id);
    }

    protected static async Task<JsonElement> ReadAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(expected == response.StatusCode, $"{(int)response.StatusCode}: {body}");
        using var json = JsonDocument.Parse(body);
        return json.RootElement.Clone();
    }

    // ProblemDetails sin el traceId, que cambia en cada request.
    protected static async Task<string> ProblemAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        using (response)
        {
            var problem = await ReadAsync(response, expected);
            Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
            return string.Join(';', problem.EnumerateObject().Where(p => p.Name != "traceId").Select(p => $"{p.Name}={p.Value}"));
        }
    }

    // Las claves llegan como "Title" (validación) o "$.priority" (lectura del JSON).
    protected static async Task FieldErrorAsync(HttpResponseMessage response, string field)
    {
        using (response)
        {
            var problem = await ReadAsync(response, HttpStatusCode.BadRequest);
            Assert.Contains(
                problem.GetProperty("errors").EnumerateObject(),
                e => e.Name.EndsWith(field, StringComparison.OrdinalIgnoreCase));
        }
    }

    protected sealed class LogCapture : ILoggerProvider, ILogger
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

    protected sealed class SaveHook : SaveChangesInterceptor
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

    protected sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;

        public override DateTimeOffset GetUtcNow() => Now;
    }
}

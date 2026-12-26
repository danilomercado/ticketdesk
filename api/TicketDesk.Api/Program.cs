using System.Globalization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using TicketDesk.Api.Auth;
using TicketDesk.Api.Controllers;
using TicketDesk.Api.Data;
using TicketDesk.Api.Entities;
using TicketDesk.Api.Services;

var builder = WebApplication.CreateBuilder(args);

// Sin el header Server: no hace falta anunciar qué servidor es. El cuerpo más largo legítimo (una
// descripción de 4000 caracteres) entra holgado en 64 KB; lo que pase de ahí recibe 413.
builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
    options.Limits.MaxRequestBodySize = 64 * 1024;
});
// Lo usa SecurityHeadersMiddleware.
builder.Services.AddHsts(options => options.MaxAge = TimeSpan.FromDays(365));

var connectionString = builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException(
        "Falta ConnectionStrings:Default. Cargala con: dotnet user-secrets set \"ConnectionStrings:Default\" \"<cadena>\" --project TicketDesk.Api");

// EF registra la excepción de un guardado fallido antes de que el servicio la capture, y la de un índice
// único repetido trae el valor (el email). Los errores que nadie captura se registran igual más arriba.
builder.Services.AddDbContext<AppDbContext>(options => options.UseSqlServer(connectionString)
    .ConfigureWarnings(warnings => warnings.Ignore(CoreEventId.SaveChangesFailed)));

var jwtKey = TokenService.CreateKey(builder.Configuration);

builder.Services.AddSingleton(new TokenService(jwtKey));
builder.Services.AddSingleton<PasswordHasher<User>>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<TicketService>();
builder.Services.AddScoped<UserService>();
builder.Services.AddScoped<DashboardService>();
builder.Services.AddSingleton(TimeProvider.System);

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.MapInboundClaims = false;
        options.TokenValidationParameters = TokenService.ValidationParameters(jwtKey);
    });

// Todo endpoint exige usuario autenticado salvo que diga lo contrario.
builder.Services.AddAuthorization(options =>
    options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

// Por IP de la conexión; X-Forwarded-For no se usa porque lo controla el cliente.
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = (context, _) =>
    {
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait))
        {
            context.HttpContext.Response.Headers.RetryAfter =
                Math.Ceiling(wait.TotalSeconds).ToString(CultureInfo.InvariantCulture);
        }

        return ValueTask.CompletedTask;
    };

    // Cada política lleva su cuenta. El refresh es más holgado: cada pestaña lo pide al abrirse.
    void PerMinute(string policy, int permits) => options.AddPolicy(policy, context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "desconocida",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = permits, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    PerMinute(AuthController.LoginRateLimit, 5);
    PerMinute(AuthController.RefreshRateLimit, 30);
});

var allowedOrigin = AllowedOrigin(builder.Configuration, builder.Environment);
builder.Services.AddCors(options => options.AddDefaultPolicy(policy => policy
    .WithOrigins(allowedOrigin)
    .WithMethods("GET", "POST", "PUT", "PATCH", "DELETE")
    .WithHeaders("Authorization", "Content-Type")
    .AllowCredentials()
    // Para que el front pueda decir cuánto esperar ante un 429.
    .WithExposedHeaders("Retry-After")));

// Títulos de los errores que no arma un controller. Los que sí arman su ProblemDetails quedan como están.
var errorTitles = new Dictionary<int, string>
{
    [StatusCodes.Status400BadRequest] = "El pedido no es válido.",
    [StatusCodes.Status401Unauthorized] = "Tenés que iniciar sesión.",
    [StatusCodes.Status403Forbidden] = "No tenés permiso para hacer esto.",
    [StatusCodes.Status404NotFound] = "El recurso no existe.",
    [StatusCodes.Status405MethodNotAllowed] = "Método no permitido.",
    [StatusCodes.Status413PayloadTooLarge] = "El pedido es demasiado grande.",
    [StatusCodes.Status415UnsupportedMediaType] = "El formato del contenido no está soportado.",
    [StatusCodes.Status429TooManyRequests] = "Demasiados pedidos. Probá de nuevo en un rato.",
    [StatusCodes.Status500InternalServerError] = "Ocurrió un error inesperado.",
};
IResult ProblemFor(int status, string? detail = null) => Results.Problem(
    statusCode: status, title: errorTitles.GetValueOrDefault(status, "No se pudo completar el pedido."), detail: detail);

// Los enums viajan como texto ("EnProgreso"), en el JSON y en la URL; no se aceptan números ni listas.
builder.Services.AddControllers(options => options.ModelBinderProviders.Insert(0, new EnumNameBinder()))
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.Converters.Add(new EnumNameJsonConverter());
        // El error de lectura del JSON nombra tipos internos (TicketDesk.Api.Entities...): queda el campo, sin ese texto.
        options.AllowInputFormatterExceptionMessages = false;
    })
    // También para los "return Unauthorized()" y similares, que MVC convierte solo en ProblemDetails.
    .ConfigureApiBehaviorOptions(options =>
    {
        foreach (var (status, title) in errorTitles)
        {
            if (options.ClientErrorMapping.TryGetValue(status, out var data))
            {
                data.Title = title;
            }
        }
    });
builder.Services.AddOpenApi();
builder.Services.AddHealthChecks();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var logger = scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("Seed");
    IEnumerable<string> pending;
    try
    {
        pending = await db.Database.GetPendingMigrationsAsync();
    }
    catch (Exception ex)
    {
        throw new InvalidOperationException("No se pudo conectar a la base para correr el seed. ¿Está levantada (docker compose up -d db) y bien cargada ConnectionStrings:Default?", ex);
    }

    if (pending.Any())
    {
        throw new InvalidOperationException("La base no está migrada. Corré: dotnet ef database update -p TicketDesk.Api");
    }

    await Seed.RunAsync(db, app.Environment, app.Configuration, logger);
    app.MapOpenApi().AllowAnonymous();
}

// El orden importa. Lo de arriba envuelve a lo de abajo: headers y errores alcanzan a todas las respuestas.
app.UseMiddleware<SecurityHeadersMiddleware>();
// La excepción la registra este middleware; al cliente le llega el detalle solo en Development.
app.UseExceptionHandler(new ExceptionHandlerOptions
{
    // Un pedido mal formado o demasiado grande ya trae su status (400, 413): no es un error del servidor.
    StatusCodeSelector = error => error is BadHttpRequestException bad ? bad.StatusCode : StatusCodes.Status500InternalServerError,
    ExceptionHandler = context => ProblemFor(
            context.Response.StatusCode,
            app.Environment.IsDevelopment() ? context.Features.Get<IExceptionHandlerFeature>()?.Error.ToString() : null)
        .ExecuteAsync(context),
});
// Completa los errores que salen sin cuerpo: 401, 403, 404, 405 y 429.
app.UseStatusCodePages(context => ProblemFor(context.HttpContext.Response.StatusCode).ExecuteAsync(context.HttpContext));
app.UseHttpsRedirection();
app.UseRouting();
// Antes del limitador y la autorización: el preflight se contesta acá, y los 401 y 429 salen con CORS.
app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHealthChecks("/health").AllowAnonymous();

app.Run();

// Un solo origen, escrito como lo manda el navegador. Sin configurar no se permite ninguno.
static string[] AllowedOrigin(IConfiguration config, IHostEnvironment env)
{
    var value = config["Cors:AllowedOrigin"];
    if (string.IsNullOrWhiteSpace(value))
    {
        return [];
    }

    var valid = !value.Contains('*', StringComparison.Ordinal)
        && Uri.TryCreate(value, UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttps || (uri.Scheme == Uri.UriSchemeHttp && env.IsDevelopment()))
        && uri.UserInfo.Length == 0
        // Rechaza rutas, barra final, consulta y el puerto por defecto escrito.
        && value.Equals(uri.GetLeftPart(UriPartial.Authority), StringComparison.OrdinalIgnoreCase);

    return valid
        ? [value]
        : throw new InvalidOperationException(
            $"Cors:AllowedOrigin no es válido: '{value}'. Tiene que ser un solo origen https (http solo en Development), sin ruta ni barra final, por ejemplo https://soporte.ejemplo.com.");
}

public partial class Program;

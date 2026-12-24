using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using TicketDesk.Api.Controllers;
using TicketDesk.Api.Data;
using TicketDesk.Api.Entities;
using TicketDesk.Api.Services;

var builder = WebApplication.CreateBuilder(args);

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
    options.AddPolicy(AuthController.LoginRateLimit, context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "desconocida",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

// Los enums viajan como texto ("EnProgreso"), en el JSON y en la URL; no se aceptan números ni listas.
builder.Services.AddControllers(options => options.ModelBinderProviders.Insert(0, new EnumNameBinder()))
    .AddJsonOptions(options =>
        options.JsonSerializerOptions.Converters.Add(new EnumNameJsonConverter()));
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
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi().AllowAnonymous();
}

app.UseHttpsRedirection();

app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHealthChecks("/health").AllowAnonymous();

app.Run();

public partial class Program;

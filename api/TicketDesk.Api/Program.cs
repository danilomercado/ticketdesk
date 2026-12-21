using Microsoft.EntityFrameworkCore;
using TicketDesk.Api.Data;

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException(
        "Falta ConnectionStrings:Default. Cargala con: dotnet user-secrets set \"ConnectionStrings:Default\" \"<cadena>\" --project TicketDesk.Api");

builder.Services.AddDbContext<AppDbContext>(options => options.UseSqlServer(connectionString));

builder.Services.AddControllers();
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
    app.MapOpenApi();
}

app.UseHttpsRedirection();

app.UseAuthorization();

app.MapControllers();
app.MapHealthChecks("/health");

app.Run();

public partial class Program;

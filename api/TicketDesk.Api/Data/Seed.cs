using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Data;

/// <summary>
/// Datos de demo para desarrollo. Idempotente: inserta cada sistema por Code y cada usuario por Email
/// solo si no existe. La contraseña de demo sale de configuración (user-secrets), nunca del código.
/// </summary>
public static partial class Seed
{
    public const string PasswordKey = "Seed:DemoPassword";
    public const int MinPasswordLength = 10;

    private static readonly (string Code, string Name)[] DemoSystems =
    [
        ("FACT", "Facturación"),
        ("RRHH", "Legajos"),
        ("STK", "Stock y depósitos"),
        ("PORT", "Portal de clientes"),
        ("TES", "Tesorería"),
    ];

    private static readonly (string Name, string Email, Role Role, string? Company)[] DemoUsers =
    [
        ("Pablo Giménez", "pablo.gimenez@paranasur.test", Role.Cliente, "Distribuidora Paraná Sur"),
        ("Tomás Rinaldi", "tomas.rinaldi@ticketdesk.test", Role.Tecnico, null),
        ("Martín Acosta", "martin.acosta@ticketdesk.test", Role.Admin, null),
        ("Lucía Ferreyra", "lucia.ferreyra@ticketdesk.test", Role.Tecnico, null),
        ("Sofía Benítez", "sofia.benitez@ticketdesk.test", Role.Tecnico, null),
        ("Carla Medina", "carla.medina@transportesribera.test", Role.Cliente, "Transportes Ribera"),
        ("Diego Sosa", "diego.sosa@agrovial.test", Role.Cliente, "Cooperativa Agrovial"),
    ];

    public static async Task RunAsync(
        AppDbContext db,
        IHostEnvironment env,
        IConfiguration config,
        ILogger logger,
        CancellationToken ct = default)
    {
        if (!env.IsDevelopment())
        {
            return;
        }

        foreach (var (code, name) in DemoSystems)
        {
            if (!await db.Systems.AnyAsync(s => s.Code == code, ct))
            {
                db.Systems.Add(new AffectedSystem { Code = code, Name = name });
            }
        }

        var password = config[PasswordKey];
        if (string.IsNullOrWhiteSpace(password))
        {
            LogMissingPassword(logger, PasswordKey);
        }
        else if (password.Length < MinPasswordLength)
        {
            LogShortPassword(logger, PasswordKey, MinPasswordLength);
        }
        else
        {
            var hasher = new PasswordHasher<User>();
            foreach (var (name, email, role, company) in DemoUsers)
            {
                if (await db.Users.AnyAsync(u => u.Email == email, ct))
                {
                    continue;
                }

                var user = new User
                {
                    Name = name,
                    Email = email,
                    Role = role,
                    Company = company,
                    IsActive = true,
                    CreatedAt = DateTimeOffset.UtcNow,
                };
                user.PasswordHash = hasher.HashPassword(user, password);
                db.Users.Add(user);
            }
        }

        await db.SaveChangesAsync(ct);
        await DemoTickets.RunAsync(db, DateTimeOffset.UtcNow, ct);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Seed: falta {Key}; se crean los sistemas pero no los usuarios de demo. Cargala con: dotnet user-secrets set \"{Key}\" \"<contraseña>\" --project TicketDesk.Api")]
    private static partial void LogMissingPassword(ILogger logger, string key);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Seed: {Key} tiene menos de {Min} caracteres; no se crean los usuarios de demo.")]
    private static partial void LogShortPassword(ILogger logger, string key, int min);
}

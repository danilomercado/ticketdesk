using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using TicketDesk.Api.Data;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Services;

public class AuthService(AppDbContext db, PasswordHasher<User> hasher, TokenService tokens)
{
    // Hash de una clave al azar: se verifica contra él cuando el email no existe,
    // para que el tiempo de respuesta no revele qué cuentas hay.
    private static readonly string DummyHash =
        new PasswordHasher<User>().HashPassword(new User(), Guid.NewGuid().ToString("N"));

    /// <summary>Devuelve null si el email no existe, la clave no coincide o el usuario está inactivo.</summary>
    public async Task<LoginResponse?> LoginAsync(string email, string password, CancellationToken ct)
    {
        var user = await db.Users.SingleOrDefaultAsync(u => u.Email == email, ct);
        var result = hasher.VerifyHashedPassword(user ?? new User(), user?.PasswordHash ?? DummyHash, password);
        if (user is null || result == PasswordVerificationResult.Failed || !user.IsActive)
        {
            return null;
        }

        user.LastLoginAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);

        var (token, expiresAt) = tokens.Create(user);
        return new LoginResponse(token, expiresAt, ToResponse(user));
    }

    public async Task<UserResponse?> GetActiveUserAsync(int id, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == id && u.IsActive, ct);
        return user is null ? null : ToResponse(user);
    }

    private static UserResponse ToResponse(User user)
        => new(user.Id, user.Name, user.Email, user.Role.ToString(), user.Company);
}

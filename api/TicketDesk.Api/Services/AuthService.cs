using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using TicketDesk.Api.Data;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Services;

/// <summary>Cuerpo de la respuesta más el refresh token, que viaja solo en la cookie.</summary>
public sealed record Session(LoginResponse Response, string RefreshToken, DateTimeOffset RefreshExpiresAt)
{
    public override string ToString() => nameof(Session);
}

public class AuthService(AppDbContext db, PasswordHasher<User> hasher, TokenService tokens)
{
    // Hash de una clave al azar: se verifica contra él cuando el email no existe,
    // para que el tiempo de respuesta no revele qué cuentas hay.
    private static readonly string DummyHash =
        new PasswordHasher<User>().HashPassword(new User(), Guid.NewGuid().ToString("N"));

    /// <summary>Devuelve null si el email no existe, la clave no coincide o el usuario está inactivo.</summary>
    public async Task<Session?> LoginAsync(string email, string password, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Email == email, ct);
        var result = hasher.VerifyHashedPassword(user ?? new User(), user?.PasswordHash ?? DummyHash, password);
        if (user is null || result == PasswordVerificationResult.Failed || !user.IsActive)
        {
            return null;
        }

        // Un reset o una baja pudieron entrar mientras se verificaba. El lock hace falta además del UPDATE
        // condicional: revocan las sesiones antes de tocar al usuario, y en el medio se colaría una nueva.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await UserService.LockUsersAsync(db, "Shared", ct);
        var now = DateTimeOffset.UtcNow;
        var unchanged = await db.Users
            .Where(u => u.Id == user.Id && u.PasswordHash == user.PasswordHash && u.IsActive)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.LastLoginAt, now), ct);
        if (unchanged == 0)
        {
            return null;
        }

        // Releído con el lock tomado: el token lleva el rol vigente.
        user = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, ct);
        var (refreshToken, entity) = NewRefreshToken(user.Id, now);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);

        return NewSession(user, refreshToken, entity.ExpiresAt);
    }

    /// <summary>Rota el refresh token. Devuelve null si no sirve; si ya se había rotado, revoca la cadena.</summary>
    public async Task<Session?> RefreshAsync(string? token, CancellationToken ct)
    {
        var current = await FindRefreshTokenAsync(token, ct);
        if (current is null)
        {
            return null;
        }

        var now = DateTimeOffset.UtcNow;
        // Reuso ya detectado: desde acá no puede quedar nada cancelable antes de revocar.
        if (current.RevokedAt is not null)
        {
            await RevokeChainAsync(current.Id, now);
            return null;
        }

        var user = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == current.UserId && u.IsActive, ct);
        if (user is null || current.ExpiresAt <= now)
        {
            return null;
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);

        // UPDATE condicional: la base deja que gane un solo request. El otro espera el commit del
        // ganador, no actualiza nada y entonces ya ve al reemplazo. Sin CancellationToken: si el
        // perdedor corta mientras espera, igual tiene que llegar a revocar.
        var claimed = await db.RefreshTokens
            .Where(t => t.Id == current.Id && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), CancellationToken.None);
        if (claimed == 0)
        {
            await transaction.RollbackAsync(CancellationToken.None);
            await RevokeChainAsync(current.Id, now);
            return null;
        }

        var (refreshToken, next) = NewRefreshToken(user.Id, now);
        await db.SaveChangesAsync(ct);
        await db.RefreshTokens
            .Where(t => t.Id == current.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.ReplacedById, next.Id), ct);
        await transaction.CommitAsync(ct);

        return NewSession(user, refreshToken, next.ExpiresAt);
    }

    // Sin CancellationToken: el logout se completa aunque el cliente corte.
    public async Task LogoutAsync(string? token)
    {
        var current = await FindRefreshTokenAsync(token, CancellationToken.None);
        if (current is not null)
        {
            await RevokeChainAsync(current.Id, DateTimeOffset.UtcNow);
        }
    }

    public async Task<UserResponse?> GetActiveUserAsync(int id, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == id && u.IsActive, ct);
        return user is null ? null : ToResponse(user);
    }

    private async Task<RefreshToken?> FindRefreshTokenAsync(string? token, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(token))
        {
            return null;
        }

        var hash = TokenService.HashRefreshToken(token);
        return await db.RefreshTokens.AsNoTracking().SingleOrDefaultAsync(t => t.TokenHash == hash, ct);
    }

    // Revoca el token y todos sus reemplazos. Va sin transacción (cada paso queda guardado) y sin
    // CancellationToken, para que cortar la conexión no deje la cadena a medio revocar. El UPDATE
    // espera a una rotación en curso, así que la lectura siguiente ya trae al reemplazo.
    private async Task RevokeChainAsync(int id, DateTimeOffset now)
    {
        for (int? next = id; next is int current;)
        {
            await db.RefreshTokens
                .Where(t => t.Id == current && t.RevokedAt == null)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now));
            next = await db.RefreshTokens.Where(t => t.Id == current).Select(t => t.ReplacedById).SingleAsync();
        }
    }

    private (string Token, RefreshToken Entity) NewRefreshToken(int userId, DateTimeOffset now)
    {
        var token = TokenService.CreateRefreshToken();
        var entity = new RefreshToken
        {
            UserId = userId,
            TokenHash = TokenService.HashRefreshToken(token),
            ExpiresAt = now + TokenService.RefreshLifetime,
        };
        db.RefreshTokens.Add(entity);
        return (token, entity);
    }

    private Session NewSession(User user, string refreshToken, DateTimeOffset refreshExpiresAt)
    {
        var (accessToken, expiresAt) = tokens.Create(user);
        return new Session(new LoginResponse(accessToken, expiresAt, ToResponse(user)), refreshToken, refreshExpiresAt);
    }

    private static UserResponse ToResponse(User user)
        => new(user.Id, user.Name, user.Email, user.Role.ToString(), user.Company);
}

using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using TicketDesk.Api.Data;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Services;

public class UserService(AppDbContext db, PasswordHasher<User> hasher, TimeProvider clock)
{
    internal const string NotActiveAdmin = "Tu usuario ya no es un admin activo.";

    private static readonly UserResult Forbidden = new(UserOutcome.Forbidden, Message: NotActiveAdmin);
    private static readonly UserResult NotFound = new(UserOutcome.NotFound, Message: "El usuario no existe.");
    private static readonly UserResult DuplicateEmail =
        new(UserOutcome.Conflict, Message: "Ya existe un usuario con ese email.", Code: UserErrorCodes.DuplicateEmail);

    /// <summary>Null si quien pregunta ya no es un admin activo, aunque su token todavía lo diga.</summary>
    public async Task<UserListResponse?> ListAsync(UserQuery filter, int actorId, CancellationToken ct)
    {
        if (!await IsActiveAdminAsync(db, actorId, ct))
        {
            return null;
        }

        var users = db.Users.AsNoTracking();
        if (filter.Role is { } role)
        {
            users = users.Where(u => u.Role == role);
        }

        var q = filter.Q?.Trim();
        if (!string.IsNullOrEmpty(q))
        {
            users = users.Where(u => u.Name.Contains(q) || u.Email.Contains(q) || u.Company!.Contains(q));
        }

        var total = await users.CountAsync(ct);
        // Como en el diseño: admins, técnicos y clientes. El Id desempata para que las páginas no se pisen.
        var items = await users
            .OrderBy(u => u.Role == Role.Admin ? 0 : u.Role == Role.Tecnico ? 1 : 2)
            .ThenBy(u => u.Name).ThenBy(u => u.Id)
            .Skip((filter.Page - 1) * filter.PageSize).Take(filter.PageSize)
            .Select(u => new UserItem(u.Id, u.Name, u.Email, u.Role, u.Company, u.IsActive, u.LastLoginAt))
            .ToListAsync(ct);
        var byRole = await db.Users.GroupBy(u => u.Role)
            .Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.Key, g => g.Count, ct);
        var counts = new UserCounts(
            byRole.GetValueOrDefault(Role.Cliente), byRole.GetValueOrDefault(Role.Tecnico), byRole.GetValueOrDefault(Role.Admin));

        return new UserListResponse(items, filter.Page, filter.PageSize, total, counts);
    }

    public async Task<IReadOnlyList<AssignableUser>> ListAssignableAsync(CancellationToken ct)
        => await db.Users
            .Where(u => u.IsActive && (u.Role == Role.Tecnico || u.Role == Role.Admin))
            .OrderBy(u => u.Name).ThenBy(u => u.Id)
            .Select(u => new AssignableUser(u.Id, u.Name))
            .ToListAsync(ct);

    public async Task<UserResult> CreateAsync(CreateUserRequest request, int actorId, CancellationToken ct)
    {
        var user = new User { CreatedAt = clock.GetUtcNow() };
        Apply(user, request);
        // Se hashea antes de tomar el lock, porque es lento a propósito.
        user.PasswordHash = hasher.HashPassword(user, request.Password);

        await using var transaction = await BeginLockedAsync(ct);
        if (!await IsActiveAdminAsync(db, actorId, ct))
        {
            return Forbidden;
        }

        // Con el lock tomado no hay otra alta en curso; el índice único queda como última barrera.
        if (await db.Users.AnyAsync(u => u.Email == user.Email, ct))
        {
            return DuplicateEmail;
        }

        db.Users.Add(user);
        return await SaveAsync(user, transaction, ct);
    }

    public async Task<UserResult> UpdateAsync(int id, UpdateUserRequest request, int actorId, CancellationToken ct)
    {
        await using var transaction = await BeginLockedAsync(ct);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == id, ct);
        var isActive = request.IsActive!.Value;
        if (await CheckChangeAsync(actorId, user, isActive && request.Role == Role.Admin, ct) is { } denied)
        {
            return denied;
        }

        if (await db.Users.AnyAsync(u => u.Email == request.Email && u.Id != id, ct))
        {
            return DuplicateEmail;
        }

        // También al reactivar: un refresh simultáneo con la baja pudo dejar un token vivo.
        if (user!.IsActive != isActive)
        {
            await RevokeTokensAsync(id, ct);
        }

        Apply(user, request);
        user.IsActive = isActive;
        return await SaveAsync(user, transaction, ct);
    }

    /// <summary>Baja lógica. Repetirla sobre un usuario inactivo no cambia nada.</summary>
    public async Task<UserResult> DeactivateAsync(int id, int actorId, CancellationToken ct)
    {
        await using var transaction = await BeginLockedAsync(ct);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == id, ct);
        if (await CheckChangeAsync(actorId, user, staysActiveAdmin: false, ct) is { } denied)
        {
            return denied;
        }

        if (!user!.IsActive)
        {
            return new(UserOutcome.Ok);
        }

        await RevokeTokensAsync(id, ct);
        user.IsActive = false;
        return await SaveAsync(user, transaction, ct);
    }

    /// <summary>Cambia la contraseña de otro usuario y le cierra las sesiones. Un inactivo sigue inactivo.</summary>
    public async Task<UserResult> ResetPasswordAsync(int id, string password, int actorId, CancellationToken ct)
    {
        // Se hashea antes de tomar el lock, porque es lento a propósito. El hasher no mira al usuario.
        var hash = hasher.HashPassword(new User(), password);

        await using var transaction = await BeginLockedAsync(ct);
        if (!await IsActiveAdminAsync(db, actorId, ct))
        {
            return Forbidden;
        }

        if (id == actorId)
        {
            return new(UserOutcome.Invalid, Message: "No podés restablecer tu propia contraseña.");
        }

        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == id, ct);
        if (user is null)
        {
            return NotFound;
        }

        await RevokeTokensAsync(id, ct);
        user.PasswordHash = hash;
        return await SaveAsync(user, transaction, ct);
    }

    private static void Apply(User user, UserRequest request)
    {
        user.Name = request.Name;
        user.Email = request.Email;
        user.Role = request.Role!.Value;
        user.Company = user.Role == Role.Cliente ? request.Company : null;
    }

    // Se llama con el lock tomado: lo que se lee acá sigue valiendo al guardar.
    private async Task<UserResult?> CheckChangeAsync(int actorId, User? target, bool staysActiveAdmin, CancellationToken ct)
    {
        // Va antes que el permiso: si dos admins se dan de baja a la vez, el segundo ya no es admin,
        // y lo que corresponde decirle es que el otro es el último.
        if (target is { Role: Role.Admin, IsActive: true } && !staysActiveAdmin && target.Id != actorId
            && !await db.Users.AnyAsync(u => u.Id != target.Id && u.Role == Role.Admin && u.IsActive, ct))
        {
            return new(UserOutcome.Conflict, Message: "Tiene que quedar al menos un admin activo.", Code: UserErrorCodes.LastAdmin);
        }

        if (!await IsActiveAdminAsync(db, actorId, ct))
        {
            return Forbidden;
        }

        if (target is null)
        {
            return NotFound;
        }

        return target.Id == actorId && !staysActiveAdmin
            ? new(UserOutcome.Invalid, Message: "No podés desactivarte ni quitarte el rol de admin.")
            : null;
    }

    /// <summary>Se pregunta a la base: el rol del token puede tener hasta 15 minutos de atraso.</summary>
    internal static Task<bool> IsActiveAdminAsync(AppDbContext db, int id, CancellationToken ct)
        => db.Users.AnyAsync(u => u.Id == id && u.Role == Role.Admin && u.IsActive, ct);

    /// <summary>
    /// Lock de aplicación de usuarios: "Exclusive" para cambiarlos (uno a la vez) y "Shared" para abrir una sesión
    /// (los logins no se frenan entre sí). Se suelta solo al terminar la transacción y, al no depender de bloqueos
    /// de lectura, vale con y sin READ_COMMITTED_SNAPSHOT.
    /// </summary>
    internal static Task LockUsersAsync(AppDbContext db, string mode, CancellationToken ct)
        => db.Database.ExecuteSqlAsync(
            $"""
            DECLARE @result int;
            EXEC @result = sp_getapplock @Resource = N'TicketDesk.Users', @LockMode = {mode},
                @LockOwner = N'Transaction', @LockTimeout = 10000;
            IF @result < 0 THROW 50000, 'No se pudo tomar el lock de usuarios.', 1;
            """,
            ct);

    private async Task<IDbContextTransaction> BeginLockedAsync(CancellationToken ct)
    {
        var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockUsersAsync(db, "Exclusive", ct);
        return transaction;
    }

    // Se llama antes de tocar la fila del usuario. Un refresh en curso toma primero su token y después
    // lee al usuario (por la FK); usar el mismo orden evita el deadlock.
    private Task<int> RevokeTokensAsync(int userId, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        return db.RefreshTokens
            .Where(t => t.UserId == userId && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);
    }

    private async Task<UserResult> SaveAsync(User user, IDbContextTransaction transaction, CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
        {
            return DuplicateEmail;
        }

        await transaction.CommitAsync(ct);
        return new(UserOutcome.Ok, new UserItem(
            user.Id, user.Name, user.Email, user.Role, user.Company, user.IsActive, user.LastLoginAt));
    }
}

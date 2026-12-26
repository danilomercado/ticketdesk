using System.ComponentModel.DataAnnotations;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Dtos;

// Todos pisan ToString(): el de un record lista sus propiedades y MVC registra los argumentos en Trace.

/// <summary>Parámetros de GET /api/users.</summary>
public sealed record UserQuery
{
    public Role? Role { get; init; }

    [StringLength(254)]
    public string? Q { get; init; }

    [Range(1, TicketQuery.MaxPage)]
    public int Page { get; init; } = 1;

    [Range(1, TicketQuery.MaxPageSize)]
    public int PageSize { get; init; } = 10;

    public override string ToString() => nameof(UserQuery);
}

/// <summary>Campos comunes al alta y la edición. Los largos son los de las columnas.</summary>
public abstract record UserRequest : IValidatableObject
{
    // Se recorta al asignar, así los límites se miden sobre el texto recortado.
    [Required, StringLength(80, MinimumLength = 2)]
    public string Name { get; init => field = value?.Trim() ?? ""; } = "";

    [Required, StringLength(254), RegularExpression(@"^[^@\s]+@[^@\s]+$", ErrorMessage = "El email no es válido.")]
    public string Email { get; init => field = value?.Trim() ?? ""; } = "";

    // Nullable para que un campo ausente dé 400 y no tome el valor por defecto.
    [Required]
    public Role? Role { get; init; }

    [StringLength(100)]
    public string? Company { get; init => field = value?.Trim(); }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Role == Entities.Role.Cliente && string.IsNullOrEmpty(Company))
        {
            yield return new("La empresa es obligatoria para un cliente.", [nameof(Company)]);
        }
    }

    // Sellado: si no, cada record derivado genera su propio ToString() con todos los campos.
    public sealed override string ToString() => GetType().Name;
}

public sealed record CreateUserRequest : UserRequest
{
    // Sin recortar: los espacios son parte de la contraseña. El máximo acota lo que se hashea.
    [Required, StringLength(128, MinimumLength = 10)]
    public string Password { get; init; } = "";
}

public sealed record UpdateUserRequest : UserRequest
{
    [Required]
    public bool? IsActive { get; init; }
}

public sealed record ResetPasswordRequest
{
    // Las mismas reglas que en CreateUserRequest.
    [Required, StringLength(128, MinimumLength = 10)]
    public string Password { get; init; } = "";

    public override string ToString() => nameof(ResetPasswordRequest);
}

public sealed record UserItem(
    int Id,
    string Name,
    string Email,
    Role Role,
    string? Company,
    bool IsActive,
    DateTimeOffset? LastLoginAt)
{
    public override string ToString() => nameof(UserItem);
}

/// <summary>Totales por rol de todos los usuarios, sin importar los filtros.</summary>
public sealed record UserCounts(int Clientes, int Tecnicos, int Admins);

public sealed record UserListResponse(IReadOnlyList<UserItem> Items, int Page, int PageSize, int Total, UserCounts Counts);

public sealed record AssignableUser(int Id, string Name)
{
    public override string ToString() => nameof(AssignableUser);
}

public enum UserOutcome
{
    Ok,
    NotFound,
    Forbidden,
    Invalid,
    Conflict,
}

/// <summary>Resultado de un alta o de un cambio; el controller lo traduce a HTTP.</summary>
public sealed record UserResult(UserOutcome Outcome, UserItem? User = null, string? Message = null, string? Code = null);

/// <summary>Extensión "code" del ProblemDetails: distingue los conflictos sin comparar textos.</summary>
public static class UserErrorCodes
{
    public const string DuplicateEmail = "duplicate_email";
    public const string LastAdmin = "last_admin";
}

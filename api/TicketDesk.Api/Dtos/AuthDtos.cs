using System.ComponentModel.DataAnnotations;

namespace TicketDesk.Api.Dtos;

public sealed record LoginRequest
{
    // 254 = largo de la columna User.Email.
    [Required, StringLength(254)]
    public string Email { get; init; } = "";

    // Máximo para que no se pueda pedir hashear entradas enormes.
    [Required, StringLength(128)]
    public string Password { get; init; } = "";

    // El ToString() de un record lista sus propiedades y MVC registra los argumentos en Trace.
    public override string ToString() => nameof(LoginRequest);
}

public sealed record UserResponse(int Id, string Name, string Email, string Role, string? Company);

public sealed record LoginResponse(string AccessToken, DateTimeOffset ExpiresAt, UserResponse User)
{
    public override string ToString() => nameof(LoginResponse);
}

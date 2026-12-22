namespace TicketDesk.Api.Entities;

public class RefreshToken
{
    public int Id { get; set; }
    public int UserId { get; set; }

    /// <summary>SHA-256 del token; el valor en claro solo lo tiene la cookie.</summary>
    public string TokenHash { get; set; } = "";

    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }

    /// <summary>Token que lo reemplazó al rotar. Si tiene valor, volver a usarlo es un reuso.</summary>
    public int? ReplacedById { get; set; }
}

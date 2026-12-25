using System.ComponentModel.DataAnnotations;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Dtos;

public enum TicketView
{
    All,
    Mine,
    Unassigned,
    Overdue,
    Waiting,
    Resolved,
}

public enum TicketSort
{
    Urgency,
    Newest,
}

/// <summary>Parámetros de GET /api/tickets.</summary>
public sealed record TicketQuery
{
    public const int MaxPageSize = 50;

    // Tope para que (page - 1) * pageSize no desborde un int.
    public const int MaxPage = int.MaxValue / MaxPageSize;

    public TicketView View { get; init; } = TicketView.All;
    public TicketSort Sort { get; init; } = TicketSort.Urgency;
    public TicketStatus[] Status { get; init; } = [];
    public TicketPriority? Priority { get; init; }
    public int? SystemId { get; init; }

    [StringLength(100)]
    public string? Q { get; init; }

    [Range(1, MaxPage)]
    public int Page { get; init; } = 1;

    [Range(1, MaxPageSize)]
    public int PageSize { get; init; } = 10;
}

/// <summary>Cuerpo del alta. Solo estos campos: estado, autor y fechas los pone el servidor.</summary>
public record TicketRequest
{
    // Se recorta al asignar, así los límites se miden sobre el texto recortado.
    [Required, StringLength(120, MinimumLength = 8)]
    public string Title { get; init => field = value?.Trim() ?? ""; } = "";

    [Required, StringLength(4000, MinimumLength = 20)]
    public string Description { get; init => field = value?.Trim() ?? ""; } = "";

    // Nullables para que un campo ausente dé 400 y no tome el valor por defecto.
    [Required]
    public TicketPriority? Priority { get; init; }

    [Required]
    public int? SystemId { get; init; }

    public int? AssignedToId { get; init; }
}

public sealed record UpdateTicketRequest : TicketRequest
{
    // La versión que el cliente leyó; viaja en base64.
    [Required, Length(8, 8)]
    public byte[]? RowVersion { get; init; }
}

public sealed record StatusRequest
{
    [Required]
    public TicketStatus? Status { get; init; }
}

public sealed record AssigneeRequest : IValidatableObject
{
    // El setter solo corre si el campo viaja: así el null que desasigna no se confunde con un campo ausente.
    private bool _sent;

    public int? AssignedToId
    {
        get;
        init
        {
            field = value;
            _sent = true;
        }
    }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (!_sent)
        {
            yield return new("El campo es obligatorio; null desasigna.", [nameof(AssignedToId)]);
        }
    }
}

public enum TicketOutcome
{
    Ok,
    NotFound,
    Forbidden,
    Invalid,
    Conflict,
}

/// <summary>Resultado de un alta o de un cambio; el controller lo traduce a HTTP.</summary>
public sealed record TicketResult(TicketOutcome Outcome, TicketDetail? Ticket = null, string? Field = null, string? Message = null);

public sealed record TicketHistoryItem(TicketStatus From, TicketStatus To, string ChangedByName, DateTimeOffset ChangedAt);

/// <summary>Detalle: los datos de la fila más lo que solo se ve al abrir el ticket.</summary>
public sealed record TicketDetail : TicketListItem
{
    public TicketDetail(TicketListItem item)
        : base(item)
    {
    }

    public required string Description { get; init; }
    public required int SystemId { get; init; }
    public required int CreatedById { get; init; }
    public required DateTimeOffset? FirstResponseAt { get; init; }
    public required byte[] RowVersion { get; init; }
    public required IReadOnlyList<TicketHistoryItem> History { get; init; }
}

/// <summary>Fila de la bandeja. Solo nombres: sin emails ni descripción.</summary>
public record TicketListItem(
    int Id,
    string Title,
    TicketStatus Status,
    TicketPriority Priority,
    string SystemCode,
    string SystemName,
    string? Company,
    string CreatedByName,
    int? AssignedToId,
    string? AssignedToName,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    DateTimeOffset? LastReplyAt,
    int? WaitingMinutes,
    int SlaMinutes);

public sealed record TicketListResponse(IReadOnlyList<TicketListItem> Items, int Page, int PageSize, int Total);

public sealed record SystemCount(int SystemId, int Count);

/// <summary>Cantidades de la barra lateral. Active, Mine, Unassigned y Systems cuentan solo tickets activos.</summary>
public sealed record TicketCounts(
    int Active,
    int Mine,
    int Unassigned,
    int Overdue,
    int Waiting,
    int Resolved,
    IReadOnlyList<SystemCount> Systems);

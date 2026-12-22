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

/// <summary>Fila de la bandeja. Solo nombres: sin emails ni descripción.</summary>
public sealed record TicketListItem(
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

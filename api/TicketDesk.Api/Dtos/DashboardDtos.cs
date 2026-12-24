using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Dtos;

public sealed record SystemItem(int Id, string Code, string Name);

public sealed record PriorityCount(TicketPriority Priority, int Count);

/// <summary>Vencidos ahora: el total, el reparto por prioridad y los más urgentes.</summary>
public sealed record OverdueSummary(int Count, IReadOnlyList<PriorityCount> ByPriority, IReadOnlyList<TicketListItem> Items);

/// <summary>Activos sin técnico. Los tres estados son su fila en la carga.</summary>
public sealed record UnassignedSummary(int Count, DateTimeOffset? OldestCreatedAt, int Abierto, int EnProgreso, int EnEspera);

public sealed record SystemRow(int SystemId, string Code, string Name, int Abierto, int EnProgreso, int EnEspera, int Resuelto);

/// <summary>Tickets activos de una persona. Sin email.</summary>
public sealed record AssigneeLoad(int Id, string Name, int Abierto, int EnProgreso, int EnEspera);

public sealed record DashboardSummary(
    DateTimeOffset GeneratedAt,
    int Days,
    OverdueSummary Overdue,
    UnassignedSummary Unassigned,
    int? MedianFirstResponseMinutes,
    int Resolved,
    int Reopened,
    IReadOnlyList<SystemRow> Systems,
    IReadOnlyList<AssigneeLoad> Load);

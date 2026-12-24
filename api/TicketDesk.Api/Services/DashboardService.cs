using Microsoft.EntityFrameworkCore;
using TicketDesk.Api.Data;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Services;

public class DashboardService(AppDbContext db, TimeProvider clock)
{
    private const int OverdueListed = 10;

    public async Task<IReadOnlyList<SystemItem>> ListSystemsAsync(CancellationToken ct)
        => await db.Systems
            .Where(s => s.IsActive)
            .OrderBy(s => s.Name).ThenBy(s => s.Id)
            .Select(s => new SystemItem(s.Id, s.Code, s.Name))
            .ToListAsync(ct);

    /// <summary>Todo se calcula contra un mismo "ahora"; el período incluye los dos extremos.</summary>
    public async Task<DashboardSummary> SummaryAsync(int days, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var from = now.AddDays(-days);

        var overdue = await OverdueAsync(now, ct);

        // Una sola agregación da la carga de cada uno y lo que está sin asignar.
        var active = await db.Tickets
            .Where(t => TicketService.ActiveStatuses.Contains(t.Status))
            .GroupBy(t => new { t.AssignedToId, t.Status })
            .Select(g => new { g.Key.AssignedToId, g.Key.Status, Count = g.Count(), Oldest = g.Min(t => t.CreatedAt) })
            .ToListAsync(ct);
        int Load(int? assigneeId, TicketStatus status)
            => active.Where(a => a.AssignedToId == assigneeId && a.Status == status).Sum(a => a.Count);

        var unassigned = active.Where(a => a.AssignedToId == null).ToList();

        // Los técnicos activos, tengan o no tickets, y cualquier otro que tenga activos asignados. Los ids salen
        // de la agregación: con otra lectura de tickets podría faltar alguien cuyo ticket sí se contó.
        var assigneeIds = active.Select(a => a.AssignedToId).OfType<int>().Distinct().ToList();
        var people = await db.Users
            .Where(u => (u.IsActive && u.Role == Role.Tecnico) || assigneeIds.Contains(u.Id))
            .Select(u => new { u.Id, u.Name })
            .ToListAsync(ct);
        var load = people
            .Select(u => new AssigneeLoad(
                u.Id,
                u.Name,
                Load(u.Id, TicketStatus.Abierto),
                Load(u.Id, TicketStatus.EnProgreso),
                Load(u.Id, TicketStatus.EnEspera)))
            .OrderByDescending(l => l.Abierto + l.EnProgreso + l.EnEspera)
            .ThenBy(l => l.Name, StringComparer.InvariantCultureIgnoreCase).ThenBy(l => l.Id)
            .ToList();

        var responses = await db.Tickets
            .Where(t => t.FirstResponseAt >= from && t.FirstResponseAt <= now)
            .Select(t => new { t.CreatedAt, t.FirstResponseAt })
            .ToListAsync(ct);

        // El alta guarda Abierto => Abierto, así que no entra en ninguno de los dos.
        var changes = db.TicketStatusChanges.Where(c => c.ChangedAt >= from && c.ChangedAt <= now);
        var resolvedIds = changes.Where(c => c.To == TicketStatus.Resuelto).Select(c => c.TicketId);
        var resolved = await resolvedIds.Distinct().CountAsync(ct);
        var reopened = await changes
            .Where(c => c.From == TicketStatus.Resuelto && c.To == TicketStatus.Abierto)
            .Select(c => c.TicketId).Distinct().CountAsync(ct);

        return new DashboardSummary(
            now,
            days,
            overdue,
            new UnassignedSummary(
                unassigned.Sum(a => a.Count),
                unassigned.Min(a => (DateTimeOffset?)a.Oldest),
                Load(null, TicketStatus.Abierto),
                Load(null, TicketStatus.EnProgreso),
                Load(null, TicketStatus.EnEspera)),
            MedianMinutes(responses.Select(r => r.FirstResponseAt!.Value - r.CreatedAt)),
            resolved,
            reopened,
            await MatrixAsync(resolvedIds, ct),
            load);
    }

    private async Task<OverdueSummary> OverdueAsync(DateTimeOffset now, CancellationToken ct)
    {
        var rows = TicketService.Overdue(TicketService.Rows(db.Tickets.AsNoTracking()), now);
        var counts = await rows
            .GroupBy(r => r.Ticket.Priority)
            .Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.Key, g => g.Count, ct);
        var items = await TicketService
            .Items(TicketService.ByUrgency(rows, now).Take(OverdueListed), now)
            .ToListAsync(ct);

        return new OverdueSummary(
            counts.Values.Sum(),
            // De la más crítica a la menos, con ceros.
            [.. Enum.GetValues<TicketPriority>().Reverse().Select(p => new PriorityCount(p, counts.GetValueOrDefault(p)))],
            items);
    }

    // Activos de hoy más los que hoy están Resueltos y pasaron a ese estado en el período.
    private async Task<IReadOnlyList<SystemRow>> MatrixAsync(IQueryable<int> resolvedIds, CancellationToken ct)
    {
        var cells = await db.Tickets
            .Where(t => TicketService.ActiveStatuses.Contains(t.Status)
                || (t.Status == TicketStatus.Resuelto && resolvedIds.Contains(t.Id)))
            .GroupBy(t => new { t.SystemId, t.Status })
            .Select(g => new { g.Key.SystemId, g.Key.Status, Count = g.Count() })
            .ToListAsync(ct);
        var systems = await db.Systems.OrderBy(s => s.Name).ThenBy(s => s.Id).ToListAsync(ct);
        int Cell(int systemId, TicketStatus status)
            => cells.Where(c => c.SystemId == systemId && c.Status == status).Sum(c => c.Count);

        // Un sistema dado de baja solo aparece si todavía tiene algo que contar.
        return [.. systems
            .Where(s => s.IsActive || cells.Any(c => c.SystemId == s.Id))
            .Select(s => new SystemRow(
                s.Id,
                s.Code,
                s.Name,
                Cell(s.Id, TicketStatus.Abierto),
                Cell(s.Id, TicketStatus.EnProgreso),
                Cell(s.Id, TicketStatus.EnEspera),
                Cell(s.Id, TicketStatus.Resuelto)))];
    }

    // Minutos cumplidos, como el reloj de la bandeja. Con cantidad par, el promedio de los dos del medio.
    private static int? MedianMinutes(IEnumerable<TimeSpan> times)
    {
        var sorted = times.Select(t => t.Ticks).Order().ToList();
        return sorted.Count == 0
            ? null
            : (int)((sorted[(sorted.Count - 1) / 2] + sorted[sorted.Count / 2]) / 2 / TimeSpan.TicksPerMinute);
    }
}

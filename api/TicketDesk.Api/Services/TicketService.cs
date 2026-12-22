using System.Globalization;
using Microsoft.EntityFrameworkCore;
using TicketDesk.Api.Auth;
using TicketDesk.Api.Data;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Services;

public class TicketService(AppDbContext db, TimeProvider clock)
{
    // Plazo de respuesta por prioridad, en minutos.
    private const int CriticaSla = 60;
    private const int AltaSla = 120;
    private const int MediaSla = 1440;
    private const int BajaSla = 4320;

    private static readonly TicketStatus[] ActiveStatuses =
        [TicketStatus.Abierto, TicketStatus.EnProgreso, TicketStatus.EnEspera];

    public async Task<TicketListResponse> ListAsync(TicketQuery filter, CurrentUser user, CancellationToken ct)
    {
        // Un solo "ahora" para el filtro, el orden y los minutos de la respuesta.
        var now = clock.GetUtcNow();
        var tickets = db.Tickets.AsNoTracking();

        // Permiso: va primero, así ningún filtro posterior ni el total ven tickets ajenos.
        if (!user.IsStaff)
        {
            tickets = tickets.Where(t => t.CreatedById == user.Id);
        }

        if (filter.Status.Length > 0)
        {
            tickets = tickets.Where(t => filter.Status.Contains(t.Status));
        }

        if (filter.Priority is { } priority)
        {
            tickets = tickets.Where(t => t.Priority == priority);
        }

        if (filter.SystemId is { } systemId)
        {
            tickets = tickets.Where(t => t.SystemId == systemId);
        }

        var q = filter.Q?.Trim();
        if (!string.IsNullOrEmpty(q))
        {
            var number = q.StartsWith('#') ? q[1..] : q;
            int? id = int.TryParse(number, NumberStyles.None, CultureInfo.InvariantCulture, out var parsed) ? parsed : null;
            // Contains con un parámetro: EF escapa %, _ y [, así que se buscan como texto.
            tickets = tickets.Where(t => t.Title.Contains(q) || t.CreatedBy!.Company!.Contains(q) || t.Id == id);
        }

        var rows = tickets.Select(t => new
        {
            Ticket = t,
            Active = ActiveStatuses.Contains(t.Status),
            ClockStart = t.LastClientReplyAt ?? t.CreatedAt,
            Sla = t.Priority == TicketPriority.Critica ? CriticaSla
                : t.Priority == TicketPriority.Alta ? AltaSla
                : t.Priority == TicketPriority.Media ? MediaSla
                : BajaSla,
        });

        rows = filter.View switch
        {
            // Para un Cliente "mis tickets" ya son los que creó.
            TicketView.Mine when user.IsStaff => rows.Where(r => r.Ticket.AssignedToId == user.Id),
            TicketView.Unassigned => rows.Where(r => r.Active && r.Ticket.AssignedToId == null),
            TicketView.Overdue => rows.Where(r => r.Active && r.ClockStart <= now.AddMinutes(-r.Sla)),
            TicketView.Waiting => rows.Where(r => r.Ticket.Status == TicketStatus.EnEspera),
            TicketView.Resolved => rows.Where(r => r.Ticket.Status == TicketStatus.Resuelto),
            _ => rows,
        };

        var total = await rows.CountAsync(ct);

        var sorted = filter.Sort == TicketSort.Newest
            ? rows.OrderByDescending(r => r.Ticket.CreatedAt).ThenByDescending(r => r.Ticket.Id)
            : rows.OrderByDescending(r => r.Active)
                // Misma condición que la vista de vencidos, para que ninguno quede debajo de uno en plazo.
                .ThenByDescending(r => r.Active && r.ClockStart <= now.AddMinutes(-r.Sla))
                // Fracción del plazo consumida; 60.0 evita la división entera.
                .ThenByDescending(r => r.Active ? EF.Functions.DateDiffSecond(r.ClockStart, now) / (r.Sla * 60.0) : 0)
                .ThenByDescending(r => r.Active ? (DateTimeOffset?)null : r.Ticket.UpdatedAt)
                .ThenByDescending(r => r.Ticket.Id);

        var items = await sorted
            .Skip((filter.Page - 1) * filter.PageSize)
            .Take(filter.PageSize)
            .Select(r => new TicketListItem(
                r.Ticket.Id,
                r.Ticket.Title,
                r.Ticket.Status,
                r.Ticket.Priority,
                r.Ticket.System!.Code,
                r.Ticket.System.Name,
                r.Ticket.CreatedBy!.Company,
                r.Ticket.CreatedBy.Name,
                r.Ticket.AssignedToId,
                r.Ticket.AssignedTo!.Name,
                r.Ticket.CreatedAt,
                r.Ticket.UpdatedAt,
                r.Ticket.LastClientReplyAt,
                WaitingMinutes(r.Active, r.ClockStart, now),
                r.Sla))
            .ToListAsync(ct);

        return new TicketListResponse(items, filter.Page, filter.PageSize, total);
    }

    // Se calcula en C# con la fecha leída: DATEDIFF cuenta cambios de minuto, no minutos cumplidos.
    private static int? WaitingMinutes(bool active, DateTimeOffset start, DateTimeOffset now)
        => active ? (int)Math.Max(0, (now - start).Ticks / TimeSpan.TicksPerMinute) : null;
}

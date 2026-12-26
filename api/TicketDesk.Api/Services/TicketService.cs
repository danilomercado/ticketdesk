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

    private const string CannotAssign = "Un cliente no puede asignar tickets.";

    internal static readonly TicketStatus[] ActiveStatuses =
        [TicketStatus.Abierto, TicketStatus.EnProgreso, TicketStatus.EnEspera];

    // Cambios de estado permitidos a Tecnico y Admin: desde => hacia. Cerrado es final.
    private static readonly Dictionary<TicketStatus, TicketStatus[]> Transitions = new()
    {
        [TicketStatus.Abierto] = [TicketStatus.EnProgreso, TicketStatus.EnEspera, TicketStatus.Resuelto],
        [TicketStatus.EnProgreso] = [TicketStatus.EnEspera, TicketStatus.Resuelto],
        [TicketStatus.EnEspera] = [TicketStatus.EnProgreso, TicketStatus.Resuelto],
        [TicketStatus.Resuelto] = [TicketStatus.Cerrado, TicketStatus.Abierto],
        [TicketStatus.Cerrado] = [],
    };

    public async Task<TicketListResponse> ListAsync(TicketQuery filter, CurrentUser user, CancellationToken ct)
    {
        // Un solo "ahora" para el filtro, el orden y los minutos de la respuesta.
        var now = clock.GetUtcNow();
        // Permiso: va primero, así ningún filtro posterior ni el total ven tickets ajenos.
        var tickets = Visible(user).AsNoTracking();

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

        var rows = Rows(tickets);

        rows = filter.View switch
        {
            // Para un Cliente "mis tickets" ya son los que creó.
            TicketView.Mine when user.IsStaff => rows.Where(r => r.Ticket.AssignedToId == user.Id),
            TicketView.Unassigned => rows.Where(r => r.Active && r.Ticket.AssignedToId == null),
            TicketView.Overdue => Overdue(rows, now),
            TicketView.Waiting => rows.Where(r => r.Ticket.Status == TicketStatus.EnEspera),
            TicketView.Resolved => rows.Where(r => r.Ticket.Status == TicketStatus.Resuelto),
            _ => rows,
        };

        var total = await rows.CountAsync(ct);

        var sorted = filter.Sort == TicketSort.Newest
            ? rows.OrderByDescending(r => r.Ticket.CreatedAt).ThenByDescending(r => r.Ticket.Id)
            : ByUrgency(rows, now);

        var items = await Items(sorted.Skip((filter.Page - 1) * filter.PageSize).Take(filter.PageSize), now)
            .ToListAsync(ct);

        return new TicketListResponse(items, filter.Page, filter.PageSize, total);
    }

    /// <summary>Los números de la barra lateral, sobre los mismos tickets que ve el listado. Tres consultas.</summary>
    public async Task<TicketCounts> CountsAsync(CurrentUser user, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var visible = Visible(user).AsNoTracking();

        // Una sola agregación por estado y asignado; de esos grupos salen casi todos los números.
        var groups = await visible
            .GroupBy(t => new { t.Status, t.AssignedToId })
            .Select(g => new { g.Key.Status, g.Key.AssignedToId, Count = g.Count() })
            .ToListAsync(ct);
        var active = groups.Where(g => ActiveStatuses.Contains(g.Status)).ToList();

        var overdue = await Overdue(Rows(visible), now).CountAsync(ct);

        // Parte de los sistemas para que los que no tienen tickets salgan con 0.
        var activeTickets = visible.Where(t => ActiveStatuses.Contains(t.Status));
        var systems = await db.Systems
            .Where(s => s.IsActive)
            .OrderBy(s => s.Name).ThenBy(s => s.Id)
            .Select(s => new SystemCount(s.Id, activeTickets.Count(t => t.SystemId == s.Id)))
            .ToListAsync(ct);

        return new TicketCounts(
            Active: active.Sum(g => g.Count),
            // Los activos que ve un Cliente son los que creó: esos son "los suyos".
            Mine: active.Where(g => !user.IsStaff || g.AssignedToId == user.Id).Sum(g => g.Count),
            Unassigned: active.Where(g => g.AssignedToId == null).Sum(g => g.Count),
            Overdue: overdue,
            Waiting: groups.Where(g => g.Status == TicketStatus.EnEspera).Sum(g => g.Count),
            Resolved: groups.Where(g => g.Status == TicketStatus.Resuelto).Sum(g => g.Count),
            Systems: systems);
    }

    /// <summary>Null si no existe o si es de otro Cliente: desde afuera no se distinguen.</summary>
    public async Task<TicketDetail?> GetAsync(int id, CurrentUser user, CancellationToken ct)
    {
        // La versión se lee antes que el resto: si alguien guarda en el medio queda vieja y el PUT da 409.
        var own = await Visible(user)
            .Where(t => t.Id == id)
            .Select(t => new { t.Description, t.SystemId, t.CreatedById, t.FirstResponseAt, t.RowVersion })
            .SingleOrDefaultAsync(ct);
        if (own is null)
        {
            return null;
        }

        var item = await Items(Rows(Visible(user).AsNoTracking().Where(t => t.Id == id)), clock.GetUtcNow())
            .SingleOrDefaultAsync(ct);
        // Borrado entre las dos lecturas: para quien pregunta, ya no existe.
        if (item is null)
        {
            return null;
        }

        var history = await db.TicketStatusChanges
            .Where(c => c.TicketId == id)
            .OrderBy(c => c.ChangedAt).ThenBy(c => c.Id)
            .Select(c => new TicketHistoryItem(c.From, c.To, c.ChangedBy!.Name, c.ChangedAt))
            .ToListAsync(ct);

        return new TicketDetail(item)
        {
            Description = own.Description,
            SystemId = own.SystemId,
            CreatedById = own.CreatedById,
            FirstResponseAt = own.FirstResponseAt,
            RowVersion = own.RowVersion,
            History = history,
        };
    }

    public async Task<TicketResult> CreateAsync(TicketRequest request, CurrentUser user, CancellationToken ct)
    {
        if (!user.IsStaff && request.AssignedToId is not null)
        {
            return new(TicketOutcome.Forbidden, Message: CannotAssign);
        }

        if (await CheckReferencesAsync(request.SystemId!.Value, request.AssignedToId, current: null, ct) is { } invalid)
        {
            return invalid;
        }

        var now = clock.GetUtcNow();
        var ticket = new Ticket
        {
            Title = request.Title,
            Description = request.Description,
            Priority = request.Priority!.Value,
            Status = TicketStatus.Abierto,
            SystemId = request.SystemId.Value,
            CreatedById = user.Id,
            AssignedToId = request.AssignedToId,
            CreatedAt = now,
            UpdatedAt = now,
        };
        // Un solo SaveChanges: ticket y primer registro del historial van en la misma transacción.
        db.TicketStatusChanges.Add(new TicketStatusChange
        {
            Ticket = ticket,
            From = TicketStatus.Abierto,
            To = TicketStatus.Abierto,
            ChangedById = user.Id,
            ChangedAt = now,
        });
        await db.SaveChangesAsync(ct);

        return await SavedAsync(ticket.Id, user, ct);
    }

    public async Task<TicketResult> UpdateAsync(int id, UpdateTicketRequest request, CurrentUser user, CancellationToken ct)
    {
        var ticket = await Visible(user).SingleOrDefaultAsync(t => t.Id == id, ct);
        if (ticket is null)
        {
            return new(TicketOutcome.NotFound);
        }

        if (!user.IsStaff && ticket.Status != TicketStatus.Abierto)
        {
            return new(TicketOutcome.Forbidden, Message: "Solo se puede editar un ticket mientras está Abierto.");
        }

        if (!user.IsStaff && request.AssignedToId is not null)
        {
            return new(TicketOutcome.Forbidden, Message: CannotAssign);
        }

        var systemId = request.SystemId!.Value;
        var assigneeId = user.IsStaff ? request.AssignedToId : ticket.AssignedToId;
        if (await CheckReferencesAsync(systemId, assigneeId, ticket, ct) is { } invalid)
        {
            return invalid;
        }

        // La versión que mandó el cliente tiene que ser la leída. EF usa esa lectura como valor original
        // (UPDATE ... WHERE RowVersion = leída), así que un cambio posterior también termina en 409.
        if (!ticket.RowVersion.SequenceEqual(request.RowVersion!))
        {
            return new(TicketOutcome.Conflict);
        }

        ticket.Title = request.Title;
        ticket.Description = request.Description;
        ticket.Priority = request.Priority!.Value;
        ticket.SystemId = systemId;
        ticket.AssignedToId = assigneeId;
        ticket.UpdatedAt = clock.GetUtcNow();

        return await TrySaveAsync(ct) ? await SavedAsync(id, user, ct) : new(TicketOutcome.Conflict);
    }

    public async Task<TicketResult> ChangeStatusAsync(int id, StatusRequest request, CurrentUser user, CancellationToken ct)
    {
        var ticket = await Visible(user).SingleOrDefaultAsync(t => t.Id == id, ct);
        if (ticket is null)
        {
            return new(TicketOutcome.NotFound);
        }

        var from = ticket.Status;
        var to = request.Status!.Value;

        // Un Cliente solo cierra o reabre lo que ya está resuelto.
        if (!user.IsStaff && !(from == TicketStatus.Resuelto && to is TicketStatus.Cerrado or TicketStatus.Abierto))
        {
            return new(TicketOutcome.Forbidden, Message: "Solo podés cerrar o reabrir un ticket Resuelto.");
        }

        if (!Transitions[from].Contains(to))
        {
            return new(TicketOutcome.Invalid, Field: nameof(StatusRequest.Status), Message: $"No se puede pasar de {from} a {to}.");
        }

        var now = clock.GetUtcNow();
        ticket.Status = to;
        ticket.UpdatedAt = now;
        // Misma transacción, en dos guardados: primero el ticket y después el historial. Así se bloquea en
        // el mismo orden que el DELETE (ticket, historial) y no hay deadlock. Sin Commit se deshace todo.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        if (!await TrySaveAsync(ct))
        {
            return new(TicketOutcome.Conflict);
        }

        db.TicketStatusChanges.Add(new TicketStatusChange
        {
            TicketId = id,
            From = from,
            To = to,
            ChangedById = user.Id,
            ChangedAt = now,
        });
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);

        return await SavedAsync(id, user, ct);
    }

    public async Task<TicketResult> AssignAsync(int id, AssigneeRequest request, CurrentUser user, CancellationToken ct)
    {
        var ticket = await Visible(user).SingleOrDefaultAsync(t => t.Id == id, ct);
        if (ticket is null)
        {
            return new(TicketOutcome.NotFound);
        }

        if (!user.IsStaff)
        {
            return new(TicketOutcome.Forbidden, Message: CannotAssign);
        }

        // Se valida siempre, aunque sea el mismo: acá se está pidiendo asignar.
        if (await CheckAssigneeAsync(request.AssignedToId, ct) is { } invalid)
        {
            return invalid;
        }

        ticket.AssignedToId = request.AssignedToId;
        ticket.UpdatedAt = clock.GetUtcNow();

        return await TrySaveAsync(ct) ? await SavedAsync(id, user, ct) : new(TicketOutcome.Conflict);
    }

    /// <summary>
    /// Exige un admin activo en la base, antes de mirar el ticket. Comentarios e historial se van por la cascada.
    /// </summary>
    public async Task<TicketResult> DeleteAsync(int id, CurrentUser user, CancellationToken ct)
    {
        if (!await UserService.IsActiveAdminAsync(db, user.Id, ct))
        {
            return new(TicketOutcome.Forbidden, Message: UserService.NotActiveAdmin);
        }

        var deleted = await Visible(user).Where(t => t.Id == id).ExecuteDeleteAsync(ct);
        return new(deleted > 0 ? TicketOutcome.Ok : TicketOutcome.NotFound);
    }

    /// <summary>Null si no existe o si es de otro Cliente. Las notas internas no salen de la base para un Cliente.</summary>
    public async Task<IReadOnlyList<CommentItem>?> ListCommentsAsync(int ticketId, CurrentUser user, CancellationToken ct)
    {
        if (!await Visible(user).AnyAsync(t => t.Id == ticketId, ct))
        {
            return null;
        }

        var comments = db.Comments.Where(c => c.TicketId == ticketId);
        if (!user.IsStaff)
        {
            comments = comments.Where(c => !c.IsInternal);
        }

        return await comments
            .OrderBy(c => c.CreatedAt).ThenBy(c => c.Id)
            .Select(c => new CommentItem(c.Id, c.Body, c.IsInternal, c.AuthorId, c.Author!.Name, c.Author.Role, c.CreatedAt))
            .ToListAsync(ct);
    }

    public async Task<CommentResult> AddCommentAsync(int ticketId, CommentRequest request, CurrentUser user, CancellationToken ct)
    {
        // UPDLOCK: el ticket queda tomado hasta el Commit. Otro comentario, un cambio de estado o el DELETE
        // esperan, así que lo que se chequea acá sigue valiendo al guardar. Es el primer bloqueo de la
        // transacción, el mismo orden que usan esas otras escrituras: entre ellas (comentario, /status y
        // DELETE) no hay deadlock. Las lecturas quedan fuera de esa garantía.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var locked = db.Tickets.FromSql($"SELECT * FROM [Tickets] WITH (UPDLOCK) WHERE [Id] = {ticketId}");
        var ticket = await Visible(user, locked).SingleOrDefaultAsync(ct);
        if (ticket is null)
        {
            return new(null, new(TicketOutcome.NotFound));
        }

        if (!user.IsStaff && request.IsInternal)
        {
            return new(null, new(TicketOutcome.Forbidden, Message: "Un cliente no puede dejar notas internas."));
        }

        if (ticket.Status == TicketStatus.Cerrado)
        {
            return new(null, new(TicketOutcome.Conflict, Message: "El ticket está Cerrado y no admite comentarios."));
        }

        // La hora se toma con el bloqueo en la mano: el orden de las fechas es el orden en que se guardó.
        var now = clock.GetUtcNow();
        var comment = new Comment
        {
            TicketId = ticketId,
            AuthorId = user.Id,
            Body = request.Body,
            IsInternal = request.IsInternal,
            CreatedAt = now,
        };
        db.Comments.Add(comment);

        // Una nota interna no toca el ticket: ni fechas ni RowVersion, que el Cliente ve en el detalle.
        if (!request.IsInternal)
        {
            ticket.UpdatedAt = now;
            if (user.IsStaff)
            {
                ticket.LastClientReplyAt = now;
                ticket.FirstResponseAt ??= now;
            }
        }

        var author = await db.Users.Where(u => u.Id == user.Id).Select(u => new { u.Name, u.Role }).SingleAsync(ct);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);

        return new(new CommentItem(comment.Id, comment.Body, comment.IsInternal, user.Id, author.Name, author.Role, now));
    }

    // El control de concurrencia es el RowVersion leído por EF: false si la fila cambió o se borró (409).
    private async Task<bool> TrySaveAsync(CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            return false;
        }
    }

    // El ticket pudo borrarse justo después de guardar.
    private async Task<TicketResult> SavedAsync(int id, CurrentUser user, CancellationToken ct)
        => await GetAsync(id, user, ct) is { } detail ? new(TicketOutcome.Ok, detail) : new(TicketOutcome.NotFound);

    // Único filtro de "qué tickets puede ver este usuario": toda lectura y cambio de un ticket pasa por acá.
    // source permite partir de otra consulta sobre Tickets (la que bloquea la fila).
    private IQueryable<Ticket> Visible(CurrentUser user, IQueryable<Ticket>? source = null)
    {
        var tickets = source ?? db.Tickets;
        return user.IsStaff ? tickets : tickets.Where(t => t.CreatedById == user.Id);
    }

    // En una edición (current), lo que no cambia no se revalida.
    private async Task<TicketResult?> CheckReferencesAsync(int systemId, int? assigneeId, Ticket? current, CancellationToken ct)
    {
        if (systemId != current?.SystemId && !await db.Systems.AnyAsync(s => s.Id == systemId && s.IsActive, ct))
        {
            return new(TicketOutcome.Invalid, Field: nameof(TicketRequest.SystemId), Message: "El sistema no existe o está inactivo.");
        }

        return assigneeId == current?.AssignedToId ? null : await CheckAssigneeAsync(assigneeId, ct);
    }

    // Null (sin asignar) siempre vale.
    private async Task<TicketResult?> CheckAssigneeAsync(int? assigneeId, CancellationToken ct)
        => assigneeId is { } id
            && !await db.Users.AnyAsync(u => u.Id == id && u.IsActive && (u.Role == Role.Tecnico || u.Role == Role.Admin), ct)
            ? new(TicketOutcome.Invalid, Field: nameof(TicketRequest.AssignedToId), Message: "El asignado tiene que ser un técnico o admin activo.")
            : null;

    internal static IQueryable<TicketRow> Rows(IQueryable<Ticket> tickets) => tickets.Select(t => new TicketRow
    {
        Ticket = t,
        Active = ActiveStatuses.Contains(t.Status),
        ClockStart = t.LastClientReplyAt ?? t.CreatedAt,
        Sla = t.Priority == TicketPriority.Critica ? CriticaSla
            : t.Priority == TicketPriority.Alta ? AltaSla
            : t.Priority == TicketPriority.Media ? MediaSla
            : BajaSla,
    });

    // Única definición de "vencido": la usan la vista de la bandeja, su orden y el tablero.
    internal static IQueryable<TicketRow> Overdue(IQueryable<TicketRow> rows, DateTimeOffset now)
        => rows.Where(r => r.Active && r.ClockStart <= now.AddMinutes(-r.Sla));

    internal static IOrderedQueryable<TicketRow> ByUrgency(IQueryable<TicketRow> rows, DateTimeOffset now)
        => rows.OrderByDescending(r => r.Active)
            // Misma condición que Overdue, para que ningún vencido quede debajo de uno en plazo.
            .ThenByDescending(r => r.Active && r.ClockStart <= now.AddMinutes(-r.Sla))
            // Fracción del plazo consumida; 60.0 evita la división entera.
            .ThenByDescending(r => r.Active ? EF.Functions.DateDiffSecond(r.ClockStart, now) / (r.Sla * 60.0) : 0)
            .ThenByDescending(r => r.Active ? (DateTimeOffset?)null : r.Ticket.UpdatedAt)
            .ThenByDescending(r => r.Ticket.Id);

    internal static IQueryable<TicketListItem> Items(IQueryable<TicketRow> rows, DateTimeOffset now)
        => rows.Select(r => new TicketListItem(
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
            r.Sla));

    // Se calcula en C# con la fecha leída: DATEDIFF cuenta cambios de minuto, no minutos cumplidos.
    private static int? WaitingMinutes(bool active, DateTimeOffset start, DateTimeOffset now)
        => active ? (int)Math.Max(0, (now - start).Ticks / TimeSpan.TicksPerMinute) : null;

    // Clase con inicializador (no constructor) para que EF traduzca los filtros sobre sus propiedades.
    internal sealed class TicketRow
    {
        public required Ticket Ticket { get; init; }
        public bool Active { get; init; }
        public DateTimeOffset ClockStart { get; init; }
        public int Sla { get; init; }
    }
}

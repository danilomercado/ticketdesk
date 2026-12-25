using Microsoft.EntityFrameworkCore;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Data;

/// <summary>
/// Los 12 tickets del prototipo (design/shell.js), con fechas relativas al momento del seed. Solo se cargan si no
/// hay ningún ticket. Lo llama <see cref="Seed"/>, que ya verificó que el entorno es Development.
/// </summary>
internal static class DemoTickets
{
    private const string Pablo = "pablo.gimenez@paranasur.test";
    private const string Carla = "carla.medina@transportesribera.test";
    private const string Diego = "diego.sosa@agrovial.test";
    private const string Tomas = "tomas.rinaldi@ticketdesk.test";
    private const string Lucia = "lucia.ferreyra@ticketdesk.test";
    private const string Sofia = "sofia.benitez@ticketdesk.test";

    private const int Hour = 60;
    private const int Day = 1440;

    private static readonly string[] Emails = [Pablo, Carla, Diego, Tomas, Lucia, Sofia];

    // Los tiempos son "minutos antes del seed". Plazos de la API: Crítica 1 h, Alta 2 h, Media 1 día, Baja 3 días.
    // De más viejo a más nuevo, para que los ids que pone la base sigan el orden de creación.
    private static readonly Demo[] Tickets =
    [
        new("El buscador de clientes no encuentra por razón social", "FACT", TicketPriority.Media, Diego, Lucia, 3 * Day,
            "Al buscar un cliente por su razón social la lista queda vacía. Por CUIT sí aparece.",
            Reply(1500, Lucia, "¿Nos pasan dos o tres razones sociales que no aparezcan para reproducirlo?"),
            Move(1500, TicketStatus.EnEspera, Lucia)),
        new("Texto cortado en el comprobante PDF en mobile", "PORT", TicketPriority.Baja, Pablo, Tomas, 9 * Day,
            "Desde el celular, el comprobante en PDF sale con el texto de la derecha cortado.",
            Reply(8 * Day, Tomas, "Ajustamos los márgenes del comprobante. ¿Pueden descargarlo de nuevo y confirmar?"),
            Move((8 * Day) - Hour, TicketStatus.Resuelto, Tomas),
            Move(6 * Day, TicketStatus.Cerrado, Pablo)),
        new("Duplica el asiento al anular una orden de pago", "TES", TicketPriority.Critica, Diego, Sofia, (4 * Day) + (3 * Hour),
            "Cuando anulamos una orden de pago, el asiento de anulación se genera dos veces.",
            Reply((4 * Day) + (2 * Hour) + 20, Sofia, "Ya lo reprodujimos. Estamos corrigiendo la anulación."),
            Move((4 * Day) + (2 * Hour) + 20, TicketStatus.EnProgreso, Sofia),
            Move(4 * Day, TicketStatus.Resuelto, Sofia)),
        new("Cambiar logo en el encabezado de los remitos", "STK", TicketPriority.Baja, Pablo, null, 4200,
            "Necesitamos reemplazar el logo anterior por el nuevo en el encabezado de todos los remitos.",
            Reply(4000, Lucia, "Recibido. Envíennos el logo nuevo en PNG o SVG para cargarlo.")),
        new("Redondeo de centavos en conciliación bancaria", "TES", TicketPriority.Media, Carla, Lucia, 2 * Day,
            "La conciliación bancaria muestra diferencias de un centavo en movimientos que coinciden.",
            Move(Day + (3 * Hour), TicketStatus.EnProgreso, Lucia),
            Reply(Day, Lucia, "Corregimos el redondeo. Vuelvan a correr la conciliación y nos cuentan."),
            Move(Day, TicketStatus.Resuelto, Lucia)),
        new("Lentitud al abrir legajos con más de 200 adjuntos", "RRHH", TicketPriority.Alta, Carla, Sofia, 7 * Hour,
            "Los legajos con muchos adjuntos tardan casi un minuto en abrir.",
            Move((5 * Hour) + 30, TicketStatus.EnProgreso, Sofia),
            Reply(100, Sofia, "La demora está en la carga de las miniaturas. Estamos probando cargarlas por partes.")),
        new("Agregar filtro por depósito en el reporte de stock", "STK", TicketPriority.Media, Pablo, Lucia, Day,
            "Queremos filtrar el reporte de stock por depósito para no tener que exportar y filtrar a mano.",
            Move(6 * Hour, TicketStatus.EnProgreso, Lucia),
            Reply(5 * Hour, Lucia, "Lo sumamos al reporte. Les avisamos cuando esté para probar.")),
        new("No exporta el libro IVA ventas a Excel", "FACT", TicketPriority.Alta, Diego, null, 160,
            "Al exportar el libro IVA ventas a Excel la pantalla queda cargando y no descarga nada."),
        new("Error 500 al aprobar vacaciones de más de 14 días", "RRHH", TicketPriority.Alta, Carla, Tomas, 3 * Hour,
            "Al aprobar un pedido de vacaciones de más de 14 días el sistema devuelve un error 500.",
            Reply(65, Tomas, "¿Con qué legajo les pasó? Necesitamos el número para revisar el pedido."),
            Move(65, TicketStatus.EnEspera, Tomas)),
        new("No imprime el remito con más de 40 ítems", "STK", TicketPriority.Alta, Carla, null, 95,
            "Los remitos con más de 40 ítems no se imprimen: la vista previa queda en blanco."),
        new("El portal no envía el mail de recuperación de clave", "PORT", TicketPriority.Critica, Diego, Tomas, 130,
            "Los usuarios piden recuperar la clave y el mail no llega, tampoco a la carpeta de spam.",
            Reply(70, Tomas, "Estamos revisando el servicio de correo. Les avisamos apenas salga el primer envío.")),
        new("La factura electrónica rechaza CUIT con guiones", "FACT", TicketPriority.Critica, Pablo, Lucia, 62,
            """
            Desde esta mañana, al emitir una factura A a clientes cargados con el CUIT en formato 30-71234567-9, el sistema muestra "CUIT inválido" y no deja confirmar. Si borramos los guiones a mano funciona.

            1. Ventas, Nueva factura, tipo A.
            2. Elegir cliente "Agro Insumos Delta".
            3. Confirmar: aparece el error.
            """,
            Note(45, Tomas, "Lo reproduzco. La validación nueva del CUIT se aplica antes de normalizar el texto. Se lo paso a Lucía, que tocó ese módulo."),
            Move(38, TicketStatus.EnProgreso, Lucia),
            Reply(12, Lucia, "Encontramos la causa: el validador corre sobre el valor sin normalizar. Lo probamos en staging y les avisamos antes del mediodía.")),
    ];

    public static async Task RunAsync(AppDbContext db, DateTimeOffset now, CancellationToken ct = default)
    {
        if (await db.Tickets.AnyAsync(ct))
        {
            return;
        }

        var users = await db.Users.Where(u => Emails.Contains(u.Email)).ToDictionaryAsync(u => u.Email, ct);
        var systems = await db.Systems.ToDictionaryAsync(s => s.Code, ct);
        // Sin contraseña de demo no se crearon los usuarios: no hay a quién asignar los tickets.
        if (users.Count < Emails.Length)
        {
            return;
        }

        // Un guardado por ticket (así los ids salen en orden) y todos en la misma transacción: o los 12 o ninguno.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        foreach (var demo in Tickets)
        {
            Add(db, demo, users, systems[demo.System].Id, now);
            await db.SaveChangesAsync(ct);
        }

        await transaction.CommitAsync(ct);
    }

    // Estado, historial y fechas de respuesta salen de los mismos eventos, así no pueden contradecirse.
    private static void Add(AppDbContext db, Demo demo, Dictionary<string, User> users, int systemId, DateTimeOffset now)
    {
        DateTimeOffset At(int minutesAgo) => now.AddMinutes(-minutesAgo);

        var ticket = new Ticket
        {
            Title = demo.Title,
            Description = demo.Description,
            Priority = demo.Priority,
            Status = TicketStatus.Abierto,
            SystemId = systemId,
            CreatedById = users[demo.Client].Id,
            AssignedToId = demo.Assignee is null ? null : users[demo.Assignee].Id,
            CreatedAt = At(demo.CreatedAgo),
            UpdatedAt = At(demo.CreatedAgo),
        };
        db.Tickets.Add(ticket);
        Change(TicketStatus.Abierto, ticket.CreatedById, ticket.CreatedAt);

        foreach (var e in demo.Events)
        {
            var author = users[e.Author];
            var at = At(e.Ago);
            if (e.To is { } to)
            {
                Change(to, author.Id, at);
                ticket.Status = to;
            }
            else
            {
                db.Comments.Add(new Comment { Ticket = ticket, AuthorId = author.Id, Body = e.Body!, IsInternal = e.Internal, CreatedAt = at });
                if (e.Internal)
                {
                    continue;
                }

                // Como en la API: solo la respuesta pública de un técnico reinicia el reloj.
                if (author.Role != Role.Cliente)
                {
                    ticket.LastClientReplyAt = at;
                    ticket.FirstResponseAt ??= at;
                }
            }

            ticket.UpdatedAt = at;
        }

        void Change(TicketStatus to, int by, DateTimeOffset at) => db.TicketStatusChanges.Add(
            new TicketStatusChange { Ticket = ticket, From = ticket.Status, To = to, ChangedById = by, ChangedAt = at });
    }

    private static Event Reply(int ago, string author, string body) => new(ago, author, body);

    private static Event Note(int ago, string author, string body) => new(ago, author, body, Internal: true);

    private static Event Move(int ago, TicketStatus to, string author) => new(ago, author, To: to);

    private sealed record Event(int Ago, string Author, string? Body = null, bool Internal = false, TicketStatus? To = null);

    private sealed record Demo(
        string Title,
        string System,
        TicketPriority Priority,
        string Client,
        string? Assignee,
        int CreatedAgo,
        string Description,
        params Event[] Events);
}

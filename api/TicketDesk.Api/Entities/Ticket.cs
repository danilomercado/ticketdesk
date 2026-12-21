namespace TicketDesk.Api.Entities;

public class Ticket
{
    public int Id { get; set; }
    public string Title { get; set; } = "";
    public string Description { get; set; } = "";
    public TicketPriority Priority { get; set; }
    public TicketStatus Status { get; set; } = TicketStatus.Abierto;
    public int SystemId { get; set; }
    public AffectedSystem? System { get; set; }
    public int CreatedById { get; set; }
    public User? CreatedBy { get; set; }
    public int? AssignedToId { get; set; }
    public User? AssignedTo { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public DateTimeOffset? LastClientReplyAt { get; set; }
    public DateTimeOffset? FirstResponseAt { get; set; }
    public byte[] RowVersion { get; set; } = [];
}

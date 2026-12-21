namespace TicketDesk.Api.Entities;

public class TicketStatusChange
{
    public int Id { get; set; }
    public int TicketId { get; set; }
    public Ticket? Ticket { get; set; }
    public TicketStatus From { get; set; }
    public TicketStatus To { get; set; }
    public int ChangedById { get; set; }
    public User? ChangedBy { get; set; }
    public DateTimeOffset ChangedAt { get; set; }
}

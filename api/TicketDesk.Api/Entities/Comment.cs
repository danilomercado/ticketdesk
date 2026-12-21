namespace TicketDesk.Api.Entities;

public class Comment
{
    public int Id { get; set; }
    public int TicketId { get; set; }
    public Ticket? Ticket { get; set; }
    public int AuthorId { get; set; }
    public User? Author { get; set; }
    public string Body { get; set; } = "";
    public bool IsInternal { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

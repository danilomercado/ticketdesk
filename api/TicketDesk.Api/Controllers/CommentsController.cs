using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TicketDesk.Api.Auth;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Controllers;

[ApiController]
[Route("api/tickets/{id:int}/comments")]
[Authorize]
public class CommentsController(TicketService tickets) : ControllerBase
{
    // La conversación se devuelve entera: es la excepción aprobada a la regla de paginar.
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<CommentItem>>> List(int id, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        return await tickets.ListCommentsAsync(id, user, ct) is { } comments
            ? Ok(comments)
            : this.TicketError(new(TicketOutcome.NotFound));
    }

    [HttpPost]
    public async Task<ActionResult<CommentItem>> Create(int id, CommentRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        var result = await tickets.AddCommentAsync(id, request, user, ct);
        return result.Error is { } error
            ? this.TicketError(error)
            : CreatedAtAction(nameof(List), new { id }, result.Comment);
    }
}

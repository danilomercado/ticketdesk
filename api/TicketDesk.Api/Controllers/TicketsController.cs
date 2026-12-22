using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TicketDesk.Api.Auth;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Controllers;

[ApiController]
[Route("api/tickets")]
[Authorize]
public class TicketsController(TicketService tickets) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<TicketListResponse>> List([FromQuery] TicketQuery filter, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        return await tickets.ListAsync(filter, user, ct);
    }
}

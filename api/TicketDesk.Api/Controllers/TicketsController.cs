using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TicketDesk.Api.Auth;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Entities;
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

    [HttpGet("{id:int}")]
    public async Task<ActionResult<TicketDetail>> Get(int id, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        return await tickets.GetAsync(id, user, ct) is { } ticket ? ticket : Error(new(TicketOutcome.NotFound));
    }

    [HttpPost]
    public async Task<ActionResult<TicketDetail>> Create(TicketRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        var result = await tickets.CreateAsync(request, user, ct);
        return result.Outcome == TicketOutcome.Ok
            ? CreatedAtAction(nameof(Get), new { id = result.Ticket!.Id }, result.Ticket)
            : Error(result);
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<TicketDetail>> Update(int id, UpdateTicketRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        var result = await tickets.UpdateAsync(id, request, user, ct);
        return result.Outcome == TicketOutcome.Ok ? result.Ticket! : Error(result);
    }

    [HttpPatch("{id:int}/status")]
    public async Task<ActionResult<TicketDetail>> ChangeStatus(int id, StatusRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        var result = await tickets.ChangeStatusAsync(id, request, user, ct);
        return result.Outcome == TicketOutcome.Ok ? result.Ticket! : Error(result);
    }

    [HttpPatch("{id:int}/assignee")]
    public async Task<ActionResult<TicketDetail>> Assign(int id, AssigneeRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        var result = await tickets.AssignAsync(id, request, user, ct);
        return result.Outcome == TicketOutcome.Ok ? result.Ticket! : Error(result);
    }

    // El rol lo chequea el framework antes de entrar: quien no es Admin recibe 403 exista o no el ticket.
    [HttpDelete("{id:int}")]
    [Authorize(Roles = nameof(Role.Admin))]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        return await tickets.DeleteAsync(id, user, ct) ? NoContent() : Error(new(TicketOutcome.NotFound));
    }

    private ActionResult Error(TicketResult result)
    {
        switch (result.Outcome)
        {
            case TicketOutcome.NotFound:
                return Problem(statusCode: StatusCodes.Status404NotFound, title: "El ticket no existe.");
            case TicketOutcome.Forbidden:
                return Problem(statusCode: StatusCodes.Status403Forbidden, title: result.Message);
            case TicketOutcome.Conflict:
                return Problem(statusCode: StatusCodes.Status409Conflict, title: "El ticket cambió mientras lo editabas. Volvé a cargarlo.");
            default:
                ModelState.AddModelError(result.Field!, result.Message!);
                return ValidationProblem(ModelState);
        }
    }
}

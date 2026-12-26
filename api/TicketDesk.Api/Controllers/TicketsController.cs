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

    [HttpGet("counts")]
    public async Task<ActionResult<TicketCounts>> Counts(CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        return await tickets.CountsAsync(user, ct);
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<TicketDetail>> Get(int id, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        return await tickets.GetAsync(id, user, ct) is { } ticket ? ticket : this.TicketError(new(TicketOutcome.NotFound));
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
            : this.TicketError(result);
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<TicketDetail>> Update(int id, UpdateTicketRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        var result = await tickets.UpdateAsync(id, request, user, ct);
        return result.Outcome == TicketOutcome.Ok ? result.Ticket! : this.TicketError(result);
    }

    [HttpPatch("{id:int}/status")]
    public async Task<ActionResult<TicketDetail>> ChangeStatus(int id, StatusRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        var result = await tickets.ChangeStatusAsync(id, request, user, ct);
        return result.Outcome == TicketOutcome.Ok ? result.Ticket! : this.TicketError(result);
    }

    [HttpPatch("{id:int}/assignee")]
    public async Task<ActionResult<TicketDetail>> Assign(int id, AssigneeRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } user)
        {
            return Unauthorized();
        }

        var result = await tickets.AssignAsync(id, request, user, ct);
        return result.Outcome == TicketOutcome.Ok ? result.Ticket! : this.TicketError(result);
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

        var result = await tickets.DeleteAsync(id, user, ct);
        return result.Outcome == TicketOutcome.Ok ? NoContent() : this.TicketError(result);
    }
}

// Traducción a HTTP de los fallos del servicio; la usan los tickets y sus comentarios.
internal static class TicketErrors
{
    public static ActionResult TicketError(this ControllerBase controller, TicketResult result)
    {
        switch (result.Outcome)
        {
            case TicketOutcome.NotFound:
                return controller.Problem(statusCode: StatusCodes.Status404NotFound, title: "El ticket no existe.");
            case TicketOutcome.Forbidden:
                return controller.Problem(statusCode: StatusCodes.Status403Forbidden, title: result.Message);
            case TicketOutcome.Conflict:
                return controller.Problem(
                    statusCode: StatusCodes.Status409Conflict,
                    title: result.Message ?? "El ticket cambió mientras lo editabas. Volvé a cargarlo.");
            default:
                controller.ModelState.AddModelError(result.Field!, result.Message!);
                return controller.ValidationProblem(controller.ModelState);
        }
    }
}

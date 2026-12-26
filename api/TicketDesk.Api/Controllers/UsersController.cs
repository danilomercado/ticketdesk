using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TicketDesk.Api.Auth;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Entities;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Controllers;

// Por defecto, personal; todo menos assignable exige además Admin (los dos atributos se suman).
[ApiController]
[Route("api/users")]
[Authorize(Roles = $"{nameof(Role.Tecnico)},{nameof(Role.Admin)}")]
public class UsersController(UserService users) : ControllerBase
{
    [HttpGet("assignable")]
    public async Task<ActionResult<IReadOnlyList<AssignableUser>>> Assignable(CancellationToken ct)
        => Ok(await users.ListAssignableAsync(ct));

    [HttpGet]
    [Authorize(Roles = nameof(Role.Admin))]
    public async Task<ActionResult<UserListResponse>> List([FromQuery] UserQuery filter, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } actor)
        {
            return Unauthorized();
        }

        return await users.ListAsync(filter, actor.Id, ct) is { } list
            ? list
            : Problem(statusCode: StatusCodes.Status403Forbidden, title: UserService.NotActiveAdmin);
    }

    [HttpPost]
    [Authorize(Roles = nameof(Role.Admin))]
    public async Task<ActionResult<UserItem>> Create(CreateUserRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } actor)
        {
            return Unauthorized();
        }

        var result = await users.CreateAsync(request, actor.Id, ct);
        return result.Outcome == UserOutcome.Ok ? StatusCode(StatusCodes.Status201Created, result.User) : Error(result);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = nameof(Role.Admin))]
    public async Task<ActionResult<UserItem>> Update(int id, UpdateUserRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } actor)
        {
            return Unauthorized();
        }

        var result = await users.UpdateAsync(id, request, actor.Id, ct);
        return result.Outcome == UserOutcome.Ok ? result.User! : Error(result);
    }

    [HttpPut("{id:int}/password")]
    [Authorize(Roles = nameof(Role.Admin))]
    public async Task<IActionResult> ResetPassword(int id, ResetPasswordRequest request, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } actor)
        {
            return Unauthorized();
        }

        var result = await users.ResetPasswordAsync(id, request.Password, actor.Id, ct);
        return result.Outcome == UserOutcome.Ok ? NoContent() : Error(result);
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = nameof(Role.Admin))]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        if (CurrentUser.From(User) is not { } actor)
        {
            return Unauthorized();
        }

        var result = await users.DeactivateAsync(id, actor.Id, ct);
        return result.Outcome == UserOutcome.Ok ? NoContent() : Error(result);
    }

    private ObjectResult Error(UserResult result) => Problem(
        statusCode: result.Outcome switch
        {
            UserOutcome.NotFound => StatusCodes.Status404NotFound,
            UserOutcome.Forbidden => StatusCodes.Status403Forbidden,
            UserOutcome.Conflict => StatusCodes.Status409Conflict,
            _ => StatusCodes.Status400BadRequest,
        },
        title: result.Message,
        extensions: result.Code is null ? null : new Dictionary<string, object?> { ["code"] = result.Code });
}

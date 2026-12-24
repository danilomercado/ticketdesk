using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Controllers;

[ApiController]
[Route("api/systems")]
[Authorize]
public class SystemsController(DashboardService dashboard) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<SystemItem>>> List(CancellationToken ct)
        => Ok(await dashboard.ListSystemsAsync(ct));
}

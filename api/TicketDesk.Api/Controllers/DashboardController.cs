using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Entities;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Controllers;

[ApiController]
[Route("api/dashboard")]
[Authorize(Roles = nameof(Role.Admin))]
public class DashboardController(DashboardService dashboard) : ControllerBase
{
    // Los dos períodos que ofrece la pantalla.
    [HttpGet("summary")]
    public async Task<ActionResult<DashboardSummary>> Summary(CancellationToken ct, [FromQuery] int days = 30)
    {
        if (days is not (7 or 30))
        {
            ModelState.AddModelError(nameof(days), "El período tiene que ser de 7 o 30 días.");
            return ValidationProblem(ModelState);
        }

        return await dashboard.SummaryAsync(days, ct);
    }
}

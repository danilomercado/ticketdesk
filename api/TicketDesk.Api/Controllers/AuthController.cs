using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.IdentityModel.JsonWebTokens;
using TicketDesk.Api.Dtos;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController(AuthService auth) : ControllerBase
{
    public const string LoginRateLimit = "login";

    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting(LoginRateLimit)]
    public async Task<ActionResult<LoginResponse>> Login(LoginRequest request, CancellationToken ct)
    {
        var response = await auth.LoginAsync(request.Email, request.Password, ct);

        // Un solo mensaje para todos los rechazos: no se revela cuál fue el motivo.
        return response is null
            ? Problem(statusCode: StatusCodes.Status401Unauthorized, title: "Email o contraseña incorrectos.")
            : response;
    }

    [HttpGet("me")]
    [Authorize]
    public async Task<ActionResult<UserResponse>> Me(CancellationToken ct)
    {
        var sub = User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
        var user = int.TryParse(sub, CultureInfo.InvariantCulture, out var id)
            ? await auth.GetActiveUserAsync(id, ct)
            : null;

        return user is null ? Unauthorized() : user;
    }
}

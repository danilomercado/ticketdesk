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
    public const string RefreshCookie = "refreshToken";

    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting(LoginRateLimit)]
    public async Task<ActionResult<LoginResponse>> Login(LoginRequest request, CancellationToken ct)
    {
        var session = await auth.LoginAsync(request.Email, request.Password, ct);

        // Un solo mensaje para todos los rechazos: no se revela cuál fue el motivo.
        return session is null
            ? Problem(statusCode: StatusCodes.Status401Unauthorized, title: "Email o contraseña incorrectos.")
            : SignIn(session);
    }

    // Anónimo: se autentica con la cookie, porque el access token puede estar vencido.
    [HttpPost("refresh")]
    [AllowAnonymous]
    public async Task<ActionResult<LoginResponse>> Refresh(CancellationToken ct)
    {
        var session = await auth.RefreshAsync(Request.Cookies[RefreshCookie], ct);
        if (session is not null)
        {
            return SignIn(session);
        }

        DeleteRefreshCookie();
        return Problem(statusCode: StatusCodes.Status401Unauthorized, title: "La sesión no es válida. Iniciá sesión de nuevo.");
    }

    [HttpPost("logout")]
    [AllowAnonymous]
    public async Task<IActionResult> Logout()
    {
        await auth.LogoutAsync(Request.Cookies[RefreshCookie]);
        DeleteRefreshCookie();
        return NoContent();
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

    private LoginResponse SignIn(Session session)
    {
        Response.Cookies.Append(RefreshCookie, session.RefreshToken, RefreshCookieOptions(session.RefreshExpiresAt));
        return session.Response;
    }

    private void DeleteRefreshCookie() => Response.Cookies.Delete(RefreshCookie, RefreshCookieOptions());

    // Único lugar con los atributos: el navegador solo borra la cookie si coinciden.
    private static CookieOptions RefreshCookieOptions(DateTimeOffset? expires = null) => new()
    {
        HttpOnly = true,
        Secure = true,
        SameSite = SameSiteMode.Strict,
        Path = "/api/auth",
        Expires = expires,
    };
}

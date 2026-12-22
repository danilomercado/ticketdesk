using System.Globalization;
using System.Security.Claims;
using Microsoft.IdentityModel.JsonWebTokens;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Auth;

/// <summary>Quién hace el request, según los claims del access token ya validado.</summary>
public sealed record CurrentUser(int Id, bool IsStaff)
{
    /// <summary>Null si el token no trae un id utilizable. Todo rol que no sea Tecnico o Admin se trata como Cliente.</summary>
    public static CurrentUser? From(ClaimsPrincipal principal)
    {
        var sub = principal.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
        return int.TryParse(sub, NumberStyles.None, CultureInfo.InvariantCulture, out var id)
            ? new CurrentUser(id, principal.IsInRole(nameof(Role.Tecnico)) || principal.IsInRole(nameof(Role.Admin)))
            : null;
    }
}

using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Services;

/// <summary>Emite los access y refresh tokens y define cómo se validan los primeros.</summary>
public sealed class TokenService(SymmetricSecurityKey key)
{
    public const string Issuer = "TicketDesk.Api";
    public const string Audience = "TicketDesk.Web";
    public const string NameClaim = "name";
    public const string RoleClaim = "role";
    public const int MinKeyBytes = 32;

    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(15);
    public static readonly TimeSpan RefreshLifetime = TimeSpan.FromDays(7);

    /// <summary>Token opaco de 32 bytes aleatorios.</summary>
    public static string CreateRefreshToken() => Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));

    /// <summary>Lo único que se guarda en la base. Sin sal: la entrada ya es aleatoria.</summary>
    public static string HashRefreshToken(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    public static SymmetricSecurityKey CreateKey(IConfiguration config)
    {
        var bytes = Encoding.UTF8.GetBytes(config["Jwt:Key"] ?? "");
        if (bytes.Length < MinKeyBytes)
        {
            throw new InvalidOperationException(
                $"Falta Jwt:Key o tiene menos de {MinKeyBytes} bytes. Cargala con: dotnet user-secrets set \"Jwt:Key\" \"<clave>\" --project TicketDesk.Api");
        }

        return new SymmetricSecurityKey(bytes);
    }

    public static TokenValidationParameters ValidationParameters(SymmetricSecurityKey key) => new()
    {
        ValidIssuer = Issuer,
        ValidAudience = Audience,
        IssuerSigningKey = key,
        ValidateIssuerSigningKey = true,
        ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
        ClockSkew = TimeSpan.FromSeconds(30),
        NameClaimType = NameClaim,
        RoleClaimType = RoleClaim,
    };

    public (string Token, DateTimeOffset ExpiresAt) Create(User user)
    {
        // El claim exp va en segundos enteros; se trunca para informar el mismo vencimiento.
        var now = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds());
        var expiresAt = now + Lifetime;
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = Issuer,
            Audience = Audience,
            IssuedAt = now.UtcDateTime,
            NotBefore = now.UtcDateTime,
            Expires = expiresAt.UtcDateTime,
            Claims = new Dictionary<string, object>
            {
                [JwtRegisteredClaimNames.Sub] = user.Id.ToString(System.Globalization.CultureInfo.InvariantCulture),
                [NameClaim] = user.Name,
                [RoleClaim] = user.Role.ToString(),
            },
            SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256),
        });

        return (token, expiresAt);
    }
}

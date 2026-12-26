using Microsoft.AspNetCore.HttpsPolicy;
using Microsoft.Extensions.Options;

namespace TicketDesk.Api.Auth;

/// <summary>
/// Headers de seguridad de todas las respuestas. Se agregan justo antes de enviarlas (OnStarting): el manejador
/// de excepciones borra los que ya estaban puestos, así que un 500 saldría sin ellos.
/// </summary>
public sealed class SecurityHeadersMiddleware(RequestDelegate next, IHostEnvironment env, IOptions<HstsOptions> hsts)
{
    public Task InvokeAsync(HttpContext context)
    {
        context.Response.OnStarting(() =>
        {
            var headers = context.Response.Headers;
            // La API solo devuelve datos: no carga nada ni se puede meter en un frame.
            headers.ContentSecurityPolicy = "default-src 'none'; frame-ancestors 'none'";
            headers.XContentTypeOptions = "nosniff";
            headers["Referrer-Policy"] = "no-referrer";
            // Tickets, usuarios y tokens: ni el navegador ni un proxy los guardan.
            if (context.Request.Path.StartsWithSegments("/api"))
            {
                headers.CacheControl = "no-store";
            }

            // Mismas condiciones que UseHsts (que no sirve acá por lo de arriba): solo HTTPS y nunca localhost.
            // De HstsOptions se usan solo MaxAge y ExcludedHosts; IncludeSubDomains y Preload no tienen efecto.
            var options = hsts.Value;
            if (!env.IsDevelopment() && context.Request.IsHttps
                && !options.ExcludedHosts.Contains(context.Request.Host.Host, StringComparer.OrdinalIgnoreCase))
            {
                headers.StrictTransportSecurity = $"max-age={(long)options.MaxAge.TotalSeconds}";
            }

            return Task.CompletedTask;
        });

        return next(context);
    }
}

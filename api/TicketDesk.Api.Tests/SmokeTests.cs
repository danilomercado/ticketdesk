using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace TicketDesk.Api.Tests;

public class SmokeTests(SmokeTests.ApiFactory factory) : IClassFixture<SmokeTests.ApiFactory>
{
    // Cadena falsa: estos tests no abren conexión a la base.
    public class ApiFactory : WebApplicationFactory<Program>
    {
        // Entorno Testing: en Development el arranque corre el seed y exigiría una base real.
        protected override void ConfigureWebHost(IWebHostBuilder builder)
            => builder.UseEnvironment("Testing")
                .UseSetting("ConnectionStrings:Default", "Server=127.0.0.1,1;Database=Fake;TrustServerCertificate=True")
                .UseSetting("Jwt:Key", Guid.NewGuid().ToString("N"));
    }

    [Fact]
    public async Task HealthDevuelve200()
    {
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task OpenApiSinTokenFueraDeDevelopmentDevuelve401()
    {
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/openapi/v1.json");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task RutaInexistenteSinTokenDevuelve401()
    {
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/weatherforecast");

        // La FallbackPolicy también alcanza a las rutas que no existen.
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}

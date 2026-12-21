using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace TicketDesk.Api.Tests;

public class SmokeTests(SmokeTests.ApiFactory factory) : IClassFixture<SmokeTests.ApiFactory>
{
    // Cadena falsa: estos tests no abren conexión a la base.
    public class ApiFactory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
            => builder.UseSetting("ConnectionStrings:Default", "Server=127.0.0.1,1;Database=Fake;TrustServerCertificate=True");
    }

    [Fact]
    public async Task HealthDevuelve200()
    {
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task RutaInexistenteDevuelve404()
    {
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/weatherforecast");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }
}

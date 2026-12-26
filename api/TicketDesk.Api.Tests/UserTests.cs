using System.Buffers.Text;
using System.Data.Common;
using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using TicketDesk.Api.Entities;
using TicketDesk.Api.Services;

namespace TicketDesk.Api.Tests;

[Collection(SqlServerDefinition.Name)]
public sealed class UserTests : TicketTestBase
{
    // Valor de prueba generado en cada corrida; no es una credencial real.
    private readonly string _password = "Test-" + Guid.NewGuid().ToString("N");

    private readonly SaveHook _hook;
    private readonly TransactionHook _transactionHook;

    public UserTests(SqlServerFixture fixture)
        : this(fixture, new SaveHook(), new TransactionHook())
    {
    }

    private UserTests(SqlServerFixture fixture, SaveHook hook, TransactionHook transactionHook)
        : base(fixture, hook, transactionHook)
    {
        _hook = hook;
        _transactionHook = transactionHook;
    }

    private static string NewEmail() => $"{Guid.NewGuid():N}@example.com";

    private Dictionary<string, object?> Body(Role role = Role.Cliente, string? email = null) => new()
    {
        ["name"] = "Carla Vega",
        ["email"] = email ?? NewEmail(),
        ["role"] = role.ToString(),
        ["company"] = "Agrovial",
        ["password"] = _password,
        ["isActive"] = true,
    };

    private Task<HttpResponseMessage> PostAsync(User actor, Dictionary<string, object?> body)
        => SendAsync(HttpMethod.Post, "/api/users", actor, JsonSerializer.Serialize(body));

    private Task<HttpResponseMessage> PutAsync(User actor, int id, Dictionary<string, object?> body)
        => SendAsync(HttpMethod.Put, $"/api/users/{id}", actor, JsonSerializer.Serialize(body));

    private Task<HttpResponseMessage> DeleteAsync(User actor, int id)
        => SendAsync(HttpMethod.Delete, $"/api/users/{id}", actor);

    private static async Task StatusAsync(Task<HttpResponseMessage> request, HttpStatusCode expected)
    {
        using var response = await request;
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(expected == response.StatusCode, $"{(int)response.StatusCode}: {body}");
    }

    private static async Task<string?> CodeAsync(HttpResponseMessage response)
    {
        using var problem = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return problem.RootElement.TryGetProperty("code", out var code) ? code.GetString() : null;
    }

    private async Task<User> UserAsync(int id)
    {
        await using var db = Fixture.CreateContext();
        return await db.Users.SingleAsync(u => u.Id == id);
    }

    // La base se comparte entre tests: para probar "el último admin" se dan de baja los de los demás.
    private async Task OnlyAdminsAsync(params User[] admins)
    {
        var ids = admins.Select(a => a.Id).ToArray();
        await using var db = Fixture.CreateContext();
        await db.Users.Where(u => u.Role == Role.Admin && !ids.Contains(u.Id))
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.IsActive, false));
    }

    private async Task<string> NewRefreshTokenAsync(User user)
    {
        var token = TokenService.CreateRefreshToken();
        await SaveAsync(new RefreshToken
        {
            UserId = user.Id,
            TokenHash = TokenService.HashRefreshToken(token),
            ExpiresAt = DateTimeOffset.UtcNow.AddDays(1),
        });
        return token;
    }

    private Task<HttpResponseMessage> RefreshAsync(string token)
        => SendAsync(HttpMethod.Post, "/api/auth/refresh", null, cookie: $"refreshToken={token}");

    private async Task<int> LiveTokensAsync(User user)
    {
        await using var db = Fixture.CreateContext();
        return await db.RefreshTokens.CountAsync(t => t.UserId == user.Id && t.RevokedAt == null);
    }

    [Theory]
    [InlineData(Role.Cliente)]
    [InlineData(Role.Tecnico)]
    public async Task AdminEndpointsNonAdminReturn403(Role role)
    {
        var actor = await CreateUserAsync(role);
        var target = await CreateUserAsync();

        await StatusAsync(SendAsync(HttpMethod.Get, "/api/users", actor), HttpStatusCode.Forbidden);
        await StatusAsync(PostAsync(actor, Body()), HttpStatusCode.Forbidden);
        await StatusAsync(PutAsync(actor, target.Id, Body()), HttpStatusCode.Forbidden);
        await StatusAsync(DeleteAsync(actor, target.Id), HttpStatusCode.Forbidden);

        Assert.True((await UserAsync(target.Id)).IsActive);
    }

    [Fact]
    public async Task EndpointsWithoutTokenReturn401()
    {
        await StatusAsync(SendAsync(HttpMethod.Get, "/api/users", null), HttpStatusCode.Unauthorized);
        await StatusAsync(SendAsync(HttpMethod.Get, "/api/users/assignable", null), HttpStatusCode.Unauthorized);
        await StatusAsync(SendAsync(HttpMethod.Delete, "/api/users/1", null), HttpStatusCode.Unauthorized);
    }

    // El token sigue diciendo Admin, pero la base ya no.
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task AdminEndpointsDemotedOrDeactivatedAdminReturn403(bool demoted)
    {
        var other = await CreateUserAsync(Role.Admin);
        var actor = await CreateUserAsync(Role.Admin);
        var target = await CreateUserAsync();
        await using (var db = Fixture.CreateContext())
        {
            await db.Users.Where(u => u.Id == actor.Id).ExecuteUpdateAsync(s => s
                .SetProperty(u => u.Role, demoted ? Role.Tecnico : Role.Admin)
                .SetProperty(u => u.IsActive, demoted));
        }

        await StatusAsync(SendAsync(HttpMethod.Get, "/api/users", actor), HttpStatusCode.Forbidden);
        await StatusAsync(PostAsync(actor, Body()), HttpStatusCode.Forbidden);
        await StatusAsync(PutAsync(actor, target.Id, Body()), HttpStatusCode.Forbidden);
        await StatusAsync(DeleteAsync(actor, target.Id), HttpStatusCode.Forbidden);
        await StatusAsync(DeleteAsync(actor, int.MaxValue), HttpStatusCode.Forbidden);

        Assert.True((await UserAsync(target.Id)).IsActive);
        Assert.True((await UserAsync(other.Id)).IsActive);
    }

    [Fact]
    public async Task ListSearchesFiltersPagesAndCounts()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var company = $"Emp {Guid.NewGuid():N}";
        var first = await CreateUserAsync(company: company);
        var second = await CreateUserAsync(company: company);

        var page = await ReadAsync(
            await SendAsync(HttpMethod.Get, $"/api/users?q={Uri.EscapeDataString(company)}&pageSize=1&page=2", admin), HttpStatusCode.OK);

        Assert.Equal(2, page.GetProperty("total").GetInt32());
        var item = Assert.Single(page.GetProperty("items").EnumerateArray());
        Assert.Equal(second.Id, item.GetProperty("id").GetInt32());
        Assert.Equal(
            ["id", "name", "email", "role", "company", "isActive", "lastLoginAt"],
            item.EnumerateObject().Select(p => p.Name));
        Assert.Equal("Cliente", item.GetProperty("role").GetString());

        await using var db = Fixture.CreateContext();
        var counts = page.GetProperty("counts");
        Assert.Equal(await db.Users.CountAsync(u => u.Role == Role.Cliente), counts.GetProperty("clientes").GetInt32());
        Assert.Equal(await db.Users.CountAsync(u => u.Role == Role.Tecnico), counts.GetProperty("tecnicos").GetInt32());
        Assert.Equal(await db.Users.CountAsync(u => u.Role == Role.Admin), counts.GetProperty("admins").GetInt32());

        foreach (var q in new[] { first.Email, $"  {first.Email}  " })
        {
            var found = await ReadAsync(
                await SendAsync(HttpMethod.Get, $"/api/users?q={Uri.EscapeDataString(q)}", admin), HttpStatusCode.OK);
            Assert.Equal(first.Id, Assert.Single(found.GetProperty("items").EnumerateArray()).GetProperty("id").GetInt32());
        }

        var none = await ReadAsync(
            await SendAsync(HttpMethod.Get, $"/api/users?role=Tecnico&q={Uri.EscapeDataString(company)}", admin), HttpStatusCode.OK);
        Assert.Equal(0, none.GetProperty("total").GetInt32());

        var byName = await ReadAsync(
            await SendAsync(HttpMethod.Get, "/api/users?role=Admin&q=Persona&pageSize=50", admin), HttpStatusCode.OK);
        Assert.All(byName.GetProperty("items").EnumerateArray(), u => Assert.Equal("Admin", u.GetProperty("role").GetString()));
        Assert.NotEmpty(byName.GetProperty("items").EnumerateArray());
    }

    [Theory]
    [InlineData("pageSize=51", "PageSize")]
    [InlineData("page=0", "Page")]
    [InlineData("role=Jefe", "Role")]
    [InlineData("role=2", "Role")]
    public async Task ListInvalidQueryReturns400(string query, string field)
    {
        var admin = await CreateUserAsync(Role.Admin);

        await FieldErrorAsync(await SendAsync(HttpMethod.Get, $"/api/users?{query}", admin), field);
    }

    [Theory]
    [InlineData(Role.Cliente, "Agrovial")]
    [InlineData(Role.Tecnico, null)]
    public async Task CreateTrimsHashesAndAllowsLogin(Role role, string? company)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var email = NewEmail();
        var body = Body(role, $"  {email} ");
        body["name"] = "  Carla Vega  ";
        body["company"] = " Agrovial ";

        using var response = await PostAsync(admin, body);
        var text = await response.Content.ReadAsStringAsync();
        var created = await ReadAsync(response, HttpStatusCode.Created);

        var user = await UserAsync(created.GetProperty("id").GetInt32());
        Assert.Equal(("Carla Vega", email, role, company), (user.Name, user.Email, user.Role, user.Company));
        Assert.True(user.IsActive);
        Assert.Equal(Clock.Now, user.CreatedAt);
        Assert.NotEqual(_password, user.PasswordHash);
        Assert.DoesNotContain("password", text, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(user.PasswordHash, text, StringComparison.Ordinal);
        await StatusAsync(
            SendAsync(HttpMethod.Post, "/api/auth/login", null, JsonSerializer.Serialize(new { email, password = _password })),
            HttpStatusCode.OK);
    }

    [Theory]
    [InlineData("name", "A", "Name")]
    [InlineData("name", null, "Name")]
    [InlineData("email", "sin-arroba", "Email")]
    [InlineData("email", "con espacio@example.com", "Email")]
    [InlineData("email", "   ", "Email")]
    [InlineData("role", null, "role")]
    [InlineData("role", 1, "role")]
    [InlineData("company", null, "Company")]
    [InlineData("company", "   ", "Company")]
    [InlineData("password", "123456789", "Password")]
    [InlineData("password", null, "Password")]
    public async Task CreateInvalidFieldReturns400(string key, object? value, string field)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var body = Body();
        body[key] = value;

        await FieldErrorAsync(await PostAsync(admin, body), field);
    }

    [Theory]
    [InlineData("name", 81)]
    [InlineData("email", 255)]
    [InlineData("company", 101)]
    [InlineData("password", 129)]
    public async Task CreateTooLongReturns400(string key, int length)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var body = Body();
        body[key] = key == "email" ? new string('a', length - 4) + "@b.c" : new string('a', length);

        await FieldErrorAsync(await PostAsync(admin, body), key);
    }

    [Fact]
    public async Task DuplicateEmailReturns409()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var existing = await CreateUserAsync();
        var target = await CreateUserAsync();

        await StatusAsync(PostAsync(admin, Body(email: $" {existing.Email.ToUpperInvariant()} ")), HttpStatusCode.Conflict);
        using var update = await PutAsync(admin, target.Id, Body(email: existing.Email));
        Assert.Equal(HttpStatusCode.Conflict, update.StatusCode);
        Assert.Equal("duplicate_email", await CodeAsync(update));

        Assert.Equal(target.Email, (await UserAsync(target.Id)).Email);
    }

    [Fact]
    public async Task OtherErrorsHaveNoCode()
    {
        var admin = await CreateUserAsync(Role.Admin);

        using var response = await PutAsync(admin, admin.Id, Body(Role.Tecnico, admin.Email));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Null(await CodeAsync(response));
    }

    [Fact]
    public async Task CreateSimultaneousSameEmailOneGets409()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var email = NewEmail();
        _hook.BeforeSave = () => Task.Delay(500);

        var responses = await Task.WhenAll(PostAsync(admin, Body(email: email)), PostAsync(admin, Body(email: email)));

        Assert.Equal(
            [HttpStatusCode.Created, HttpStatusCode.Conflict],
            responses.Select(r => r.StatusCode).Order());
    }

    // Alta por fuera de la API entre el chequeo y el guardado: la frena el índice único.
    [Fact]
    public async Task CreateUniqueIndexViolationReturns409()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var email = NewEmail();
        _hook.BeforeSave = async () => await SaveAsync(new User
        {
            Name = "Otra",
            Email = email,
            PasswordHash = "hash",
            Role = Role.Tecnico,
            CreatedAt = Clock.Now,
        });

        await StatusAsync(PostAsync(admin, Body(email: email)), HttpStatusCode.Conflict);

        // El comando fallido está en la captura (si no, lo de abajo no probaría nada), sin el email.
        Assert.Contains(Logs.Entries, e => e.Contains("INSERT INTO [Users]", StringComparison.Ordinal));
        Assert.DoesNotContain(Logs.Entries, e => e.Contains(email, StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task UpdateChangesFieldsButNotPassword()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var target = await CreateUserAsync();
        var email = NewEmail();
        var body = Body(Role.Tecnico, email);
        body["name"] = "Nombre Nuevo";

        var updated = await ReadAsync(await PutAsync(admin, target.Id, body), HttpStatusCode.OK);

        Assert.Equal("Tecnico", updated.GetProperty("role").GetString());
        var user = await UserAsync(target.Id);
        Assert.Equal(("Nombre Nuevo", email, Role.Tecnico, (string?)null), (user.Name, user.Email, user.Role, user.Company));
        Assert.Equal("hash", user.PasswordHash);
    }

    [Theory]
    [InlineData("isActive", "isActive")]
    [InlineData("role", "Role")]
    [InlineData("company", "Company")]
    public async Task UpdateMissingFieldReturns400(string key, string field)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var target = await CreateUserAsync();
        var body = Body();
        body.Remove(key);

        await FieldErrorAsync(await PutAsync(admin, target.Id, body), field);
    }

    [Fact]
    public async Task UpdateAndDeleteUnknownIdReturn404()
    {
        var admin = await CreateUserAsync(Role.Admin);

        await StatusAsync(PutAsync(admin, int.MaxValue, Body()), HttpStatusCode.NotFound);
        await StatusAsync(DeleteAsync(admin, int.MaxValue), HttpStatusCode.NotFound);
    }

    // Con otro admin y siendo el único: en los dos casos es 400.
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task AdminCannotDeactivateOrDemoteSelf(bool alone)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var other = await CreateUserAsync(Role.Admin);
        await OnlyAdminsAsync(alone ? [admin] : [admin, other]);
        var inactive = Body(Role.Admin, admin.Email);
        inactive["isActive"] = false;

        await StatusAsync(DeleteAsync(admin, admin.Id), HttpStatusCode.BadRequest);
        await StatusAsync(PutAsync(admin, admin.Id, inactive), HttpStatusCode.BadRequest);
        await StatusAsync(PutAsync(admin, admin.Id, Body(Role.Tecnico, admin.Email)), HttpStatusCode.BadRequest);

        var user = await UserAsync(admin.Id);
        Assert.Equal((Role.Admin, true), (user.Role, user.IsActive));
        await StatusAsync(PutAsync(admin, admin.Id, Body(Role.Admin, admin.Email)), HttpStatusCode.OK);
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, true)]
    [InlineData(false, true)]
    public async Task TwoAdminsRemovingEachOtherKeepOne(bool firstDemotes, bool secondDemotes)
    {
        var first = await CreateUserAsync(Role.Admin);
        var second = await CreateUserAsync(Role.Admin);
        await OnlyAdminsAsync(first, second);
        // El que toma el lock se demora antes de guardar, para que el otro llegue en el medio.
        _hook.BeforeSave = () => Task.Delay(500);
        Task<HttpResponseMessage> Remove(User actor, User target, bool demotes)
            => demotes ? PutAsync(actor, target.Id, Body(Role.Tecnico, target.Email)) : DeleteAsync(actor, target.Id);

        var responses = await Task.WhenAll(Remove(first, second, firstDemotes), Remove(second, first, secondDemotes));

        Assert.Single(responses, r => r.IsSuccessStatusCode);
        var conflict = Assert.Single(responses, r => r.StatusCode == HttpStatusCode.Conflict);
        Assert.Equal("last_admin", await CodeAsync(conflict));
        await using var db = Fixture.CreateContext();
        Assert.Equal(1, await db.Users.CountAsync(u => u.Role == Role.Admin && u.IsActive));
    }

    [Fact]
    public async Task DeleteDeactivatesRevokesAndIsIdempotent()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var tech = await CreateUserAsync(Role.Tecnico);
        var ticket = await CreateTicketAsync(await CreateUserAsync(), assignee: tech);
        var token = await NewRefreshTokenAsync(tech);
        await NewRefreshTokenAsync(tech);

        await StatusAsync(DeleteAsync(admin, tech.Id), HttpStatusCode.NoContent);
        await StatusAsync(DeleteAsync(admin, tech.Id), HttpStatusCode.NoContent);

        Assert.False((await UserAsync(tech.Id)).IsActive);
        Assert.Equal(0, await LiveTokensAsync(tech));
        Assert.Equal(tech.Id, (await FindAsync(ticket.Id)).AssignedToId);
        await StatusAsync(RefreshAsync(token), HttpStatusCode.Unauthorized);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RefreshAfterDeactivateAndReactivateFails(bool byDelete)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var user = await CreateUserAsync(Role.Tecnico);
        var token = await NewRefreshTokenAsync(user);
        var inactive = Body(Role.Tecnico, user.Email);
        inactive["isActive"] = false;

        await StatusAsync(
            byDelete ? DeleteAsync(admin, user.Id) : PutAsync(admin, user.Id, inactive),
            byDelete ? HttpStatusCode.NoContent : HttpStatusCode.OK);
        Assert.Equal(0, await LiveTokensAsync(user));
        // Uno que se haya colado con un login simultáneo: lo revoca la reactivación.
        var late = await NewRefreshTokenAsync(user);
        await StatusAsync(PutAsync(admin, user.Id, Body(Role.Tecnico, user.Email)), HttpStatusCode.OK);

        await StatusAsync(RefreshAsync(token), HttpStatusCode.Unauthorized);
        await StatusAsync(RefreshAsync(late), HttpStatusCode.Unauthorized);
    }

    // Imita a un refresh en curso: toma su token y después inserta el nuevo, que por la FK lee al usuario.
    [Fact]
    public async Task DeleteDuringTokenRotationDoesNotDeadlock()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var user = await CreateUserAsync(Role.Tecnico);
        await NewRefreshTokenAsync(user);
        await using var db = Fixture.CreateContext();
        await using var rotation = await db.Database.BeginTransactionAsync();
        await db.RefreshTokens.Where(t => t.UserId == user.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, DateTimeOffset.UtcNow));

        var delete = DeleteAsync(admin, user.Id);
        await Task.Delay(1000);
        Assert.False(delete.IsCompleted);
        db.RefreshTokens.Add(new RefreshToken
        {
            UserId = user.Id,
            TokenHash = TokenService.HashRefreshToken(TokenService.CreateRefreshToken()),
            ExpiresAt = DateTimeOffset.UtcNow.AddDays(1),
        });
        await db.SaveChangesAsync();
        await rotation.CommitAsync();

        await StatusAsync(delete, HttpStatusCode.NoContent);
        Assert.False((await UserAsync(user.Id)).IsActive);
        Assert.Equal(0, await LiveTokensAsync(user));
    }

    private Task<HttpResponseMessage> ResetAsync(User? actor, int id, string? password)
        => SendAsync(HttpMethod.Put, $"/api/users/{id}/password", actor, JsonSerializer.Serialize(new { password }));

    private Task<HttpResponseMessage> LoginAsync(string email, string password)
        => SendAsync(HttpMethod.Post, "/api/auth/login", null, JsonSerializer.Serialize(new { email, password }));

    [Fact]
    public async Task ResetPasswordChangesTheLoginAndClosesSessions()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var body = Body(Role.Tecnico);
        var id = (await ReadAsync(await PostAsync(admin, body), HttpStatusCode.Created)).GetProperty("id").GetInt32();
        var email = (string)body["email"]!;
        var token = await NewRefreshTokenAsync(await UserAsync(id));
        var adminToken = await NewRefreshTokenAsync(admin);
        // Con espacios en las puntas: son parte de la contraseña.
        var next = $"  {_password}-nueva  ";

        using var response = await ResetAsync(admin, id, next);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Empty(await response.Content.ReadAsStringAsync());
        await StatusAsync(RefreshAsync(token), HttpStatusCode.Unauthorized);
        await StatusAsync(RefreshAsync(adminToken), HttpStatusCode.OK);
        await StatusAsync(LoginAsync(email, _password), HttpStatusCode.Unauthorized);
        await StatusAsync(LoginAsync(email, next.Trim()), HttpStatusCode.Unauthorized);
        await StatusAsync(LoginAsync(email, next), HttpStatusCode.OK);
        Assert.DoesNotContain(Logs.Entries, e => e.Contains(next.Trim(), StringComparison.Ordinal));
    }

    [Theory]
    [InlineData(10, true)]
    [InlineData(128, true)]
    [InlineData(9, false)]
    [InlineData(129, false)]
    [InlineData(0, false)]
    [InlineData(null, false)]
    public async Task ResetPasswordLengthRules(int? length, bool valid)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var target = await CreateUserAsync();
        var token = await NewRefreshTokenAsync(target);

        var response = await ResetAsync(admin, target.Id, length is { } n ? new string('x', n) : null);

        if (valid)
        {
            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
            Assert.NotEqual("hash", (await UserAsync(target.Id)).PasswordHash);
            return;
        }

        await FieldErrorAsync(response, "Password");
        Assert.Equal("hash", (await UserAsync(target.Id)).PasswordHash);
        await StatusAsync(RefreshAsync(token), HttpStatusCode.OK);
    }

    [Fact]
    public async Task ResetPasswordOfAnInactiveUserKeepsHimInactive()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var target = await CreateUserAsync(Role.Tecnico);
        await StatusAsync(DeleteAsync(admin, target.Id), HttpStatusCode.NoContent);

        await StatusAsync(ResetAsync(admin, target.Id, _password), HttpStatusCode.NoContent);

        var user = await UserAsync(target.Id);
        Assert.False(user.IsActive);
        Assert.NotEqual("hash", user.PasswordHash);
        await StatusAsync(LoginAsync(user.Email, _password), HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task ResetOwnPasswordReturns400AndUnknownIdReturns404()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var token = await NewRefreshTokenAsync(admin);

        await StatusAsync(ResetAsync(admin, admin.Id, _password), HttpStatusCode.BadRequest);
        await StatusAsync(ResetAsync(admin, int.MaxValue, _password), HttpStatusCode.NotFound);

        Assert.Equal("hash", (await UserAsync(admin.Id)).PasswordHash);
        await StatusAsync(RefreshAsync(token), HttpStatusCode.OK);
    }

    // Con Admin en false, el token ya dice otro rol; si no, el token miente y manda la base.
    [Theory]
    [InlineData(Role.Cliente, Role.Cliente, true)]
    [InlineData(Role.Tecnico, Role.Tecnico, true)]
    [InlineData(Role.Admin, Role.Tecnico, true)]
    [InlineData(Role.Admin, Role.Admin, false)]
    public async Task ResetPasswordWithoutAnActiveAdminReturns403(Role tokenRole, Role role, bool isActive)
    {
        var actor = await CreateUserAsync(tokenRole);
        var target = await CreateUserAsync();
        var token = await NewRefreshTokenAsync(target);
        await using (var db = Fixture.CreateContext())
        {
            await db.Users.Where(u => u.Id == actor.Id).ExecuteUpdateAsync(s => s
                .SetProperty(u => u.Role, role)
                .SetProperty(u => u.IsActive, isActive));
        }

        await StatusAsync(ResetAsync(actor, target.Id, _password), HttpStatusCode.Forbidden);
        await StatusAsync(ResetAsync(actor, int.MaxValue, _password), HttpStatusCode.Forbidden);
        await StatusAsync(ResetAsync(null, target.Id, _password), HttpStatusCode.Unauthorized);

        Assert.Equal("hash", (await UserAsync(target.Id)).PasswordHash);
        await StatusAsync(RefreshAsync(token), HttpStatusCode.OK);
    }

    // Si no se puede guardar el hash, las sesiones tampoco se cierran.
    [Fact]
    public async Task ResetPasswordIsAllOrNothing()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var target = await CreateUserAsync();
        await NewRefreshTokenAsync(target);
        _hook.BeforeSave = () => throw new InvalidOperationException("falla al guardar");

        await StatusAsync(ResetAsync(admin, target.Id, _password), HttpStatusCode.InternalServerError);

        _hook.BeforeSave = null;
        Assert.Equal("hash", (await UserAsync(target.Id)).PasswordHash);
        Assert.Equal(1, await LiveTokensAsync(target));
    }

    // Igual que la baja: revoca antes de tocar al usuario, en el mismo orden que un refresh en curso.
    [Fact]
    public async Task ResetPasswordDuringTokenRotationDoesNotDeadlock()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var user = await CreateUserAsync(Role.Tecnico);
        await NewRefreshTokenAsync(user);
        await using var db = Fixture.CreateContext();
        await using var rotation = await db.Database.BeginTransactionAsync();
        await db.RefreshTokens.Where(t => t.UserId == user.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, DateTimeOffset.UtcNow));

        var reset = ResetAsync(admin, user.Id, _password);
        await Task.Delay(1000);
        Assert.False(reset.IsCompleted);
        db.RefreshTokens.Add(new RefreshToken
        {
            UserId = user.Id,
            TokenHash = TokenService.HashRefreshToken(TokenService.CreateRefreshToken()),
            ExpiresAt = DateTimeOffset.UtcNow.AddDays(1),
        });
        await db.SaveChangesAsync();
        await rotation.CommitAsync();

        await StatusAsync(reset, HttpStatusCode.NoContent);
        Assert.Equal(0, await LiveTokensAsync(user));
    }

    private async Task<User> CreateUserWithPasswordAsync(Role role)
    {
        var user = await CreateUserAsync(role);
        var hash = new PasswordHasher<User>().HashPassword(user, _password);
        await using var db = Fixture.CreateContext();
        await db.Users.Where(u => u.Id == user.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.PasswordHash, hash));
        return user;
    }

    private static TaskCompletionSource NewSignal() => new(TaskCreationOptions.RunContinuationsAsynchronously);

    // El login se detiene después de verificar la contraseña y antes de guardar la sesión.
    private async Task<(Task<HttpResponseMessage> Login, TaskCompletionSource Release)> PausedLoginAsync(string email)
    {
        var reached = NewSignal();
        var release = NewSignal();
        _transactionHook.BeforeStart = () =>
        {
            _transactionHook.BeforeStart = null;
            reached.SetResult();
            return release.Task;
        };
        var login = LoginAsync(email, _password);
        await reached.Task.WaitAsync(TimeSpan.FromSeconds(10));
        return (login, release);
    }

    [Theory]
    [InlineData("reset")]
    [InlineData("delete")]
    public async Task LoginOvertakenByAResetOrADeactivationGetsNoSession(string change)
    {
        var admin = await CreateUserAsync(Role.Admin);
        var user = await CreateUserWithPasswordAsync(Role.Tecnico);
        var (login, release) = await PausedLoginAsync(user.Email);

        await StatusAsync(
            change == "reset" ? ResetAsync(admin, user.Id, _password + "-nueva") : DeleteAsync(admin, user.Id),
            HttpStatusCode.NoContent);
        release.SetResult();

        await StatusAsync(login, HttpStatusCode.Unauthorized);
        Assert.Equal(0, await LiveTokensAsync(user));
        Assert.Null((await UserAsync(user.Id)).LastLoginAt);
    }

    // El reset ya revocó las sesiones y todavía no guardó el hash: el login espera a que termine.
    [Fact]
    public async Task LoginDuringAResetWaitsForItAndGetsNoSession()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var user = await CreateUserWithPasswordAsync(Role.Tecnico);
        var reached = NewSignal();
        var release = NewSignal();
        _hook.BeforeSave = () =>
        {
            _hook.BeforeSave = null;
            reached.SetResult();
            return release.Task;
        };
        var reset = ResetAsync(admin, user.Id, _password + "-nueva");
        await reached.Task.WaitAsync(TimeSpan.FromSeconds(10));

        var login = LoginAsync(user.Email, _password);
        await WaitForBlockedOrDoneAsync(login);
        release.SetResult();

        await StatusAsync(reset, HttpStatusCode.NoContent);
        await StatusAsync(login, HttpStatusCode.Unauthorized);
        Assert.Equal(0, await LiveTokensAsync(user));
        Assert.Null((await UserAsync(user.Id)).LastLoginAt);
    }

    private async Task WaitForBlockedOrDoneAsync(Task request)
    {
        await using var db = Fixture.CreateContext();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        while (!request.IsCompleted && await db.Database
            .SqlQuery<int>($"SELECT COUNT(*) AS Value FROM sys.dm_exec_requests WHERE blocking_session_id <> 0 AND database_id = DB_ID()")
            .SingleAsync(timeout.Token) == 0)
        {
            await Task.Delay(50, timeout.Token);
        }
    }

    [Fact]
    public async Task LoginTakesTheRoleInForceWhenTheSessionIsSaved()
    {
        var admin = await CreateUserAsync(Role.Admin);
        var user = await CreateUserWithPasswordAsync(Role.Tecnico);
        var (login, release) = await PausedLoginAsync(user.Email);

        await StatusAsync(PutAsync(admin, user.Id, Body(Role.Admin, user.Email)), HttpStatusCode.OK);
        release.SetResult();

        using var response = await login;
        var session = await ReadAsync(response, HttpStatusCode.OK);
        Assert.Equal("Admin", session.GetProperty("user").GetProperty("role").GetString());
        var claims = session.GetProperty("accessToken").GetString()!.Split('.')[1];
        Assert.Contains("\"Admin\"", Encoding.UTF8.GetString(Base64Url.DecodeFromChars(claims)));
    }

    [Fact]
    public async Task SimultaneousLoginsOfTheSameUserBothGetASession()
    {
        var user = await CreateUserWithPasswordAsync(Role.Tecnico);
        var both = NewSignal();
        var waiting = 0;
        _transactionHook.BeforeStart = () =>
        {
            if (Interlocked.Increment(ref waiting) == 2)
            {
                both.SetResult();
            }

            return both.Task.WaitAsync(TimeSpan.FromSeconds(10));
        };

        var first = LoginAsync(user.Email, _password);
        var second = LoginAsync(user.Email, _password);

        await StatusAsync(first, HttpStatusCode.OK);
        await StatusAsync(second, HttpStatusCode.OK);
        Assert.Equal(2, await LiveTokensAsync(user));
        Assert.NotNull((await UserAsync(user.Id)).LastLoginAt);
    }

    private sealed class TransactionHook : DbTransactionInterceptor
    {
        public Func<Task>? BeforeStart { get; set; }

        public override async ValueTask<InterceptionResult<DbTransaction>> TransactionStartingAsync(
            DbConnection connection,
            TransactionStartingEventData eventData,
            InterceptionResult<DbTransaction> result,
            CancellationToken cancellationToken = default)
        {
            if (BeforeStart is { } hook)
            {
                await hook();
            }

            return result;
        }
    }

    [Theory]
    [InlineData(Role.Tecnico)]
    [InlineData(Role.Admin)]
    public async Task AssignableReturnsActiveStaffSortedByName(Role role)
    {
        var actor = await CreateUserAsync(role);
        var tech = await CreateUserAsync(Role.Tecnico);
        var client = await CreateUserAsync();
        var inactive = await CreateUserAsync(Role.Tecnico);
        await using var db = Fixture.CreateContext();
        await db.Users.Where(u => u.Id == inactive.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsActive, false));

        var list = await ReadAsync(await SendAsync(HttpMethod.Get, "/api/users/assignable", actor), HttpStatusCode.OK);

        var items = list.EnumerateArray().ToList();
        var ids = items.Select(i => i.GetProperty("id").GetInt32()).ToList();
        Assert.Contains(actor.Id, ids);
        Assert.Contains(tech.Id, ids);
        Assert.DoesNotContain(client.Id, ids);
        Assert.DoesNotContain(inactive.Id, ids);
        Assert.All(items, i => Assert.Equal(["id", "name"], i.EnumerateObject().Select(p => p.Name)));
        var expected = await db.Users.Where(u => u.IsActive && u.Role != Role.Cliente)
            .OrderBy(u => u.Name).ThenBy(u => u.Id).Select(u => u.Id).ToListAsync();
        Assert.Equal(expected, ids);
    }

    [Fact]
    public async Task AssignableClientReturns403()
        => await StatusAsync(
            SendAsync(HttpMethod.Get, "/api/users/assignable", await CreateUserAsync()), HttpStatusCode.Forbidden);
}

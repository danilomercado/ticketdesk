using System.Text.Json;
using System.Text.Json.Serialization;

namespace TicketDesk.Api.Controllers;

/// <summary>Regla común a la URL y al JSON: un enum se escribe con uno solo de sus nombres.</summary>
public static class EnumNames
{
    public static bool TryParse(Type type, string? value, out object? result)
    {
        var valid = Enum.GetNames(type).Contains(value, StringComparer.OrdinalIgnoreCase);
        result = valid ? Enum.Parse(type, value!, ignoreCase: true) : null;
        return valid;
    }
}

/// <summary>
/// Reemplaza a JsonStringEnumConverter, que también lee números entre comillas o listas con coma
/// ("Media,Alta" suma las dos).
/// </summary>
public sealed class EnumNameJsonConverter : JsonConverterFactory
{
    public override bool CanConvert(Type typeToConvert) => typeToConvert.IsEnum;

    public override JsonConverter CreateConverter(Type typeToConvert, JsonSerializerOptions options)
        => (JsonConverter)Activator.CreateInstance(typeof(Converter<>).MakeGenericType(typeToConvert))!;

    private sealed class Converter<T> : JsonConverter<T>
        where T : struct, Enum
    {
        public override T Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
            => reader.TokenType == JsonTokenType.String && EnumNames.TryParse(typeof(T), reader.GetString(), out var value)
                ? (T)value!
                : throw new JsonException();

        public override void Write(Utf8JsonWriter writer, T value, JsonSerializerOptions options)
            => writer.WriteStringValue(Enum.GetName(value) ?? throw new JsonException());
    }
}

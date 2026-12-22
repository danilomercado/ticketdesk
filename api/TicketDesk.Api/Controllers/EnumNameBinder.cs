using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace TicketDesk.Api.Controllers;

/// <summary>
/// Los enums de la URL se aceptan solo por nombre. El binder de .NET también toma números y listas con
/// coma ("EnProgreso,Resuelto" suma los dos). Actúa sobre cada valor, sin importar cómo se llame la clave.
/// </summary>
public sealed class EnumNameBinder : IModelBinderProvider, IModelBinder
{
    public IModelBinder? GetBinder(ModelBinderProviderContext context)
        => context.Metadata.IsEnum && context.BindingInfo.BindingSource != BindingSource.Body ? this : null;

    public Task BindModelAsync(ModelBindingContext bindingContext)
    {
        var result = bindingContext.ValueProvider.GetValue(bindingContext.ModelName);
        if (result == ValueProviderResult.None)
        {
            return Task.CompletedTask;
        }

        bindingContext.ModelState.SetModelValue(bindingContext.ModelName, result);
        var type = bindingContext.ModelMetadata.UnderlyingOrModelType;
        var value = result.FirstValue;
        if (string.IsNullOrEmpty(value) && bindingContext.ModelMetadata.IsNullableValueType)
        {
            bindingContext.Result = ModelBindingResult.Success(null);
        }
        else if (Enum.GetNames(type).Contains(value, StringComparer.OrdinalIgnoreCase))
        {
            bindingContext.Result = ModelBindingResult.Success(Enum.Parse(type, value!, ignoreCase: true));
        }
        else
        {
            bindingContext.ModelState.TryAddModelError(bindingContext.ModelName, "Valor inválido.");
        }

        return Task.CompletedTask;
    }
}

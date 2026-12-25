import { HttpErrorResponse } from '@angular/common/http';

/** Error de la API ya traducido: `message` se puede mostrar tal cual. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Errores por campo de un ProblemDetails de validación, con la clave en camelCase. */
    readonly fieldErrors: Record<string, string[]> = {},
    /** Extensión "code" del ProblemDetails, en los errores que la mandan. */
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ProblemDetails {
  title?: string;
  code?: string;
  errors?: Record<string, string[]>;
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (!(error instanceof HttpErrorResponse)) {
    return new ApiError(0, 'Ocurrió un error inesperado.');
  }

  const { status } = error;
  // En estos casos el cuerpo se ignora: puede traer detalles técnicos o no venir de la API.
  if (status === 0) {
    return new ApiError(status, 'No se pudo conectar con el servidor. Revisá tu conexión.');
  }
  if (status === 429) {
    return new ApiError(status, 'Demasiados pedidos. Probá de nuevo en un rato.');
  }
  if (status >= 500) {
    return new ApiError(status, 'El servidor tuvo un problema. Probá de nuevo en un rato.');
  }

  const problem = (error.error ?? {}) as ProblemDetails;
  if (problem.errors) {
    // El título de la validación de ASP.NET viene en inglés.
    const fields = Object.entries(problem.errors).map(
      ([key, messages]) => [key.charAt(0).toLowerCase() + key.slice(1), messages] as const,
    );
    return new ApiError(status, 'Revisá los datos ingresados.', Object.fromEntries(fields));
  }
  const title = problem.title ?? 'No se pudo completar el pedido.';
  return new ApiError(status, title, {}, problem.code);
}

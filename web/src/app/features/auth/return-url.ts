// Barra invertida y caracteres de control: el navegador puede reinterpretar la URL.
const unsafe = (char: string) => char === '\\' || char < ' ' || (char >= '\x7f' && char <= '\x9f');

/** Devuelve `url` solo si es una ruta interna a la que tiene sentido volver después del login. */
export function safeReturnUrl(url: string | null): string | null {
  // Una sola "/": con dos, "//evil.com" es otro origen.
  if (!url?.startsWith('/') || url.startsWith('//') || [...url].some(unsafe)) return null;
  return /^\/login($|[/?#;(])/.test(url) ? null : url;
}

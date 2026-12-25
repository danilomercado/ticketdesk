import { DefaultUrlSerializer } from '@angular/router';

// Barra invertida y caracteres de control: el navegador puede reinterpretar la URL.
const unsafe = (char: string) => char === '\\' || char < ' ' || (char >= '\x7f' && char <= '\x9f');

// Con la lectura del router, para atrapar formas como "/%6Cogin" o "/(login)".
function isUsable(url: string): boolean {
  try {
    const tree = new DefaultUrlSerializer().parse(url);
    return tree.root.children['primary']?.segments[0]?.path !== 'login';
  } catch {
    return false;
  }
}

/** Devuelve `url` solo si es una ruta interna a la que tiene sentido volver después del login. */
export function safeReturnUrl(url: string | null): string | null {
  // Una sola "/": con dos, "//evil.com" es otro origen.
  if (!url?.startsWith('/') || url.startsWith('//') || [...url].some(unsafe)) return null;
  return isUsable(url) ? url : null;
}

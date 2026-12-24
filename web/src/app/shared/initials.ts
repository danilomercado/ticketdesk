/** Iniciales de nombre y apellido para el avatar: la API solo manda el nombre completo. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const last = words.length > 1 ? words[words.length - 1] : '';
  return `${words[0].charAt(0)}${last.charAt(0)}`.toUpperCase();
}

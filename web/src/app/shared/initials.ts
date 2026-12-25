/** Iniciales de nombre y apellido para el avatar: la API solo manda el nombre completo. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const last = words.length > 1 ? words[words.length - 1] : '';
  // Por carácter y no por unidad UTF-16: un emoji no se corta al medio.
  const [first = ''] = words[0];
  const [second = ''] = last;
  return `${first}${second}`.toUpperCase();
}

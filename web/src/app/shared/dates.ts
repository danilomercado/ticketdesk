// Fechas y duraciones como las escribe el diseño, siempre en hora local.
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const two = (n: number) => String(n).padStart(2, '0');

export function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 120) return minutes === 60 ? '1 h' : `1 h ${minutes - 60}`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  const days = Math.round(minutes / 1440);
  return days === 1 ? '1 día' : `${days} días`;
}

/** "09:41" */
export function clockTime(iso: string): string {
  const date = new Date(iso);
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** "18/12 09:41", con el año si no es el actual. */
export function dayTime(iso: string): string {
  const date = new Date(iso);
  const year = date.getFullYear() === new Date().getFullYear() ? '' : `/${date.getFullYear()}`;
  return `${two(date.getDate())}/${two(date.getMonth() + 1)}${year} ${clockTime(iso)}`;
}

/** "18/12/2026 09:41" */
export function fullDateTime(iso: string): string {
  const date = new Date(iso);
  return `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()} ${clockTime(iso)}`;
}

export const isSameDay = (a: string, b: string) =>
  new Date(a).toDateString() === new Date(b).toDateString();

/** La de la lista: "hoy 09:41", "ayer 09:41" (día de calendario) o "18 dic". */
export function shortDate(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return `hoy ${clockTime(iso)}`;
  if (date.toDateString() === yesterday.toDateString()) return `ayer ${clockTime(iso)}`;
  const day = `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return date.getFullYear() === now.getFullYear() ? day : `${day} ${date.getFullYear()}`;
}

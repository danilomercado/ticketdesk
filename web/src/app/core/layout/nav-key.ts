import { UrlTree } from '@angular/router';
import { isId, parseTicketFilter } from '../../shared/ticket-views';

export const INBOX_KEY = 'bandeja:';

/**
 * A qué link de navegación corresponde una URL. En la bandeja, el detalle y la edición cuentan la
 * vista o, si no hay, el sistema: los demás query params no cambian el link marcado.
 */
export function navKey(tree: UrlTree, isClient: boolean): string {
  const path = tree.root.children['primary']?.segments.map((segment) => segment.path) ?? [];
  const [first, id, action] = path;
  const detail = isId(id) && (path.length === 2 || (path.length === 3 && action === 'editar'));
  if (first !== 'tickets' || !(path.length === 1 || detail)) return `/${path.join('/')}`;

  const { view, systemId } = parseTicketFilter(tree.queryParamMap, isClient);
  // Con vista y sistema a la vez se marca la vista. El Cliente no tiene links de sistemas.
  return `${INBOX_KEY}${view === 'active' && !isClient ? (systemId ?? view) : view}`;
}

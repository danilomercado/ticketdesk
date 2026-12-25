import { TestBed } from '@angular/core/testing';
import { TicketThreadComponent } from './ticket-thread.component';
import { at, comment, detail } from './ticket-detail.fixtures';
import { CommentItem, TicketDetail } from './ticket.model';

describe('TicketThreadComponent', () => {
  async function render(ticket: TicketDetail = detail(), comments: CommentItem[] = []) {
    const fixture = TestBed.createComponent(TicketThreadComponent);
    fixture.componentRef.setInput('ticket', ticket);
    fixture.componentRef.setInput('comments', comments);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const all = (selector: string) => Array.from(el.querySelectorAll<HTMLElement>(selector));
    const clean = (node: Element) => node.textContent?.replace(/\s+/g, ' ').trim();
    const rows = () =>
      all('.msg, .event').map((row) =>
        clean(row.querySelector(row.matches('.msg') ? '.body p' : 'span')!),
      );
    const headers = () =>
      all('.msg header').map((h) => Array.from(h.children, (part) => clean(part)).join(' | '));
    return { el, all, rows, headers, clean };
  }

  const history: TicketDetail['history'] = [
    { from: 'Abierto', to: 'Abierto', changedByName: 'Pablo Giménez', changedAt: at(18, 9, 41) },
    {
      from: 'Abierto',
      to: 'EnProgreso',
      changedByName: 'Lucía Ferreyra',
      changedAt: at(18, 10, 5),
    },
  ];

  it('mezcla descripción, comentarios y cambios de estado por fecha, sin el alta', async () => {
    const { rows } = await render(detail({ history }), [
      comment({ id: 2, body: 'tarde', createdAt: at(18, 10, 31) }),
      comment({ id: 1, body: 'temprano', createdAt: at(18, 9, 58) }),
    ]);
    expect(rows()).toEqual([
      'No deja confirmar.',
      'temprano',
      'Lucía Ferreyra cambió el estado a En progreso, 10:05',
      'tarde',
    ]);
  });

  it('a igual fecha la descripción va primera y el resto conserva su orden', async () => {
    const same = at(18, 9, 41);
    const { rows } = await render(detail(), [
      comment({ id: 1, body: 'uno', createdAt: same }),
      comment({ id: 2, body: 'dos', createdAt: same }),
    ]);
    expect(rows()).toEqual(['No deja confirmar.', 'uno', 'dos']);
  });

  it('etiqueta cada mensaje según quién y cómo escribe', async () => {
    const { all, headers } = await render(detail(), [
      comment({ isInternal: true, authorName: 'Tomás Rinaldi', createdAt: at(18, 9, 58) }),
      comment({ createdAt: at(18, 10, 31) }),
      comment({
        authorId: 7,
        authorName: 'Pablo Giménez',
        authorRole: 'Cliente',
        createdAt: at(18, 11, 0),
      }),
    ]);
    expect(headers()).toEqual([
      'Pablo Giménez | Cliente | 18/01 09:41',
      'Tomás Rinaldi | Técnico | 09:58 | Nota interna',
      'Lucía Ferreyra | Técnico | 10:31 | Al cliente',
      'Pablo Giménez | Cliente | 11:00',
    ]);
    expect(all('.msg').map((m) => m.className)).toEqual([
      'msg client',
      'msg internal',
      'msg',
      'msg client',
    ]);
  });

  it('el autor del equipo de la descripción no lleva "Al cliente" ni un rol supuesto', async () => {
    const own = detail({ company: null, createdById: 9, createdByName: 'Martín Acosta' });
    expect((await render(own)).headers()).toEqual(['Martín Acosta | 18/01 09:41']);

    const known = await render(own, [comment({ authorId: 9, authorRole: 'Admin' })]);
    expect(known.headers()[0]).toBe('Martín Acosta | Admin | 18/01 09:41');
  });

  it('escribe el día solo cuando cambia, y el año si no es el actual', async () => {
    const last = new Date().getFullYear() - 1;
    const { all } = await render(detail({ createdAt: at(30, 23, 0, last) }), [
      comment({ id: 1, createdAt: at(30, 23, 30, last) }),
      comment({ id: 2, createdAt: at(2, 0, 5) }),
    ]);
    expect(all('time').map((t) => t.textContent)).toEqual([
      `30/01/${last} 23:00`,
      '23:30',
      '02/01 00:05',
    ]);
    expect(all('time')[0].getAttribute('datetime')).toBe(at(30, 23, 0, last));
  });

  it('muestra el HTML del usuario como texto y conserva los saltos de línea', async () => {
    const text = '<img src=x onerror=alert(1)>\n<b>segunda</b>';
    const { el, all } = await render(detail({ description: text }), [comment({ body: text })]);
    expect(el.querySelector('img, p b')).toBeNull();
    for (const p of all('.msg p')) expect(p.textContent?.trim()).toBe(text);
  });
});

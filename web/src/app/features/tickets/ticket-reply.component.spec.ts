import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Role } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { nextStatuses, TicketStatus } from '../../shared/ticket-meta';
import { ToastService } from '../../shared/toast.service';
import { comment, detail } from './ticket-detail.fixtures';
import { TicketReplyComponent } from './ticket-reply.component';
import { CommentItem, CommentRequest, TicketDetail } from './ticket.model';
import { TicketsService } from './tickets.service';

describe('TicketReplyComponent', () => {
  let comments: { id: number; body: CommentRequest; reply: Subject<CommentItem> }[];
  let statuses: { id: number; status: TicketStatus; reply: Subject<TicketDetail> }[];
  const tickets = {
    addComment: (id: number, body: CommentRequest) => {
      const reply = new Subject<CommentItem>();
      comments.push({ id, body, reply });
      return reply;
    },
    changeStatus: (id: number, status: TicketStatus) => {
      const reply = new Subject<TicketDetail>();
      statuses.push({ id, status, reply });
      return reply;
    },
  };

  beforeEach(() => {
    comments = [];
    statuses = [];
  });
  afterEach(() => document.body.replaceChildren());

  async function render(role: Role = 'Tecnico', status: TicketStatus = 'EnProgreso') {
    TestBed.configureTestingModule({
      providers: [
        { provide: TicketsService, useValue: tickets },
        { provide: AuthService, useValue: { role: () => role } },
      ],
    });
    const fixture = TestBed.createComponent(TicketReplyComponent);
    fixture.componentRef.setInput('ticket', detail({ status }));
    let changes = 0;
    fixture.componentInstance.changed.subscribe(() => changes++);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    const stable = () => fixture.whenStable();
    await stable();
    const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
      el.querySelector<T>(selector)!;
    const text = (selector: string) => get(selector)?.textContent?.replace(/\s+/g, ' ').trim();
    const buttons = () => Array.from(el.querySelectorAll('button'), (b) => b.textContent!.trim());
    const click = async (label: string) => {
      Array.from(el.querySelectorAll('button'))
        .find((b) => b.textContent!.trim() === label)!
        .click();
      await stable();
    };
    const write = async (value: string) => {
      const area = get<HTMLTextAreaElement>('textarea');
      area.value = value;
      area.dispatchEvent(new Event('input'));
      await stable();
    };
    const accept = async () => {
      comments.at(-1)!.reply.next(comment());
      comments.at(-1)!.reply.complete();
      await stable();
    };
    return {
      fixture,
      el,
      get,
      text,
      buttons,
      click,
      write,
      accept,
      stable,
      changes: () => changes,
    };
  }

  it('el equipo arranca respondiendo al cliente; la nota conserva lo escrito y cambia todo', async () => {
    const { get, text, buttons, click, write } = await render();
    const area = () => get<HTMLTextAreaElement>('textarea');
    expect(buttons()).toEqual([
      'Responder al cliente',
      'Nota interna',
      'Responder y pasar a En espera',
      'Responder',
    ]);
    expect(area().placeholder).toBe('Escribí la respuesta para Pablo Giménez');
    expect(text('.foot')).toContain('Lo ve el cliente y queda en el historial.');
    await write('Borrador');

    await click('Nota interna');
    expect(area().value).toBe('Borrador');
    expect(area().placeholder).toBe('Escribí una nota para el equipo');
    expect(text('.foot')).toBe('Solo la ve el equipo. Guardar nota');
    expect(buttons()).toEqual(['Responder al cliente', 'Nota interna', 'Guardar nota']);
    expect(get('form').classList.contains('note')).toBe(true);
    expect(get('[aria-pressed="true"]').textContent!.trim()).toBe('Nota interna');
  });

  it('el Cliente no tiene segmentado ni "En espera", y nunca manda una nota', async () => {
    const { get, text, buttons, write, click } = await render('Cliente', 'Abierto');
    expect(buttons()).toEqual(['Responder']);
    expect(get<HTMLTextAreaElement>('textarea').placeholder).toBe('Escribí tu respuesta');
    expect(text('.foot')).toBe('Lo ve el equipo y queda en el historial. Responder');
    await write('  Sigue fallando  ');
    await click('Responder');
    expect(comments.map(({ id, body }) => ({ id, body }))).toStrictEqual([
      { id: 12, body: { body: 'Sigue fallando', isInternal: false } },
    ]);
  });

  it('una nota se manda como interna y se limpia al enviarse', async () => {
    const { get, click, write, accept, changes } = await render();
    await click('Nota interna');
    await write('Lo reviso');
    await click('Guardar nota');
    expect(comments[0].body).toStrictEqual({ body: 'Lo reviso', isInternal: true });
    await accept();
    expect(get<HTMLTextAreaElement>('textarea').value).toBe('');
    expect(changes()).toBe(1);
    expect(TestBed.inject(ToastService).message()?.text).toBe('Nota guardada en #12');
    expect(statuses).toHaveLength(0);
    // Sigue en modo nota: lo próximo no sale al cliente sin elegirlo.
    expect(get('form').classList.contains('note')).toBe(true);
  });

  for (const [name, value, message] of [
    ['vacío', '   ', 'Escribí un mensaje antes de enviar.'],
    ['de 2001', 'a'.repeat(2001), 'El mensaje puede tener hasta 2000 caracteres.'],
  ] as const) {
    it(`texto ${name}: no se envía y lo dice`, async () => {
      const { get, text, write, click } = await render();
      await write(value);
      await click('Responder');
      await click('Responder y pasar a En espera');
      expect(comments).toHaveLength(0);
      expect(text('#reply-error')).toBe(message);
      expect(get('textarea').getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(get('textarea'));
    });
  }

  it('2000 caracteres con espacios alrededor sí se envían', async () => {
    const { write, click } = await render();
    await write(`  ${'a'.repeat(2000)}  `);
    await click('Responder');
    expect(comments[0].body.body).toHaveLength(2000);
  });

  it('mientras envía no reenvía, no cambia de modo y el botón conserva el foco', async () => {
    const { get, write, click, text } = await render();
    await write('Hola');
    get('.btn-primary').focus();
    await click('Responder');
    expect(text('.btn-primary')).toBe('Respondiendo…');
    expect(get('.btn-primary').getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(get('.btn-primary'));
    expect(get<HTMLTextAreaElement>('textarea').readOnly).toBe(true);
    get('.btn-primary').click();
    await click('Responder y pasar a En espera');
    await click('Nota interna');
    expect(comments).toHaveLength(1);
    expect(get('form').classList.contains('note')).toBe(false);
  });

  it('si falla el comentario no cambia el estado ni pierde el texto', async () => {
    const { get, text, write, click, stable, changes } = await render();
    await write('Hola');
    await click('Responder y pasar a En espera');
    comments[0].reply.error(new ApiError(500, 'El servidor tuvo un problema.'));
    await stable();
    expect(statuses).toHaveLength(0);
    expect(get<HTMLTextAreaElement>('textarea').value).toBe('Hola');
    expect(text('[role="alert"]')).toBe('El servidor tuvo un problema.');
    expect(TestBed.inject(ToastService).message()).toBeNull();
    expect(changes()).toBe(0);
  });

  it('comentario y estado, en ese orden', async () => {
    const { get, write, click, accept, stable, changes } = await render();
    await write('Falta el archivo');
    await click('Responder y pasar a En espera');
    expect(statuses).toHaveLength(0);
    await accept();
    expect(statuses.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: 12, status: 'EnEspera' },
    ]);
    expect(changes()).toBe(0);
    statuses[0].reply.next(detail({ status: 'EnEspera' }));
    statuses[0].reply.complete();
    await stable();
    expect(changes()).toBe(1);
    expect(TestBed.inject(ToastService).message()?.text).toBe('Respuesta enviada en #12');
    expect(document.activeElement).toBe(get('textarea'));
  });

  it('si falla el estado, el texto ya se fue, lo avisa y no reenvía el comentario', async () => {
    const { get, text, write, click, accept, stable, changes } = await render();
    await write('Falta el archivo');
    await click('Responder y pasar a En espera');
    await accept();
    statuses[0].reply.error(new ApiError(400, 'No se puede pasar de EnProgreso a EnEspera.'));
    await stable();
    expect(text('[role="alert"]')).toBe(
      'La respuesta se envió, pero no se pudo cambiar el estado.',
    );
    expect(get<HTMLTextAreaElement>('textarea').value).toBe('');
    expect(changes()).toBe(1);
    await click('Responder y pasar a En espera');
    expect(comments).toHaveLength(1);
  });

  for (const status of [400, 404, 409]) {
    it(`un ${status} al responder pide recargar`, async () => {
      const { write, click, stable, changes } = await render();
      await write('Hola');
      await click('Responder');
      comments[0].reply.error(new ApiError(status, 'No.'));
      await stable();
      expect(changes()).toBe(1);
    });
  }

  it('la respuesta se anuncia como obligatoria', async () => {
    const { get } = await render();

    expect(get('textarea').getAttribute('aria-required')).toBe('true');
    expect(get('textarea').hasAttribute('required')).toBe(false);
  });

  it('Cerrado: en lugar de la caja, el aviso', async () => {
    const { el, text } = await render('Admin', 'Cerrado');
    expect(el.querySelector('form, textarea, button')).toBeNull();
    expect(text('.closed')).toBe('Este ticket está cerrado y no admite respuestas.');
  });

  it('cerrado con texto sin enviar: queda en solo lectura, sin botones ni borrador que perder', async () => {
    const { fixture, el, get, text, buttons, write, stable } = await render();
    await write('No perder esto');
    const area = get<HTMLTextAreaElement>('textarea');
    area.focus();
    expect(fixture.componentInstance.hasDraft()).toBe(true);
    fixture.componentRef.setInput('ticket', detail({ status: 'Cerrado' }));
    await stable();
    expect(text('.closed')).toBe('Este ticket está cerrado y no admite respuestas.');
    expect(get('textarea')).toBe(area);
    expect(area.value).toBe('No perder esto');
    expect(area.readOnly).toBe(true);
    expect(document.activeElement).toBe(area);
    expect(buttons()).toEqual([]);
    expect(el.querySelector('.foot')).toBeNull();
    expect(fixture.componentInstance.hasDraft()).toBe(false);
  });

  // Cambio de ticket con el envío en curso. El emit de un destruido solo se ve en la consola.
  const late = () => vi.spyOn(console, 'warn').mockReturnValue(undefined);

  it('destruida: la confirmación tardía no pide recargar', async () => {
    const { fixture, write, click, changes } = await render();
    await write('Hola');
    await click('Responder');
    fixture.destroy();
    const warn = late();
    comments[0].reply.next(comment());
    comments[0].reply.complete();
    expect(warn).not.toHaveBeenCalled();
    expect(changes()).toBe(0);
    expect(TestBed.inject(ToastService).errors()).toEqual([]);
    warn.mockRestore();
  });

  for (const [mode, button, text] of [
    ['Responder al cliente', 'Responder', 'No se pudo enviar la respuesta en #12.'],
    ['Nota interna', 'Guardar nota', 'No se pudo guardar la nota en #12.'],
  ]) {
    it(`destruida: si falla "${button}", lo avisa nombrando el ticket`, async () => {
      const { fixture, write, click } = await render();
      await click(mode);
      await write('Hola');
      await click(button);
      fixture.destroy();
      const warn = late();
      comments[0].reply.error(new ApiError(409, 'x'));
      expect(warn).not.toHaveBeenCalled();
      expect(TestBed.inject(ToastService).errors()).toEqual([{ text }]);
      warn.mockRestore();
    });
  }

  it('destruida: si entra la respuesta y falla el estado, avisa el estado', async () => {
    const { fixture, write, click, accept } = await render();
    await write('Hola');
    await click('Responder y pasar a En espera');
    fixture.destroy();
    const warn = late();
    await accept();
    statuses[0].reply.error(new ApiError(500, 'x'));
    expect(warn).not.toHaveBeenCalled();
    expect(TestBed.inject(ToastService).errors()).toEqual([
      { text: 'No se pudo cambiar el estado de #12.' },
    ]);
    warn.mockRestore();
  });
});

describe('nextStatuses', () => {
  const ALL: TicketStatus[] = ['Abierto', 'EnProgreso', 'EnEspera', 'Resuelto', 'Cerrado'];

  it('equipo: la tabla del back', () => {
    expect(ALL.map((status) => nextStatuses(status, 'Admin'))).toEqual([
      ['EnProgreso', 'EnEspera', 'Resuelto'],
      ['EnEspera', 'Resuelto'],
      ['EnProgreso', 'Resuelto'],
      ['Cerrado', 'Abierto'],
      [],
    ]);
  });

  it('Cliente: solo desde Resuelto', () => {
    expect(ALL.map((status) => nextStatuses(status, 'Cliente'))).toEqual([
      [],
      [],
      [],
      ['Cerrado', 'Abierto'],
      [],
    ]);
  });
});

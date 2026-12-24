import { TestBed } from '@angular/core/testing';
import { TicketStatus } from './ticket-meta';
import { WaitTimeComponent } from './wait-time.component';

interface Inputs {
  status: TicketStatus;
  waitingMinutes: number | null;
  slaMinutes: number;
  lastReplyAt: string | null;
  updatedAt: string;
  format?: 'list' | 'detail';
}

// Las fechas se arman en hora local, así el resultado no depende de la zona de la máquina.
const local = (year: number, month: number, day: number, hour = 11, minute = 2) =>
  new Date(year, month - 1, day, hour, minute).toISOString();

const BASE: Inputs = {
  status: 'Abierto',
  waitingMinutes: 12,
  slaMinutes: 60,
  lastReplyAt: local(2026, 12, 24, 9),
  updatedAt: local(2026, 12, 24, 9),
};

describe('WaitTimeComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 24, 15, 0));
  });
  afterEach(() => vi.useRealTimers());

  async function render(inputs: Partial<Inputs> = {}) {
    const fixture = TestBed.createComponent(WaitTimeComponent);
    for (const [name, value] of Object.entries({ ...BASE, ...inputs })) {
      fixture.componentRef.setInput(name, value);
    }
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    // El salto de línea del template deja un espacio antes del texto oculto de "por vencer".
    const text = el.textContent
      ?.replace(/\s+/g, ' ')
      .replace(' , por vencer', ', por vencer')
      .trim();
    const bar = el.querySelector<HTMLElement>('.bar');
    const level = el.classList.contains('late')
      ? 'late'
      : el.classList.contains('warn')
        ? 'warn'
        : 'normal';
    return { el, text, bar, level, width: bar?.style.getPropertyValue('--f') };
  }

  const levels: [number, string, string][] = [
    [74, 'normal', 'hace 1 h 14'],
    [75, 'warn', 'hace 1 h 15, por vencer'],
    [80, 'warn', 'hace 1 h 20, por vencer'],
    [99, 'warn', 'hace 1 h 39, por vencer'],
    [100, 'late', 'hace 1 h 40, vencido'],
  ];

  for (const [percent, level, text] of levels) {
    it(`${percent} % del plazo: nivel ${level}`, async () => {
      const view = await render({ waitingMinutes: percent, slaMinutes: 100 });
      expect(view.level).toBe(level);
      expect(view.text).toBe(text);
      expect(view.width).toBe(`${percent}%`);
    });
  }

  it('pasado el plazo topea la barrita en 100 %', async () => {
    const view = await render({ waitingMinutes: 500 });
    expect(view.width).toBe('100%');
    expect(view.level).toBe('late');
  });

  it('"por vencer" es solo para lectores de pantalla y la barrita es decorativa', async () => {
    const view = await render({ waitingMinutes: 48 });
    expect(view.el.querySelector('.sr-only')?.textContent).toBe(', por vencer');
    expect(view.bar?.getAttribute('aria-hidden')).toBe('true');
  });

  it('sin respuesta previa dice "sin respuesta", también vencido', async () => {
    expect((await render({ lastReplyAt: null })).text).toBe('sin respuesta');
    const late = await render({ lastReplyAt: null, waitingMinutes: 60 });
    expect(late.text).toBe('sin respuesta, vencido');
  });

  it('con 0 minutos muestra "hace 0 min" y la barrita vacía', async () => {
    const view = await render({ waitingMinutes: 0 });
    expect(view.text).toBe('hace 0 min');
    expect(view.width).toBe('0%');
  });

  const durations: [number, string][] = [
    [12, '12 min'],
    [59, '59 min'],
    [60, '1 h'],
    [70, '1 h 10'],
    [119, '1 h 59'],
    [120, '2 h'],
    [1439, '23 h'],
    [1440, '1 día'],
    [1500, '1 día'],
    [2160, '2 días'],
    [4300, '3 días'],
  ];

  for (const [minutes, expected] of durations) {
    it(`escribe ${minutes} minutos como "${expected}"`, async () => {
      const view = await render({ waitingMinutes: minutes, slaMinutes: 10000 });
      expect(view.text).toBe(`hace ${expected}`);
    });
  }

  it('en formato detalle compara la espera con el plazo', async () => {
    expect((await render({ format: 'detail' })).text).toBe('12 min de 1 h');
    const late = await render({ format: 'detail', waitingMinutes: 4400, slaMinutes: 4320 });
    expect(late.text).toBe('3 días de 3 días, vencido');
    const noReply = await render({ format: 'detail', lastReplyAt: null });
    expect(noReply.text).toBe('12 min de 1 h');
  });

  const dates: [string, string, string][] = [
    ['de hoy', local(2026, 12, 24), 'hoy 11:02'],
    ['de ayer', local(2026, 12, 23), 'ayer 11:02'],
    ['de ayer a más de 24 horas', local(2026, 12, 23, 0, 5), 'ayer 00:05'],
    ['de anteayer', local(2026, 12, 22, 23, 59), '22 dic'],
    ['más vieja', local(2026, 12, 14), '14 dic'],
    ['de otro año', local(2025, 12, 14), '14 dic 2025'],
  ];

  for (const status of ['Resuelto', 'Cerrado'] as const) {
    for (const [name, updatedAt, expected] of dates) {
      it(`${status}, fecha ${name}: solo "${expected}"`, async () => {
        // Espera de sobra para vencer: en un inactivo no debe contar.
        const view = await render({ status, updatedAt, waitingMinutes: 500, format: 'detail' });
        expect(view.text).toBe(expected);
        expect(view.bar).toBeNull();
        expect(view.level).toBe('normal');
      });
    }
  }
});

import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ApiError } from '../../core/http/api-error';
import { stubDialog } from '../../shared/dialog.testing';
import { ToastService } from '../../shared/toast.service';
import { UserFormComponent } from './user-form.component';
import { CreateUserRequest, UpdateUserRequest, UserItem, UsersService } from './users.service';

const user = (patch: Partial<UserItem> = {}): UserItem => ({
  id: 4,
  name: 'Tomás Rinaldi',
  email: 'tomas@ticketdesk.test',
  role: 'Tecnico',
  company: null,
  isActive: true,
  lastLoginAt: null,
  ...patch,
});

const PASSWORD = '  clave con espacios  ';

describe('UserFormComponent', () => {
  let reply: Subject<UserItem>;
  let calls: { id?: number; body: CreateUserRequest | UpdateUserRequest }[];
  const users = {
    create: (body: CreateUserRequest) => {
      calls.push({ body });
      return (reply = new Subject<UserItem>());
    },
    update: (id: number, body: UpdateUserRequest) => {
      calls.push({ id, body });
      return (reply = new Subject<UserItem>());
    },
  };

  const deactivated: number[] = [];
  let removal: Subject<void>;
  Object.assign(users, {
    deactivate: (id: number) => {
      deactivated.push(id);
      return (removal = new Subject<void>());
    },
  });

  const resets: { id: number; password: string }[] = [];
  let resetReply: Subject<void>;
  Object.assign(users, {
    resetPassword: (id: number, password: string) => {
      resets.push({ id, password });
      return (resetReply = new Subject<void>());
    },
  });

  beforeAll(stubDialog);
  beforeEach(() => {
    deactivated.splice(0);
    resets.splice(0);
  });

  async function render(edited: UserItem | null = null, self = false) {
    calls = [];
    TestBed.configureTestingModule({ providers: [{ provide: UsersService, useValue: users }] });
    const fixture = TestBed.createComponent(UserFormComponent);
    fixture.componentRef.setInput('user', edited);
    fixture.componentRef.setInput('self', self);
    let done = 0;
    fixture.componentInstance.done.subscribe(() => done++);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    const stable = () => fixture.whenStable();
    await stable();
    const get = <T extends HTMLElement = HTMLInputElement>(selector: string) =>
      el.querySelector<T>(selector)!;
    const write = async (field: string, value: string) => {
      const control = get<HTMLInputElement>(`#u-${field}`);
      control.value = value;
      control.dispatchEvent(new Event(field === 'role' ? 'change' : 'input'));
      await stable();
    };
    const submit = async () => {
      get<HTMLButtonElement>('.btn-primary').click();
      await stable();
    };
    const fill = async (company = 'Transportes Ribera') => {
      await write('name', '  Ana Ríos  ');
      await write('email', ' ana@ticketdesk.test ');
      await write('password', PASSWORD);
      await write('company', company);
    };
    const errors = () =>
      Array.from(el.querySelectorAll('.error-text'), (node) => node.textContent!.trim());
    const fail = async (error: ApiError) => {
      reply.error(error);
      await stable();
    };
    const component = fixture.componentInstance;
    const counters = { done: () => done };
    return { el, get, write, fill, submit, errors, fail, stable, component, ...counters, fixture };
  }

  afterEach(() => document.body.replaceChildren());

  it('el alta pide contraseña, no ofrece "activo" y pone el foco en el título', async () => {
    const { el, get } = await render();

    expect(get('h2').textContent).toBe('Nuevo usuario');
    expect(document.activeElement).toBe(get('h2'));
    expect(get('#u-password').getAttribute('autocomplete')).toBe('new-password');
    expect(el.textContent).toContain('Al menos 10 caracteres.');
    expect(el.textContent).not.toContain('Usuario activo');
    expect(el.querySelector('.panel-foot .btn-danger')).toBeNull();
    expect(get<HTMLButtonElement>('.btn-primary').textContent!.trim()).toBe('Crear usuario');
  });

  it('no envía inválido y lleva el foco al primer error', async () => {
    const { get, write, submit, errors } = await render();
    await write('password', 'corta');

    await submit();

    expect(calls).toEqual([]);
    expect(errors()).toEqual([
      'Escribí un nombre de al menos 2 caracteres.',
      'Escribí un email válido.',
      'La contraseña tiene que tener entre 10 y 128 caracteres.',
      'Escribí la empresa del cliente.',
    ]);
    expect(document.activeElement).toBe(get('#u-name'));
  });

  it('aplica los límites del back sobre el texto recortado', async () => {
    const { fill, write, submit, errors } = await render();
    await fill('x'.repeat(101));
    await write('name', ' a ');
    await write('password', 'x'.repeat(129));

    await submit();

    expect(calls).toEqual([]);
    expect(errors()).toEqual([
      'Escribí un nombre de al menos 2 caracteres.',
      'La contraseña tiene que tener entre 10 y 128 caracteres.',
      'La empresa puede tener hasta 100 caracteres.',
    ]);
  });

  it('crea con los textos recortados y la contraseña sin recortar, y la olvida', async () => {
    const { get, fill, submit, stable, done } = await render();
    await fill(' Transportes Ribera ');

    await submit();
    await submit();

    expect(calls).toEqual([
      {
        body: {
          name: 'Ana Ríos',
          email: 'ana@ticketdesk.test',
          role: 'Cliente',
          company: 'Transportes Ribera',
          password: PASSWORD,
        },
      },
    ]);
    reply.next(user());
    await stable();
    expect(done()).toBe(1);
    expect(get('#u-password').value).toBe('');
    expect(TestBed.inject(ToastService).message()?.text).toBe('Usuario creado');
  });

  it('cerrar borra la contraseña escrita', async () => {
    const { fill, component, fixture } = await render();
    await fill();
    expect(component.dirty()).toBe(true);
    const form = component['form'];

    fixture.destroy();

    expect(form.controls.password.value).toBe('');
  });

  it('la empresa solo se habilita y se manda para un cliente', async () => {
    const { get, fill, write, submit } = await render();
    await fill();

    await write('role', 'Tecnico');
    expect(get('#u-company').disabled).toBe(true);
    expect(get('#u-company').value).toBe('');
    expect(get('#u-company').placeholder).toBe('Solo para clientes');
    await submit();

    expect('company' in calls[0].body).toBe(false);
  });

  it('la edición precarga, manda el id y no manda contraseña', async () => {
    const { el, get, submit, stable, component } = await render(
      user({ role: 'Cliente', company: 'Agrovial', isActive: false }),
    );
    expect(get('h2').textContent).toBe('Editar usuario');
    expect(el.querySelector('#u-password')).toBeNull();
    expect(get('#u-company').value).toBe('Agrovial');
    expect(get('.check input').checked).toBe(false);
    expect(component.dirty()).toBe(false);

    get('.check input').click();
    await stable();
    expect(component.dirty()).toBe(true);
    await submit();

    expect(calls).toEqual([
      {
        id: 4,
        body: {
          name: 'Tomás Rinaldi',
          email: 'tomas@ticketdesk.test',
          role: 'Cliente',
          company: 'Agrovial',
          isActive: true,
        },
      },
    ]);
    reply.next(user());
    await stable();
    expect(TestBed.inject(ToastService).message()?.text).toBe('Cambios guardados');
  });

  it('volver al rol anterior recupera la empresa guardada', async () => {
    const { write, get, component } = await render(user({ role: 'Cliente', company: 'Agrovial' }));

    await write('role', 'Admin');
    await write('role', 'Cliente');

    expect(get('#u-company').value).toBe('Agrovial');
    expect(component.dirty()).toBe(false);
  });

  it('cambiar de rol y volver conserva la empresa escrita', async () => {
    const { write, get } = await render(user({ role: 'Cliente', company: 'Agrovial' }));
    await write('company', 'Ribera');

    await write('role', 'Tecnico');
    await write('role', 'Admin');
    await write('role', 'Cliente');

    expect(get('#u-company').value).toBe('Ribera');
  });

  it('el propio admin no puede quitarse el rol ni desactivarse', async () => {
    const { el, get, submit } = await render(user({ role: 'Admin' }), true);

    expect(get<HTMLSelectElement>('#u-role').disabled).toBe(true);
    expect(get('.check input').disabled).toBe(true);
    expect(el.textContent).toContain('No podés desactivarte ni quitarte el rol de admin.');
    await submit();

    expect(calls[0].body).toMatchObject({ role: 'Admin', isActive: true });
  });

  it('email repetido: el error va al campo, con foco, sin borrar nada', async () => {
    const { get, fill, submit, fail, errors, el, done } = await render();
    await fill();
    await submit();

    await fail(new ApiError(409, 'Ya existe un usuario con ese email.', {}, 'duplicate_email'));

    expect(errors()).toEqual(['Ya existe un usuario con ese email.']);
    expect(document.activeElement).toBe(get('#u-email'));
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(get('#u-password').value).toBe(PASSWORD);
    expect(get<HTMLButtonElement>('.btn-primary').disabled).toBe(false);
    expect(done()).toBe(0);
  });

  it('un 409 sin código va a la alerta, no al email', async () => {
    const { fill, submit, fail, errors, el } = await render();
    await fill();
    await submit();

    await fail(new ApiError(409, 'Conflicto.'));

    expect(errors()).toEqual([]);
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Conflicto.');
  });

  it('el 409 del último admin va a la alerta aunque la fila esté vieja', async () => {
    const { submit, fail, errors, get } = await render(user({ role: 'Tecnico' }));
    await submit();

    await fail(new ApiError(409, 'Tiene que quedar al menos un admin activo.', {}, 'last_admin'));

    expect(errors()).toEqual([]);
    expect(get('[role="alert"]').textContent).toContain('al menos un admin activo');
  });

  it('el 409 del último admin va a la alerta', async () => {
    const { write, submit, fail, errors, get } = await render(user({ role: 'Admin' }));
    await write('role', 'Tecnico');
    await submit();

    await fail(new ApiError(409, 'Tiene que quedar al menos un admin activo.', {}, 'last_admin'));

    expect(errors()).toEqual([]);
    expect(get('[role="alert"]').textContent).toContain('al menos un admin activo');
    expect(document.activeElement).toBe(get('[role="alert"]'));
  });

  it('email repetido al editar a otro admin sin quitarle nada: va al campo', async () => {
    const { submit, fail, errors, el } = await render(user({ role: 'Admin' }));
    await submit();

    await fail(new ApiError(409, 'Ya existe un usuario con ese email.', {}, 'duplicate_email'));

    expect(errors()).toEqual(['Ya existe un usuario con ese email.']);
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('un error de validación va a su campo y cualquier otro, a la alerta', async () => {
    const { fill, submit, fail, errors, el } = await render();
    await fill();
    await submit();

    await fail(new ApiError(400, 'Revisá los datos ingresados.', { email: ['x'] }));
    expect(errors()).toEqual(['Escribí un email válido.']);

    await fill();
    await submit();
    await fail(new ApiError(403, 'Tu usuario ya no es un admin activo.'));
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('ya no es un admin activo');
  });

  it('si la pantalla ya no está, el aviso llega igual y no emite nada', async () => {
    const { fill, submit, fixture, done } = await render();
    await fill();
    await submit();

    fixture.destroy();
    reply.next(user());

    expect(TestBed.inject(ToastService).message()?.text).toBe('Usuario creado');
    expect(done()).toBe(0);
  });

  const button = (el: HTMLElement, label: string) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim() === label)!;

  it('desactivar pide confirmación; "Mantener activo" no hace nada', async () => {
    const { el, get } = await render(user());
    button(el, 'Desactivar usuario').click();

    expect(get('dialog h2').textContent).toBe('¿Desactivar a Tomás Rinaldi?');
    expect(get('dialog p').textContent).toBe('No va a poder ingresar. Sus tickets no cambian.');
    button(el, 'Mantener activo').click();

    expect(deactivated).toEqual([]);
  });

  it('al confirmar desactiva, avisa y termina', async () => {
    const { el, get, stable, done } = await render(user());
    button(el, 'Desactivar usuario').click();

    get<HTMLButtonElement>('.btn-danger-solid').click();
    removal.next();
    await stable();

    expect(deactivated).toEqual([4]);
    expect(done()).toBe(1);
    expect(TestBed.inject(ToastService).message()?.text).toBe('Usuario desactivado');
  });

  it('si la baja falla, el mensaje va a la alerta', async () => {
    const { el, get, stable, done } = await render(user({ role: 'Admin' }));
    button(el, 'Desactivar usuario').click();

    get<HTMLButtonElement>('.btn-danger-solid').click();
    removal.error(new ApiError(409, 'Tiene que quedar al menos un admin activo.'));
    await stable();

    expect(get('[role="alert"]').textContent).toContain('al menos un admin activo');
    expect(done()).toBe(0);
  });

  for (const [name, edited, self] of [
    ['al propio admin', user({ role: 'Admin' }), true],
    ['a un usuario inactivo', user({ isActive: false }), false],
  ] as const) {
    it(`no ofrece desactivar ${name}`, async () => {
      const { el } = await render(edited, self);
      expect(el.querySelector('.panel-foot .btn-danger')).toBeNull();
    });
  }

  it('anuncia los obligatorios; la empresa, solo para un cliente', async () => {
    const { el, get, write } = await render();
    const required = () => Array.from(el.querySelectorAll('[aria-required="true"]'), (n) => n.id);
    expect(el.querySelector('[required]')).toBeNull();
    expect(required()).toEqual(['u-name', 'u-email', 'u-password', 'u-role', 'u-company']);

    await write('role', 'Tecnico');

    expect(get('#u-company').hasAttribute('aria-required')).toBe(false);
  });

  describe('restablecer contraseña', () => {
    async function open(edited = user()) {
      const form = await render(edited);
      const input = () => form.get('#u-new-password');
      const reset = () => button(form.el, 'Restablecer contraseña');
      const type = async (value: string) => {
        input().value = value;
        input().dispatchEvent(new Event('input'));
        await form.stable();
      };
      const press = async () => {
        reset().click();
        await form.stable();
      };
      return { ...form, input, reset, type, press };
    }

    it('no está en el alta ni en la propia cuenta', async () => {
      const { el } = await render();
      expect(el.querySelector('#u-new-password')).toBeNull();
      TestBed.resetTestingModule();

      const own = await render(user({ role: 'Admin' }), true);
      expect(own.el.querySelector('#u-new-password')).toBeNull();
      expect(own.el.textContent).not.toContain('Restablecer contraseña');
    });

    it('tiene label, hint y autocomplete de contraseña nueva', async () => {
      const { el, input } = await open();

      expect(el.querySelector('label[for="u-new-password"]')!.textContent).toBe('Contraseña nueva');
      expect(input().type).toBe('password');
      expect(input().getAttribute('autocomplete')).toBe('new-password');
      expect(input().getAttribute('aria-describedby')).toBe('u-new-password-hint');
      expect(el.querySelector('form form')).toBeNull();
    });

    it('vacía, corta o larga: no envía y marca el campo', async () => {
      const { input, type, press, errors } = await open();
      for (const value of ['', 'corta', 'x'.repeat(129)]) {
        await type(value);
        await press();

        expect(errors()).toEqual(['La contraseña tiene que tener entre 10 y 128 caracteres.']);
        expect(input().getAttribute('aria-invalid')).toBe('true');
        expect(input().getAttribute('aria-describedby')).toBe('u-new-password-err');
        expect(document.activeElement).toBe(input());
      }
      expect(resets).toEqual([]);
    });

    it('manda solo la contraseña, avisa, la borra y no cierra ni pierde cambios', async () => {
      const { get, write, type, press, input, stable, done, component } = await open();
      await write('name', 'Otro Nombre');
      await type(PASSWORD);

      await press();
      resetReply.next();
      await stable();

      expect(resets).toEqual([{ id: 4, password: PASSWORD }]);
      expect(calls).toEqual([]);
      expect(input().value).toBe('');
      expect(get('#u-name').value).toBe('Otro Nombre');
      expect(done()).toBe(0);
      expect(component.dirty()).toBe(true);
      expect(TestBed.inject(ToastService).message()?.text).toBe('Contraseña restablecida');
    });

    it('lo escrito cuenta como sin guardar hasta restablecer', async () => {
      const { type, press, stable, component } = await open();
      await type(PASSWORD);
      expect(component.dirty()).toBe(true);

      await press();
      resetReply.next();
      await stable();

      expect(component.dirty()).toBe(false);
    });

    const UNSAVED = 'Restablecé la contraseña o borrala antes de guardar.';

    it('vacía no bloquea guardar, y guardar no la manda', async () => {
      const { submit, input, errors } = await open();
      // El clic en guardar le saca el foco: vacía no se marca.
      input().dispatchEvent(new Event('blur'));

      await submit();

      expect(errors()).toEqual([]);
      expect(calls).toHaveLength(1);
      expect('password' in calls[0].body).toBe(false);
      expect(resets).toEqual([]);
    });

    it('con algo escrito no guarda: marca el campo y le da el foco', async () => {
      for (const value of [PASSWORD, 'corta']) {
        const { submit, type, input, errors, done } = await open();
        await type(value);

        await submit();

        expect(calls).toEqual([]);
        expect(resets).toEqual([]);
        expect(errors()).toEqual([UNSAVED]);
        expect(input().getAttribute('aria-invalid')).toBe('true');
        expect(input().getAttribute('aria-describedby')).toBe('u-new-password-err');
        expect(document.activeElement).toBe(input());
        expect(input().value).toBe(value);
        expect(done()).toBe(0);
        TestBed.resetTestingModule();
        document.body.replaceChildren();
      }
    });

    it('con otro campo inválido marca los dos y el foco va al primero', async () => {
      const { submit, type, write, get, errors } = await open();
      await write('name', '');
      await type(PASSWORD);

      await submit();

      expect(calls).toEqual([]);
      expect(errors()).toEqual(['Escribí un nombre de al menos 2 caracteres.', UNSAVED]);
      expect(document.activeElement).toBe(get('#u-name'));
    });

    it('al borrarla el aviso se va y guardar funciona', async () => {
      const { submit, type, input, errors } = await open();
      await type(PASSWORD);
      await submit();

      await type('');

      expect(errors()).toEqual([]);
      expect(input().getAttribute('aria-invalid')).toBe('false');
      await submit();
      expect(calls).toHaveLength(1);
    });

    it('al restablecerla el aviso se va y guardar funciona', async () => {
      const { submit, type, press, stable, errors } = await open();
      await type(PASSWORD);
      await submit();

      await press();
      resetReply.next();
      await stable();

      expect(resets).toEqual([{ id: 4, password: PASSWORD }]);
      expect(errors()).toEqual([]);
      await submit();
      expect(calls).toHaveLength(1);
    });

    it('el aviso no tapa el error propio al restablecer', async () => {
      const { submit, type, press, errors } = await open();
      await type('corta');
      await submit();

      await press();

      expect(errors()).toEqual(['La contraseña tiene que tener entre 10 y 128 caracteres.']);
      expect(resets).toEqual([]);
    });

    it('Enter restablece y no guarda el formulario', async () => {
      const { input, type, stable } = await open();
      await type(PASSWORD);
      const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });

      input().dispatchEvent(enter);
      await stable();

      expect(enter.defaultPrevented).toBe(true);
      expect(resets).toEqual([{ id: 4, password: PASSWORD }]);
      expect(calls).toEqual([]);
    });

    it('doble clic: un solo pedido y los dos botones deshabilitados', async () => {
      const { get, type, press, reset, submit } = await open();
      await type(PASSWORD);

      await press();
      const pending = get<HTMLButtonElement>('.reset .btn');
      pending.click();
      await submit();

      expect(resets).toHaveLength(1);
      expect(calls).toEqual([]);
      expect(pending.disabled).toBe(true);
      expect(pending.textContent!.trim()).toBe('Restableciendo…');
      expect(get<HTMLButtonElement>('.btn-primary').disabled).toBe(true);
      expect(get('.btn-primary').textContent!.trim()).toBe('Guardar cambios');
      expect(reset()).toBeUndefined();
    });

    it('mientras se guarda no se puede restablecer', async () => {
      const { type, submit, reset } = await open();
      await submit();
      await type(PASSWORD);

      expect(reset().disabled).toBe(true);
    });

    it('un error de validación va al campo, con foco', async () => {
      const { type, press, input, errors, stable, el } = await open();
      await type(PASSWORD);
      await press();

      resetReply.error(new ApiError(400, 'Revisá los datos ingresados.', { password: ['x'] }));
      await stable();

      expect(errors()).toEqual(['La contraseña tiene que tener entre 10 y 128 caracteres.']);
      expect(document.activeElement).toBe(input());
      expect(el.querySelector('[role="alert"]')).toBeNull();
      expect(input().value).toBe(PASSWORD);
    });

    it('cualquier otro error va a la alerta con su título', async () => {
      const { type, press, reset, stable, get } = await open();
      await type(PASSWORD);
      await press();

      resetReply.error(new ApiError(403, 'Tu usuario ya no es un admin activo.'));
      await stable();

      expect(get('[role="alert"] b').textContent).toBe('No pudimos restablecer la contraseña');
      expect(get('[role="alert"] span').textContent).toBe('Tu usuario ya no es un admin activo.');
      expect(document.activeElement).toBe(get('[role="alert"]'));
      expect(reset().disabled).toBe(false);
    });

    it('cerrar el panel borra la contraseña', async () => {
      const { type, component, fixture } = await open();
      await type(PASSWORD);
      const control = component['newPassword'];

      fixture.destroy();

      expect(control.value).toBe('');
    });
  });
});

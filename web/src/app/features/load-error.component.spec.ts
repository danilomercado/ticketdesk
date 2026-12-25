import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ASSIGN_LOCATION, LoadErrorComponent } from './load-error.component';

describe('LoadErrorComponent', () => {
  it('tiene el título de la pantalla como h1, dentro de la alerta', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ASSIGN_LOCATION, useValue: () => undefined }],
    });
    const fixture = TestBed.createComponent(LoadErrorComponent);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('[role="alert"] h1')?.textContent).toBe(
      'No pudimos cargar la pantalla',
    );
  });
});

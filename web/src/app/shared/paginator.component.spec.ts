import { TestBed } from '@angular/core/testing';
import { PaginatorComponent } from './paginator.component';

describe('PaginatorComponent', () => {
  async function render(page: number, total: number | null) {
    const fixture = TestBed.createComponent(PaginatorComponent);
    fixture.componentRef.setInput('page', page);
    fixture.componentRef.setInput('pageSize', 10);
    fixture.componentRef.setInput('total', total);
    const pages: number[] = [];
    fixture.componentInstance.pageChange.subscribe((next) => pages.push(next));
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const [previous, next] = Array.from(el.querySelectorAll('button'));
    const click = () => {
      previous.click();
      next.click();
    };
    const range = () => el.querySelector('.num')!.textContent;
    const off = () => [previous, next].map((b) => b.getAttribute('aria-disabled') === 'true');
    return { previous, next, click, range, off, pages };
  }

  for (const [page, total, range, off, pages] of [
    [1, 25, '1–10 de 25', [true, false], [2]],
    [2, 25, '11–20 de 25', [false, false], [1, 3]],
    [3, 25, '21–25 de 25', [false, true], [2]],
    [1, 10, '1–10 de 10', [true, true], []],
    [1, 0, '0–0 de 0', [true, true], []],
    [1, null, '', [true, true], []],
  ] as const) {
    it(`página ${page} de ${total}: "${range}" y solo pide páginas que existen`, async () => {
      const view = await render(page, total);
      expect(view.range()).toBe(range);
      expect(view.off()).toEqual(off);
      view.click();
      expect(view.pages).toEqual(pages);
      // Sin el atributo disabled: el botón puede seguir enfocado.
      expect(view.previous.disabled || view.next.disabled).toBe(false);
    });
  }
});

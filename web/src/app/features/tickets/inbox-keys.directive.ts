import { Directive, inject, output } from '@angular/core';
import { ShortcutsService } from '../../shared/shortcuts.service';

export type InboxKey = 'next' | 'previous' | 'assign' | 'status' | 'reply' | 'search';

const KEYS: Record<string, InboxKey> = {
  j: 'next',
  k: 'previous',
  a: 'assign',
  e: 'status',
  r: 'reply',
  '/': 'search',
};

/** Atajos de la bandeja. Se escuchan en todo el documento y se ignoran cuando la tecla es de otro. */
@Directive({
  selector: '[appInboxKeys]',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class InboxKeysDirective {
  readonly inboxKey = output<InboxKey>();
  private readonly shortcuts = inject(ShortcutsService);

  protected onKey(event: KeyboardEvent): void {
    if (!this.shortcuts.enabled()) return;
    const name = event.key.toLowerCase();
    if (!Object.hasOwn(KEYS, name) || event.defaultPrevented) return;
    const key = KEYS[name];
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    // Mantener apretado solo sirve para moverse.
    if (event.repeat && key !== 'next' && key !== 'previous') return;
    const target = event.target as Partial<Element>;
    if (target.closest?.('input, textarea, select, [contenteditable]')) return;
    // Con un menú o un diálogo abierto, las teclas son suyas.
    if (document.querySelector('dialog[open], [aria-expanded="true"]')) return;
    event.preventDefault();
    this.inboxKey.emit(key);
  }
}

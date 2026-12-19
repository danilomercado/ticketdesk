/* Prototipo de diseño: arma el shell (riel + barra mobile) y deja datos de prueba.
   En Angular esto será el layout (core/layout) con <router-outlet>. Todo dato es inventado. */
const ICONS = {
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  sort: '<path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  searchx: '<path d="m13.5 8.5-5 5"/><path d="m8.5 8.5 5 5"/><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  menu: '<line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  userplus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/>',
};
const icon = (n, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

const BRAND = `<svg class="brand-mark" viewBox="0 0 26 26" aria-hidden="true">
  <rect width="26" height="26" rx="6" fill="#a9cfc3"/>
  <g fill="#0f3a32"><rect x="6" y="15" width="1.6" height="5" rx=".8"/><rect x="10" y="15" width="1.6" height="5" rx=".8"/>
  <rect x="14" y="7" width="4" height="13" rx="1"/><rect x="20" y="15" width="1.6" height="5" rx=".8" opacity=".5"/></g></svg>`;

const ROLES = {
  tecnico: { name: 'Lucía Ferreyra', initials: 'LF', label: 'Técnica' },
  admin: { name: 'Martín Acosta', initials: 'MA', label: 'Admin' },
  cliente: { name: 'Pablo Giménez', initials: 'PG', label: 'Cliente' },
};
const NAV = {
  tecnico: [['tickets', 'tickets.html', 'ticket', 'Tickets', 42], ['nuevo', 'ticket-form.html', 'plus', 'Nuevo ticket']],
  cliente: [['tickets', 'tickets.html', 'ticket', 'Mis tickets', 6], ['nuevo', 'ticket-form.html', 'plus', 'Nuevo ticket']],
  admin: [['dashboard', 'dashboard.html', 'dashboard', 'Tablero'], ['tickets', 'tickets.html', 'ticket', 'Tickets', 118], ['usuarios', 'usuarios.html', 'users', 'Usuarios']],
};

function renderShell() {
  const { role = 'tecnico', page } = document.body.dataset;
  const me = ROLES[role];
  const links = NAV[role].map(([id, href, ic, label, n]) =>
    `<a href="${href}" ${id === page ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span>${n ? `<span class="count">${n}</span>` : ''}</a>`).join('');
  const rail = `<aside class="rail" aria-label="Navegación principal">
      <div class="brand">${BRAND}<span>TicketDesk</span></div>
      <nav class="nav"><div class="nav-label">${role === 'admin' ? 'Administración' : 'Trabajo'}</div>${links}</nav>
      <div class="rail-foot"><span class="avatar">${me.initials}</span>
        <div class="who"><strong>${me.name}</strong><span>${me.label}</span></div>
        <a class="btn btn-ghost btn-icon" href="login.html" aria-label="Cerrar sesión" style="margin-left:auto;color:inherit">${icon('logout')}</a></div>
    </aside>`;
  const topbar = `<header class="topbar"><div class="brand">${BRAND}<span>TicketDesk</span></div><span class="avatar sm" aria-label="${me.name}">${me.initials}</span></header>`;
  const tabbar = `<nav class="tabbar" style="--tabs:${NAV[role].length}" aria-label="Navegación">${NAV[role].map(([id, href, ic, label]) =>
    `<a href="${href}" ${id === page ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`).join('')}</nav>`;
  const main = document.querySelector('main');
  const shell = document.createElement('div');
  shell.className = 'shell';
  shell.innerHTML = rail;
  const col = document.createElement('div');
  col.innerHTML = topbar;
  main.replaceWith(shell);
  col.append(main);
  shell.append(col);
  document.body.insertAdjacentHTML('beforeend', tabbar);
}

/* Estados y prioridades: un único mapa, como tendrá el front (shared/ticket-meta.ts) */
const STATES = [
  ['abierto', 'Abierto'], ['progreso', 'En progreso'], ['espera', 'En espera'], ['resuelto', 'Resuelto'], ['cerrado', 'Cerrado'],
];
const PRIOS = { baja: 'Baja', media: 'Media', alta: 'Alta', critica: 'Crítica' };

function status(s) {
  const i = STATES.findIndex(([k]) => k === s);
  const ticks = STATES.map((_, j) => `<i class="${j < i ? 'on' : ''}${j === i ? ' now' : ''}"></i>`).join('');
  return `<span class="status" data-s="${s}"><span class="tab-ruler" aria-hidden="true">${ticks}</span>${STATES[i][1]}</span>`;
}
function prio(p) {
  return `<span class="prio" data-p="${p}"><span class="prio-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>${PRIOS[p]}</span>`;
}
function system(code, name) {
  return `<span class="system"><span class="system-code">${code}</span>${name}</span>`;
}

const TICKETS = [
  [1287, 'La factura electrónica rechaza CUIT con guiones', 'FACT', 'Facturación', 'critica', 'progreso', 'Lucía Ferreyra', 'LF', 'hace 12 min', 'Distribuidora Paraná Sur'],
  [1286, 'No exporta el libro IVA ventas a Excel', 'FACT', 'Facturación', 'alta', 'abierto', null, null, 'hace 40 min', 'Cooperativa Agrovial'],
  [1284, 'Error 500 al aprobar vacaciones de más de 14 días', 'RRHH', 'Legajos', 'alta', 'espera', 'Tomás Rinaldi', 'TR', 'hace 2 h', 'Transportes Ribera'],
  [1281, 'Agregar filtro por depósito en el reporte de stock', 'STK', 'Stock y depósitos', 'media', 'progreso', 'Lucía Ferreyra', 'LF', 'hace 5 h', 'Distribuidora Paraná Sur'],
  [1279, 'El portal no envía el mail de recuperación de clave', 'PORT', 'Portal de clientes', 'critica', 'abierto', 'Tomás Rinaldi', 'TR', 'ayer 18:20', 'Cooperativa Agrovial'],
  [1275, 'Redondeo de centavos en conciliación bancaria', 'TES', 'Tesorería', 'media', 'resuelto', 'Lucía Ferreyra', 'LF', 'ayer 11:02', 'Transportes Ribera'],
  [1270, 'Cambiar logo en el encabezado de los remitos', 'STK', 'Stock y depósitos', 'baja', 'abierto', null, null, '16 dic', 'Distribuidora Paraná Sur'],
  [1266, 'Lentitud al abrir legajos con más de 200 adjuntos', 'RRHH', 'Legajos', 'alta', 'progreso', 'Sofía Benítez', 'SB', '15 dic', 'Transportes Ribera'],
  [1261, 'Duplica el asiento al anular una orden de pago', 'TES', 'Tesorería', 'critica', 'resuelto', 'Sofía Benítez', 'SB', '14 dic', 'Cooperativa Agrovial'],
  [1258, 'Texto cortado en el comprobante PDF en mobile', 'PORT', 'Portal de clientes', 'baja', 'cerrado', 'Tomás Rinaldi', 'TR', '12 dic', 'Distribuidora Paraná Sur'],
];

function ticketRows(list = TICKETS) {
  return list.map(([id, title, code, sys, p, s, who, ini, when, client]) => `
    <tr class="${p === 'critica' ? 'is-critical' : ''}">
      <td class="c-id"><span class="t-id mono">#${id}</span></td>
      <td class="c-title t-title"><a href="ticket-detail.html">${title}</a><span class="t-sub">${client}</span></td>
      <td class="c-sys">${system(code, sys)}</td>
      <td class="c-prio">${prio(p)}</td>
      <td class="c-status">${status(s)}</td>
      <td class="c-assignee">${who ? `<span class="assignee"><span class="avatar sm">${ini}</span>${who}</span>` : '<span class="unassigned">Sin asignar</span>'}</td>
      <td class="c-date"><span class="t-date">${when}</span></td>
    </tr>`).join('');
}

const LINES = { FACT: 'var(--ln-fact)', RRHH: 'var(--ln-rrhh)', STK: 'var(--ln-stk)', PORT: 'var(--ln-port)', TES: 'var(--ln-tes)' };
function paintLines() {
  document.querySelectorAll('tbody tr, [data-sys]').forEach((el) => {
    const code = el.dataset.sys || el.querySelector('.system-code')?.textContent;
    if (LINES[code]) { el.style.setProperty('--l', LINES[code]); if (code === 'FACT') el.style.setProperty('--l-ink', '#111'); }
  });
  document.querySelectorAll('.system-code').forEach((el) => { const k = el.textContent; if (LINES[k]) { el.style.setProperty('--l', LINES[k]); if (k === 'FACT') el.style.setProperty('--l-ink', '#111'); } });
}
function wireCarriage() {
  document.querySelectorAll('.lines').forEach((g) => g.querySelectorAll('.line').forEach((b, _, all) => b.addEventListener('click', () => all.forEach((x) => x.setAttribute('aria-pressed', String(x === b))))));
  document.querySelectorAll('.carriage').forEach((car) => {
    const stops = [...car.querySelectorAll('.stopbtn')];
    stops.forEach((b, i) => b.addEventListener('click', () => {
      stops.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      car.style.setProperty('--i', i);
    }));
  });
  document.querySelectorAll('.segmented').forEach((g) => g.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    g.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  })));
}
document.addEventListener('DOMContentLoaded', () => {
  if (document.querySelector('main[data-shell]')) renderShell();
  document.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = icon(el.dataset.icon, el.className); });
  document.querySelectorAll('[data-status]').forEach((el) => { el.outerHTML = status(el.dataset.status); });
  document.querySelectorAll('[data-prio]').forEach((el) => { el.outerHTML = prio(el.dataset.prio); });
  document.querySelectorAll('[data-rows]').forEach((el) => { el.innerHTML = ticketRows(); });
  wireCarriage();
  paintLines();
});

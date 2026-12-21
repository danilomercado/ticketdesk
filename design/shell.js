// TicketDesk · prototipo. Datos de prueba, piezas y navegación por rol.
// Ticket: [id, título, código, sistema, prioridad, estado, asignado, iniciales, últimaRespuesta, edadMin, SLAmin, cliente, esperaCliente]
const T = [
  [1291, 'No imprime el remito con más de 40 ítems', 'STK', 'Stock y depósitos', 'alta', 'abierto', null, null, 'sin respuesta', 95, 120, 'Transportes Ribera'],
  [1287, 'La factura electrónica rechaza CUIT con guiones', 'FACT', 'Facturación', 'critica', 'progreso', 'Lucía Ferreyra', 'LF', 'hace 12 min', 12, 60, 'Distribuidora Paraná Sur'],
  [1286, 'No exporta el libro IVA ventas a Excel', 'FACT', 'Facturación', 'alta', 'abierto', null, null, 'sin respuesta', 160, 120, 'Cooperativa Agrovial'],
  [1284, 'Error 500 al aprobar vacaciones de más de 14 días', 'RRHH', 'Legajos', 'alta', 'espera', 'Tomás Rinaldi', 'TR', 'hace 2 h', 130, 480, 'Transportes Ribera'],
  [1281, 'Agregar filtro por depósito en el reporte de stock', 'STK', 'Stock y depósitos', 'media', 'progreso', 'Lucía Ferreyra', 'LF', 'hace 5 h', 300, 1440, 'Distribuidora Paraná Sur'],
  [1279, 'El portal no envía el mail de recuperación de clave', 'PORT', 'Portal de clientes', 'critica', 'abierto', 'Tomás Rinaldi', 'TR', 'hace 1 h 10', 70, 60, 'Cooperativa Agrovial'],
  [1275, 'Redondeo de centavos en conciliación bancaria', 'TES', 'Tesorería', 'media', 'resuelto', 'Lucía Ferreyra', 'LF', 'ayer 11:02', 0, 1440, 'Transportes Ribera'],
  [1270, 'Cambiar logo en el encabezado de los remitos', 'STK', 'Stock y depósitos', 'baja', 'abierto', null, null, 'hace 3 días', 4300, 4320, 'Distribuidora Paraná Sur'],
  [1266, 'Lentitud al abrir legajos con más de 200 adjuntos', 'RRHH', 'Legajos', 'alta', 'progreso', 'Sofía Benítez', 'SB', 'hace 6 h', 360, 480, 'Transportes Ribera'],
  [1261, 'Duplica el asiento al anular una orden de pago', 'TES', 'Tesorería', 'critica', 'resuelto', 'Sofía Benítez', 'SB', '14 dic', 0, 60, 'Cooperativa Agrovial'],
  [1258, 'Texto cortado en el comprobante PDF en mobile', 'PORT', 'Portal de clientes', 'baja', 'cerrado', 'Tomás Rinaldi', 'TR', '12 dic', 0, 4320, 'Distribuidora Paraná Sur'],
  [1255, 'El buscador de clientes no encuentra por razón social', 'FACT', 'Facturación', 'media', 'espera', 'Lucía Ferreyra', 'LF', 'hace 1 día', 1500, 1440, 'Cooperativa Agrovial'],
];
const ST = { abierto: 'Abierto', progreso: 'En progreso', espera: 'En espera', resuelto: 'Resuelto', cerrado: 'Cerrado' };
const PR = { critica: 'Crítica', alta: 'Alta', media: 'Media', baja: 'Baja' };
const st = s => `<span class="st" data-s="${s}">${ST[s]}</span>`;
const pr = p => `<span class="pr" data-p="${p}">${PR[p]}</span>`;
const av = (who, ini) => who ? `<span class="av" title="${who}">${ini}</span>` : `<span class="av none" title="Sin asignar">?</span>`;
function age(last, min, sla, s) {
  if (s === 'resuelto' || s === 'cerrado') return `<span class="age">${last}</span>`;
  const f = Math.min(min / sla, 1), cls = f >= 1 ? 'late' : f >= 0.75 ? 'warn' : '';
  const label = f >= 1 ? 'vencido' : '';
  return `<span class="age ${cls}"><span class="bar" style="--f:${Math.round(f * 100)}%"></span>${last}${label ? ', ' + label : ''}</span>`;
}
const I = {
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  hourglass: '<path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  cols: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

I.logout = '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>';
I.arrowl = '<path d="m15 18-6-6 6-6"/>';
I.arrowr = '<path d="m9 18 6-6-6-6"/>';
I.lock = '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>';
I.edit = '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>';
I.external = '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>';
I.paperclip = '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>';
I.refresh = '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>';
I.searchx = '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M8.5 8.5l5 5M13.5 8.5l-5 5"/>';

const ROLES = {
  cliente: { name: 'Pablo Giménez', ini: 'PG', label: 'Cliente' },
  tecnico: { name: 'Lucía Ferreyra', ini: 'LF', label: 'Técnica' },
  admin: { name: 'Martín Acosta', ini: 'MA', label: 'Admin' },
};
const SYSTEMS = [['FACT', 'FA', 'Facturación', 3], ['RRHH', 'RH', 'Legajos', 2], ['STK', 'ST', 'Stock y depósitos', 3], ['PORT', 'PO', 'Portal de clientes', 1], ['TES', 'TE', 'Tesorería', 0]];
const link = (href, ic, label, n, cur, hot) => `<a href="${href}"${cur ? ' aria-current="page"' : ''}>${ic}<span class="label">${label}</span>${n != null ? `<span class="n${hot ? ' hot' : ''}">${n}</span>` : ''}</a>`;

function nav(role, current) {
  if (role === 'cliente') return `<div class="group"><h2>Mis tickets</h2>
    ${link('tickets.html', icon('list'), 'Abiertos', 3, current === 'mis')}
    ${link('#', icon('hourglass'), 'Esperan mi respuesta', 1)}
    ${link('#', icon('check'), 'Resueltos', 4)}</div>`;
  let h = `<div class="group"><h2>Bandeja</h2>
    ${link('tickets.html', icon('list'), 'Activos del equipo', 11, current === 'activos')}
    ${link('#', icon('user'), 'Asignados a mí', 5)}
    ${link('#', icon('inbox'), 'Sin asignar', 3)}
    ${link('#', icon('clock'), 'Vencidos', 3, false, true)}
    ${link('#', icon('hourglass'), 'Esperando al cliente', 2)}
    ${link('#', icon('check'), 'Resueltos', 2)}</div>
    <div class="group"><h2>Sistemas</h2>${SYSTEMS.map(([c, s, n, k]) => link('#', `<span class="code">${s}</span>`, n, k)).join('')}</div>`;
  if (role === 'admin') h += `<div class="group"><h2>Admin</h2>
    ${link('dashboard.html', icon('grid'), 'Tablero', null, current === 'tablero')}
    ${link('usuarios.html', icon('users'), 'Usuarios', null, current === 'usuarios')}</div>`;
  return h;
}
function tabs(role, current) {
  const t = (href, ic, label, cur) => `<a href="${href}"${cur ? ' aria-current="page"' : ''}>${icon(ic)}${label}</a>`;
  if (role === 'cliente') return t('tickets.html', 'list', 'Mis tickets', current === 'mis') + t('ticket-form.html', 'plus', 'Nuevo', current === 'nuevo');
  let h = t('tickets.html', 'inbox', 'Bandeja', current === 'activos') + t('ticket-form.html', 'plus', 'Nuevo', current === 'nuevo');
  if (role === 'admin') h += t('dashboard.html', 'grid', 'Tablero', current === 'tablero') + t('usuarios.html', 'users', 'Usuarios', current === 'usuarios');
  return h;
}
function shell() {
  const role = document.body.dataset.role, current = document.body.dataset.page, u = ROLES[role];
  const side = document.getElementById('side'), top = document.getElementById('topbar'), tab = document.getElementById('tabbar');
  if (side) side.innerHTML = `<div class="brand"><b>TD</b><span>TicketDesk</span></div>
    <a class="btn btn-primary new" href="ticket-form.html" aria-label="Nuevo ticket">${icon('plus')}<span>Nuevo ticket</span></a>
    ${nav(role, current)}
    <div class="me"><span class="av">${u.ini}</span><div>${u.name}<small>${u.label}</small></div><a class="btn btn-ghost btn-icon" href="login.html" aria-label="Salir">${icon('logout')}</a></div>`;
  if (top) top.innerHTML = `<div class="brand" style="padding:0"><b>TD</b>TicketDesk</div><div class="end"><span class="av" title="${u.name}">${u.ini}</span></div>`;
  if (tab) tab.innerHTML = tabs(role, current);
}
function rows(list, selected, href) {
  return list.map(([id, title, code, sys, p, s, who, ini, last, min, sla, client], i) => `
  <a class="row${i < 2 ? ' unread' : ''}" href="${href || 'ticket-detail.html'}" role="option" aria-selected="${id === selected}">
    ${av(who, ini)}
    <div class="l1"><span class="id">#${id}</span><span class="title">${title}</span></div>
    <div class="r1">${age(last, min, sla, s)}</div>
    <div class="l2"><span class="sys">${code}</span><span class="client">${client}</span></div>
    <div class="r2">${pr(p)}${st(s)}</div>
  </a>`).join('');
}
document.addEventListener('DOMContentLoaded', () => {
  shell();
  document.querySelectorAll('[data-rows]').forEach(el => {
    const mode = el.dataset.rows;
    let list = T.filter(t => t[5] !== 'cerrado');
    if (mode === 'cliente') list = T.filter(t => t[11] === 'Distribuidora Paraná Sur');
    if (mode === 'sample') list = list.slice(0, 5);
    if (mode === 'vencidos') list = list.filter(t => t[9] >= t[10] && t[5] !== 'resuelto');
    el.innerHTML = rows(list, +el.dataset.selected || 0, el.dataset.href);
  });
  document.querySelectorAll('[data-i]').forEach(e => e.outerHTML = icon(e.dataset.i));
  document.querySelectorAll('.seg').forEach(g => g.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); }));
});

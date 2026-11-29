// App del asistente: una sola página (sin dependencias ni build) que se instala
// en el iPhone desde Safari («Agregar a inicio»). Lee y escribe por /api/* con
// la misma cookie del panel. Pantallas: Hoy, Pendientes, Cumpleaños y Preguntar.
// Todo dato que llega del servidor se escapa con esc() antes de entrar al DOM,
// salvo los campos *html, que el servidor ya convierte con htmlDesdeTexto.
const fs = require('fs');
const path = require('path');

let ICONO_PNG = Buffer.alloc(0);
try {
  ICONO_PNG = fs.readFileSync(path.join(__dirname, 'app-icono.png'));
} catch {}

function manifiesto(startUrl = '/app') {
  return {
    name: 'BotWP · Asistente',
    short_name: 'Asistente',
    start_url: startUrl,
    scope: '/',
    display: 'standalone',
    background_color: '#f6f7f5',
    theme_color: '#0b8a5f',
    lang: 'es',
    icons: [{ src: '/icono.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
  };
}

const CSS = `
:root{--bg:#f6f7f5;--card:#fff;--txt:#15191c;--sub:#6b747b;--linea:#e7eae6;--acento:#0b8a5f;--acento2:#e5f4ed;--rojo:#c8372d;--rojo2:#fdeceb;--ambar:#a86400;--ambar2:#fff3df;--azul:#2463c9;--azul2:#e8effc;--sombra:0 1px 2px rgba(20,30,25,.05),0 4px 14px rgba(20,30,25,.04)}
@media (prefers-color-scheme:dark){:root{--bg:#0e1211;--card:#171c1b;--txt:#e9eeec;--sub:#97a29e;--linea:#252d2b;--acento:#3fcf93;--acento2:#12302a;--rojo:#ff7d73;--rojo2:#3a1c1a;--ambar:#f1b350;--ambar2:#372a12;--azul:#79a8ff;--azul2:#16243a;--sombra:none}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;background:var(--bg);color:var(--txt);font:16px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:620px;margin:0 auto;padding:calc(env(safe-area-inset-top) + 18px) 16px calc(env(safe-area-inset-bottom) + 96px)}
h1{font-size:1.7rem;letter-spacing:-.02em;margin:0;font-weight:700}
.fecha{color:var(--sub);font-size:.92rem;margin:2px 0 0}
.titular{margin:14px 0 4px;font-size:1.02rem;line-height:1.45;color:var(--txt)}
.cab{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.icono-btn{border:1px solid var(--linea);background:var(--card);color:var(--txt);border-radius:12px;width:40px;height:40px;font-size:1.05rem;cursor:pointer;flex:none}
.resumen{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 4px}
.pill{font-size:.8rem;font-weight:600;padding:5px 10px;border-radius:999px;background:var(--card);border:1px solid var(--linea);color:var(--sub)}
.pill.rojo{background:var(--rojo2);color:var(--rojo);border-color:transparent}
.pill.verde{background:var(--acento2);color:var(--acento);border-color:transparent}
h2{font-size:.76rem;letter-spacing:.07em;text-transform:uppercase;color:var(--sub);margin:26px 4px 8px;font-weight:650;display:flex;justify-content:space-between}
h2 a{color:var(--acento);text-transform:none;letter-spacing:0;font-size:.82rem;text-decoration:none}
.card{background:var(--card);border:1px solid var(--linea);border-radius:18px;box-shadow:var(--sombra);overflow:hidden}
.vacio{padding:18px;color:var(--sub);font-size:.95rem}
.item{display:flex;gap:12px;padding:13px 14px;border-top:1px solid var(--linea);align-items:flex-start;transition:opacity .25s,transform .25s}
.item:first-child{border-top:none}
.item.sale{opacity:0;transform:translateX(30px)}
.check{width:26px;height:26px;border-radius:50%;border:2px solid var(--linea);flex:none;margin-top:1px;cursor:pointer;background:transparent;display:grid;place-items:center;color:transparent;font-size:.8rem}
.check:active,.check.ok{border-color:var(--acento);background:var(--acento);color:#fff}
.cuerpo{flex:1;min-width:0;cursor:pointer}
.tit{font-weight:560;line-height:1.35;word-wrap:break-word}
.meta{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:4px;font-size:.8rem;color:var(--sub)}
.badge{font-weight:650;font-size:.72rem;padding:2px 7px;border-radius:6px;background:var(--azul2);color:var(--azul)}
.badge.vencido,.badge.hoy{background:var(--rojo2);color:var(--rojo)}
.badge.manana{background:var(--ambar2);color:var(--ambar)}
.acciones{display:none;gap:6px;flex-wrap:wrap;margin-top:10px}
.item.abierto .acciones{display:flex}
.mini{border:1px solid var(--linea);background:var(--bg);color:var(--txt);border-radius:9px;padding:6px 10px;font:inherit;font-size:.82rem;cursor:pointer}
.mini.peligro{color:var(--rojo)}
.mini.on{background:var(--acento2);color:var(--acento);border-color:transparent}
.mini.off{background:var(--rojo2);color:var(--rojo);border-color:transparent}
input[type=date].mini{padding:4px 6px}
.dia{padding:10px 14px 2px;font-size:.78rem;font-weight:650;color:var(--sub)}
.ev{display:flex;gap:12px;padding:8px 14px 10px}
.hora{width:46px;flex:none;font-variant-numeric:tabular-nums;font-weight:600;color:var(--acento);font-size:.9rem}
.cumple{display:flex;align-items:center;gap:10px;padding:12px 14px;border-top:1px solid var(--linea)}
.cumple:first-child{border-top:none}
.cumple .cuerpo{cursor:default}
.html{padding:12px 16px;line-height:1.55;font-size:.95rem;word-wrap:break-word}
.html a{color:var(--acento)}
.nuevo{display:flex;gap:8px;padding:10px;border-bottom:1px solid var(--linea)}
.nuevo input,.buscar,.campo{flex:1;min-width:0;border:1px solid var(--linea);background:var(--bg);color:var(--txt);border-radius:12px;padding:11px 12px;font:inherit}
.btn{border:none;background:var(--acento);color:#fff;border-radius:12px;padding:11px 14px;font:inherit;font-weight:650;cursor:pointer}
@media (prefers-color-scheme:dark){.btn{color:#06120d}}
.seg{display:flex;background:var(--card);border:1px solid var(--linea);border-radius:12px;padding:3px;margin:12px 0}
.seg button{flex:1;border:none;background:transparent;color:var(--sub);font:inherit;font-size:.86rem;font-weight:600;padding:8px 4px;border-radius:9px;cursor:pointer}
.seg button.on{background:var(--acento2);color:var(--acento)}
.chat{display:flex;flex-direction:column;gap:8px;margin-top:12px}
.burbuja{max-width:88%;padding:10px 13px;border-radius:16px;line-height:1.45;word-wrap:break-word;font-size:.96rem}
.burbuja.yo{align-self:flex-end;background:var(--acento);color:#fff;border-bottom-right-radius:5px}
@media (prefers-color-scheme:dark){.burbuja.yo{color:#06120d}}
.burbuja.bot{align-self:flex-start;background:var(--card);border:1px solid var(--linea);border-bottom-left-radius:5px}
.sugerencias{display:flex;gap:6px;flex-wrap:wrap;margin-top:12px}
.preguntar{position:fixed;left:0;right:0;bottom:calc(env(safe-area-inset-bottom) + 64px);padding:8px 16px;background:linear-gradient(transparent,var(--bg) 30%)}
.preguntar form{max-width:620px;margin:0 auto;display:flex;gap:8px}
nav{position:fixed;left:0;right:0;bottom:0;background:color-mix(in srgb,var(--card) 92%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-top:1px solid var(--linea);padding:6px 6px calc(env(safe-area-inset-bottom) + 6px);display:flex;justify-content:center}
nav div{display:flex;max-width:620px;width:100%}
nav button{flex:1;border:none;background:none;color:var(--sub);font:inherit;font-size:.7rem;font-weight:600;padding:4px 0;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:1px;position:relative}
nav button span{font-size:1.3rem;line-height:1.2;filter:grayscale(1);opacity:.7}
nav button.on{color:var(--acento)}
nav button.on span{filter:none;opacity:1}
nav b{position:absolute;top:0;left:calc(50% + 6px);background:var(--rojo);color:#fff;font-size:.62rem;min-width:16px;height:16px;border-radius:8px;display:grid;place-items:center;padding:0 4px}
.toast{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 82px);transform:translateX(-50%) translateY(20px);opacity:0;background:var(--txt);color:var(--bg);padding:10px 14px;border-radius:12px;font-size:.9rem;display:flex;gap:14px;align-items:center;transition:all .2s;z-index:9;max-width:90vw}
.toast.on{opacity:1;transform:translateX(-50%) translateY(0)}
.toast button{background:none;border:none;color:var(--acento);font:inherit;font-weight:700;cursor:pointer}
.lista-mas a{display:flex;justify-content:space-between;padding:14px 16px;border-top:1px solid var(--linea);color:var(--txt);text-decoration:none}
.lista-mas a:first-child{border-top:none}
.lista-mas small{color:var(--sub)}
.cargando{color:var(--sub);padding:40px 0;text-align:center}
`;

// Cliente: estado mínimo, render por pantalla, acciones optimistas con deshacer.
const JS = `
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICONO = { accion: '🔴', pago: '💰', responder: '💬', mail: '📧', recordatorio: '📝', evento: '📅' };
const estado = { vista: (location.hash || '#hoy').slice(1), hoy: null, pendientes: null, cumples: null, filtroCumples: 'sin', buscar: '', chat: [] };

async function api(ruta, datos) {
  const r = await fetch('/api/' + ruta, datos ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) } : {});
  if (r.status === 401) { location.href = '/'; throw new Error('sin acceso'); }
  return r.json();
}

let tToast;
function toast(texto, deshacer) {
  const t = $('#toast');
  t.innerHTML = '<span>' + esc(texto) + '</span>' + (deshacer ? '<button>Deshacer</button>' : '');
  if (deshacer) t.querySelector('button').onclick = () => { t.classList.remove('on'); deshacer(); };
  t.classList.add('on');
  clearTimeout(tToast);
  tToast = setTimeout(() => t.classList.remove('on'), 4500);
}

function itemPendiente(p) {
  const badge = p.cuando ? '<span class="badge ' + esc(p.nivel) + '">' + esc(p.cuando) + '</span>' : '';
  return '<div class="item" data-id="' + p.id + '">' +
    '<button class="check" aria-label="Hecho" data-hecho="' + p.id + '">✓</button>' +
    '<div class="cuerpo" data-abrir><div class="tit">' + (ICONO[p.tipo] || '•') + ' ' + esc(p.titulo) + '</div>' +
    '<div class="meta">' + badge + (p.origen ? '<span>' + esc(p.origen) + '</span>' : '') + '<span>#' + p.id + '</span></div>' +
    '<div class="acciones"><button class="mini" data-pos="mañana">Mañana</button><button class="mini" data-pos="lunes">Lunes</button>' +
    '<button class="mini" data-pos="en 7 días">En una semana</button><input class="mini" type="date" data-fecha aria-label="Elegir fecha">' +
    '<button class="mini peligro" data-descartar>Descartar</button></div></div></div>';
}

function listaPendientes(lista, vacio) {
  return lista.length ? lista.map(itemPendiente).join('') : '<div class="vacio">' + vacio + '</div>';
}

function itemCumple(c, conBotones = true) {
  const sub = [c.cuando + (c.edad ? ' · cumple ' + c.edad : ''), c.sugerido ? '⭐ está en tus chats' : '', c.nota].filter(Boolean).map(esc).join(' · ');
  return '<div class="cumple" data-cid="' + c.id + '"><div class="cuerpo"><div class="tit">' + (c.dias === 0 ? '🎉 ' : '🎂 ') + esc(c.nombre) + '</div><div class="meta">' + sub + '</div></div>' +
    (conBotones ? '<button class="mini' + (c.interesa === 1 ? ' on' : '') + '" data-marca="si">⭐</button><button class="mini' + (c.interesa === 0 ? ' off' : '') + '" data-marca="no">✖</button>' : '') + '</div>';
}

function agendaHTML(agenda) {
  if (!agenda.length) return '<div class="vacio">Nada en los próximos 7 días.</div>';
  let html = '', dia = '';
  for (const e of agenda) {
    if (e.dia !== dia) { dia = e.dia; html += '<div class="dia">' + esc(e.nivel === 'hoy' ? 'Hoy' : e.nivel === 'manana' ? 'Mañana' : e.diaTexto) + '</div>'; }
    html += '<div class="ev"><div class="hora">' + esc(e.hora || '—') + '</div><div><div class="tit">' + esc(e.titulo) + '</div>' + (e.origen ? '<div class="meta">' + esc(e.origen) + '</div>' : '') + '</div></div>';
  }
  return html;
}

const vistas = {
  hoy() {
    const d = estado.hoy;
    if (!d) return '<p class="cargando">Cargando…</p>';
    const urg = d.pendientes.filter((p) => p.nivel === 'vencido' || p.nivel === 'hoy').length;
    const cumpleHoy = d.cumples.importan.filter((c) => c.dias === 0);
    const pills = [
      '<span class="pill' + (urg ? ' rojo' : '') + '">' + d.pendientes.length + ' para resolver' + (urg ? ' · ' + urg + ' hoy' : '') + '</span>',
      d.agenda.filter((e) => e.nivel === 'hoy').length ? '<span class="pill">' + ((n1) => n1 + (n1 === 1 ? ' evento hoy' : ' eventos hoy'))(d.agenda.filter((e) => e.nivel === 'hoy').length) + '</span>' : '',
      ...cumpleHoy.map((c) => '<span class="pill verde">🎂 ' + esc(c.nombre) + '</span>'),
    ].join('');
    const cumples = d.cumples.importan.map((c) => itemCumple(c, false)).join('') + d.cumples.sinMarcar.map((c) => itemCumple(c)).join('');
    return '<div class="cab"><div><h1>' + esc(d.saludo) + (d.nombre ? ', ' + esc(d.nombre) : '') + '</h1><p class="fecha">' + esc(d.fecha) + '</p></div>' +
      '<button class="icono-btn" data-recargar aria-label="Actualizar">↻</button></div>' +
      (d.titular ? '<p class="titular">' + esc(d.titular) + '</p>' : '') + '<div class="resumen">' + pills + '</div>' +
      '<h2>Para resolver <a href="#pendientes">Ver todo</a></h2><div class="card">' + listaPendientes(d.pendientes.slice(0, 8), '✅ Nada pendiente. Disfrutá.') + '</div>' +
      '<h2>Próximos días</h2><div class="card">' + agendaHTML(d.agenda) + '</div>' +
      (cumples ? '<h2>Cumpleaños <a href="#cumples">' + (d.cumples.totalSinMarcar ? d.cumples.totalSinMarcar + ' para marcar' : 'Ver todos') + '</a></h2><div class="card">' + cumples + '</div>' : '') +
      (d.grupos ? '<h2>Tus grupos' + (d.ultimo?.detalle ? ' <a href="/reporte?id=' + d.ultimo.detalle + '">Todo lo que se habló</a>' : '') + '</h2><div class="card html">' + d.grupos.replace(/\\n/g, '<br>') + '</div>' : '') +
      (d.intereses ? '<h2>Tus intereses</h2><div class="card html">' + d.intereses.replace(/\\n/g, '<br>') + '</div>' : '') +
      '<p class="fecha" style="text-align:center;margin-top:22px">' + (d.ultimo ? 'Último resumen ' + esc(d.ultimo.hace) + ' · ' : '') + 'WhatsApp ' + esc(d.whatsapp) + '</p>';
  },
  pendientes() {
    const d = estado.pendientes;
    if (!d) return '<p class="cargando">Cargando…</p>';
    const grupos = [['vencido', 'Vencidos'], ['hoy', 'Hoy'], ['manana', 'Mañana'], ['semana', 'Esta semana'], ['despues', 'Más adelante'], ['sin', 'Sin fecha']];
    const resolver = d.abiertos.filter((p) => p.tipo !== 'evento');
    let html = '<h1>Pendientes</h1><p class="fecha">Tocá el círculo para darlo por hecho; tocá el texto para posponer o descartar.</p>' +
      '<div class="card" style="margin-top:14px"><form class="nuevo" data-nuevo><input name="t" placeholder="Nuevo: llamar al plomero el jueves a las 10" autocomplete="off"><button class="btn">+</button></form>';
    if (!resolver.length) html += '<div class="vacio">✅ Nada pendiente.</div>';
    html += '</div>';
    for (const [nivel, titulo] of grupos) {
      const l = resolver.filter((p) => p.nivel === nivel);
      if (l.length) html += '<h2>' + titulo + ' · ' + l.length + '</h2><div class="card">' + listaPendientes(l, '') + '</div>';
    }
    const ev = d.abiertos.filter((p) => p.tipo === 'evento');
    if (ev.length) html += '<h2>Agenda guardada</h2><div class="card">' + listaPendientes(ev, '') + '</div>';
    if (d.cerrados.length) html += '<h2>Cerrados últimamente</h2><div class="card">' + d.cerrados.map((p) => '<div class="item"><div class="cuerpo" style="cursor:default"><div class="tit" style="text-decoration:line-through;color:var(--sub)">' + esc(p.titulo) + '</div></div><button class="mini" data-reabrir="' + p.id + '">Reabrir</button></div>').join('') + '</div>';
    return html;
  },
  cumples() {
    const d = estado.cumples;
    if (!d) return '<p class="cargando">Cargando…</p>';
    const q = estado.buscar.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '');
    const filtro = { sin: (c) => c.interesa === null, si: (c) => c.interesa === 1, no: (c) => c.interesa === 0 }[estado.filtroCumples];
    const n = (f) => d.cumples.filter(f).length;
    let lista = d.cumples.filter(filtro).filter((c) => !q || c.nombre.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').includes(q));
    if (estado.filtroCumples === 'sin') lista = lista.sort((a, b) => b.sugerido - a.sugerido || a.dias - b.dias);
    return '<h1>Cumpleaños</h1><p class="fecha">⭐ te aviso · ✖ no lo muestro nunca. Los «está en tus chats» son gente con la que hablás.</p>' +
      '<div class="seg"><button data-filtro="sin" class="' + (estado.filtroCumples === 'sin' ? 'on' : '') + '">Sin marcar · ' + n((c) => c.interesa === null) + '</button><button data-filtro="si" class="' + (estado.filtroCumples === 'si' ? 'on' : '') + '">⭐ ' + n((c) => c.interesa === 1) + '</button><button data-filtro="no" class="' + (estado.filtroCumples === 'no' ? 'on' : '') + '">✖ ' + n((c) => c.interesa === 0) + '</button></div>' +
      '<input class="buscar" data-buscar placeholder="🔍 Buscar" value="' + esc(estado.buscar) + '">' +
      '<div class="card" style="margin-top:10px">' + (lista.length ? lista.slice(0, 300).map((c) => itemCumple(c)).join('') : '<div class="vacio">Nada por acá.</div>') + '</div>' +
      '<h2>Agregar</h2><div class="card"><form class="nuevo" data-cumple><input name="n" placeholder="Nombre" required><input name="f" placeholder="dd/mm" inputmode="numeric" required style="flex:0 0 84px"><button class="btn">+</button></form></div>';
  },
  preguntar() {
    const sug = ['¿Qué tengo hoy?', 'pendientes', '¿Qué dijeron del acto?', 'recordame mañana a las 9 ...', 'ayuda'];
    return '<h1>Preguntale</h1><p class="fecha">Lo mismo que en tu chat de WhatsApp: «listo 3», «posponer 3 viernes», «ya hablé con Marta», o cualquier pregunta sobre tus chats.</p>' +
      '<div class="sugerencias">' + sug.map((s) => '<button class="mini" data-sug="' + esc(s) + '">' + esc(s) + '</button>').join('') + '</div>' +
      '<div class="chat">' + estado.chat.map((m) => '<div class="burbuja ' + m.de + '">' + (m.de === 'yo' ? esc(m.texto) : m.html) + '</div>').join('') + '</div>';
  },
  mas() {
    return '<h1>Más</h1><h2>Conexiones</h2><div class="card lista-mas"><a href="/google">📧 Gmail y Google Calendar<small>›</small></a><a href="/iphone">📱 Calendario del iPhone<small>›</small></a><a href="/sesion">🔗 Vincular WhatsApp<small>›</small></a></div>' +
      '<h2>Resúmenes</h2><div class="card lista-mas"><a href="#" data-resumen>📋 Armar un resumen ahora<small>›</small></a><a href="/reportes">📜 Resúmenes anteriores<small>›</small></a></div>' +
      '<h2>Ajustes</h2><div class="card lista-mas"><a href="/configurar">⚙️ Grupos, intereses y nombre<small>›</small></a><a href="/">🖥️ Panel completo<small>›</small></a></div>';
  },
};

async function cargar(vista, forzar) {
  if (vista === 'hoy' && (forzar || !estado.hoy)) estado.hoy = await api('hoy');
  if (vista === 'pendientes' && (forzar || !estado.pendientes)) estado.pendientes = await api('pendientes');
  if (vista === 'cumples' && (forzar || !estado.cumples)) estado.cumples = await api('cumples');
}

function pintar() {
  $('main').innerHTML = (vistas[estado.vista] || vistas.hoy)();
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.v === estado.vista));
  const n = estado.hoy ? estado.hoy.pendientes.filter((p) => p.nivel === 'vencido' || p.nivel === 'hoy').length : 0;
  $('#badge-p').style.display = n ? '' : 'none';
  $('#badge-p').textContent = n;
  $('.preguntar').style.display = estado.vista === 'preguntar' ? '' : 'none';
}

async function ir(vista, forzar) {
  estado.vista = vistas[vista] ? vista : 'hoy';
  if (location.hash !== '#' + estado.vista) history.replaceState(null, '', '#' + estado.vista);
  pintar();
  window.scrollTo(0, 0);
  try { await cargar(estado.vista, forzar); } catch (e) { toast('No pude cargar. ¿Hay conexión?'); }
  pintar();
}

function invalidar() { estado.hoy = estado.pendientes = null; }

async function accionPendiente(id, accion, extra = {}) {
  const el = document.querySelector('.item[data-id="' + id + '"]');
  if (el && accion !== 'posponer') el.classList.add('sale');
  const r = await api('pendientes', { id, accion, ...extra }).catch(() => ({ ok: false }));
  if (!r.ok) { if (el) el.classList.remove('sale'); toast(r.error || 'No se pudo.'); return; }
  invalidar();
  if (accion === 'hecho' || accion === 'descartado') toast(accion === 'hecho' ? 'Hecho ✓' : 'Descartado', async () => { await api('pendientes', { id, accion: 'reabrir' }); invalidar(); ir(estado.vista, true); });
  if (accion === 'posponer') toast('Pospuesto para ' + (r.cuando || 'otra fecha'));
  setTimeout(() => ir(estado.vista, true), accion === 'posponer' ? 0 : 260);
}

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button, a, [data-abrir]');
  if (!t) return;
  if (t.dataset.v) return ir(t.dataset.v);
  const item = t.closest('.item');
  const id = item && Number(item.dataset.id);
  if (t.dataset.hecho) { t.classList.add('ok'); return accionPendiente(Number(t.dataset.hecho), 'hecho'); }
  if (t.dataset.pos) return accionPendiente(id, 'posponer', { fecha: t.dataset.pos });
  if ('descartar' in t.dataset) return accionPendiente(id, 'descartado');
  if (t.dataset.reabrir) { await api('pendientes', { id: Number(t.dataset.reabrir), accion: 'reabrir' }); invalidar(); return ir(estado.vista, true); }
  if ('abrir' in t.dataset && !ev.target.closest('input')) return item.classList.toggle('abierto');
  if ('recargar' in t.dataset) { invalidar(); estado.cumples = null; return ir(estado.vista, true); }
  if (t.dataset.marca) {
    const fila = t.closest('[data-cid]');
    const cid = Number(fila.dataset.cid);
    const accion = t.classList.contains('on') || t.classList.contains('off') ? 'nada' : t.dataset.marca;
    const r = await api('cumples', { accion, ids: [cid] });
    if (!r.ok) return toast('No se pudo.');
    for (const lista of [estado.cumples?.cumples, estado.hoy?.cumples.sinMarcar, estado.hoy?.cumples.importan]) (lista || []).forEach((c) => { if (c.id === cid) c.interesa = accion === 'si' ? 1 : accion === 'no' ? 0 : null; });
    toast(accion === 'si' ? '⭐ Te aviso' : accion === 'no' ? 'No lo muestro más' : 'Sin marcar');
    estado.hoy = null;
    return estado.vista === 'cumples' ? pintar() : ir(estado.vista, true);
  }
  if (t.dataset.filtro) { estado.filtroCumples = t.dataset.filtro; return pintar(); }
  if (t.dataset.sug) { const i = $('.preguntar input'); i.value = t.dataset.sug.replace(' ...', ' '); i.focus(); return; }
  if ('resumen' in t.dataset) { ev.preventDefault(); await api('resumen', {}); return toast('Armando el resumen: te llega en un par de minutos'); }
});

document.addEventListener('change', (ev) => {
  if ('fecha' in ev.target.dataset && ev.target.value) accionPendiente(Number(ev.target.closest('.item').dataset.id), 'posponer', { fecha: ev.target.value });
});

document.addEventListener('input', (ev) => {
  if ('buscar' in ev.target.dataset) {
    estado.buscar = ev.target.value;
    const pos = ev.target.selectionStart;
    pintar();
    const i = $('[data-buscar]'); i.focus(); i.setSelectionRange(pos, pos);
  }
});

document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  if ('nuevo' in f.dataset) {
    const texto = f.t.value.trim();
    if (!texto) return;
    const r = await api('pendientes', { accion: 'crear', texto });
    if (!r.ok) return toast(r.error || 'No se pudo.');
    toast('Anotado' + (r.cuando ? ' para ' + r.cuando : ''));
    invalidar();
    return ir('pendientes', true);
  }
  if ('cumple' in f.dataset) {
    const m = /^(\\d{1,2})[\\/-](\\d{1,2})/.exec(f.f.value.trim());
    if (!m) return toast('Fecha como dd/mm');
    const r = await api('cumples', { accion: 'agregar', nombre: f.n.value, dia: Number(m[1]), mes: Number(m[2]) });
    if (!r.ok) return toast(r.error || 'No se pudo.');
    toast('🎂 Agregado');
    estado.cumples = null; estado.hoy = null;
    return ir('cumples', true);
  }
  if ('preguntar' in f.dataset) {
    const texto = f.q.value.trim();
    if (!texto) return;
    f.q.value = '';
    estado.chat.push({ de: 'yo', texto }, { de: 'bot', html: '…' });
    pintar();
    window.scrollTo(0, document.body.scrollHeight);
    const r = await api('preguntar', { texto }).catch(() => ({ html: '⚠️ No pude responder.' }));
    estado.chat[estado.chat.length - 1].html = r.html || '⚠️ No pude responder.';
    invalidar();
    pintar();
    window.scrollTo(0, document.body.scrollHeight);
  }
});

window.addEventListener('hashchange', () => ir(location.hash.slice(1)));
document.addEventListener('visibilitychange', () => { if (!document.hidden) { invalidar(); ir(estado.vista, true); } });
ir(estado.vista);
`;

function paginaApp({ nombre = '' } = {}) {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0b8a5f"><meta name="robots" content="noindex">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default"><meta name="apple-mobile-web-app-title" content="Asistente">
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="icon" href="/icono.png">
<title>Asistente${nombre ? ` de ${String(nombre).replace(/[<>&"']/g, '')}` : ''}</title><style>${CSS}</style></head><body>
<main><p class="cargando">Cargando…</p></main>
<div class="preguntar" style="display:none"><form data-preguntar><input class="campo" name="q" placeholder="Escribile al asistente…" autocomplete="off"><button class="btn">↑</button></form></div>
<div class="toast" id="toast"></div>
<nav><div>
<button data-v="hoy"><span>☀️</span>Hoy</button>
<button data-v="pendientes"><span>✅</span>Pendientes<b id="badge-p" style="display:none"></b></button>
<button data-v="cumples"><span>🎂</span>Cumples</button>
<button data-v="preguntar"><span>💬</span>Preguntar</button>
<button data-v="mas"><span>☰</span>Más</button>
</div></nav>
<script>${JS}</script></body></html>`;
}

module.exports = { paginaApp, manifiesto, ICONO_PNG };

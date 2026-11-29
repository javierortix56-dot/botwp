// Lógica pura del asistente personal: comandos que JO escribe en su chat
// privado, fechas en lenguaje natural, cumpleaños y el armado del resumen
// (brief). Sin WhatsApp, base de datos ni Gemini, para poder probarlo solo.
const TZ = 'America/Argentina/Buenos_Aires';
const SEPARADOR = '━━━━━━━━━━━━━━';

function hoyISO() {
  return new Date().toLocaleDateString('en-CA', { timeZone: TZ });
}

function sinAcentos(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// Nombre comparable: sin acentos, sin signos, espacios simples.
function normalizarNombre(s) {
  return sinAcentos(s).replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function recortar(texto, max = 100) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// Clave estable de un tema de WhatsApp para no duplicarlo entre digests.
function claveTema(chatId, tema) {
  return `wa:${chatId}|${normalizarNombre(tema).slice(0, 80)}`;
}

// ── Fechas ──────────────────────────────────────────────────────────────────

function sumarDias(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function diasEntre(desde, hasta) {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000);
}

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

/**
 * Busca una fecha en un texto en castellano: "hoy", "mañana", "pasado mañana",
 * un día de la semana (el próximo; si es hoy, el de la semana que viene),
 * "dd/mm" o "dd/mm/aaaa", "en N días", "la semana que viene". Opcionalmente una
 * hora ("a las 18", "18:30", "18hs"). Devuelve { fecha: 'YYYY-MM-DD[ HH:MM]',
 * resto } con el texto sin la parte de fecha, o { fecha: null, resto }.
 */
function fechaDesdeTexto(texto, hoy = hoyISO()) {
  let resto = ` ${String(texto || '')} `;
  const plano = () => sinAcentos(resto);
  let iso = null;
  const quitar = (re) => {
    const m = re.exec(plano());
    if (!m) return null;
    resto = resto.slice(0, m.index) + ' ' + resto.slice(m.index + m[0].length);
    return m;
  };

  let m;
  if ((m = quitar(/\s(?:el\s)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?=[\s.,]|$)/))) {
    const dia = Number(m[1]);
    const mes = Number(m[2]);
    let anio = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : Number(hoy.slice(0, 4));
    if (mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31) {
      let cand = `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
      if (!m[3] && cand < hoy) cand = `${anio + 1}${cand.slice(4)}`;
      iso = cand;
    }
  } else if (quitar(/\spasado\s+manana(?=[\s.,]|$)/)) {
    iso = sumarDias(hoy, 2);
  } else if (quitar(/\s(?:para\s)?manana(?=[\s.,]|$)/)) {
    iso = sumarDias(hoy, 1);
  } else if (quitar(/\s(?:para\s)?hoy(?=[\s.,]|$)/)) {
    iso = hoy;
  } else if ((m = quitar(/\sen\s+(\d{1,3})\s+dias?(?=[\s.,]|$)/))) {
    iso = sumarDias(hoy, Number(m[1]));
  } else if (quitar(/\s(?:la\s)?(?:semana\s+que\s+viene|proxima\s+semana)(?=[\s.,]|$)/)) {
    iso = sumarDias(hoy, 7);
  } else if ((m = quitar(/\s(?:el\s|este\s|para\sel\s)?(domingo|lunes|martes|miercoles|jueves|viernes|sabado)(?:\s+que\s+viene)?(?=[\s.,]|$)/))) {
    const objetivo = DIAS_SEMANA.indexOf(m[1]);
    const actual = new Date(`${hoy}T12:00:00Z`).getUTCDay();
    let dif = (objetivo - actual + 7) % 7;
    if (dif === 0) dif = 7;
    iso = sumarDias(hoy, dif);
  }

  let hora = null;
  if ((m = quitar(/\s(?:a\s+las\s+)?(\d{1,2})(?::(\d{2}))\s*(?:hs?|horas)?(?=[\s.,]|$)/)) || (m = quitar(/\s(?:a\s+las\s+)(\d{1,2})\s*(?:hs?|horas)?(?=[\s.,]|$)/)) || (m = quitar(/\s(\d{1,2})\s*(?:hs|horas)(?=[\s.,]|$)/))) {
    const h = Number(m[1]);
    const min = Number(m[2] || 0);
    if (h <= 23 && min <= 59) hora = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  if (hora && !iso) iso = hora > horaActualTexto() ? hoy : sumarDias(hoy, 1);

  resto = resto.replace(/\s+/g, ' ').replace(/^\s*(que\s+)?/i, '').replace(/[\s,.]+$/, '').trim();
  return { fecha: iso ? (hora ? `${iso} ${hora}` : iso) : null, resto };
}

function horaActualTexto() {
  return new Date().toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
}

// "2026-12-04" → "jue 4/12" (+ hora si viene)
function fechaCorta(fecha) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(String(fecha || ''));
  if (!m) return '';
  const d = new Date(`${m[1]}T12:00:00Z`);
  const dia = d.toLocaleDateString('es-AR', { weekday: 'short', timeZone: 'UTC' }).replace(/[.,]/g, '');
  return `${dia} ${d.getUTCDate()}/${d.getUTCMonth() + 1}${m[2] ? ` ${m[2]}` : ''}`;
}

// Etiqueta de cuándo vence: YA VENCIÓ / HOY / MAÑANA / día. Y un peso para ordenar.
function urgencia(fecha, hoy = hoyISO()) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(String(fecha || ''));
  if (!m) return { tag: '', peso: 60 };
  const dias = diasEntre(hoy, m[1]);
  const hora = m[2] ? ` ${m[2]}` : '';
  if (dias < 0) return { tag: '⚠️ *VENCIÓ* ', peso: 0 };
  if (dias === 0) return { tag: `⚠️ *HOY${hora}* `, peso: 1 };
  if (dias === 1) return { tag: `⏰ *MAÑANA${hora}* `, peso: 2 };
  return { tag: `🗓️ *${fechaCorta(fecha)}* `, peso: 2 + dias };
}

// ── Cumpleaños ──────────────────────────────────────────────────────────────

/** Próxima vez que cae dia/mes desde hoy: { iso, dias }. Un 29/2 cae el 28/2 los años no bisiestos. */
function proximoCumple(dia, mes, hoy = hoyISO()) {
  const anio = Number(hoy.slice(0, 4));
  const armar = (a) => {
    const bisiesto = (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
    const d = mes === 2 && dia === 29 && !bisiesto ? 28 : dia;
    return `${a}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  let iso = armar(anio);
  if (iso < hoy) iso = armar(anio + 1);
  return { iso, dias: diasEntre(hoy, iso) };
}

/** true si dos fechas día/mes están a `tolerancia` días o menos (cruzando fin de año). */
function mismaFechaAnual(dia1, mes1, dia2, mes2, tolerancia = 0) {
  const a = Date.UTC(2001, Number(mes1) - 1, Number(dia1));
  const b = Date.UTC(2001, Number(mes2) - 1, Number(dia2));
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  const d = Math.abs(a - b) / 86400000;
  return Math.min(d, 365 - d) <= tolerancia;
}

/** Busca un cumpleaños ya cargado con el mismo nombre (o uno contenido en el otro, si tiene 2+ palabras). */
function cumpleConocido(nombre, cumples) {
  const n = normalizarNombre(nombre);
  if (!n) return null;
  return (cumples || []).find((c) => {
    const k = normalizarNombre(c.nombre);
    if (k === n) return true;
    // Un solo nombre ("Marta") se toma como conocido si coincide con el nombre de
    // pila de alguien cargado: mejor no preguntar de más que duplicar.
    if (!n.includes(' ') || !k.includes(' ')) return n.split(' ')[0] === k.split(' ')[0];
    const corto = n.length < k.length ? n : k;
    const largo = n.length < k.length ? k : n;
    return corto.includes(' ') && largo.includes(corto);
  }) || null;
}

/**
 * Sección 🎂 del resumen:
 *  - los que te importan (interesa=1) en los próximos `dias` días
 *  - los sin marcar que caen en esos días o que se detectaron hace poco en
 *    WhatsApp, con su número para marcarlos ("cumple sí 12" / "cumple no 12")
 * Los marcados como "no" no aparecen nunca.
 */
function seccionCumples(cumples, { hoy = hoyISO(), dias = 7, maxSinMarcar = 6, recienDesde = 0 } = {}) {
  const conFecha = (cumples || []).map((c) => ({ ...c, prox: proximoCumple(Number(c.dia), Number(c.mes), hoy) }));
  const importan = conFecha.filter((c) => Number(c.interesa) === 1 && c.prox.dias <= dias).sort((a, b) => a.prox.dias - b.prox.dias);
  const sinMarcar = conFecha
    .filter((c) => c.interesa == null && (c.prox.dias <= dias || (c.fuente === 'wa' && Number(c.creado_en) >= recienDesde)))
    .sort((a, b) => (Number(b.sugerido) || 0) - (Number(a.sugerido) || 0) || a.prox.dias - b.prox.dias);
  if (!importan.length && !sinMarcar.length) return '';

  const cuando = (c) => (c.prox.dias === 0 ? '*HOY*' : c.prox.dias === 1 ? '*mañana*' : `*${fechaCorta(c.prox.iso)}*`);
  const edad = (c) => (c.anio && Number(c.anio) > 1900 ? ` (cumple ${Number(c.prox.iso.slice(0, 4)) - Number(c.anio)})` : '');
  const lineas = ['🎂 *Cumpleaños*'];
  importan.forEach((c) => lineas.push(`• ${cuando(c)} — ${c.nombre}${edad(c)}${c.prox.dias === 0 ? ' 🎉 ¡saludalo/a!' : ''}`));
  const mostrar = sinMarcar.slice(0, maxSinMarcar);
  if (mostrar.length) {
    if (importan.length) lineas.push('');
    lineas.push('_¿Te importan? Respondé «cumple sí 12» o «cumple no 12»:_');
    mostrar.forEach((c) => {
      const pista = c.fuente === 'wa' ? ` · _${c.nota || 'visto en WhatsApp'}_` : Number(c.sugerido) ? ' · ⭐ _está en tus chats_' : '';
      // Lo detectado en WhatsApp puede caer lejos: ahí va solo el día y el mes.
      const fecha = c.prox.dias <= dias ? cuando(c) : `${c.dia}/${c.mes}`;
      lineas.push(`   *${c.id}* · ${c.nombre} — ${fecha}${pista}`);
    });
    if (sinMarcar.length > mostrar.length) lineas.push(`   _…y ${sinMarcar.length - mostrar.length} más para marcar en el panel_`);
  }
  return lineas.join('\n');
}

// ── iPhone (Atajos de iOS) ──────────────────────────────────────────────────
// El Atajo manda texto plano, una línea por ítem, porque armar JSON en Atajos es
// engorroso. Cumpleaños: "Título|AAAA-MM-DD". Agenda: "Título|AAAA-MM-DD HH:MM|Lugar".

// "Cumpleaños de Juan Pérez", "40.º cumpleaños de Juan", "Juan Pérez’s Birthday" → "Juan Pérez"
function nombreDeCumple(titulo) {
  return String(titulo || '')
    .replace(/^\s*(?:\d+\s*[.º°ª]*\s*)?cumplea(?:ñ|n)os(?:\s+n[uú]mero\s+\d+)?\s+de\s+/i, '')
    .replace(/^\s*(?:happy\s+)?birthday\s+of\s+/i, '')
    .replace(/[’']s\s+(?:\d+(?:st|nd|rd|th)\s+)?birthday\s*$/i, '')
    .replace(/\s+[-–]\s+cumplea(?:ñ|n)os\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Fecha en los formatos que puede mandar un Atajo: 2026-12-04, 2026-12-04 18:30,
// 4/12/2026, 4/12/2026 18:30 o 2026-12-04T18:30:00-03:00.
function fechaDeAtajo(s) {
  const t = String(s || '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(t);
  if (!m) {
    const d = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:,?\s+(\d{1,2}):(\d{2}))?/.exec(t);
    if (d) m = [d[0], d[3].length === 2 ? `20${d[3]}` : d[3], d[2], d[1], d[4], d[5]];
  }
  if (!m) return null;
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!(mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31)) return null;
  const iso = `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  return { iso, dia, mes, hora: m[4] != null ? `${String(Number(m[4])).padStart(2, '0')}:${m[5]}` : null };
}

/** Líneas "Título|fecha" del calendario Cumpleaños → [{ nombre, dia, mes }] sin repetir. */
function parsearCumplesTexto(texto) {
  const vistos = new Set();
  const out = [];
  for (const linea of String(texto || '').split(/\r?\n/)) {
    const [titulo, fecha] = linea.split('|');
    const nombre = nombreDeCumple(titulo);
    const f = fechaDeAtajo(fecha);
    if (!nombre || !f) continue;
    const k = `${normalizarNombre(nombre)}|${f.dia}|${f.mes}`;
    if (vistos.has(k)) continue;
    vistos.add(k);
    out.push({ nombre: nombre.slice(0, 80), dia: f.dia, mes: f.mes });
  }
  return out;
}

/** Líneas "Título|fecha[ hora]|lugar" → eventos para la agenda. */
function parsearAgendaTexto(texto) {
  const out = [];
  for (const linea of String(texto || '').split(/\r?\n/)) {
    const [titulo, fecha, lugar] = linea.split('|');
    const f = fechaDeAtajo(fecha);
    const t = String(titulo || '').trim();
    if (!t || !f) continue;
    // Atajos manda los eventos de todo el día con hora 00:00.
    const hora = f.hora && f.hora !== '00:00' ? f.hora : null;
    const inicio = hora ? `${f.iso} ${hora}` : f.iso;
    out.push({ id: `ios:${inicio}|${normalizarNombre(t).slice(0, 60)}`, titulo: t.slice(0, 200), inicio, todo_el_dia: !hora, lugar: String(lugar || '').trim() || null });
  }
  return out;
}

// ── Pendientes ──────────────────────────────────────────────────────────────

const ICONO_TIPO = { accion: '🔴', pago: '💰', responder: '💬', espera: '⏳', mail: '📧', recordatorio: '📝', evento: '📅' };

function ordenarPendientes(pendientes, hoy = hoyISO()) {
  return [...(pendientes || [])].sort((a, b) => urgencia(a.fecha_limite, hoy).peso - urgencia(b.fecha_limite, hoy).peso || Number(a.id) - Number(b.id));
}

function lineaPendiente(p, { hoy = hoyISO(), nuevoDesde = 0 } = {}) {
  const nuevo = nuevoDesde && Number(p.creado_en) > nuevoDesde ? '🆕 ' : '';
  const origen = p.origen ? ` _(${p.origen})_` : '';
  return `*${p.id}* ${ICONO_TIPO[p.tipo] || '•'} ${nuevo}${urgencia(p.fecha_limite, hoy).tag}${recortar(p.titulo, 140)}${origen}`;
}

/** "📌 Para resolver": todo lo abierto que no es un evento, por urgencia, con número. */
function seccionPendientes(pendientes, { hoy = hoyISO(), max = 15, nuevoDesde = 0 } = {}) {
  const lista = ordenarPendientes((pendientes || []).filter((p) => p.tipo !== 'evento'), hoy);
  const lineas = ['📌 *Para resolver*'];
  if (!lista.length) {
    lineas.push('✅ Nada pendiente.');
    return { texto: lineas.join('\n'), total: 0, urgentes: 0 };
  }
  lista.slice(0, max).forEach((p) => lineas.push(lineaPendiente(p, { hoy, nuevoDesde })));
  if (lista.length > max) lineas.push(`_…y ${lista.length - max} más en el panel_`);
  const urgentes = lista.filter((p) => urgencia(p.fecha_limite, hoy).peso <= 1).length;
  return { texto: lineas.join('\n'), total: lista.length, urgentes };
}

/**
 * "📅 Próximos días": eventos guardados (WhatsApp/Gmail) + Google Calendar,
 * desde hoy hasta `dias` días, en orden. eventos = [{ titulo, fecha, origen }].
 */
function seccionAgenda(eventos, { hoy = hoyISO(), dias = 7, max = 12 } = {}) {
  const hasta = sumarDias(hoy, dias);
  const vistos = new Set();
  const lista = (eventos || [])
    .filter((e) => {
      const iso = String(e.fecha || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso < hoy || iso > hasta) return false;
      const k = `${iso}|${normalizarNombre(e.titulo).slice(0, 40)}`;
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    })
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  if (!lista.length) return '';
  const lineas = [`📅 *Próximos ${dias} días*`];
  lista.slice(0, max).forEach((e) => {
    const iso = String(e.fecha).slice(0, 10);
    const hora = String(e.fecha).slice(11, 16);
    const d = diasEntre(hoy, iso);
    const cuando = d === 0 ? `*HOY${hora ? ` ${hora}` : ''}*` : d === 1 ? `*mañana${hora ? ` ${hora}` : ''}*` : `*${fechaCorta(e.fecha)}*`;
    lineas.push(`• ${cuando} — ${recortar(e.titulo, 120)}${e.origen ? ` _(${e.origen})_` : ''}`);
  });
  if (lista.length > max) lineas.push(`_…y ${lista.length - max} más_`);
  return lineas.join('\n');
}

// ── Comandos ────────────────────────────────────────────────────────────────

function numeros(texto) {
  return [...String(texto || '').matchAll(/\d+/g)].map((m) => Number(m[0])).filter((n) => n > 0);
}

/**
 * Comandos rápidos que no necesitan IA. Devuelve un objeto con `tipo` o null si
 * el texto no es un comando conocido (entonces lo interpreta Gemini).
 *  ayuda · pendientes · cumples · resumen
 *  listo 3 5 · descartar 4 · posponer 3 viernes
 *  cumple sí 12 15 · cumple no 13 · cumple Martín 14/3
 *  recordame el jueves llamar al plomero
 */
function parsearComando(texto, hoy = hoyISO()) {
  const original = String(texto || '').trim();
  const t = sinAcentos(original).replace(/[¿?¡!]+/g, '').trim();
  if (!t) return null;
  if (/^(ayuda|help|comandos|menu)$/.test(t)) return { tipo: 'ayuda' };
  if (/^(pendientes|lista|que tengo|que tengo pendiente)$/.test(t)) return { tipo: 'lista' };
  if (/^cumples?$/.test(t)) return { tipo: 'cumples' };
  if (/^(resumen|resumi|resumime)$/.test(t)) return { tipo: 'resumen' };
  if (/^(app|panel|link|aplicacion)$/.test(t)) return { tipo: 'app' };
  if (/^(semana|mi semana|la semana)$/.test(t)) return { tipo: 'semana' };

  let m;
  if ((m = /^(listo|lista|hecho|hecha|ya esta|resuelto|resuelta|ok|cerrar|cerra|pagado|pague)\s*#?([\d\s,y#]+)$/.exec(t))) {
    const ids = numeros(m[2]);
    if (ids.length) return { tipo: 'cerrar', ids, estado: 'hecho' };
  }
  if ((m = /^(descartar|descarta|borrar|borra|ignorar|ignora|no aplica)\s*#?([\d\s,y#]+)$/.exec(t))) {
    const ids = numeros(m[2]);
    if (ids.length) return { tipo: 'cerrar', ids, estado: 'descartado' };
  }
  if ((m = /^(posponer|pospone|posterga|postergar|mover|move|cambiar)\s+#?(\d+)\s+(?:para\s+|al?\s+)?(.+)$/.exec(t))) {
    const { fecha } = fechaDesdeTexto(m[3], hoy);
    if (fecha) return { tipo: 'posponer', id: Number(m[2]), fecha };
  }
  if ((m = /^cumples?\s+(si|no|nada)\s+([\d\s,y]+)$/.exec(t))) {
    const ids = numeros(m[2]);
    if (ids.length) return { tipo: 'marcar_cumple', ids, interesa: m[1] === 'si' ? 1 : 0 };
  }
  // Para lo que sigue se busca sobre el texto sin acentos, que tiene el mismo
  // largo que el original, y se recorta el original (conserva acentos y mayúsculas).
  const base = original.replace(/^[¿¡]+/, '');
  const plano = sinAcentos(base);
  if ((m = /^cumple(?:anos)?\s+(?:de\s+)?(.+?)\s+(?:el\s+)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/.exec(plano))) {
    const dia = Number(m[2]);
    const mes = Number(m[3]);
    const inicio = m[0].indexOf(m[1]);
    const nombre = base.slice(inicio, inicio + m[1].length).trim();
    if (dia >= 1 && dia <= 31 && mes >= 1 && mes <= 12 && nombre) {
      const anio = m[4] ? Number(m[4].length === 2 ? `19${m[4]}` : m[4]) : null;
      return { tipo: 'agregar_cumple', nombre, dia, mes, anio };
    }
  }
  if ((m = /^(recordame|recorda|recordarme|anota|anotame|agenda|agendame|tengo que|acordate)\b\s*(?:de\s+|que\s+)?/.exec(plano))) {
    const { fecha, resto } = fechaDesdeTexto(base.slice(m[0].length), hoy);
    const titulo = resto.replace(/^(de|que)\s+/i, '').trim();
    if (titulo) return { tipo: 'crear', titulo: titulo.charAt(0).toUpperCase() + titulo.slice(1), fecha };
  }
  return null;
}

function textoAyuda() {
  return [
    '🤖 *Lo que podés pedirme acá*',
    '',
    '• *listo 3* (o *listo 3 5*) — doy por hecho el pendiente',
    '• *descartar 4* — lo saco sin hacerlo',
    '• *posponer 3 viernes* — también «mañana», «15/12», «en 3 días»',
    '• *recordame el jueves llamar al plomero*',
    '• *pendientes* — te mando la lista',
    '• *cumples* — próximos cumpleaños',
    '• *semana* — lo que viene en los próximos 7 días',
    '• *cumple sí 12* / *cumple no 12* — marcar si te importa',
    '• *cumple Martín 14/3* — agregar uno',
    '• *resumen* — un resumen ahora',
    '• *app* — el link a tu app',
    '',
    'También podés escribir normal: «ya hablé con Marta», «pagué la cuota del club», «¿qué dijeron del acto?».',
  ].join('\n');
}

// ── Grupos (resumen corto) ──────────────────────────────────────────────────

/**
 * Una línea de resumen por grupo, no un catálogo: hasta `maxPorGrupo` temas de
 * mayor relevancia; en grupos de compraventa, un conteo por rubro. El resto
 * queda en el detalle web.
 */
function seccionGruposCorta(resumenesChats, { maxPorGrupo = 3, hoy = hoyISO(), marcaFecha = () => '' } = {}) {
  const bloques = [];
  let ocultos = 0;
  for (const g of resumenesChats || []) {
    // Lo que ya está en "Para resolver" o en la agenda no se repite acá.
    const temas = (g.temas || []).filter((t) => t.estado !== 'cancelado'
      && !(t.para_mi && t.estado === 'pendiente' && ['accion', 'pago'].includes(t.tipo))
      && !(g.modo !== 'catalogo' && t.tipo === 'evento' && t.fecha_limite && ((t.relevancia || 1) >= 2 || t.para_mi)));
    if (!temas.length) continue;
    if (g.modo === 'catalogo') {
      const vigentes = temas.filter((t) => t.estado !== 'resuelto');
      if (!vigentes.length) continue;
      const porRubro = new Map();
      vigentes.forEach((t) => {
        const r = String(t.rubro || 'Varios').trim() || 'Varios';
        porRubro.set(r, (porRubro.get(r) || 0) + 1);
      });
      const rubros = [...porRubro].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([r, n]) => `${r} ${n}`).join(', ');
      bloques.push(`🛍️ *${g.chatNombre}* — ${vigentes.length} publicaci${vigentes.length === 1 ? 'ón' : 'ones'}${rubros ? ` (${rubros})` : ''}`);
      ocultos += vigentes.length;
      continue;
    }
    const orden = [...temas].sort((a, b) => (b.relevancia || 1) - (a.relevancia || 1) || (b.fecha_limite ? 1 : 0) - (a.fecha_limite ? 1 : 0));
    const visibles = orden.filter((t) => (t.relevancia || 1) >= 2).slice(0, maxPorGrupo);
    if (!visibles.length) continue;
    const extra = temas.length - visibles.length;
    ocultos += extra;
    const lineas = [`👥 *${g.chatNombre}*${extra > 0 ? ` _(+${extra})_` : ''}`];
    visibles.forEach((t) => lineas.push(`• ${t.relevancia === 3 ? '❗ ' : ''}${marcaFecha(t.fecha_limite, hoy)}${recortar(t.resumen, 120)}`));
    bloques.push(lineas.join('\n'));
  }
  return { texto: bloques.join('\n'), ocultos };
}

// ── Brief ───────────────────────────────────────────────────────────────────

/**
 * Resumen consolidado en tono de asistente: saludo + titular, pendientes
 * numerados, agenda de la semana, cumpleaños, un resumen corto de los grupos y
 * coincidencias con intereses. `secciones` trae los textos ya armados.
 */
function formatearBrief({ nombre = '', etiqueta = '', titular = '', pendientes = '', agenda = '', cumples = '', grupos = '', intereses = '', pie = '', ahora = new Date() } = {}) {
  const h = Number(ahora.toLocaleString('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }));
  const saludo = h < 13 ? '☀️ *Buen día' : h < 20 ? '🌤️ *Buenas tardes' : '🌙 *Buenas noches';
  const fecha = ahora.toLocaleDateString('es-AR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'numeric' });
  const out = [`${saludo}${nombre ? `, ${nombre}` : ''}* — ${fecha}${etiqueta ? ` · ${etiqueta}` : ''}`];
  if (titular) out.push(`_${titular}_`);
  for (const s of [pendientes, agenda, cumples, grupos ? `📢 *Tus grupos*\n${grupos}` : '', intereses]) {
    if (s) out.push('', SEPARADOR, s);
  }
  out.push('', SEPARADOR, pie || '_Respondé «listo 3», «posponer 3 viernes» o preguntame algo. «ayuda» para ver todo._');
  return out.join('\n').trim();
}

// Palabras que no alcanzan para decir que dos eventos hablan de lo mismo.
const GENERICAS = new Set(['pagar', 'pago', 'factura', 'vence', 'vencimiento', 'turno', 'reunion', 'cumple', 'cumpleanos', 'evento', 'llamar', 'comprar', 'para', 'con', 'del', 'las', 'los', 'una', 'que', 'por', 'hoy', 'manana', 'recordatorio', 'cita', 'resumen', 'cuota']);
function palabrasClave(t) {
  return new Set(normalizarNombre(t).split(' ').filter((w) => w.length >= 4 && !GENERICAS.has(w)));
}
/** true si dos títulos comparten una palabra significativa («Pagar factura Edenor» / «Edenor vence»). */
function mismoAsunto(a, b) {
  const B = palabrasClave(b);
  for (const w of palabrasClave(a)) if (B.has(w)) return true;
  return false;
}

/** Texto para saludar por WhatsApp con el nombre de pila. */
function textoSaludo(nombre) {
  const pila = String(nombre || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/)[0] || '';
  return `¡Feliz cumple${pila ? `, ${pila}` : ''}! 🎂 Que pases un día hermoso. Un abrazo grande.`;
}

/**
 * Pagos que llegan todos los meses (Edenor, Visa, el club): con al menos dos
 * meses distintos de historia, si este mes todavía no llegó y se acerca el día
 * habitual, se avisa «suele vencer». pendientes: filas con tipo, origen,
 * fecha_limite (abiertos y cerrados).
 */
function vencimientosRecurrentes(pendientes, hoy = hoyISO(), { antes = 5, despues = 2 } = {}) {
  const grupos = new Map();
  for (const p of pendientes || []) {
    if (p.tipo !== 'pago' || !p.fecha_limite) continue;
    const nombre = String(p.origen || '').replace(/^\W+/u, '').trim();
    const k = normalizarNombre(nombre);
    if (!k) continue;
    if (!grupos.has(k)) grupos.set(k, { nombre, fechas: [] });
    grupos.get(k).fechas.push(String(p.fecha_limite).slice(0, 10));
  }
  const mesActual = hoy.slice(0, 7);
  const hoyDia = Number(hoy.slice(8, 10));
  const res = [];
  for (const g of grupos.values()) {
    const meses = new Set(g.fechas.map((f) => f.slice(0, 7)));
    if (meses.size < 2 || meses.has(mesActual)) continue;
    const dias = g.fechas.map((f) => Number(f.slice(8, 10))).sort((x, y) => x - y);
    const dia = dias[Math.floor(dias.length / 2)];
    const diff = dia - hoyDia;
    if (diff > antes || diff < -despues) continue;
    res.push({ nombre: g.nombre, dia, cuando: diff === 0 ? 'hoy' : diff === 1 ? 'mañana' : diff > 0 ? `en ${diff} días` : `hace ${-diff} días` });
  }
  return res.sort((x, y) => x.dia - y.dia);
}

/** Link para agregar un evento a Google Calendar (sin credenciales: lo guarda JO). */
function linkGoogleCalendar({ titulo, dia, hora, detalle = '' }) {
  if (!titulo || !/^\d{4}-\d{2}-\d{2}$/.test(dia || '')) return null;
  const d = dia.replace(/-/g, '');
  let fechas;
  if (hora && /^\d{2}:\d{2}$/.test(hora) && hora !== '00:00') {
    const [h, m] = hora.split(':').map(Number);
    const fin = new Date(Date.UTC(2000, 0, 1, h + 2, m));
    const finDia = h + 2 >= 24 ? sumarDias(dia, 1).replace(/-/g, '') : d;
    fechas = `${d}T${hora.replace(':', '')}00/${finDia}T${String(fin.getUTCHours()).padStart(2, '0')}${String(fin.getUTCMinutes()).padStart(2, '0')}00`;
  } else {
    fechas = `${d}/${sumarDias(dia, 1).replace(/-/g, '')}`;
  }
  const p = new URLSearchParams({ action: 'TEMPLATE', text: titulo, dates: fechas, ctz: 'America/Argentina/Buenos_Aires' });
  if (detalle) p.set('details', detalle.slice(0, 500));
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

/**
 * Auditoría de cumpleaños: agrupa a la misma persona cargada varias veces
 * (mismo nombre, o uno contenido en el otro con 2+ palabras: «Juan Gomez» y
 * «Juan Jesús Gómez») y decide:
 *  - si hay fecha de calendario (cargado por vos, Contactos o iPhone) y los
 *    calendarios coinciden (±1 día): queda esa y el resto (incluidas las fechas
 *    sacadas de WhatsApp) se marca como duplicado;
 *  - si los calendarios no coinciden entre sí, o solo hay fechas de WhatsApp
 *    distintas: es un conflicto para que JO elija.
 * Devuelve { unificar: [{ queda, duplicados, nombre }], conflictos: [{ nombre, opciones }] }.
 */
const PRIORIDAD_FUENTE = { manual: 4, google: 3, iphone: 2, wa: 1 };
const esCalendario = (c) => ['manual', 'google', 'iphone'].includes(c.fuente);
function palabrasNombre(n) {
  return normalizarNombre(nombreDeCumple(n).replace(/\(.*?\)/g, ' ')).split(' ').filter(Boolean);
}
// Dos palabras coinciden si son iguales o si una es la inicial de la otra
// («J.» y «Jesús»).
const mismaPalabra = (x, y) => x === y || (x.length === 1 && y.startsWith(x)) || (y.length === 1 && x.startsWith(y));
function mismaPersonaCumple(a, b) {
  if (!a.length || !b.length) return false;
  if (a.join(' ') === b.join(' ')) return true;
  // Apellidos pegados: «Ortizrestrepo» = «Ortiz Restrepo».
  if (a.length >= 2 && b.length >= 2 && a.join('') === b.join('')) return true;
  const [corto, largo] = a.length <= b.length ? [a, b] : [b, a];
  if (corto.length < 2 || corto[0] !== largo[0]) return false;
  // Cada palabra del nombre corto aparece en el largo (o es su inicial), y al
  // menos dos son palabras completas (no alcanza con «Juan J.»).
  const usadas = new Set();
  for (const t of corto) {
    const i = largo.findIndex((l, k) => !usadas.has(k) && mismaPalabra(t, l));
    if (i < 0) return false;
    usadas.add(i);
  }
  return corto.filter((t) => t.length > 1).length >= 2;
}
function auditarCumples(cumples, { separados = [] } = {}) {
  const lista = (cumples || []).filter((c) => c && c.id && !c.duplicado_de);
  // Grupos que JO marcó como personas distintas: no se vuelven a juntar.
  const distintos = (a2, b2) => separados.some((g) => g.includes(Number(a2.id)) && g.includes(Number(b2.id)));
  const pal = lista.map((c) => palabrasNombre(c.nombre));
  const padre = lista.map((_, i) => i);
  const raiz = (i) => (padre[i] === i ? i : (padre[i] = raiz(padre[i])));
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      if (mismaPersonaCumple(pal[i], pal[j]) && !distintos(lista[i], lista[j])) padre[raiz(j)] = raiz(i);
    }
  }
  const grupos = new Map();
  lista.forEach((c, i) => { const r = raiz(i); if (!grupos.has(r)) grupos.set(r, []); grupos.get(r).push(c); });
  const mejor = (l) => [...l].sort((x, y) => (PRIORIDAD_FUENTE[y.fuente] || 0) - (PRIORIDAD_FUENTE[x.fuente] || 0)
    || (Number(y.interesa) === 1) - (Number(x.interesa) === 1) || String(y.nombre).length - String(x.nombre).length || Number(x.id) - Number(y.id))[0];
  const igualFecha = (l) => l.every((c) => mismaFechaAnual(c.dia, c.mes, l[0].dia, l[0].mes, 1));
  const opcion = (c) => ({ id: Number(c.id), nombre: c.nombre, dia: Number(c.dia), mes: Number(c.mes), fuente: c.fuente });
  const unificar = [];
  const conflictos = [];
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    const cal = g.filter(esCalendario);
    const base = cal.length ? cal : g;
    if (igualFecha(base)) {
      const queda = mejor(base);
      unificar.push({ queda: Number(queda.id), duplicados: g.filter((c) => c !== queda).map((c) => Number(c.id)), nombre: queda.nombre });
    } else {
      // Fechas distintas en los calendarios (o solo WhatsApp): elige JO. Una
      // opción por fecha, la de mejor fuente.
      const porFecha = new Map();
      for (const c of [...base].sort((x, y) => (PRIORIDAD_FUENTE[y.fuente] || 0) - (PRIORIDAD_FUENTE[x.fuente] || 0))) {
        const k = `${c.dia}/${c.mes}`;
        if (!porFecha.has(k)) porFecha.set(k, c);
      }
      conflictos.push({ nombre: mejor(base).nombre, ids: g.map((c) => Number(c.id)), opciones: [...porFecha.values()].map(opcion) });
    }
  }
  return { unificar, conflictos };
}

module.exports = {
  auditarCumples,
  mismaPersonaCumple,
  vencimientosRecurrentes,
  linkGoogleCalendar,
  mismoAsunto,
  textoSaludo,
  TZ, SEPARADOR, hoyISO, sinAcentos, normalizarNombre, recortar, claveTema, sumarDias, diasEntre,
  fechaDesdeTexto, fechaCorta, urgencia, proximoCumple, cumpleConocido, mismaFechaAnual, seccionCumples,
  ordenarPendientes, lineaPendiente, seccionPendientes, seccionAgenda, parsearComando, textoAyuda,
  seccionGruposCorta, formatearBrief, ICONO_TIPO, nombreDeCumple, fechaDeAtajo, parsearCumplesTexto, parsearAgendaTexto,
};

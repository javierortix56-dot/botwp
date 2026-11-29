// Analítica de la app: funciones puras sobre filas de la base (pendientes,
// mensajes y cumpleaños). Sin Gemini: todo se calcula acá y los «insights» son
// frases armadas con reglas, así la pestaña Análisis no gasta cuota.
const OFFSET_AR = 3 * 3600; // Argentina, UTC-3 sin horario de verano

const FUENTES = { wa: 'WhatsApp', gmail: 'Gmail', sin_responder: 'Sin responder', manual: 'Tus recordatorios' };
const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

// Desde esta fecha la base guarda si un mensaje es propio (es_propio). Antes la
// columna vale 0 para todo y no se puede distinguir lo recibido de lo enviado:
// esos mensajes no entran en la actividad (en 90 días sí caen dentro del período).
const SEGUIMIENTO_PROPIO = Date.parse('2026-09-16T03:00:00Z') / 1000;

// Fecha local (AAAA-MM-DD) de un timestamp en segundos.
function diaLocal(ts) {
  return new Date((Number(ts) - OFFSET_AR) * 1000).toISOString().slice(0, 10);
}

function horaLocal(ts) {
  return new Date((Number(ts) - OFFSET_AR) * 1000).getUTCHours();
}

function diaSemanaLocal(ts) {
  return new Date((Number(ts) - OFFSET_AR) * 1000).getUTCDay();
}

function sumarDias(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const etiquetaDia = (iso) => `${Number(iso.slice(8))}/${Number(iso.slice(5, 7))}`;

function mediana(valores) {
  const v = [...valores].sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

const redondear = (n, d = 1) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

/**
 * Cortes de tiempo para los gráficos: diarios en 7 días, semanales en 30 y 90.
 * Devuelve [{ desde, hasta, etiqueta }] con fechas locales inclusivas.
 */
function cortes(hoy, dias) {
  const paso = dias <= 7 ? 1 : 7;
  const n = Math.ceil(dias / paso);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const hasta = sumarDias(hoy, -i * paso);
    const desde = sumarDias(hasta, -(paso - 1));
    out.push({ desde, hasta, etiqueta: paso === 1 ? DIAS_CORTOS[new Date(`${hasta}T12:00:00Z`).getUTCDay()] : etiquetaDia(desde) });
  }
  return out;
}

const enCorte = (iso, c) => iso >= c.desde && iso <= c.hasta;

/** Pendientes: creados vs cerrados, tiempo de cierre, de dónde vienen. */
function analizarPendientes(pendientes, { ahora, dias, hoy }) {
  const desde = ahora - dias * 86400;
  const prevDesde = desde - dias * 86400;
  const validos = (pendientes || []).filter((p) => p.estado !== 'ignorado');
  const cerradoReal = (p) => ['hecho', 'descartado'].includes(p.estado) && p.cerrado_en;
  const abiertos = validos.filter((p) => p.estado === 'abierto' && p.tipo !== 'evento');
  const creados = validos.filter((p) => Number(p.creado_en) >= desde && p.tipo !== 'evento');
  const cerrados = validos.filter((p) => cerradoReal(p) && Number(p.cerrado_en) >= desde && p.tipo !== 'evento');
  const cerradosPrev = validos.filter((p) => cerradoReal(p) && Number(p.cerrado_en) >= prevDesde && Number(p.cerrado_en) < desde && p.tipo !== 'evento');
  const hechos = cerrados.filter((p) => p.estado === 'hecho');
  const tiempos = hechos.map((p) => (Number(p.cerrado_en) - Number(p.creado_en)) / 86400).filter((d) => d >= 0);

  const porFuente = Object.entries(FUENTES).map(([fuente, etiqueta]) => ({
    fuente, etiqueta,
    abiertos: abiertos.filter((p) => p.fuente === fuente).length,
    cerrados: cerrados.filter((p) => p.fuente === fuente).length,
  })).filter((f) => f.abiertos || f.cerrados);

  const serie = cortes(hoy, dias).map((c) => ({
    etiqueta: c.etiqueta,
    creados: creados.filter((p) => enCorte(diaLocal(p.creado_en), c)).length,
    cerrados: cerrados.filter((p) => enCorte(diaLocal(p.cerrado_en), c)).length,
  }));

  return {
    abiertos: abiertos.length,
    vencidos: abiertos.filter((p) => p.fecha_limite && String(p.fecha_limite).slice(0, 10) < hoy).length,
    creados: creados.length,
    cerrados: cerrados.length,
    hechos: hechos.length,
    descartados: cerrados.length - hechos.length,
    cerradosPrev: cerradosPrev.length,
    tasaCierre: creados.length ? Math.round((cerrados.length / creados.length) * 100) : null,
    diasCierre: redondear(mediana(tiempos)),
    porFuente,
    serie,
  };
}

/**
 * Actividad de los chats: mensajes por día, chats con más movimiento, mapa de
 * calor por día y hora, y cuánto tardás en contestar en los individuales
 * (desde el primer mensaje que te mandan hasta tu respuesta, tope 7 días).
 */
function analizarActividad(mensajes, { dias, hoy, desde = SEGUIMIENTO_PROPIO, ahora }) {
  const lista = [...(mensajes || [])].filter((m) => Number(m.timestamp) >= desde).sort((a, b) => Number(a.timestamp) - Number(b.timestamp));
  // Días que realmente cubre la actividad (puede ser menos que el período).
  const diasReales = ahora ? Math.max(1, Math.min(dias, Math.ceil((ahora - Math.max(desde, ahora - dias * 86400)) / 86400))) : dias;
  const recibidos = lista.filter((m) => !Number(m.es_propio));
  const enviados = lista.length - recibidos.length;

  const serie = cortes(hoy, dias).map((c) => ({
    etiqueta: c.etiqueta,
    recibidos: recibidos.filter((m) => enCorte(diaLocal(m.timestamp), c)).length,
  }));

  const porChat = new Map();
  for (const m of recibidos) {
    const k = m.chat_id;
    if (!porChat.has(k)) porChat.set(k, { nombre: m.chat_nombre || 'Chat sin nombre', n: 0, grupo: String(k).endsWith('@g.us') });
    const c = porChat.get(k);
    c.n++;
    if (m.chat_nombre && String(k).endsWith('@g.us')) c.nombre = m.chat_nombre;
  }
  const topChats = [...porChat.values()].sort((a, b) => b.n - a.n).slice(0, 6);

  const calor = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const m of recibidos) calor[diaSemanaLocal(m.timestamp)][horaLocal(m.timestamp)]++;
  let pico = { dia: 0, hora: 0, n: 0 };
  calor.forEach((fila, d) => fila.forEach((n, h) => { if (n > pico.n) pico = { dia: d, hora: h, n }; }));

  // Tiempo de respuesta en chats individuales.
  const esperas = [];
  const pendientePorChat = new Map();
  for (const m of lista) {
    if (String(m.chat_id).endsWith('@g.us')) continue;
    if (!Number(m.es_propio)) {
      if (!pendientePorChat.has(m.chat_id)) pendientePorChat.set(m.chat_id, Number(m.timestamp));
    } else if (pendientePorChat.has(m.chat_id)) {
      const horas = (Number(m.timestamp) - pendientePorChat.get(m.chat_id)) / 3600;
      if (horas >= 0 && horas <= 7 * 24) esperas.push(horas);
      pendientePorChat.delete(m.chat_id);
    }
  }

  return {
    recibidos: recibidos.length,
    enviados,
    porDia: diasReales ? Math.round(recibidos.length / diasReales) : 0,
    diasReales,
    serie,
    topChats,
    calor,
    pico: pico.n ? { dia: DIAS_CORTOS[pico.dia], hora: pico.hora } : null,
    respuestaHoras: redondear(mediana(esperas)),
    respuestasMedidas: esperas.length,
  };
}

/** Cumpleaños: cuántos te importan por mes y cuántos quedan por marcar. */
function analizarCumples(cumples, { hoy, proximoCumple }) {
  const porMes = Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, importan: 0, sinMarcar: 0 }));
  let proximos30 = 0;
  for (const c of cumples || []) {
    const mes = Number(c.mes);
    if (!(mes >= 1 && mes <= 12)) continue;
    if (Number(c.interesa) === 1) porMes[mes - 1].importan++;
    else if (c.interesa == null) porMes[mes - 1].sinMarcar++;
    if (Number(c.interesa) === 1 && proximoCumple(Number(c.dia), mes, hoy).dias <= 30) proximos30++;
  }
  const marcados = (cumples || []).filter((c) => c.interesa != null).length;
  return {
    total: (cumples || []).length,
    importan: (cumples || []).filter((c) => Number(c.interesa) === 1).length,
    sinMarcar: (cumples || []).filter((c) => c.interesa == null).length,
    marcadoPct: (cumples || []).length ? Math.round((marcados / cumples.length) * 100) : 0,
    proximos30,
    porMes,
  };
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** Frases cortas con lo más llamativo del período (reglas, sin IA). */
function insights({ pendientes: p, actividad: a, cumples: c, dias }) {
  const out = [];
  const periodo = dias === 7 ? 'esta semana' : `en los últimos ${dias} días`;
  if (p.cerrados || p.cerradosPrev) {
    const dif = p.cerrados - p.cerradosPrev;
    out.push({ tono: dif >= 0 ? 'bien' : 'ojo', texto: `Cerraste ${plural(p.cerrados, 'pendiente', 'pendientes')} ${periodo}${p.cerradosPrev ? `, ${dif >= 0 ? `${dif} más` : `${-dif} menos`} que el período anterior` : ''}.` });
  }
  if (p.vencidos) out.push({ tono: 'ojo', texto: `Tenés ${plural(p.vencidos, 'pendiente vencido', 'pendientes vencidos')}: conviene resolverlos o posponerlos.` });
  if (p.diasCierre != null) out.push({ tono: 'neutro', texto: `Tardás en promedio ${p.diasCierre < 1 ? 'menos de un día' : plural(p.diasCierre, 'día', 'días')} en cerrar un pendiente.` });
  const fuerte = [...p.porFuente].sort((x, y) => y.abiertos - x.abiertos)[0];
  if (fuerte?.abiertos >= 3) out.push({ tono: 'neutro', texto: `La mayoría de lo abierto viene de ${fuerte.etiqueta} (${fuerte.abiertos}).` });
  if (a.respuestaHoras != null && a.respuestasMedidas >= 3) {
    out.push({ tono: a.respuestaHoras > 12 ? 'ojo' : 'bien', texto: `En chats individuales contestás en ${a.respuestaHoras < 1 ? 'menos de una hora' : `unas ${Math.round(a.respuestaHoras)} h`} (mediana).` });
  }
  if (a.topChats[0] && a.recibidos) {
    const pct = Math.round((a.topChats[0].n / a.recibidos) * 100);
    if (pct >= 30) out.push({ tono: 'neutro', texto: `${a.topChats[0].nombre} concentra el ${pct}% de los mensajes que recibís.` });
  }
  if (a.pico) out.push({ tono: 'neutro', texto: `El momento de más mensajes es el ${a.pico.dia} a las ${a.pico.hora} h.` });
  if (c.sinMarcar) out.push({ tono: 'ojo', texto: `Te quedan ${plural(c.sinMarcar, 'cumpleaños', 'cumpleaños')} sin marcar (${c.marcadoPct}% revisado).` });
  return out.slice(0, 6);
}

/** Todo junto para /api/analisis. */
function calcular({ pendientes, mensajes, cumples, ahora = Math.floor(Date.now() / 1000), dias = 30, proximoCumple }) {
  const hoy = diaLocal(ahora);
  const p = analizarPendientes(pendientes, { ahora, dias, hoy });
  const a = analizarActividad(mensajes, { dias, hoy, ahora });
  const c = analizarCumples(cumples, { hoy, proximoCumple });
  return { dias, pendientes: p, actividad: a, cumples: c, insights: insights({ pendientes: p, actividad: a, cumples: c, dias }) };
}

module.exports = { SEGUIMIENTO_PROPIO, calcular, analizarPendientes, analizarActividad, analizarCumples, insights, cortes, diaLocal, mediana };

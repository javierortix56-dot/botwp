global.crypto = require('crypto').webcrypto;

require('dotenv').config();

const REQUIRED_ENV = ['GEMINI_API_KEY', 'TURSO_URL', 'TURSO_TOKEN', 'MY_WHATSAPP_ID'];
const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`[Bot] Faltan variables de entorno: ${missing.join(', ')}`);
  process.exit(1);
}

// Red de seguridad: un error transitorio (ej. un 502 de Turso en un handler
// async de Baileys) NO debe tumbar el proceso. Preferimos un bot vivo que
// logea y sigue, antes que un crash-loop que deja de mandar digests.
process.on('unhandledRejection', (reason) => {
  console.error(`[Bot] unhandledRejection (no fatal):`, reason?.message || reason);
});
process.on('uncaughtException', (err) => {
  console.error(`[Bot] uncaughtException (no fatal):`, err?.message || err);
});

const http = require('http');
const fs = require('fs');
const path = require('path');
const cron = require('node-cron');
const QRCode = require('qrcode');
const nodeCrypto = require('crypto');
const zlib = require('zlib');
const panel = require('./panel');
const {
  conectar,
  obtenerMensajesSinProcesar,
  obtenerMensajesDesde,
  obtenerChatsSinResponder,
  marcarProcesados,
  guardarMensaje,
  limpiarAuth,
  obtenerChatsDistintos,
  obtenerContactos,
  guardarReporte,
  obtenerReportes,
  obtenerReporte,
  registrarFallos,
  contarPendientes,
  obtenerAjuste,
  guardarAjuste,
  ultimoReporte,
  guardarPendiente,
  obtenerPendientes,
  obtenerPendientesCerrados,
  obtenerPendientesPorClaves,
  cerrarPendientes,
  cerrarPendientesPorClave,
  posponerPendiente,
  reabrirPendiente,
  cerrarSinResponderSalvo,
  vencerPendientes,
  obtenerRecordatoriosParaAvisar,
  marcarRecordatorioAvisado,
  guardarCumple,
  obtenerCumples,
  marcarCumples,
  sugerirCumples,
  repararNombresChats,
  unificarCumples,
  actualizarTituloPendiente,
  actualizarTemasChat,
  confirmarOcultos,
  guardarIdeasCumple,
  confirmarPendiente,
  chatsEnfriando,
  buscarTextoEnMensajes,
  obtenerMensajesCumple,
  obtenerChatsConRespuestaPropia,
  guardarCorreos,
  obtenerCorreosSinProcesar,
  marcarCorreos,
  reemplazarAgendaGoogle,
  obtenerAgendaGoogle,
  buscarMensajes,
  obtenerPendientesParaAnalisis,
  obtenerActividad,
  guardarResumenChat,
  obtenerResumenesChat,
  anotarCorreo,
  obtenerCorreosRecientes,
  ocultarEvento,
  mostrarEvento,
  reabrirMensajesRecientes,
  obtenerEventosOcultos,
  ocultarCumplesSinChat,
} = require('./db');
const analitica = require('./analitica');
const {
  iniciarCliente,
  enviarTextoLibre,
  estaConectado,
  conectarBajoDemanda,
  desconectar: desconectarWA,
  esperarSincronizacion,
} = require('./whatsapp');
const {
  analizarChat, analizarIndividuales, generarTitular, filtrarSinResponder, filtrarEsperandoRespuesta, acortarTitulos, usoGemini, cargarUsoGuardado,
  analizarCorreos, detectarCumples, interpretarComando, responderConsulta,
} = require('./gemini');
const asistente = require('./asistente');
const app = require('./app');
const { recargar: recargarFiltros, obtenerOpcionesGrupo, detalleDefecto, buscarIntereses, esTrivial } = require('./filtros');

let config = require('./config.json');

const https = require('https');

const PORT = process.env.PORT || 3000;

// Recarga config.json sobre el MISMO objeto: whatsapp.js y gemini.js guardan
// una referencia a él y tienen que ver los cambios sin reiniciar.
function recargarConfig() {
  try {
    const nuevo = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
    for (const k of Object.keys(config)) delete config[k];
    Object.assign(config, nuevo);
    recargarFiltros(); // que el filtro de captura use los grupos/VIPs nuevos sin reiniciar
    console.log(`[Config] Recargada`);
  } catch (err) {
    console.error(`[Config] Error recargando:`, err.message);
  }
}

// Texto de WhatsApp (*negrita*, _cursiva_, ~tachado~) a texto plano para ntfy.
function textoPlano(texto) {
  return String(texto || '').replace(/(^|[\s(])[*_~]([^*_~\n]+)[*_~](?=$|[\s).,;:!?])/gm, '$1$2');
}

/**
 * Notificación push por ntfy. opciones: prioridad (min|low|default|high|urgent),
 * tags (emojis de ntfy), click (URL al tocar la notificación).
 * El título va codificado (RFC 2047) para admitir acentos y emojis, y el
 * cuerpo se recorta a ~3.8 KB: más largo, ntfy lo manda como archivo adjunto.
 */
// ── Web Push (notificaciones de la app) ────────────────────────────────────
// Sin dependencias: claves VAPID (P-256) guardadas en Turso, firma ES256 del
// JWT y cifrado aes128gcm (RFC 8291) con el crypto de Node. Si hay al menos un
// dispositivo suscripto, las notificaciones salen por acá (abren la app) en
// vez de ntfy (que en el iPhone abre Safari).
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
let clavesVapid = null;
async function obtenerClavesVapid() {
  if (clavesVapid) return clavesVapid;
  let k = await obtenerAjuste('vapid');
  if (!k?.privada) {
    const { publicKey, privateKey } = nodeCrypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    k = { publica: b64u(publicKey.export({ type: 'spki', format: 'der' }).subarray(-65)), privada: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64') };
    await guardarAjuste('vapid', k);
  }
  clavesVapid = { publica: k.publica, privada: nodeCrypto.createPrivateKey({ key: Buffer.from(k.privada, 'base64'), format: 'der', type: 'pkcs8' }) };
  return clavesVapid;
}
let suscripcionesPush = null;
async function obtenerSuscripcionesPush() {
  if (!suscripcionesPush) suscripcionesPush = (await obtenerAjuste('push_subs')) || [];
  return suscripcionesPush;
}
async function guardarSuscripcionPush(sub) {
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth || !/^https:\/\//.test(sub.endpoint)) return false;
  const lista = (await obtenerSuscripcionesPush()).filter((x) => x.endpoint !== sub.endpoint);
  lista.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
  suscripcionesPush = lista.slice(-10);
  return guardarAjuste('push_subs', suscripcionesPush);
}
function cifrarPush(sub, texto) {
  const uaPub = deB64u(sub.keys.p256dh);
  const auth = deB64u(sub.keys.auth);
  const ecdh = nodeCrypto.createECDH('prime256v1');
  const asPub = ecdh.generateKeys();
  const secreto = ecdh.computeSecret(uaPub);
  const hmac = (k, d) => nodeCrypto.createHmac('sha256', k).update(d).digest();
  const ikm = hmac(hmac(auth, secreto), Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub, Buffer.from([1])]));
  const sal = nodeCrypto.randomBytes(16);
  const prk = hmac(sal, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const c = nodeCrypto.createCipheriv('aes-128-gcm', cek, nonce);
  const cifrado = Buffer.concat([c.update(Buffer.concat([Buffer.from(texto), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([sal, rs, Buffer.from([asPub.length]), asPub, cifrado]);
}
function jwtVapid(endpoint, claves) {
  const aud = new URL(endpoint).origin;
  const datos = `${b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: urlPublica() || 'https://botwp.app' }))}`;
  const firma = nodeCrypto.sign('sha256', Buffer.from(datos), { key: claves.privada, dsaEncoding: 'ieee-p1363' });
  return `${datos}.${b64u(firma)}`;
}
async function enviarWebPush(titulo, cuerpo, url) {
  const subs = await obtenerSuscripcionesPush();
  if (!subs.length) return 0;
  const claves = await obtenerClavesVapid();
  const destino = url && url.startsWith(urlPublica()) ? url.slice(urlPublica().length) || '/app' : (url || '/app');
  const payload = JSON.stringify({ titulo: String(titulo).slice(0, 120), cuerpo: textoPlano(cuerpo).slice(0, 600), url: destino });
  let enviados = 0;
  const vencidas = [];
  await Promise.all(subs.map((sub) => new Promise((ok) => {
    try {
      const cuerpoCif = cifrarPush(sub, payload);
      const u = new URL(sub.endpoint);
      const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: 'POST', headers: {
        'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'Content-Length': cuerpoCif.length, TTL: '86400', Urgency: 'normal',
        Authorization: `vapid t=${jwtVapid(sub.endpoint, claves)}, k=${claves.publica}`,
      } }, (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) enviados++;
        else if ([404, 410].includes(res.statusCode)) vencidas.push(sub.endpoint);
        else console.error(`[Push] El servicio respondió ${res.statusCode}`);
        res.resume();
        ok();
      });
      req.on('error', (err) => { console.error('[Push] Error:', err.message); ok(); });
      req.end(cuerpoCif);
    } catch (err) { console.error('[Push] Error cifrando:', err.message); ok(); }
  })));
  if (vencidas.length) { suscripcionesPush = subs.filter((s2) => !vencidas.includes(s2.endpoint)); await guardarAjuste('push_subs', suscripcionesPush); }
  if (enviados) console.log(`[Push] «${titulo}» enviada a ${enviados} dispositivo(s)`);
  return enviados;
}

function postNtfy(title, body, opciones = {}) {
  // Con la app suscripta, la notificación sale por Web Push (abre la app).
  obtenerSuscripcionesPush().then((subs) => {
    if (subs.length) {
      const destino = opciones.click || (opciones.acciones || [])[0]?.url;
      return enviarWebPush(title, body, destino).then((n) => { if (!n) enviarNtfy(title, body, opciones); });
    }
    return enviarNtfy(title, body, opciones);
  }).catch(() => enviarNtfy(title, body, opciones));
}

function enviarNtfy(title, body, { prioridad = 'default', tags = [], click, acciones = [] } = {}) {
  if (!process.env.NTFY_TOPIC) {
    console.warn(`[ntfy] NTFY_TOPIC no configurado — notificación "${title}" omitida`);
    return;
  }
  let texto = textoPlano(body);
  if (Buffer.byteLength(texto) > 3800) {
    while (Buffer.byteLength(texto) > 3700) texto = texto.slice(0, Math.floor(texto.length * 0.95));
    texto = `${texto.trimEnd()}\n\n… (sigue en el panel)`;
  }
  const buf = Buffer.from(texto);
  const headers = {
    'Title': `=?UTF-8?B?${Buffer.from(String(title)).toString('base64')}?=`,
    'Priority': prioridad,
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': buf.length,
  };
  if (tags.length) headers.Tags = tags.join(',');
  if (click) headers.Click = click;
  // Botones bajo la notificación ("view" abre una URL). Las etiquetas van sin
  // acentos: los headers HTTP no admiten caracteres fuera de ASCII.
  if (acciones.length) headers.Actions = acciones.map((a) => `view, ${a.etiqueta}, ${a.url}`).join('; ');
  const req = https.request({ hostname: 'ntfy.sh', path: `/${process.env.NTFY_TOPIC}`, method: 'POST', headers }, (res) => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      console.log(`[ntfy] Notificación "${title}" enviada (${res.statusCode})`);
    } else {
      console.error(`[ntfy] ntfy.sh respondió ${res.statusCode} para "${title}"`);
    }
    res.resume();
  });
  req.on('error', (err) => console.error(`[ntfy] Error:`, err.message));
  req.write(buf);
  req.end();
}

// Alertas proactivas por ntfy (sesión caída, cuota agotada...), como mucho una
// cada `horas` por tipo para no saturar.
const ultimasAlertas = new Map();
function alertar(tipo, titulo, texto, horas = 6) {
  const antes = ultimasAlertas.get(tipo) || 0;
  if (Date.now() - antes < horas * 3600 * 1000) return;
  ultimasAlertas.set(tipo, Date.now());
  postNtfy(titulo, texto, { prioridad: 'urgent', tags: ['warning'], click: urlPublica() });
}

// Prioridad de la notificación según lo que trae el resumen.
/**
 * Notificación de un resumen: aviso corto con botón al panel. Si el resumen no
 * trae temas (todo tranquilo, un error o la cuota agotada) el texto ya es
 * corto y va completo.
 */
function notificarResumen({ texto, meta, totalTemas, idReporte, etiqueta }) {
  // El toque abre la app (pendientes con un toque para cerrar). El resumen
  // completo, como se mandaba antes por WhatsApp, queda en el segundo botón.
  const url = `${urlPublica()}/app`;
  const acciones = [{ etiqueta: 'Abrir app', url }];
  if (idReporte) acciones.push({ etiqueta: 'Ver resumen', url: `${urlPublica()}/reporte?id=${idReporte}` });
  const hora = new Date().toLocaleTimeString('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
  const base = opcionesNtfy(meta);
  if (!totalTemas) {
    postNtfy(`Resumen ${etiqueta || ''}`.trim(), texto, { ...base, click: url, acciones });
    return;
  }
  const { titulo, cuerpo } = formato.avisoNtfy(meta, { hora, etiqueta });
  postNtfy(titulo, cuerpo, { ...base, click: url, acciones });
}

/**
 * Por dónde sale el resumen: "ntfy" (solo notificación push con botón a la app),
 * "whatsapp" o "ambos" (config.notificaciones.canal). Sin NTFY_TOPIC, siempre
 * WhatsApp para no perder el resumen. WhatsApp sigue sirviendo para los
 * comandos en cualquier caso.
 */
function canalResumen() {
  if (!process.env.NTFY_TOPIC) return 'whatsapp';
  const c = config.notificaciones?.canal;
  return ['whatsapp', 'ambos'].includes(c) ? c : 'ntfy';
}
const porWhatsApp = () => canalResumen() !== 'ntfy';

/** Entrega un resumen por el canal configurado. Devuelve si salió. */
async function entregarResumen(texto) {
  if (!porWhatsApp()) return true; // ntfy lo manda notificarResumen; el texto queda en la app
  try {
    return await enviarResumen(texto);
  } catch (err) {
    console.error(`[Envío] No se pudo mandar por WhatsApp:`, err.message);
    return false;
  }
}

function opcionesNtfy(meta = {}) {
  if (meta.urgentes > 0) return { prioridad: 'high', tags: ['rotating_light'], click: urlPublica() };
  if (meta.pendientes > 0) return { prioridad: 'default', tags: ['pushpin'], click: urlPublica() };
  return { prioridad: 'low', tags: ['white_check_mark'], click: urlPublica() };
}

async function enviarPrueba() {
  const hora = new Date().toLocaleTimeString('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  const texto = `🔔 *Prueba de BotWP* — ${hora}\nSi leés esto, el bot puede escribirte. Los resúmenes llegan a las ${(config.resumen?.horas_digest || []).map((e) => { const m = /^(\d+)\s+(\d+)/.exec(e); return m ? `${m[2].padStart(2, '0')}:${m[1].padStart(2, '0')}` : e; }).join(' y ')}.`;
  try {
    await enviarTextoLibre(texto);
  } catch (err) {
    console.error('[Prueba] No se pudo enviar por WhatsApp:', err.message);
  }
  postNtfy('Prueba de BotWP', texto, { prioridad: 'default', tags: ['bell'], click: urlPublica() });
}

function resolverNombreIndiv(raw, contactos) {
  if (!raw) return 'Desconocido';
  if (raw.includes('@')) {
    const desdeAgenda = contactos.get(raw);
    if (desdeAgenda) return desdeAgenda;
    const num = raw.split('@')[0];
    return num.match(/^\d+$/) ? `+${num}` : raw;
  }
  return raw;
}

const TZ = 'America/Argentina/Buenos_Aires';

function hoyISO() {
  return new Date().toLocaleDateString('en-CA', { timeZone: TZ });
}

function horaActual() {
  return Number(new Date().toLocaleString('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }));
}

// Formato de la sección de grupos, intereses y detalle: ver formato.js
const formato = require('./formato');
const { SEPARADOR, formatearIntereses, htmlDesdeTexto } = formato;
const formatearDetalle = (resumenesChats, coincidencias, etiqueta, conversaciones) => formato.formatearDetalle(resumenesChats, coincidencias, etiqueta, config.resumen, conversaciones);

function urlPublica() {
  return (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || 'https://botwp-nivv.onrender.com').replace(/\/$/, '');
}

/**
 * Guarda el detalle completo como reporte y devuelve el texto de WhatsApp con el
 * link al final. Si no hay detalle (o no se pudo guardar) devuelve el texto tal cual.
 */
async function adjuntarDetalle(texto, detalle, nMensajes, nTemas) {
  if (!detalle) return texto;
  const id = await guardarReporte('detalle', detalle, nMensajes, nTemas);
  if (!id) return texto;
  return `${texto}\n\n🔎 *Todo lo que se habló, chat por chat:*\n${urlPublica()}/reporte?id=${id}`;
}

function recortar(texto, max = 80) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// ── Asistente: pendientes persistentes ──────────────────────────────────────
// Todo lo que hay que resolver vive en la tabla `pendientes` (WhatsApp, Gmail,
// chats sin responder y recordatorios propios). Cada digest agrega, actualiza o
// cierra ítems; JO los cierra con «listo N» desde WhatsApp o desde el panel.

const fechaValida = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?/.test(v.trim()) ? v.trim().slice(0, 16) : null);

// "Banco Galicia <avisos@galicia.com>" → "Banco Galicia"
function remitenteCorto(de) {
  const s = String(de || '').trim();
  const m = /^"?([^"<]+?)"?\s*<[^>]+>$/.exec(s);
  if (m) return m[1].trim();
  return s.replace(/@.*$/, '') || 'Gmail';
}

// Pendientes de WhatsApp abiertos, agrupados por chat (ref = chat_id).
async function pendientesPorChat() {
  const abiertos = await obtenerPendientes();
  const porRef = new Map();
  for (const p of abiertos) {
    if (p.fuente !== 'wa' || !p.ref) continue;
    if (!porRef.has(p.ref)) porRef.set(p.ref, []);
    porRef.get(p.ref).push(p);
  }
  return porRef;
}

/**
 * Pasa a la lista de pendientes lo que el análisis de un chat encontró:
 *  - acciones y pagos para JO (para_mi, pendientes)
 *  - eventos con fecha: los de JO y, en grupos que no son de compraventa, los
 *    del grupo con relevancia 2+ (actos, reuniones de padres, salidas)
 *  - cierra los que el chat muestra resueltos o cancelados
 * Un tema que Gemini identificó con "pid" actualiza ese mismo pendiente.
 */
async function sincronizarChat({ chatId, chatNombre, temas = [], menores = [], cerrados = [], esGrupo = false, modo = 'normal' }, previos = []) {
  const porPid = new Map(previos.map((p) => [Number(p.id), p]));
  let nuevos = 0;
  let cerradosN = 0;
  for (const t of cerrados) {
    if (t.pid && porPid.has(t.pid)) cerradosN += (await cerrarPendientes([t.pid], 'hecho')).length;
    else cerradosN += await cerrarPendientesPorClave([asistente.claveTema(chatId, t.tema)]);
  }
  for (const t of [...temas, ...menores]) {
    const fecha = fechaValida(t.fecha_limite);
    let tipo = null;
    if (t.estado === 'pendiente' && t.para_mi && ['accion', 'pago'].includes(t.tipo)) tipo = t.tipo;
    else if (t.tipo === 'evento' && fecha && ['pendiente', 'informativo'].includes(t.estado)
      && (t.para_mi || (esGrupo && modo !== 'catalogo' && (t.relevancia || 1) >= 2))) tipo = 'evento';
    // En un chat individual, un plan acordado con fecha («asado mañana», «nos
    // vemos el jueves») es tuyo aunque Gemini lo haya dejado como info: entra a
    // la agenda como «¿va?» y lo confirmás vos. Solo si es un evento y vos
    // participaste del acuerdo (la cita incluye un mensaje tuyo); un pago o una
    // cita ajena que mencionó la otra persona no cuenta.
    else if (!esGrupo && fecha && fecha.slice(0, 10) >= asistente.hoyISO() && ['pendiente', 'informativo'].includes(t.estado) && (t.relevancia || 1) >= 2 && esPlanAcordado(t)) tipo = 'evento';
    if (!tipo) continue;
    const previo = t.pid ? porPid.get(t.pid) : null;
    const r = await guardarPendiente({
      clave: previo?.clave || asistente.claveTema(chatId, t.tema),
      tipo,
      titulo: tipo === 'accion' ? (t.accion || t.resumen) : (tipo === 'evento' && t.titulo ? t.titulo : t.resumen),
      origen: esGrupo ? `${chatNombre}${t.de && tipo !== 'evento' ? ` · ${t.de}` : ''}` : chatNombre,
      fuente: 'wa',
      ref: chatId,
      fecha_limite: fecha,
      cita: Array.isArray(t.cita) && t.cita.length ? JSON.stringify(t.cita) : null,
    });
    if (r?.nuevo) nuevos++;
  }
  return { nuevos, cerrados: cerradosN };
}

/**
 * Chats individuales donde te escribieron y no contestaste → pendientes de tipo
 * "responder". Gemini decide una sola vez por mensaje si espera respuesta (lo
 * que no espera queda registrado como "ignorado" para no volver a preguntar).
 * Un chat sale de la lista solo cuando contestás (texto, audio, sticker,
 * reacción o una llamada atendida), cuando lo cerrás con «listo N» o cuando
 * pasan `sin_responder.dias` días. Si la otra persona vuelve a escribir, vuelve.
 */
async function sincronizarSinResponder({ forzar = false } = {}) {
  const cfg = config.sin_responder || {};
  if (cfg.activado === false && !forzar) return { nuevos: 0 };
  const propio = (process.env.MY_WHATSAPP_ID || '').replace('@c.us', '@s.whatsapp.net');
  const candidatos = await obtenerChatsSinResponder({
    dias: cfg.dias ?? 7,
    horasMin: cfg.horas_minimas ?? 3,
    maxChats: cfg.max_chats ?? 30,
    excluir: [propio],
  });
  if (candidatos === null) return { error: true, nuevos: 0 };
  const clave = (chatId, ts) => `sr:${chatId}:${ts}`;
  const claves = candidatos.map((c) => clave(c.chat_id, c.ts_ult));
  const conocidas = new Set((await obtenerPendientesPorClaves(claves)).map((p) => p.clave));
  const sinVer = candidatos.filter((c) => !conocidas.has(clave(c.chat_id, c.ts_ult)));
  let nuevos = 0;
  let sinFiltro = false;
  if (sinVer.length) {
    const contactos = await obtenerContactos().catch(() => new Map());
    const chats = sinVer.map((c) => {
      const ultimoAjeno = [...c.mensajes].reverse().find((m) => !m.es_propio);
      return {
        chatId: c.chat_id,
        nombre: contactos.get(c.chat_id) || ultimoAjeno?.remitente || resolverNombreIndiv(c.chat_id, contactos),
        mensajes: c.mensajes,
        ts: c.ts_ult,
        ultimo: ultimoAjeno?.cuerpo || '',
      };
    });
    const filtrados = await filtrarSinResponder(chats);
    if (filtrados === null) {
      sinFiltro = true; // se reintenta en el próximo digest
    } else {
      const espera = new Map(filtrados.map((f) => [f.chatId, f]));
      for (const c of chats) {
        const f = espera.get(c.chatId);
        const r = await guardarPendiente({
          clave: clave(c.chatId, c.ts),
          tipo: 'responder',
          titulo: f?.que_piden || `Te escribió: "${recortar(c.ultimo, 90)}"`,
          origen: c.nombre,
          fuente: 'sin_responder',
          ref: c.chatId,
        });
        if (!r) continue;
        if (!f) await cerrarPendientes([r.id], 'ignorado');
        else if (r.nuevo) nuevos++;
      }
    }
  }
  const cerrados = await cerrarSinResponderSalvo(claves);
  console.log(`[Sin responder] ${candidatos.length} chats sin respuesta, ${nuevos} nuevos para responder, ${cerrados} cerrados (ya contestaste o vencieron)${sinFiltro ? ' — falló Gemini, se reintenta' : ''}`);
  return { nuevos, cerrados, sinFiltro };
}

/**
 * Lo inverso: chats individuales donde escribiste vos (pediste o preguntaste
 * algo) y la otra persona no contestó en `esperando.horas_minimas` (12 h) →
 * pendiente «⏳ te deben respuesta» y una push. Sale de la lista cuando la otra
 * persona contesta o pasan `esperando.dias` días.
 */
async function sincronizarEsperandoRespuesta() {
  const cfg = config.esperando || {};
  if (cfg.activado === false) return { nuevos: 0 };
  const propio = (process.env.MY_WHATSAPP_ID || '').replace('@c.us', '@s.whatsapp.net');
  const candidatos = await obtenerChatsSinResponder({ dias: cfg.dias ?? 7, horasMin: cfg.horas_minimas ?? 12, maxChats: cfg.max_chats ?? 25, excluir: [propio], ultimoMio: true });
  if (candidatos === null) return { error: true, nuevos: 0 };
  const clave = (chatId, ts) => `er:${chatId}:${ts}`;
  const claves = candidatos.map((c) => clave(c.chat_id, c.ts_ult));
  const conocidas = new Set((await obtenerPendientesPorClaves(claves)).map((p) => p.clave));
  const sinVer = candidatos.filter((c) => !conocidas.has(clave(c.chat_id, c.ts_ult)));
  let nuevos = 0;
  if (sinVer.length) {
    const contactos = await obtenerContactos().catch(() => new Map());
    const yo = (config.nombre_dueno || '').trim();
    const chats = sinVer.map((c) => {
      const ajeno = [...c.mensajes].reverse().find((m) => !Number(m.es_propio));
      const conNombre = [...c.mensajes].reverse().find((m) => m.chat_nombre && m.chat_nombre !== yo);
      return { chatId: c.chat_id, nombre: contactos.get(c.chat_id) || ajeno?.remitente || conNombre?.chat_nombre || resolverNombreIndiv(c.chat_id, contactos), mensajes: c.mensajes, ts: c.ts_ult };
    });
    const filtrados = await filtrarEsperandoRespuesta(chats);
    if (filtrados === null) return { error: true, nuevos: 0 };
    const espera = new Map(filtrados.map((f) => [f.chatId, f]));
    for (const c of chats) {
      const f = espera.get(c.chatId);
      const r = await guardarPendiente({ clave: clave(c.chatId, c.ts), tipo: 'espera', titulo: f?.que_pedi || 'Esperás su respuesta', origen: c.nombre, fuente: 'esperando', ref: c.chatId });
      if (!r) continue;
      if (!f) { await cerrarPendientes([r.id], 'ignorado'); continue; }
      if (!r.nuevo) continue;
      nuevos++;
      const wa = String(c.chatId).endsWith('@s.whatsapp.net') ? `https://wa.me/${String(c.chatId).split('@')[0]}` : null;
      postNtfy(`⏳ ${c.nombre} no te contestó`, f.que_pedi || 'Le escribiste y todavía no respondió.', {
        tags: ['hourglass'], click: wa || `${urlPublica()}/app#pendientes`,
        acciones: [...(wa ? [{ etiqueta: 'Abrir chat', url: wa }] : []), { etiqueta: 'Ver pendientes', url: `${urlPublica()}/app#pendientes` }],
      });
    }
  }
  const cerrados = await cerrarSinResponderSalvo(claves, 'esperando');
  console.log(`[Esperando] ${candidatos.length} chats donde escribiste último, ${nuevos} nuevos sin respuesta, ${cerrados} cerrados (ya te contestaron o vencieron)`);
  return { nuevos, cerrados };
}

/**
 * Arma la pestaña Chats: por chat, los temas vivos clasificados en «para vos»
 * (te piden algo o te comprometiste), «próximo» (tiene fecha por delante),
 * «contexto» (importante, sin acción) y «menor» (charla). Ordena los chats por
 * lo que tienen para vos.
 */
/**
 * Planes con fecha que ya estaban en los resúmenes de chats individuales (antes
 * no pasaban a la agenda): entran como «¿va?». Idempotente (clave estable).
 */
/**
 * ¿Es un plan que JO acordó? Un evento (o sin tipo, en resúmenes viejos) donde
 * el mensaje que lo respalda es de JO. Evita agendar fechas ajenas (el pago o el
 * turno de la otra persona) solo porque la mencionaron.
 */
function esPlanAcordado(t) {
  const yo = (config.nombre_dueno || '').trim() || 'DUEÑO';
  if (t.tipo != null && t.tipo !== 'evento') return false;
  return t.de === yo || (Array.isArray(t.cita) && t.cita.some((c) => c && c.de === yo));
}

async function planesDesdeResumenes() {
  const hoy = asistente.hoyISO();
  let n = 0;
  for (const x of await obtenerResumenesChat(Math.floor(Date.now() / 1000) - 7 * 86400)) {
    if (x.tipo !== 'persona') continue;
    for (const t of x.temas || []) {
      const dia = t.fecha ? String(t.fecha).slice(0, 10) : null;
      if (!dia || dia < hoy || t.resuelto || t.cerrado || (t.relevancia || 1) < 2 || !esPlanAcordado(t)) continue;
      const r = await guardarPendiente({
        clave: `res:${x.chat_id}:${asistente.normalizarNombre(t.texto).slice(0, 50)}`, tipo: 'evento', titulo: t.titulo || t.texto, origen: x.nombre,
        fuente: 'wa', ref: x.chat_id, fecha_limite: fechaValida(t.fecha), cita: Array.isArray(t.cita) && t.cita.length ? JSON.stringify(t.cita) : null,
      });
      if (r?.nuevo) n++;
    }
  }
  if (n) console.log(`[Planes] ${n} plan(es) de tus chats pasaron a la agenda para confirmar`);
  return n;
}

/**
 * Planes de WhatsApp que quedaron con el resumen entero como título (más de 45
 * caracteres): se piden títulos cortos a Gemini en una sola llamada. Cada plan
 * se intenta una vez (ajuste `titulos_intentados`), así no se gasta de más.
 */
async function acortarTitulosAgenda() {
  // id → intentos (99 = ya acortado). Un plan que Gemini omite o cuyo guardado
  // falla se reintenta, hasta 3 veces para no gastar de más.
  const estado = (await obtenerAjuste('titulos_intentados')) || {};
  const intentos = Array.isArray(estado) ? Object.fromEntries(estado.map((id) => [id, 99])) : estado;
  const largos = (await obtenerPendientes()).filter((p) => p.tipo === 'evento' && p.fuente === 'wa' && String(p.titulo).length > 45 && (intentos[p.id] || 0) < 3).slice(0, 15);
  if (!largos.length) return 0;
  const r = await acortarTitulos(largos.map((p) => ({ texto: p.titulo, con: p.origen, mensajes: leerCita(p.cita).map((c) => `${c.de}: ${c.texto}`) })));
  if (r === null) return 0; // falló Gemini: se reintenta en la próxima lectura
  let n = 0;
  const hechos = new Set();
  for (const x of r) { if (await actualizarTituloPendiente(largos[x.n].id, x.titulo)) { n++; hechos.add(x.n); } }
  largos.forEach((p, i) => { intentos[p.id] = hechos.has(i) ? 99 : (intentos[p.id] || 0) + 1; });
  const recientes = Object.keys(intentos).sort((a, b) => Number(b) - Number(a)).slice(0, 300);
  await guardarAjuste('titulos_intentados', Object.fromEntries(recientes.map((k) => [k, intentos[k]])));
  if (n) console.log(`[Planes] ${n} título(s) de la agenda acortados`);
  return n;
}

function organizarChats(resumenes, hoy) {
  const chats = [];
  const quietos = [];
  let paraVos = 0;
  let proximos = 0;
  for (const x of resumenes) {
    const temas = [];
    for (const t of x.temas || []) {
      if (t.resuelto || t.cerrado || !t.texto) continue;
      const dia = t.fecha ? String(t.fecha).slice(0, 10) : null;
      if (dia && dia < hoy) continue; // ya pasó
      const rel = t.relevancia || 1;
      const cat = (t.pendiente && (t.para_mi || ['accion', 'pago'].includes(t.tipo))) ? 'vos'
        : dia ? 'proximo' : rel >= 2 || x.tipo === 'catalogo' ? 'contexto' : 'menor';
      temas.push({ id: asistente.normalizarNombre(t.texto).slice(0, 80), texto: t.texto, relevancia: rel, de: t.de, cat, cuando: dia ? etiquetaFecha(t.fecha, hoy).cuando : '', cita: leerCita(t.cita) });
    }
    const orden = { vos: 0, proximo: 1, contexto: 2, menor: 3 };
    temas.sort((a, b) => orden[a.cat] - orden[b.cat] || b.relevancia - a.relevancia);
    const n = (c) => temas.filter((t) => t.cat === c).length;
    const base = { id: x.chat_id, nombre: x.nombre, tipo: x.tipo, hace: haceCuantoCorto(x.actualizado), ts: Number(x.actualizado) };
    if (!temas.some((t) => t.cat !== 'menor')) { quietos.push({ ...base, menores: temas.length }); continue; }
    paraVos += n('vos');
    proximos += n('proximo');
    chats.push({ ...base, puntaje: n('vos') * 5 + n('proximo') * 3 + n('contexto'), vos: n('vos'), proximo: n('proximo'), temas: temas.slice(0, x.tipo === 'catalogo' ? 30 : 15) });
  }
  chats.sort((a, b) => (b.vos > 0) - (a.vos > 0) || (b.proximo > 0) - (a.proximo > 0) || b.ts - a.ts);
  return { chats, quietos, resumen: { paraVos, proximos, sinNovedades: quietos.length } };
}

// Remitentes automáticos: notificaciones de plataformas, no-reply, newsletters.
const esRemitenteAutomatico = (de) => /notifications?@|no-?reply|donotreply|mailer-daemon|newsletter|github\.com|vercel|render\.com|linkedin|facebookmail|instagram/i.test(String(de || ''));

/** Correos que mandó Apps Script → pendientes (acciones, vencimientos, turnos). */
async function procesarCorreos() {
  const correos = await obtenerCorreosSinProcesar(40);
  if (!correos.length) return { revisados: 0, nuevos: 0 };
  const r = await analizarCorreos(correos);
  if (r === null) {
    await marcarCorreos(correos.map((c) => c.gmail_id), { fallo: true });
    return { revisados: 0, nuevos: 0, error: true };
  }
  const porId = new Map(correos.map((c) => [c.gmail_id, c]));
  let nuevos = 0;
  for (const x of r) {
    // Avisos automáticos de plataformas (GitHub, deploys, no-reply) que Gemini
    // dejó como «info»: no le sirven a JO, se descartan.
    if (x.clase === 'info' && esRemitenteAutomatico(porId.get(x.id)?.de)) x.clase = 'descartar';
    await anotarCorreo(x.id, x.clase, x.titulo);
    const tipo = x.clase === 'accion' ? 'mail' : x.clase === 'vencimiento' ? 'pago' : x.clase === 'evento' ? (x.fecha_limite ? 'evento' : 'mail') : null;
    if (!tipo) continue;
    const g = await guardarPendiente({ clave: `gm:${x.id}`, tipo, titulo: x.titulo, origen: `📧 ${remitenteCorto(porId.get(x.id)?.de)}`, fuente: 'gmail', ref: x.id, fecha_limite: x.fecha_limite });
    if (g?.nuevo) nuevos++;
  }
  await marcarCorreos(correos.map((c) => c.gmail_id));
  console.log(`[Gmail] ${correos.length} correos revisados, ${nuevos} pendientes nuevos`);
  return { revisados: correos.length, nuevos };
}

/**
 * Cumpleaños que aparecen en tus chats ("feliz cumple Marta!") y que no tenés
 * cargados: se guardan sin marcar para que decidas si te importan. Si vos
 * mismo saludaste, se marcan como importantes. Avanza por id de mensaje, como
 * mucho 3 llamadas a Gemini por digest.
 */
// Mensajes por consulta a Gemini: con más, la lista de respuesta puede quedar
// cortada por el límite de salida del modelo.
const TANDA_CUMPLES = 30;

async function detectarCumplesEnChats({ vueltas = config.asistente?.cumples_vueltas ?? 10 } = {}) {
  let contactosCumples = null;
  let desde = Number(await obtenerAjuste('cumples_ultimo_id')) || 0;
  let nuevos = 0;
  let marcados = 0;
  let tanda = TANDA_CUMPLES;
  for (let vuelta = 0; vuelta < vueltas; vuelta++) {
    const msgs = await obtenerMensajesCumple(desde, tanda);
    if (!msgs.length) break;
    // Nombres de tu agenda para el chat y para quien escribe: así «Didi» queda
    // como la tenés guardada y se puede cruzar con Google y el iPhone.
    const agenda = contactosCumples || (contactosCumples = await obtenerContactos().catch(() => new Map()));
    const yo = (config.nombre_dueno || '').trim();
    for (const m of msgs) {
      const individual = !String(m.chat_id || '').endsWith('@g.us');
      if (individual) m.chat_nombre = agenda.get(m.chat_id) || (m.chat_nombre !== yo ? m.chat_nombre : null) || m.chat_nombre;
      if (!Number(m.es_propio) && m.remitente_id) m.remitente = agenda.get(m.remitente_id) || m.remitente;
    }
    const hallados = await detectarCumples(msgs);
    if (hallados === null) {
      // Falló Gemini: se reintenta en la próxima corrida, pero una tanda que
      // falla 3 veces seguidas se saltea para no quedar trabado para siempre.
      const fallos = (Number(await obtenerAjuste('cumples_fallos')) || 0) + 1;
      if (fallos < 3) { await guardarAjuste('cumples_fallos', fallos); break; }
      console.warn(`[Cumples] La tanda que empieza después del mensaje ${desde} falló 3 veces: se saltea`);
      await guardarAjuste('cumples_fallos', 0);
      desde = Number(msgs.at(-1).id);
      await guardarAjuste('cumples_ultimo_id', desde);
      continue;
    }
    await guardarAjuste('cumples_fallos', 0);
    const conocidos = await obtenerCumples();
    for (const h of hallados) {
      // Ya cargado = mismo nombre y misma fecha (±2 días). Mismo nombre con otra
      // fecha suele ser otra persona («Jesús» de Facebook vs. Jesús Villa).
      // Nombre idéntico: es la misma persona. Parecido (solo el nombre de pila,
      // «Jesús» vs. «Jesús Villa»): solo si además coincide la fecha (±2 días).
      const nh = asistente.normalizarNombre(h.nombre);
      const mismos = conocidos.filter((c) => asistente.cumpleConocido(h.nombre, [c]));
      const fecha = (c) => asistente.mismaFechaAnual(c.dia, c.mes, h.dia, h.mes, 2);
      const exactos = mismos.filter((c) => asistente.normalizarNombre(c.nombre) === nh);
      const yaEsta = exactos.find(fecha) || exactos[0] || mismos.find(fecha) || null;
      if (yaEsta) {
        // Aparece en tus chats: queda con ⭐ (y si lo habías ocultado, se te
        // ofrece de nuevo en Cumples, sin cambiar lo que decidiste).
        if (yaEsta.id && !Number(yaEsta.sugerido)) { await sugerirCumples([yaEsta.id]); yaEsta.sugerido = 1; }
        // Ya lo tenías (Google, iPhone o manual): si lo saludaste vos, es señal de
        // que te importa. Solo se marca si no hay dudas de quién es: una única
        // persona con ese nombre cuyo cumpleaños cae en la fecha del saludo (±1
        // día). Y solo si estaba sin marcar: un «no» tuyo se respeta.
        if (h.saludo_propio) {
          const candidatos = conocidos.filter((c) => c.id && asistente.cumpleConocido(h.nombre, [c]) && asistente.mismaFechaAnual(c.dia, c.mes, h.dia, h.mes, 1));
          const unico = candidatos.length === 1 ? candidatos[0] : null;
          if (unico && unico.interesa == null) {
            await marcarCumples([unico.id], 1);
            unico.interesa = 1;
            marcados++;
          }
        }
        continue;
      }
      const r = await guardarCumple({
        clave: `wa:${asistente.normalizarNombre(h.nombre)}`,
        nombre: h.nombre, dia: h.dia, mes: h.mes, fuente: 'wa',
        nota: h.chat ? `visto en ${h.chat}` : 'visto en WhatsApp',
        interesa: h.saludo_propio ? 1 : null,
      });
      if (r?.nuevo) { nuevos++; conocidos.push({ id: r.id, nombre: h.nombre, interesa: h.saludo_propio ? 1 : null }); }
    }
    // Respuesta cortada: lo rescatado ya quedó guardado, pero lo que quedó
    // afuera se perdería si el cursor avanza. Se repite la misma tanda en
    // mitades (los ya guardados no se duplican) hasta 5 mensajes.
    if (hallados.cortado && msgs.length > 5) {
      tanda = Math.ceil(msgs.length / 2);
      console.warn(`[Cumples] Respuesta cortada: repito la tanda de a ${tanda} mensajes`);
      continue;
    }
    desde = Number(msgs.at(-1).id);
    await guardarAjuste('cumples_ultimo_id', desde);
    if (msgs.length < tanda) break;
  }
  if (nuevos || marcados) console.log(`[Cumples] En tus chats: ${nuevos} cumpleaños nuevos y ${marcados} que ya tenías marcados como importantes (los saludaste)`);
  return nuevos;
}

/** Marca con ⭐ los cumpleaños sin marcar de gente con la que hablás por WhatsApp. */
async function sugerirCumplesDeChats() {
  const [chats, contactos, cumples] = await Promise.all([obtenerChatsConRespuestaPropia(365), obtenerContactos(), obtenerCumples()]);
  // También los ocultos: si la persona está en tus chats, se te ofrece de nuevo.
  // Ocultos: solo los que ocultó la limpieza automática (los que ocultaste vos no se vuelven a ofrecer).
  const sinMarcar = cumples.filter((c) => !Number(c.sugerido) && (c.interesa == null || (Number(c.interesa) === 0 && Number(c.auto_oculto) === 1)));
  const ids = [];
  for (const ch of chats) {
    const nombre = contactos.get(ch.chat_id);
    const c = nombre && asistente.cumpleConocido(nombre, sinMarcar);
    if (c) ids.push(c.id);
  }
  return sugerirCumples(ids);
}

/**
 * Auditoría de cumpleaños: unifica a la misma persona cargada varias veces
 * (manda la fecha del calendario por sobre la sacada de WhatsApp) y deja los
 * casos dudosos para que JO elija en la app.
 */
async function auditarCumplesGuardados() {
  const { unificar, conflictos } = asistente.auditarCumples(await obtenerCumples(), { separados: (await obtenerAjuste('cumples_distintos')) || [] });
  let n = 0;
  for (const u of unificar) n += await unificarCumples(u.queda, u.duplicados);
  if (n || conflictos.length) {
    console.log(`[Auditoría cumples] ${n} repetidos unificados (manda la fecha del calendario)${conflictos.length ? `; ${conflictos.length} con fechas distintas para revisar: ${conflictos.slice(0, 8).map((c) => `${c.nombre} (${c.opciones.map((o) => `${o.dia}/${o.mes} ${o.fuente}`).join(', ')})`).join('; ')}` : ''}`);
  }
  return { unificados: n, conflictos: conflictos.length };
}

// Guarda un cumpleaños salvo que ya exista el mismo (nombre equivalente y misma
// fecha) cargado desde otra fuente: Google y el iPhone suelen tener los mismos.
async function guardarCumpleSinDuplicar(c, existentes) {
  const igual = existentes.find((e) => Number(e.dia) === c.dia && Number(e.mes) === c.mes && asistente.cumpleConocido(c.nombre, [e]) && e.clave !== c.clave);
  if (igual) return null;
  const r = await guardarCumple(c);
  if (r?.nuevo) existentes.push({ ...c, id: r.id });
  return r;
}

/**
 * Datos que llegan por /ingesta:
 *  - fuente "google" (apps-script/BotWP.gs): correos, agenda y cumples en JSON.
 *  - fuente "iphone" (Atajo de iOS): cumples_texto y agenda_texto, una línea
 *    por ítem (ver asistente.parsearCumplesTexto / parsearAgendaTexto).
 */
async function ingestaGoogle(datos = {}) {
  const fuente = datos.fuente === 'iphone' ? 'iphone' : 'google';
  const res = { fuente, correos: 0, agenda: null, cumples: null };
  try {
    if (Array.isArray(datos.correos)) res.correos = await guardarCorreos(datos.correos.slice(0, 100));
    const agenda = Array.isArray(datos.agenda) ? datos.agenda : typeof datos.agenda_texto === 'string' ? asistente.parsearAgendaTexto(datos.agenda_texto) : null;
    if (agenda) {
      await reemplazarAgendaGoogle(agenda.slice(0, 300), fuente);
      res.agenda = agenda.length;
    }
    const cumples = Array.isArray(datos.cumples)
      ? datos.cumples.map((c) => ({ clave: `g:${c?.id}`, nombre: String(c?.nombre || '').slice(0, 80), dia: Number(c?.dia), mes: Number(c?.mes), anio: Number(c?.anio) || null, ok: Boolean(c?.id) }))
      : typeof datos.cumples_texto === 'string'
        ? asistente.parsearCumplesTexto(datos.cumples_texto).map((c) => ({ ...c, clave: `${fuente === 'iphone' ? 'ios' : 'gt'}:${asistente.normalizarNombre(c.nombre)}|${c.dia}-${c.mes}`, anio: null, ok: true }))
        : null;
    if (cumples) {
      const existentes = await obtenerCumples();
      let n = 0;
      for (const c of cumples.slice(0, 3000)) {
        if (!c.ok || !c.nombre || !(c.dia >= 1 && c.dia <= 31) || !(c.mes >= 1 && c.mes <= 12)) continue;
        const r = await guardarCumpleSinDuplicar({ clave: c.clave, nombre: c.nombre, dia: c.dia, mes: c.mes, anio: c.anio, fuente }, existentes);
        if (r?.nuevo) n++;
      }
      res.cumples = n;
      await auditarCumplesGuardados().catch((err) => console.error('[Auditoría cumples]', err.message));
      await sugerirCumplesDeChats();
    }
    await guardarAjuste(`${fuente}_ultima`, { ts: Math.floor(Date.now() / 1000), ...res });
    console.log(`[${fuente === 'iphone' ? 'iPhone' : 'Google'}] Recibido: ${res.correos} correos nuevos${res.agenda != null ? `, ${res.agenda} eventos` : ''}${res.cumples != null ? `, ${res.cumples} cumpleaños nuevos` : ''}`);
  } catch (err) {
    console.error(`[Ingesta] Error procesando datos de ${fuente}:`, err.message);
  }
  return res;
}

// Eventos para "Próximos días": los guardados (WhatsApp/Gmail) + Google Calendar.
// Clave de un evento para poder ocultarlo («ya está»): fecha + título normalizado.
const claveEvento = (fecha, titulo) => `${String(fecha || '').slice(0, 10)}|${asistente.normalizarNombre(titulo).slice(0, 80)}`;

function eventosAgenda(abiertos, agendaGoogle, ocultos = new Set()) {
  const todos = [
    ...abiertos.filter((p) => p.tipo === 'evento' && p.fecha_limite).map((p) => ({ titulo: p.titulo, fecha: p.fecha_limite, origen: p.origen, cita: p.cita, pid: Number(p.id), fuente: p.fuente, confirmado: p.confirmado == null ? null : Number(p.confirmado) })),
    ...agendaGoogle.map((e) => ({ titulo: e.titulo, fecha: e.inicio, origen: e.lugar ? `📆 ${e.lugar}` : e.fuente === 'iphone' ? '📱 Calendario' : '📆 Calendar' })),
  ];
  // Un mismo asunto puede llegar por dos lados (el mail de Edenor y el evento
  // del calendario): se deja uno solo por día. Y si ya es un pago o una acción
  // de Gmail con esa fecha, el evento del calendario sobra: está en pendientes.
  const pagos = abiertos.filter((p) => p.tipo !== 'evento' && p.fuente === 'gmail' && p.fecha_limite);
  const dia = (f) => String(f || '').slice(0, 10);
  const quedan = [];
  for (const e of todos) {
    if (ocultos.has(claveEvento(e.fecha, e.titulo))) continue;
    if (quedan.some((q) => dia(q.fecha) === dia(e.fecha) && asistente.mismoAsunto(q.titulo, e.titulo))) continue;
    if (pagos.some((p) => dia(p.fecha_limite) === dia(e.fecha) && asistente.mismoAsunto(p.titulo, e.titulo))) continue;
    quedan.push(e);
  }
  return quedan;
}

/**
 * Arma el resumen (brief) con lo que hay en la base: pendientes abiertos,
 * agenda, cumpleaños, el resumen corto de los grupos analizados ahora y las
 * coincidencias con intereses. Devuelve { texto, meta, vacio }.
 */
async function armarBrief({ etiqueta = '', resumenesChats = [], coincidencias = [], nuevoDesde = 0, aviso = '', pie = '' } = {}) {
  const hoy = asistente.hoyISO();
  const cfg = config.asistente || {};
  const [abiertos, agendaG, todosCumples, ocultos] = await Promise.all([obtenerPendientes(), obtenerAgendaGoogle(), obtenerCumples(), obtenerEventosOcultos()]);
  const cumples = todosCumples.filter((c) => !esMiCumple(c));
  const pend = asistente.seccionPendientes(abiertos, { hoy, max: cfg.max_pendientes ?? 15, nuevoDesde });
  const eventos = eventosAgenda(abiertos, agendaG, ocultos);
  const agenda = asistente.seccionAgenda(eventos, { hoy, dias: cfg.dias_agenda ?? 7 });
  const secCumples = asistente.seccionCumples(cumples, { hoy, dias: cfg.dias_cumples ?? 7, recienDesde: nuevoDesde || Math.floor(Date.now() / 1000) - 86400 });
  const grupos = asistente.seccionGruposCorta(resumenesChats, { maxPorGrupo: cfg.temas_por_grupo ?? 3, hoy, marcaFecha: formato.marcaFecha });
  const intereses = formatearIntereses(coincidencias);

  const resolver = asistente.ordenarPendientes(abiertos.filter((p) => p.tipo !== 'evento'), hoy);
  const items = [
    ...resolver.slice(0, 10).map((p) => `${p.titulo}${p.origen ? ` (${p.origen})` : ''}${p.fecha_limite ? `, fecha ${p.fecha_limite}` : ''}`),
    ...eventos.filter((e) => String(e.fecha).slice(0, 10) === hoy).map((e) => `Hoy: ${e.titulo}`),
    ...cumples.filter((c) => Number(c.interesa) === 1 && asistente.proximoCumple(Number(c.dia), Number(c.mes), hoy).dias === 0).map((c) => `Hoy cumple años ${c.nombre}`),
  ];
  const titular = items.length ? await generarTitular(items) : '';
  const vacio = !pend.total && !agenda && !secCumples && !grupos.texto && !intereses;
  const texto = asistente.formatearBrief({
    nombre: (config.nombre_dueno || '').trim(),
    etiqueta, titular,
    pendientes: [aviso, pend.texto].filter(Boolean).join('\n\n'),
    agenda, cumples: secCumples, grupos: grupos.texto, intereses, pie,
  });
  const hoyEventos = eventos.filter((e) => String(e.fecha).slice(0, 10) === hoy).sort((x, y) => String(x.fecha).localeCompare(String(y.fecha)));
  const cumplesHoy = cumples.filter((c) => Number(c.interesa) === 1 && asistente.proximoCumple(Number(c.dia), Number(c.mes), hoy).dias === 0);
  const meta = {
    titular,
    hoyLineas: [
      ...hoyEventos.slice(0, 3).map((e) => `📅 ${String(e.fecha).slice(11, 16) || 'Hoy'} ${recortar(e.titulo, 70)}`),
      ...cumplesHoy.map((c) => `🎂 Cumple ${c.nombre}`),
    ],
    pendientes: pend.total,
    urgentes: pend.urgentes,
    pendientesTop: resolver.slice(0, 5).map((p) => `${asistente.ICONO_TIPO[p.tipo] || '•'} ${asistente.urgencia(p.fecha_limite, hoy).tag}${recortar(p.titulo, 90)}${p.origen ? ` (${p.origen})` : ''}`),
    gruposConNovedades: resumenesChats.filter((g) => (g.temas || []).length).length,
    nSinResponder: abiertos.filter((p) => p.tipo === 'responder').length,
    nIntereses: coincidencias.length,
  };
  // Lo que la app muestra del último resumen (lo demás lo lee en vivo de la base).
  const datos = { titular, grupos: grupos.texto, intereses };
  return { texto, meta, vacio, datos };
}

/**
 * Un aviso por cada cumpleaños que te importa y es hoy, con botón para saludar
 * por WhatsApp si la persona está en tus contactos. Una vez por día y persona
 * (el resumen de la noche o uno a pedido no lo repiten).
 */
async function avisarCumplesDeHoy() {
  const hoy = asistente.hoyISO();
  const [cumples, contactos, avisados] = await Promise.all([obtenerCumples(), obtenerContactos().catch(() => new Map()), obtenerAjuste('cumples_avisados')]);
  const ya = avisados?.dia === hoy ? new Set(avisados.ids || []) : new Set();
  const deHoy = cumples.filter((c) => !esMiCumple(c) && Number(c.interesa) === 1 && asistente.proximoCumple(Number(c.dia), Number(c.mes), hoy).dias === 0 && !ya.has(Number(c.id)));
  for (const c of deHoy) {
    const wa = linkWhatsApp(c.nombre, contactos, asistente.textoSaludo(c.nombre));
    const edad = c.anio && Number(c.anio) > 1900 ? ` (cumple ${Number(hoy.slice(0, 4)) - Number(c.anio)})` : '';
    postNtfy(`🎂 Hoy cumple ${c.nombre}${edad}`, `${wa ? 'Tocá «Saludar» para escribirle por WhatsApp.' : 'No te olvides de saludar.'}${c.ideas ? `\nIdeas de regalo: ${c.ideas}` : ''}`, {
      prioridad: 'default', tags: ['birthday'], click: wa || `${urlPublica()}/app#cumples`,
      acciones: wa ? [{ etiqueta: 'Saludar', url: wa }, { etiqueta: 'Abrir app', url: `${urlPublica()}/app` }] : [{ etiqueta: 'Abrir app', url: `${urlPublica()}/app` }],
    });
    ya.add(Number(c.id));
  }
  if (deHoy.length) {
    await guardarAjuste('cumples_avisados', { dia: hoy, ids: [...ya] });
    console.log(`[Cumples] Avisé ${deHoy.length} cumpleaños de hoy por ntfy`);
  }
}

/**
 * Lectura en segundo plano: analiza los mensajes nuevos cada pocas horas (y a
 * pedido desde la app) sin mandar nada. Así los pendientes y la agenda están al
 * día entre resúmenes. Lo que se lee acá se acumula para el próximo resumen.
 */
let analizando = null;
let digestEnCurso = false;
function fusionarResumenes(lista) {
  const porChat = new Map();
  for (const r of lista || []) {
    const previo = porChat.get(r.chatId);
    if (!previo) { porChat.set(r.chatId, { ...r, temas: [...(r.temas || [])], menores: [...(r.menores || [])] }); continue; }
    const temas = new Map(previo.temas.map((t) => [t.tema, t]));
    for (const t of r.temas || []) temas.set(t.tema, t);
    previo.temas = [...temas.values()];
    previo.menores = [...previo.menores, ...(r.menores || [])].slice(-30);
  }
  return [...porChat.values()];
}
async function analizarAhora(motivo = 'programado') {
  if (digestEnCurso) return { ok: true, enCurso: true };
  if (analizando) return analizando;
  analizando = (async () => {
    const t0 = Date.now();
    try {
      await sincronizarSinResponder().catch((err) => console.error(`[Lectura] Error revisando chats sin responder:`, err.message));
      await sincronizarEsperandoRespuesta().catch((err) => console.error(`[Lectura] Error revisando respuestas que esperás:`, err.message));
      const todos = await obtenerMensajesSinProcesar({ contexto: config.resumen?.mensajes_contexto ?? 12 });
      const nuevos = todos.filter((m) => !m.solo_contexto).length;
      if (nuevos) {
        const lote = await analizarLote(todos, motivo, { sincronizar: true });
        // Primero se guarda lo leído para el próximo resumen; recién si eso salió
        // bien se dan por leídos los mensajes (si no, se vuelven a leer después).
        const acum = (await obtenerAjuste('acumulado_brief')) || {};
        const guardado = await guardarAjuste('acumulado_brief', {
          resumenesChats: fusionarResumenes([...(acum.resumenesChats || []), ...lote.resumenesChats]).slice(-40),
          coincidencias: [...(acum.coincidencias || []), ...lote.coincidencias].slice(-40),
          detalle: [acum.detalle, lote.detalle].filter(Boolean).join('\n\n').slice(-60000) || null,
          mensajes: (Number(acum.mensajes) || 0) + lote.idsProcesados.length,
        });
        if (guardado === false) throw new Error('no se pudo guardar lo leído para el próximo resumen; los mensajes quedan sin leer');
        await marcarProcesados(lote.idsProcesados);
        const hechos = new Set(lote.idsProcesados);
        const fallidos = todos.filter((m) => !m.solo_contexto && !hechos.has(m.id)).map((m) => m.id);
        const gem = usoGemini();
        if (fallidos.length && gem.total < gem.limite) await registrarFallos(fallidos, config.resumen?.max_intentos ?? 3);
      }
      await detectarCumplesEnChats().catch((err) => console.error(`[Lectura] Error detectando cumpleaños:`, err.message));
      await auditarCumplesGuardados().catch((err) => console.error('[Auditoría cumples]', err.message));
      await acortarTitulosAgenda().catch((err) => console.error('[Planes] Error acortando títulos:', err.message));
      await sugerirCumplesDeChats().catch(() => 0);
      await guardarAjuste('ultimo_analisis', { ts: Math.floor(Date.now() / 1000), mensajes: nuevos, motivo });
      console.log(`[Lectura ${motivo}] ${nuevos} mensajes nuevos leídos en ${Math.round((Date.now() - t0) / 1000)} s`);
      return { ok: true, mensajes: nuevos };
    } catch (err) {
      console.error(`[Lectura ${motivo}] Error:`, err.message);
      return { ok: false, error: err.message };
    } finally {
      analizando = null;
    }
  })();
  return analizando;
}

/**
 * Domingo a la noche: una push con la semana que viene (eventos, vencimientos y
 * cumpleaños marcados), una sola vez por domingo.
 */
async function avisarSemana({ forzar = false } = {}) {
  const hoy = asistente.hoyISO();
  const domingo = new Date(`${hoy}T12:00:00Z`).getUTCDay() === 0;
  if (!forzar && (!domingo || horaActual() < 17)) return null;
  if (!forzar && (await obtenerAjuste('semana_avisada')) === hoy) return null;
  const [abiertos, agendaG, cumples, ocultos] = await Promise.all([obtenerPendientes(), obtenerAgendaGoogle(), obtenerCumples(), obtenerEventosOcultos()]);
  const desde = asistente.sumarDias(hoy, 1);
  const hasta = asistente.sumarDias(hoy, 7);
  const dias = new Map();
  const poner = (iso, linea) => { if (!dias.has(iso)) dias.set(iso, []); dias.get(iso).push(linea); };
  for (const e of agendaParaApp(abiertos, agendaG, ocultos, hoy, 7)) if (e.dia >= desde) poner(e.dia, `${e.hora ? e.hora + ' ' : ''}${e.titulo}`);
  for (const p of abiertos) {
    const f = String(p.fecha_limite || '').slice(0, 10);
    if (p.tipo !== 'evento' && f >= desde && f <= hasta) poner(f, `${p.tipo === 'pago' ? '💰 ' : '☑️ '}${p.titulo}`);
  }
  for (const c of cumples.filter((x) => Number(x.interesa) === 1 && !esMiCumple(x)).map((x) => cumpleParaApp(x, hoy))) {
    if (c.dias >= 1 && c.dias <= 7) poner(asistente.sumarDias(hoy, c.dias), `🎂 ${c.nombre}`);
  }
  const lineas = [...dias.keys()].sort().map((iso) => `${asistente.fechaCorta(iso)}: ${dias.get(iso).slice(0, 3).join(' · ')}${dias.get(iso).length > 3 ? ` (+${dias.get(iso).length - 3})` : ''}`);
  const texto = lineas.length ? lineas.join('\n') : 'Semana tranquila: sin eventos, vencimientos ni cumpleaños marcados.';
  postNtfy('📅 Tu semana', texto, { tags: ['calendar'], click: `${urlPublica()}/app#pendientes`, acciones: [{ etiqueta: 'Ver agenda', url: `${urlPublica()}/app#pendientes` }] });
  await guardarAjuste('semana_avisada', hoy);
  console.log(`[Semana] Avisé la semana que viene (${lineas.length} días con algo)`);
  return texto;
}

// ── Comandos desde tu chat de WhatsApp ──────────────────────────────────────

async function aplicarComando(c) {
  const hoy = asistente.hoyISO();
  switch (c.tipo) {
    case 'ayuda':
      return asistente.textoAyuda();
    case 'lista': {
      const [abiertos, agendaG, ocultos] = await Promise.all([obtenerPendientes(), obtenerAgendaGoogle(), obtenerEventosOcultos()]);
      const p = asistente.seccionPendientes(abiertos, { hoy, max: 40 });
      const a = asistente.seccionAgenda(eventosAgenda(abiertos, agendaG, ocultos), { hoy, dias: 14, max: 20 });
      return [p.texto, a].filter(Boolean).join('\n\n');
    }
    case 'cumples': {
      const s = asistente.seccionCumples((await obtenerCumples()).filter((c) => !esMiCumple(c)), { hoy, dias: 30, maxSinMarcar: 15 });
      return s || '🎂 No hay cumpleaños en los próximos 30 días. Podés agregar uno: *cumple Martín 14/3*.';
    }
    case 'semana':
      return `📅 *Tu semana*\n${await avisarSemana({ forzar: true })}`;
    case 'app':
      return `📱 *Tu app:* ${linkPanel('/app')}\n_Abrila en Safari → Compartir → «Agregar a inicio» y queda como una app más._`;
    case 'resumen':
      generarDigest('a pedido').catch((err) => console.error('[Comando resumen]', err.message));
      return '📋 Armando tu resumen, te llega en un par de minutos.';
    case 'cerrar': {
      if (!c.ids?.length) return '¿Cuál? Mandame el número, por ejemplo *listo 3*. Escribí *pendientes* para ver la lista.';
      const filas = await cerrarPendientes(c.ids, c.estado || 'hecho');
      if (!filas.length) return `No encontré pendientes abiertos con ${c.ids.length > 1 ? 'esos números' : 'ese número'} (${c.ids.join(', ')}). Escribí *pendientes* para ver la lista.`;
      const icono = c.estado === 'descartado' ? '🗑️ Descartado' : '✅ Listo';
      return `${icono}:\n${filas.map((p) => `• ~${recortar(p.titulo, 100)}~`).join('\n')}`;
    }
    case 'posponer': {
      const p = await posponerPendiente(c.id, c.fecha);
      return p ? `🗓️ *${p.id}* pasa a *${asistente.fechaCorta(c.fecha)}*: ${recortar(p.titulo, 100)}` : `No encontré el pendiente abierto *${c.id}*.`;
    }
    case 'crear': {
      const r = await guardarPendiente({ clave: `manual:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`, tipo: 'recordatorio', titulo: c.titulo, origen: 'vos', fuente: 'manual', fecha_limite: c.fecha || null });
      if (!r) return '⚠️ No pude guardarlo (falló la base). Probá de nuevo en un rato.';
      const conHora = c.fecha && c.fecha.length > 10;
      return `📝 Anotado como *${r.id}*${c.fecha ? ` para *${asistente.fechaCorta(c.fecha)}*` : ''}: ${c.titulo}${conHora ? '\n_Te aviso a esa hora._' : ''}`;
    }
    case 'marcar_cumple': {
      const filas = await marcarCumples(c.ids, c.interesa);
      if (!filas.length) return `No encontré cumpleaños con ${c.ids.join(', ')}.`;
      return c.interesa ? `⭐ Te voy a avisar: ${filas.map((f) => f.nombre).join(', ')}` : `👍 No te muestro más: ${filas.map((f) => f.nombre).join(', ')}`;
    }
    case 'agregar_cumple': {
      const r = await guardarCumple({ clave: `m:${asistente.normalizarNombre(c.nombre)}`, nombre: c.nombre, dia: c.dia, mes: c.mes, anio: c.anio || null, fuente: 'manual', interesa: 1 });
      if (!r) return '⚠️ No pude guardarlo (falló la base).';
      if (!r.nuevo) await marcarCumples([r.id], 1);
      return `🎂 Anotado: *${c.nombre}*, ${c.dia}/${c.mes}. Te aviso ese día.`;
    }
    default:
      return null;
  }
}

async function responderPregunta(texto, buscar, abiertos) {
  const palabras = buscar.length ? buscar : asistente.sinAcentos(texto).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 4);
  const desde = Math.floor(Date.now() / 1000) - 3 * 86400;
  const [mensajes, agendaG, resumenes, correos] = await Promise.all([buscarMensajes(palabras, { dias: 30, limite: 60 }), obtenerAgendaGoogle(), obtenerResumenesChat(desde), obtenerCorreosRecientes(desde)]);
  // Los resúmenes por chat y los mails van siempre: así una pregunta general
  // («¿qué se dice en los chats?») no depende de acertar palabras clave.
  const r = await responderConsulta(texto, {
    mensajes,
    pendientes: abiertos,
    agenda: agendaG.map((e) => ({ titulo: e.titulo, inicio: e.inicio })),
    resumenes: resumenes.slice(0, 25).map((x) => ({ chat: x.nombre, temas: x.temas.slice(0, 6).map((t) => t.texto) })),
    correos: correos.slice(0, 15).map((c) => ({ de: remitenteCorto(c.de), asunto: c.asunto, resumen: c.resumen })),
  });
  return r || '⚠️ No pude responder ahora (falló la IA). Probá en un rato.';
}

/** Interpreta y ejecuta lo que JO escribió. Devuelve el texto de la respuesta. */
async function ejecutarComando(texto) {
  const hoy = asistente.hoyISO();
  const rapido = asistente.parsearComando(texto, hoy);
  if (rapido) return aplicarComando(rapido);
  const abiertos = await obtenerPendientes();
  const g = await interpretarComando(texto, abiertos, hoy);
  if (!g) return '🤔 No pude interpretarlo ahora (falló la IA). Probá con un comando: escribí *ayuda*.';
  switch (g.accion) {
    case 'cerrar':
    case 'descartar':
      return aplicarComando({ tipo: 'cerrar', ids: g.ids, estado: g.accion === 'cerrar' ? 'hecho' : 'descartado' });
    case 'posponer':
      return g.ids.length && g.fecha ? aplicarComando({ tipo: 'posponer', id: g.ids[0], fecha: g.fecha }) : '¿Cuál y para cuándo? Por ejemplo: *posponer 3 viernes*.';
    case 'crear':
      if (g.titulo) return aplicarComando({ tipo: 'crear', titulo: g.titulo, fecha: g.fecha });
      break;
    case 'cumple':
      if (g.nombre && g.dia && g.mes) return aplicarComando({ tipo: 'agregar_cumple', nombre: g.nombre, dia: g.dia, mes: g.mes });
      break;
    case 'consulta':
      return responderPregunta(texto, g.buscar, abiertos);
    default:
      break;
  }
  return g.respuesta || '🤔 No te entendí. Escribí *ayuda* para ver lo que puedo hacer.';
}

async function manejarComando(texto) {
  if (config.asistente?.comandos === false) return;
  let respuesta;
  try {
    respuesta = await ejecutarComando(texto);
  } catch (err) {
    console.error(`[Comando] Error:`, err.message);
    respuesta = '⚠️ Algo falló al hacerlo. Probá de nuevo en un rato.';
  }
  if (!respuesta) return;
  try {
    await enviarTextoLibre(respuesta);
  } catch (err) {
    console.error(`[Comando] No se pudo responder por WhatsApp:`, err.message);
  }
}

// Recordatorios con hora ("recordame mañana a las 18 ..."): aviso por WhatsApp y
// ntfy a esa hora. Se revisa cada 5 minutos.
async function avisarRecordatorios() {
  const ahora = new Date().toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16);
  const vencidos = await obtenerRecordatoriosParaAvisar(ahora);
  for (const p of vencidos) {
    const texto = `⏰ *Recordatorio* (${p.id}): ${p.titulo}\n_Respondé «listo ${p.id}» o «posponer ${p.id} mañana»._`;
    let ok = false;
    if (porWhatsApp()) {
      try { ok = estaConectado() && await enviarTextoLibre(texto); } catch (err) { console.error(`[Recordatorio] Error enviando:`, err.message); }
    }
    postNtfy(`⏰ ${recortar(p.titulo, 60)}`, `Recordatorio (${p.id}): ${p.titulo}`, { prioridad: 'high', tags: ['alarm_clock'], click: `${urlPublica()}/app`, acciones: [{ etiqueta: 'Abrir app', url: `${urlPublica()}/app` }] });
    await marcarRecordatorioAvisado(p.id);
    console.log(`[Recordatorio] Avisado #${p.id}${ok ? ' (WhatsApp y ntfy)' : ' (ntfy)'}`);
  }
}

/**
 * Dos horas antes de un plan con hora que salió de un chat o de un mail (los
 * del calendario ya tienen su propia alarma): una push con lo que se habló.
 */
async function avisarPrevios() {
  const hoy = asistente.hoyISO();
  const [abiertos, agendaG, ocultos, avisados] = await Promise.all([obtenerPendientes(), obtenerAgendaGoogle(), obtenerEventosOcultos(), obtenerAjuste('previos_avisados')]);
  const ya = new Set(avisados?.dia === hoy ? avisados.claves || [] : []);
  const ahora = new Date().toLocaleString('sv-SE', { timeZone: TZ }).slice(11, 16).split(':').map(Number);
  const ahoraMin = ahora[0] * 60 + ahora[1];
  let nuevos = 0;
  for (const e of agendaParaApp(abiertos, agendaG, ocultos, hoy, 0)) {
    if (!e.pid || e.confirmado === 0 || !/^\d{2}:\d{2}$/.test(e.hora) || e.hora === '00:00' || ya.has(e.clave)) continue;
    const [h, m] = e.hora.split(':').map(Number);
    const faltan = h * 60 + m - ahoraMin;
    if (faltan > 125 || faltan < 95) continue;
    const cita = e.cita.at(-1);
    postNtfy(`⏰ A las ${e.hora}: ${recortar(e.titulo, 60)}`, cita ? `Lo que hablaron: «${recortar(cita.texto, 160)}» (${cita.de})` : (e.origen || 'Lo detecté en tus chats.'), {
      tags: ['alarm_clock'], click: `${urlPublica()}/app#pendientes`, acciones: [{ etiqueta: 'Ver', url: `${urlPublica()}/app#pendientes` }],
    });
    ya.add(e.clave);
    nuevos++;
  }
  if (nuevos) {
    await guardarAjuste('previos_avisados', { dia: hoy, claves: [...ya] });
    console.log(`[Previos] Avisé ${nuevos} plan(es) que empiezan en 2 h`);
  }
}

let estadoWA = 'arrancando';
let qrActual = null;
let tsAutenticando = null;

// ── Modo ahorro de notificaciones ──────────────────────────────────────────
// El bot se desconecta de WhatsApp entre tareas para que el teléfono quede como
// único dispositivo activo y las push lleguen siempre. Se conecta solo para los
// digests programados y los pedidos manuales; lo que llega mientras está
// desconectado lo entrega WhatsApp al reconectar ('append') — no se pierde nada.

function modoAhorro() {
  return config.conexion?.modo_ahorro_notificaciones !== false;
}

let timerDesconexion = null;
let tareasActivas = 0;

function programarDesconexion(minutos) {
  if (!modoAhorro()) return;
  const min = minutos ?? config.conexion?.minutos_conectado_tras_tarea ?? 2;
  if (timerDesconexion) clearTimeout(timerDesconexion);
  timerDesconexion = setTimeout(async () => {
    timerDesconexion = null;
    if (tareasActivas > 0) return; // hay una tarea corriendo — reprograma al terminar
    try {
      await desconectarWA();
    } catch (err) {
      console.error(`[Conexión] Error al desconectar:`, err.message);
    }
  }, min * 60 * 1000);
  console.log(`[Conexión] Desconexión programada en ${min} min (modo ahorro de notificaciones)`);
}

/**
 * Ejecuta una tarea que necesita WhatsApp: conecta si hace falta, espera a que
 * baje la cola de mensajes offline (para que el digest no salga incompleto),
 * corre la tarea y programa la desconexión al terminar.
 */
async function conTareaConectada(nombre, fn) {
  tareasActivas++;
  if (timerDesconexion) { clearTimeout(timerDesconexion); timerDesconexion = null; }
  try {
    if (!estaConectado()) {
      console.log(`[Conexión] Conectando para: ${nombre}`);
      await conectarBajoDemanda();
      console.log(`[Conexión] Conectado — esperando mensajes pendientes de WhatsApp...`);
      await esperarSincronizacion();
    }
    return await fn();
  } finally {
    tareasActivas--;
    if (tareasActivas === 0) programarDesconexion();
  }
}

// El bot está operativo (vinculado) tanto conectado como en standby: en standby
// las tareas conectan solas bajo demanda.
function botOperativo() {
  return estadoWA === 'conectado' || estadoWA === 'standby';
}

function leerBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk.toString(); });
    req.on('end', () => resolve(new URLSearchParams(body)));
    req.on('error', reject);
  });
}

// Cuerpo crudo de un POST, con tope de tamaño (para /ingesta).
function leerCuerpo(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) { reject(new Error('cuerpo demasiado grande')); req.destroy?.(); return; }
      partes.push(Buffer.from(chunk));
    });
    req.on('end', () => resolve(Buffer.concat(partes).toString('utf8')));
    req.on('error', reject);
  });
}

function nombreParaChat(chatId, chatNombreDB, contactos) {
  // Para grupos, usar el nombre que ya viene de la metadata del grupo
  if (chatId && chatId.endsWith('@g.us')) {
    return chatNombreDB || chatId;
  }
  // Para individuales/newsletters: priorizar el nombre de la agenda
  const desdeAgenda = contactos.get(chatId);
  if (desdeAgenda) return desdeAgenda;
  if (chatNombreDB && !chatNombreDB.includes('@')) return chatNombreDB;
  // Fallback: si es un JID raw, mostrar solo el número (más legible)
  if (chatId && chatId.includes('@')) {
    const numero = chatId.split('@')[0];
    return numero.match(/^\d+$/) ? `+${numero}` : (chatNombreDB || chatId);
  }
  return chatNombreDB || chatId;
}

// Arma la lista de chats para la página de configuración: los de la base de
// los últimos 30 días más los configurados que no tuvieron mensajes.
function armarChatsConfig(chatsDB, configActual, contactos) {
  const configurados = new Map();
  (configActual.grupos || []).forEach((g) => {
    const nombre = typeof g === 'string' ? g : g.nombre;
    configurados.set(nombre.toLowerCase().trim(), typeof g === 'string'
      ? { nombre, frecuencia: 0 }
      : { nombre, frecuencia: g.frecuencia_horas || 0, modo: g.modo, detalle: g.detalle });
  });
  const vistos = new Set();
  const chats = [];
  for (const row of chatsDB) {
    const nombre = nombreParaChat(row.chat_id, row.chat_nombre, contactos);
    const key = nombre.toLowerCase().trim();
    if (!key || vistos.has(key)) continue;
    vistos.add(key);
    const conf = configurados.get(key);
    chats.push({ chat_nombre: nombre, cantidad: row.cantidad || 0, frecuencia: conf?.frecuencia || 0, modo: conf?.modo, detalle: conf?.detalle, esGrupo: row.chat_id ? row.chat_id.endsWith('@g.us') : true });
  }
  for (const [key, conf] of configurados) {
    if (!vistos.has(key)) chats.push({ chat_nombre: conf.nombre, cantidad: 0, frecuencia: conf.frecuencia, modo: conf.modo, detalle: conf.detalle, esGrupo: true });
  }
  return chats;
}

// ── Acceso al panel ─────────────────────────────────────────────────────────
// El panel muestra chats privados y puede borrar la sesión: se protege con una
// clave larga (env PANEL_KEY, o una generada y guardada en Turso). El link con
// la clave llega al final de cada resumen de WhatsApp; al abrirlo queda una
// cookie por un año. Sin clave, el panel ofrece mandar el link al WhatsApp del
// dueño (nunca a otro número).

let clavePanel = null;
const COOKIE_PANEL = 'botwp_k';

async function prepararClavePanel() {
  if (process.env.PANEL_KEY) {
    clavePanel = process.env.PANEL_KEY;
    return;
  }
  let clave = await obtenerAjuste('panel_key');
  if (!clave) {
    clave = nodeCrypto.randomBytes(18).toString('base64url');
    if (await guardarAjuste('panel_key', clave)) {
      console.log(`[Panel] Clave de acceso creada. Link del panel: ${linkPanel('/', clave)}`);
    }
  }
  clavePanel = clave;
}

function linkPanel(ruta = '/', clave = clavePanel) {
  return `${urlPublica()}${ruta}${ruta.includes('?') ? '&' : '?'}k=${encodeURIComponent(clave || '')}`;
}

function claveValida(dada) {
  if (!clavePanel || typeof dada !== 'string') return false;
  const a = Buffer.from(dada);
  const b = Buffer.from(clavePanel);
  return a.length === b.length && nodeCrypto.timingSafeEqual(a, b);
}

function leerCookie(req, nombre) {
  const m = new RegExp(`(?:^|;\\s*)${nombre}=([^;]+)`).exec(req.headers?.cookie || '');
  return m ? decodeURIComponent(m[1]) : null;
}

// Versión del texto para WhatsApp: los links al detalle llevan la clave (el chat
// con uno mismo es privado) y se agrega el acceso al panel. ntfy y el historial
// guardan la versión sin clave.
function textoParaWhatsApp(texto) {
  if (!clavePanel) return texto;
  const base = urlPublica().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return texto.replace(new RegExp(`${base}/reporte\\?id=(\\d+)`, 'g'), (_, id) => linkPanel(`/reporte?id=${id}`));
}

/**
 * Manda un resumen a WhatsApp y, justo después, el link del panel en un mensaje
 * corto aparte: pegado al final de un resumen largo queda escondido bajo "Leer
 * más". Devuelve si el resumen llegó; que falle el link no cambia eso.
 */
async function enviarResumen(texto) {
  const ok = await enviarTextoLibre(textoParaWhatsApp(texto));
  if (ok && clavePanel) {
    try {
      await enviarTextoLibre(`📱 *Tu app:* ${linkPanel('/app')}`);
    } catch (err) {
      console.error(`[Panel] No se pudo mandar el link tras el resumen:`, err.message);
    }
  }
  return ok;
}

let ultimoEnvioLink = 0;

async function enviarLinkPanel() {
  if (!clavePanel || Date.now() - ultimoEnvioLink < 10 * 60 * 1000) return 'espera';
  ultimoEnvioLink = Date.now();
  const texto = `🔑 *Tu acceso a la app de BotWP*\n${linkPanel('/app')}\n\n_Abrila en Safari desde el teléfono que vas a usar (queda guardada por un año) y, si querés, Compartir → «Agregar a inicio»._`;
  let porWhatsApp = false;
  if (estaConectado()) {
    try { porWhatsApp = await enviarTextoLibre(texto); } catch (err) { console.error(`[Panel] No se pudo mandar el link por WhatsApp:`, err.message); }
  }
  // ntfy solo como respaldo, cuando WhatsApp no está disponible.
  if (!porWhatsApp) postNtfy('Acceso a la app de BotWP', texto.replace(/[*_]/g, ''), { prioridad: 'high', click: linkPanel('/app') });
  console.log(`[Panel] Link de acceso enviado por ${porWhatsApp ? 'WhatsApp' : 'ntfy'}`);
  return 'enviado';
}

// ── Estado para el inicio del panel ─────────────────────────────────────────

function haceCuantoCorto(ts) {
  const min = Math.max(0, Math.floor((Date.now() / 1000 - Number(ts)) / 60));
  if (min < 60) return `hace ${Math.max(min, 1)} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.floor(h / 24)} d`;
}

// Próximo disparo de los crons "M H * * *" en hora de Argentina.
function proximoDigest() {
  const exprs = config.resumen?.horas_digest || ['30 8 * * *', '30 20 * * *'];
  const horarios = exprs
    .map((e) => /^(\d+)\s+(\d+)\s+\*\s+\*\s+\*$/.exec(String(e).trim()))
    .filter(Boolean)
    .map((m) => ({ h: Number(m[2]), m: Number(m[1]) }))
    .sort((a, b) => a.h - b.h || a.m - b.m);
  if (!horarios.length) return null;
  const ahora = horaActual() * 60 + Number(new Date().toLocaleString('en-US', { timeZone: TZ, minute: 'numeric' }));
  const hoy = horarios.find((x) => x.h * 60 + x.m > ahora);
  const x = hoy || horarios[0];
  return `${hoy ? 'hoy' : 'mañana'} ${String(x.h).padStart(2, '0')}:${String(x.m).padStart(2, '0')}`;
}

async function estadoPanel() {
  const [ultimo, pendientes, abiertos, cumples, google, iphone] = await Promise.all([ultimoReporte('digest'), contarPendientes(), obtenerPendientes(), obtenerCumples(), obtenerAjuste('google_ultima'), obtenerAjuste('iphone_ultima')]);
  return {
    nPendientes: abiertos.filter((p) => p.tipo !== 'evento').length,
    nCumplesSinMarcar: cumples.filter((c) => c.interesa == null).length,
    google: google?.ts ? haceCuantoCorto(google.ts) : null,
    iphone: iphone?.ts ? haceCuantoCorto(iphone.ts) : google?.ts ? 'vía Google' : null,
    nombre: (config.nombre_dueno || '').trim(),
    conexion: estadoWA === 'conectado' ? 'conectado' : estadoWA === 'standby' ? 'standby' : 'reconectando',
    ultimoDigest: ultimo ? {
      id: ultimo.id,
      hace: haceCuantoCorto(ultimo.creado_en),
      cuando: new Date(Number(ultimo.creado_en) * 1000).toLocaleString('es-AR', { timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit' }),
    } : null,
    proximoDigest: proximoDigest(),
    pendientes,
    gemini: usoGemini(),
    grupos: (config.grupos || []).length,
  };
}

// ── Configuración persistente ───────────────────────────────────────────────
// config.json vive en el disco efímero de Render: lo que se cambiaba desde el
// panel se perdía en cada deploy. Ahora lo editable se guarda también en Turso
// y se vuelve a aplicar al arrancar.

const RUTA_CONFIG = path.join(__dirname, 'config.json');

function aplicarConfigUsuario(cu) {
  if (!cu || typeof cu !== 'object') return;
  const actual = JSON.parse(fs.readFileSync(RUTA_CONFIG, 'utf8'));
  if (typeof cu.nombre_dueno === 'string') actual.nombre_dueno = cu.nombre_dueno;
  if (Array.isArray(cu.grupos)) actual.grupos = cu.grupos;
  if (Array.isArray(cu.intereses)) {
    actual.resumen = actual.resumen || {};
    actual.resumen.intereses = cu.intereses;
  }
  fs.writeFileSync(RUTA_CONFIG, JSON.stringify(actual, null, 2), 'utf8');
  recargarConfig();
}

// ── API de la app ───────────────────────────────────────────────────────────
// JSON para app.js. Misma cookie que el panel. Las respuestas de texto con
// formato de WhatsApp van ya convertidas a HTML seguro (htmlDesdeTexto).

// Comprime con gzip si el navegador lo acepta y vale la pena (la app pesa ~150 KB
// sin comprimir; comprimida baja a una fracción y abre más rápido con datos móviles).
function enviarCuerpo(res, cuerpo) {
  const acepta = /\bgzip\b/.test(res.req?.headers?.['accept-encoding'] || '');
  if (acepta && Buffer.byteLength(cuerpo) > 1024) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    return res.end(zlib.gzipSync(cuerpo, { level: 6 }));
  }
  res.end(cuerpo);
}

function responderJSON(res, datos, status = 200) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  enviarCuerpo(res, JSON.stringify(datos));
}

// Resultados que cuestan (recorrer meses de mensajes o pendientes) y cambian
// poco: se guardan unos minutos en memoria.
const memoria = new Map();
async function memo(clave, ms, fn) {
  const m = memoria.get(clave);
  if (m && Date.now() - m.ts < ms) return m.valor;
  const valor = await fn();
  memoria.set(clave, { ts: Date.now(), valor });
  return valor;
}

// Etiqueta corta y nivel de urgencia de una fecha, para la app.
function etiquetaFecha(fecha, hoy) {
  const iso = String(fecha || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { cuando: '', nivel: 'sin' };
  const hora = String(fecha).slice(11, 16);
  const d = asistente.diasEntre(hoy, iso);
  if (d < 0) return { cuando: `venció ${asistente.fechaCorta(iso)}`, nivel: 'vencido' };
  if (d === 0) return { cuando: hora ? `hoy ${hora}` : 'hoy', nivel: 'hoy' };
  if (d === 1) return { cuando: hora ? `mañana ${hora}` : 'mañana', nivel: 'manana' };
  return { cuando: asistente.fechaCorta(fecha), nivel: d <= 7 ? 'semana' : 'despues' };
}

/** Cita guardada (JSON) → [{ de, cuando, texto }] para mostrar de dónde salió algo. */
function leerCita(cita) {
  let l = cita;
  if (typeof l === 'string') { try { l = JSON.parse(l); } catch { return []; } }
  if (!Array.isArray(l)) return [];
  return l.filter((c) => c && c.texto).map((c) => ({
    de: String(c.de || ''), texto: String(c.texto).slice(0, 280),
    cuando: c.ts ? new Date(Number(c.ts) * 1000).toLocaleString('es-AR', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '',
  }));
}

function pendienteParaApp(p, hoy) {
  return { id: Number(p.id), tipo: p.tipo, fuente: p.fuente || '', titulo: p.titulo, origen: p.origen || '', fecha: p.fecha_limite || null, cita: leerCita(p.cita), creado: p.creado_en ? haceCuantoCorto(p.creado_en) : null, ...etiquetaFecha(p.fecha_limite, hoy) };
}

function cumpleParaApp(c, hoy) {
  const prox = asistente.proximoCumple(Number(c.dia), Number(c.mes), hoy);
  return {
    id: Number(c.id), nombre: c.nombre, dia: Number(c.dia), mes: Number(c.mes), dias: prox.dias,
    cuando: prox.dias === 0 ? 'hoy' : prox.dias === 1 ? 'mañana' : asistente.fechaCorta(prox.iso),
    edad: c.anio && Number(c.anio) > 1900 ? Number(prox.iso.slice(0, 4)) - Number(c.anio) : null,
    interesa: c.interesa == null ? null : Number(c.interesa), sugerido: Boolean(Number(c.sugerido)), fuente: c.fuente, nota: c.nota || '', ideas: c.ideas || '', autoOculto: Boolean(Number(c.auto_oculto)),
  };
}

/**
 * Link wa.me para escribirle a alguien por su nombre, si figura en tus contactos
 * de WhatsApp con número (no LID). null si no hay una coincidencia clara.
 */
function linkWhatsApp(nombre, contactos, texto) {
  const n = asistente.normalizarNombre(nombre);
  if (!n || !contactos) return null;
  const hallados = [];
  for (const [jid, nom] of contactos) {
    if (!String(jid).endsWith('@s.whatsapp.net')) continue;
    const k = asistente.normalizarNombre(nom);
    if (k && (k === n || (k.includes(' ') && n.includes(k)) || (n.includes(' ') && k.includes(n)))) hallados.push(jid);
  }
  if (hallados.length !== 1) return null;
  return `https://wa.me/${hallados[0].split('@')[0]}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}

/** Agenda (WhatsApp, Gmail, Calendar e iPhone) de hoy a `dias` días, sin repetidos ni ocultos. */
function agendaParaApp(abiertos, agendaG, ocultos, hoy, dias) {
  const hasta = asistente.sumarDias(hoy, dias);
  const vistos = new Set();
  return eventosAgenda(abiertos, agendaG, ocultos)
    .filter((e) => { const iso = String(e.fecha).slice(0, 10); return iso >= hoy && iso <= hasta; })
    .sort((x, y) => String(x.fecha).localeCompare(String(y.fecha)))
    .filter((e) => { const k = `${String(e.fecha).slice(0, 10)}|${asistente.normalizarNombre(e.titulo).slice(0, 40)}`; if (vistos.has(k)) return false; vistos.add(k); return true; })
    .map((e) => ({ clave: claveEvento(e.fecha, e.titulo), titulo: e.titulo, origen: e.origen || '', cita: leerCita(e.cita), pid: e.pid || null, fuente: e.fuente || (e.pid ? '' : 'calendario'), confirmado: e.pid ? (e.confirmado ?? null) : 1,
      gcal: e.pid ? asistente.linkGoogleCalendar({ titulo: e.titulo, dia: String(e.fecha).slice(0, 10), hora: String(e.fecha).slice(11, 16), detalle: leerCita(e.cita).map((c) => `«${c.texto}» (${c.de})`).join('\n') }) : null, dia: String(e.fecha).slice(0, 10), diaTexto: asistente.fechaCorta(String(e.fecha).slice(0, 10)), hora: String(e.fecha).slice(11, 16), ...etiquetaFecha(e.fecha, hoy) }));
}

/** Tu propio cumpleaños (config.nombre_completo) no se muestra como uno más para marcar. */
function esMiCumple(c) {
  const yo = String(config.nombre_completo || '').trim();
  return Boolean(yo) && asistente.normalizarNombre(c.nombre) === asistente.normalizarNombre(yo);
}

async function datosHoy() {
  const hoy = asistente.hoyISO();
  const ahora = Math.floor(Date.now() / 1000);
  const [abiertos, agendaG, cumples, brief, ultimo, paraSemana, ocultos, contactos, lectura, sinLeer, historia, frios] = await Promise.all([obtenerPendientes(), obtenerAgendaGoogle(), obtenerCumples(), obtenerAjuste('ultimo_brief'), ultimoReporte('digest'), obtenerPendientesParaAnalisis(ahora - 14 * 86400), obtenerEventosOcultos(), obtenerContactos().catch(() => new Map()), obtenerAjuste('ultimo_analisis'), contarPendientes().catch(() => null), memo('historia-pendientes', 10 * 60000, () => obtenerPendientes({ estado: 'todos', limite: 1500 })), memo('chats-frios', 10 * 60000, () => chatsEnfriando().catch(() => []))]);
  const semana = analitica.analizarPendientes(paraSemana, { ahora, dias: 7, hoy });
  const agenda = agendaParaApp(abiertos, agendaG, ocultos, hoy, 7);
  const lista = cumples.filter((c) => !esMiCumple(c)).map((c) => cumpleParaApp(c, hoy));
  // Para los cumpleaños de esta semana, un link para saludar por WhatsApp si la
  // persona está en tus contactos.
  for (const c of lista) if (c.dias <= 7) c.wa = linkWhatsApp(c.nombre, contactos, asistente.textoSaludo(c.nombre));
  const h = horaActual();
  return {
    nombre: (config.nombre_dueno || '').trim(),
    saludo: h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches',
    fecha: (() => { const f = new Date().toLocaleDateString('es-AR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }); return f.charAt(0).toUpperCase() + f.slice(1); })(),
    titular: brief?.titular || '',
    pendientes: asistente.ordenarPendientes(abiertos.filter((p) => p.tipo !== 'evento'), hoy).map((p) => pendienteParaApp(p, hoy)),
    agenda,
    cumples: {
      importan: lista.filter((c) => c.interesa === 1 && c.dias <= 7).sort((a, b) => a.dias - b.dias),
      sinMarcar: lista.filter((c) => c.interesa === null && c.dias <= 7).sort((a, b) => b.sugerido - a.sugerido || a.dias - b.dias).slice(0, 8),
      totalSinMarcar: lista.filter((c) => c.interesa === null).length,
    },
    grupos: brief?.grupos ? htmlDesdeTexto(brief.grupos) : '',
    intereses: brief?.intereses ? htmlDesdeTexto(brief.intereses) : '',
    ultimo: ultimo ? { id: Number(ultimo.id), hace: haceCuantoCorto(ultimo.creado_en), detalle: brief?.idDetalle || null } : null,
    // Qué tan al día está la lectura: para que «nada pendiente» no se confunda
    // con «todavía no leí».
    // Planes detectados en chats que todavía no confirmaste (30 días).
    porConfirmar: agendaParaApp(abiertos, agendaG, ocultos, hoy, 30).filter((e) => e.pid && e.fuente === 'wa' && e.confirmado == null).slice(0, 6),
    // Gente con la que hablabas seguido y hace semanas que no.
    enfriando: frios.map((f) => ({ id: f.chat_id, nombre: contactos.get(f.chat_id) || f.nombre || 'Sin nombre', hace: haceCuantoCorto(f.ultimo), wa: String(f.chat_id).endsWith('@s.whatsapp.net') ? `https://wa.me/${String(f.chat_id).split('@')[0]}` : null })).filter((f) => f.nombre !== (config.nombre_dueno || '').trim()).slice(0, 3),
    // Pagos que llegan todos los meses y este mes todavía no.
    recurrentes: asistente.vencimientosRecurrentes(historia, hoy),
    lectura: { hace: lectura?.ts ? haceCuantoCorto(lectura.ts) : null, sinLeer: Number(sinLeer) || 0, leyendo: Boolean(analizando || digestEnCurso) },
    whatsapp: estadoWA === 'conectado' ? 'conectado' : estadoWA,
    semana: { cerrados: semana.cerrados, creados: semana.creados, cerradosPrev: semana.cerradosPrev },
  };
}

async function manejarApi(ruta, metodo, req, res, url) {
  const hoy = asistente.hoyISO();
  let cuerpo = {};
  if (metodo === 'POST') {
    try { cuerpo = JSON.parse((await leerCuerpo(req, 64 * 1024)) || '{}'); } catch { return responderJSON(res, { ok: false, error: 'JSON inválido' }, 400); }
  }
  if (ruta === '/api/hoy' && metodo === 'GET') return responderJSON(res, await datosHoy());

  // Estado de las conexiones para Ajustes de la app.
  if (ruta === '/api/estado' && metodo === 'GET') {
    const [ultimo, enEspera, google, iphone] = await Promise.all([ultimoReporte('digest'), contarPendientes(), obtenerAjuste('google_ultima'), obtenerAjuste('iphone_ultima')]);
    const ahora = Math.floor(Date.now() / 1000);
    const horasGoogle = google?.ts ? (ahora - Number(google.ts)) / 3600 : null;
    return responderJSON(res, {
      whatsapp: estadoWA === 'conectado' ? 'conectado' : estadoWA === 'standby' ? 'en pausa' : estadoWA,
      ultimoResumen: ultimo ? haceCuantoCorto(ultimo.creado_en) : null,
      proximoResumen: proximoDigest(),
      mensajesEnEspera: enEspera,
      gemini: usoGemini(),
      google: google?.ts ? { hace: haceCuantoCorto(google.ts), atrasado: horasGoogle > 14 } : null,
      iphone: iphone?.ts ? { via: 'atajo', hace: haceCuantoCorto(iphone.ts) } : google?.ts ? { via: 'google' } : null,
      notificaciones: canalResumen(),
      ntfy: Boolean(process.env.NTFY_TOPIC),
    });
  }

  if (ruta === '/api/pendientes' && metodo === 'GET') {
    const [abiertos, cerrados, agendaG, ocultos] = await Promise.all([obtenerPendientes(), obtenerPendientesCerrados(14, 30), obtenerAgendaGoogle(), obtenerEventosOcultos()]);
    return responderJSON(res, {
      abiertos: asistente.ordenarPendientes(abiertos, hoy).map((p) => pendienteParaApp(p, hoy)),
      agenda: agendaParaApp(abiertos, agendaG, ocultos, hoy, 30),
      cerrados: cerrados.map((p) => ({ id: Number(p.id), titulo: p.titulo, estado: p.estado })),
    });
  }
  // Pestaña Chats: lo último que se habló en cada chat (3 días) y los mails.
  // Chats y mails ordenados por lo que sigue vivo: primero lo que es para vos,
  // después lo que tiene fecha por delante, después el contexto. Lo resuelto, lo
  // que ya pasó y lo que cerraste no se muestra; los chats sin nada vivo van a
  // «Sin novedades».
  if (ruta === '/api/chats' && metodo === 'GET') {
    const desde = Math.floor(Date.now() / 1000) - 3 * 86400;
    const [resumenes, correos] = await Promise.all([obtenerResumenesChat(desde), obtenerCorreosRecientes(desde)]);
    const r = organizarChats(resumenes, hoy);
    const utiles = correos.filter((c) => c.clase !== 'descartar' && !(c.clase === 'info' && esRemitenteAutomatico(c.de)));
    const mail = (c) => ({ id: c.gmail_id, de: remitenteCorto(c.de), asunto: c.asunto, resumen: c.resumen || '', clase: c.clase || 'pendiente', hace: haceCuantoCorto(c.fecha) });
    return responderJSON(res, {
      ...r,
      mails: utiles.filter((c) => ['accion', 'vencimiento', 'evento'].includes(c.clase)).map(mail),
      mailsOtros: utiles.filter((c) => !['accion', 'vencimiento', 'evento'].includes(c.clase)).map(mail),
    });
  }

  // Cerrar un tema («ya está») o un chat entero; vuelve solo si hay novedades.
  if (ruta === '/api/chats' && metodo === 'POST') {
    const fila = (await obtenerResumenesChat(0)).find((x) => x.chat_id === cuerpo.chat);
    if (!fila) return responderJSON(res, { ok: false, error: 'chat desconocido' }, 404);
    const clave = (t) => asistente.normalizarNombre(t.texto).slice(0, 80);
    const temas = fila.temas.map((t) => ((cuerpo.accion === 'cerrar-chat' || (cuerpo.accion === 'cerrar-tema' && clave(t) === cuerpo.tema)) ? { ...t, cerrado: true, resuelto: true } : t));
    if (cuerpo.accion === 'abrir-tema') temas.forEach((t) => { if (clave(t) === cuerpo.tema) { t.cerrado = false; t.resuelto = false; } });
    return responderJSON(res, { ok: await actualizarTemasChat(fila.chat_id, temas) });
  }

  // Ocultar un evento de la agenda («ya está» / no me interesa).
  if (ruta === '/api/agenda' && metodo === 'POST') {
    if (!['ocultar', 'mostrar'].includes(cuerpo.accion) || !cuerpo.clave) return responderJSON(res, { ok: false, error: 'falta el evento' }, 400);
    return responderJSON(res, { ok: cuerpo.accion === 'ocultar' ? await ocultarEvento(cuerpo.clave) : await mostrarEvento(cuerpo.clave) });
  }

  // Búsqueda en todo: pendientes, agenda, cumpleaños, temas de chats, mails y mensajes.
  if (ruta === '/api/buscar' && metodo === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim().slice(0, 60);
    const n = asistente.normalizarNombre(q);
    if (n.length < 2) return responderJSON(res, { q, total: 0 });
    const desde = Math.floor(Date.now() / 1000) - 7 * 86400;
    const [abiertos, agendaG, ocultos, cumples, resumenes, correos, mensajes] = await Promise.all([obtenerPendientes(), obtenerAgendaGoogle(), obtenerEventosOcultos(), obtenerCumples(), obtenerResumenesChat(desde), obtenerCorreosRecientes(desde), buscarTextoEnMensajes(q)]);
    const tiene = (...t) => asistente.normalizarNombre(t.filter(Boolean).join(' ')).includes(n);
    const r = {
      q,
      pendientes: abiertos.filter((p) => p.tipo !== 'evento' && tiene(p.titulo, p.origen)).slice(0, 10).map((p) => pendienteParaApp(p, hoy)),
      agenda: agendaParaApp(abiertos, agendaG, ocultos, hoy, 30).filter((e) => tiene(e.titulo, e.origen)).slice(0, 10),
      cumples: cumples.filter((c) => !esMiCumple(c) && tiene(c.nombre)).slice(0, 10).map((c) => cumpleParaApp(c, hoy)),
      temas: resumenes.flatMap((x) => x.temas.filter((t) => tiene(t.texto, t.de, x.nombre)).map((t) => ({ chat: x.nombre, texto: t.texto, de: t.de, cita: leerCita(t.cita) }))).slice(0, 12),
      mails: correos.filter((c) => tiene(c.asunto, c.resumen, c.de)).slice(0, 8).map((c) => ({ de: remitenteCorto(c.de), asunto: c.asunto, resumen: c.resumen || '', hace: haceCuantoCorto(c.fecha) })),
      mensajes: mensajes.map((m) => ({ chat: m.chat_nombre || '', de: Number(m.es_propio) ? (config.nombre_dueno || 'Vos') : (m.remitente || ''), texto: String(m.cuerpo || '').slice(0, 280), cuando: leerCita([{ texto: 'x', ts: m.timestamp }])[0].cuando })),
    };
    r.total = ['pendientes', 'agenda', 'cumples', 'temas', 'mails', 'mensajes'].reduce((t, k) => t + r[k].length, 0);
    return responderJSON(res, r);
  }

  // Notificaciones de la app (Web Push).
  if (ruta === '/api/push/clave' && metodo === 'GET') return responderJSON(res, { clave: (await obtenerClavesVapid()).publica });
  if (ruta === '/api/push/suscribir' && metodo === 'POST') return responderJSON(res, { ok: await guardarSuscripcionPush(cuerpo.suscripcion) });
  if (ruta === '/api/push/probar' && metodo === 'POST') return responderJSON(res, { ok: (await enviarWebPush('🔔 Notificaciones activas', 'Desde ahora los avisos llegan acá y abren la app.', `${urlPublica()}/app`)) > 0 });

  // Leer los mensajes nuevos ahora (sin mandar resumen). Si tarda, sigue solo.
  if (ruta === '/api/analizar' && metodo === 'POST') {
    const r = await Promise.race([analizarAhora('a pedido'), new Promise((ok) => setTimeout(() => ok({ ok: true, enCurso: true }), 25000))]);
    return responderJSON(res, r);
  }

  // «Sí, va»: el plan detectado en un chat queda confirmado.
  if (ruta === '/api/pendientes' && metodo === 'POST' && cuerpo.accion === 'confirmar') {
    return responderJSON(res, { ok: await confirmarPendiente(cuerpo.id, 1) });
  }

  if (ruta === '/api/pendientes' && metodo === 'POST' && Array.isArray(cuerpo.ids) && ['hecho', 'descartado'].includes(cuerpo.accion)) {
    const filas = await cerrarPendientes(cuerpo.ids.slice(0, 200), cuerpo.accion);
    return responderJSON(res, { ok: filas.length > 0, cerrados: filas.length });
  }

  if (ruta === '/api/pendientes' && metodo === 'POST') {
    const id = Number(cuerpo.id);
    switch (cuerpo.accion) {
      case 'hecho':
      case 'descartado':
        return responderJSON(res, { ok: (await cerrarPendientes([id], cuerpo.accion)).length > 0 });
      case 'reabrir':
        return responderJSON(res, { ok: await reabrirPendiente(id) });
      case 'posponer': {
        const fecha = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(cuerpo.fecha || '') ? cuerpo.fecha : asistente.fechaDesdeTexto(String(cuerpo.fecha || ''), hoy).fecha;
        if (!fecha) return responderJSON(res, { ok: false, error: 'No entendí la fecha' }, 400);
        const p = await posponerPendiente(id, fecha);
        return responderJSON(res, { ok: Boolean(p), cuando: etiquetaFecha(fecha, hoy).cuando });
      }
      case 'crear': {
        // Texto libre: «llamar al plomero el jueves a las 10» → título + fecha.
        const { fecha, resto } = asistente.fechaDesdeTexto(String(cuerpo.texto || '').slice(0, 200), hoy);
        const titulo = resto.replace(/^(recordame|recorda|anota)\s+/i, '').trim();
        if (!titulo) return responderJSON(res, { ok: false, error: 'Escribí qué hay que hacer' }, 400);
        const r = await guardarPendiente({ clave: `manual:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`, tipo: 'recordatorio', titulo: titulo.charAt(0).toUpperCase() + titulo.slice(1), origen: 'vos', fuente: 'manual', fecha_limite: fecha });
        return responderJSON(res, { ok: Boolean(r), id: r?.id, fecha, cuando: etiquetaFecha(fecha, hoy).cuando });
      }
      default:
        return responderJSON(res, { ok: false, error: 'acción desconocida' }, 400);
    }
  }

  if (ruta === '/api/cumples' && metodo === 'GET') {
    const [lista, separados] = await Promise.all([obtenerCumples(), obtenerAjuste('cumples_distintos')]);
    const todos = lista.filter((c) => !esMiCumple(c));
    return responderJSON(res, { cumples: todos.map((c) => cumpleParaApp(c, hoy)).sort((a, b) => a.dias - b.dias), conflictos: asistente.auditarCumples(todos, { separados: separados || [] }).conflictos });
  }
  if (ruta === '/api/cumples' && metodo === 'POST') {
    if (['si', 'no', 'nada'].includes(cuerpo.accion)) {
      const filas = await marcarCumples((cuerpo.ids || []).slice(0, 500), cuerpo.accion === 'si' ? 1 : cuerpo.accion === 'no' ? 0 : null);
      return responderJSON(res, { ok: filas.length > 0 });
    }
    // Conflicto de fechas: JO elige cuál es la buena y el resto se unifica.
    if (cuerpo.accion === 'elegir') {
      const otros = (cuerpo.otros || []).map(Number).filter((n) => n && n !== Number(cuerpo.id));
      return responderJSON(res, { ok: (await unificarCumples(cuerpo.id, otros)) > 0 });
    }
    // «Son personas distintas» (mismo nombre, otra persona): no se juntan más.
    if (cuerpo.accion === 'distintos') {
      const ids = (cuerpo.ids || []).map(Number).filter((n) => n > 0);
      if (ids.length < 2) return responderJSON(res, { ok: false, error: 'faltan ids' }, 400);
      const prev = (await obtenerAjuste('cumples_distintos')) || [];
      return responderJSON(res, { ok: await guardarAjuste('cumples_distintos', [...prev, ids].slice(-200)) });
    }
    // «Dejalos ocultos»: ya los viste, no se vuelven a ofrecer.
    if (cuerpo.accion === 'dejar-ocultos') {
      return responderJSON(res, { ok: await confirmarOcultos((cuerpo.ids || []).slice(0, 1000)) });
    }
    if (cuerpo.accion === 'ideas') {
      return responderJSON(res, { ok: await guardarIdeasCumple(cuerpo.id, cuerpo.texto) });
    }
    if (cuerpo.accion === 'triage') {
      // Oculta de una vez todos los sin marcar que no están en tus chats.
      return responderJSON(res, { ok: true, ocultos: await ocultarCumplesSinChat() });
    }
    if (cuerpo.accion === 'agregar') {
      const nombre = String(cuerpo.nombre || '').trim().slice(0, 80);
      const dia = Number(cuerpo.dia);
      const mes = Number(cuerpo.mes);
      if (!nombre || !(dia >= 1 && dia <= 31) || !(mes >= 1 && mes <= 12)) return responderJSON(res, { ok: false, error: 'Faltan nombre, día o mes' }, 400);
      const r = await guardarCumple({ clave: `m:${asistente.normalizarNombre(nombre)}`, nombre, dia, mes, fuente: 'manual', interesa: 1 });
      if (r && !r.nuevo) await marcarCumples([r.id], 1);
      return responderJSON(res, { ok: Boolean(r) });
    }
    return responderJSON(res, { ok: false, error: 'acción desconocida' }, 400);
  }

  if (ruta === '/api/preguntar' && metodo === 'POST') {
    const texto = String(cuerpo.texto || '').trim().slice(0, 600);
    if (!texto) return responderJSON(res, { ok: false, error: 'vacío' }, 400);
    let respuesta;
    try { respuesta = await ejecutarComando(texto); } catch (err) { respuesta = '⚠️ Algo falló. Probá de nuevo en un rato.'; console.error('[App] Error en pregunta:', err.message); }
    return responderJSON(res, { ok: true, html: htmlDesdeTexto(respuesta || '🤔 No te entendí.').replace(/\n/g, '<br>') });
  }

  if (ruta === '/api/analisis' && metodo === 'GET') {
    const dias = [7, 30, 90].includes(Number(url.searchParams.get('dias'))) ? Number(url.searchParams.get('dias')) : 30;
    const ahora = Math.floor(Date.now() / 1000);
    // Se lee el doble del período para comparar con el anterior.
    const [pendientes, mensajes, cumples] = await Promise.all([
      obtenerPendientesParaAnalisis(ahora - dias * 2 * 86400),
      obtenerActividad(ahora - dias * 86400),
      obtenerCumples(),
    ]);
    const datos = analitica.calcular({ pendientes, mensajes, cumples, ahora, dias, proximoCumple: asistente.proximoCumple });
    datos.gemini = usoGemini();
    return responderJSON(res, datos);
  }

  if (ruta === '/api/resumen' && metodo === 'POST') {
    generarDigest('a pedido').catch((err) => console.error('[App resumen]', err.message));
    return responderJSON(res, { ok: true });
  }
  return responderJSON(res, { ok: false, error: 'no existe' }, 404);
}

// ── Servidor ────────────────────────────────────────────────────────────────

let callbacksWA = null;

async function reiniciarVinculacion() {
  await limpiarAuth();
  try { await desconectarWA(); } catch {}
  estadoWA = 'arrancando';
  // Pausa para que el socket viejo termine de cerrarse antes de abrir uno nuevo.
  setTimeout(() => {
    iniciarCliente(callbacksWA || {}).catch((err) => console.error(`[WA] Error al re-vincular:`, err.message));
  }, 3000);
}

function enviarHTML(res, html, status = 200) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  enviarCuerpo(res, html);
}

// La página de la app no cambia entre pedidos (solo con el nombre): se arma una
// vez y se comprime una vez.
let paginaAppCache = null;
function enviarApp(res) {
  const nombre = (config.nombre_dueno || '').trim();
  if (!paginaAppCache || paginaAppCache.nombre !== nombre) {
    const html = app.paginaApp({ nombre });
    paginaAppCache = { nombre, html, gz: zlib.gzipSync(Buffer.from(html), { level: 9 }) };
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (/\bgzip\b/.test(res.req?.headers?.['accept-encoding'] || '')) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    return res.end(paginaAppCache.gz);
  }
  res.end(paginaAppCache.html);
}

function redirigir(res, destino, cookie) {
  if (cookie) res.setHeader('Set-Cookie', cookie);
  res.setHeader('Location', destino);
  res.writeHead(302);
  res.end();
}

// Páginas de estado que no muestran datos: se ven sin clave, así siempre se
// puede escanear el QR aunque no haya forma de recibir el link.
async function paginaSegunEstado() {
  if (estadoWA === 'qr' && qrActual) {
    return panel.paginaQR(await QRCode.toDataURL(qrActual, { width: 280, margin: 2 }));
  }
  if (estadoWA === 'autenticando') {
    const segs = tsAutenticando ? Math.round((Date.now() - tsAutenticando) / 1000) : 0;
    return panel.paginaEstado({ icono: '🔄', titulo: 'Conectando con WhatsApp…', texto: `Esperando hace ${segs} s.${segs > 45 ? ' Está tardando más de lo normal; si sigue así, revisá los logs en Render.' : ''}`, refresco: 3 });
  }
  if (estadoWA === 'error_db') return panel.paginaEstado({ icono: '🗄️', titulo: 'Sin conexión a la base', texto: 'No pude conectar con Turso. Reintento solo; si dura mucho, revisá TURSO_URL y TURSO_TOKEN en Render.', refresco: 10, tono: 'error' });
  if (estadoWA === 'error_wa') return panel.paginaEstado({ icono: '⚠️', titulo: 'WhatsApp no arrancó', texto: 'No pude iniciar el cliente de WhatsApp. Revisá los logs en Render.', refresco: 10, tono: 'error' });
  return panel.paginaEstado({ icono: '⏳', titulo: 'Arrancando…', texto: 'El bot se está iniciando.', refresco: 3 });
}

function iniciarServidor() {
  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      enviarHTML(res, panel.paginaNoEncontrado(), 400);
      return;
    }
    const ruta = url.pathname;
    const metodo = req.method;

    try {
      if (ruta === '/health') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true, whatsapp: estadoWA }));
        return;
      }

      // Link con clave: guarda la cookie y redirige a la misma página sin la
      // clave en la URL (no queda en el historial ni se comparte por error).
      const dada = url.searchParams.get('k');
      if (dada && claveValida(dada)) {
        url.searchParams.delete('k');
        const cookie = `${COOKIE_PANEL}=${encodeURIComponent(clavePanel)}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax; Secure`;
        redirigir(res, `${ruta}${url.search}`, cookie);
        return;
      }

      if (ruta === '/enviar-link' && metodo === 'POST') {
        const r = await enviarLinkPanel();
        enviarHTML(res, panel.paginaAcceso({ enviado: r === 'enviado', espera: r === 'espera' }));
        return;
      }

      // Apps Script de Google manda mails, agenda y cumpleaños. Se autentica con
      // la clave del panel en un header; responde al toque y procesa después.
      if (ruta === '/ingesta' && metodo === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        // Acepta la clave del panel o INGESTA_KEY, que solo sirve para mandar
        // datos acá (la usa la tarea programada que lee Gmail y Calendar).
        const ingestaKey = process.env.INGESTA_KEY;
        const dada = req.headers?.['x-clave'];
        const okIngesta = ingestaKey && typeof dada === 'string' && dada.length === ingestaKey.length && nodeCrypto.timingSafeEqual(Buffer.from(dada), Buffer.from(ingestaKey));
        if (!claveValida(dada) && !okIngesta) {
          res.statusCode = 401;
          res.end(JSON.stringify({ ok: false, error: 'clave inválida' }));
          return;
        }
        let datos;
        try {
          datos = JSON.parse(await leerCuerpo(req, 3 * 1024 * 1024));
        } catch (err) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: 'JSON inválido o demasiado grande' }));
          return;
        }
        const lineas = (t) => (typeof t === 'string' ? t.split(/\r?\n/).filter((l) => l.trim()).length : null);
        res.end(JSON.stringify({ ok: true, correos: (datos.correos || []).length, agenda: Array.isArray(datos.agenda) ? datos.agenda.length : lineas(datos.agenda_texto) ?? 0, cumples: Array.isArray(datos.cumples) ? datos.cumples.length : lineas(datos.cumples_texto) }));
        ingestaGoogle(datos).catch((err) => console.error('[Google]', err.message));
        return;
      }

      if (!botOperativo() && !['/reportes', '/reporte', '/configurar', '/sesion', '/pendientes', '/cumples', '/google', '/iphone', '/app', '/manifest.webmanifest', '/icono.png', '/apple-touch-icon.png', '/sw.js'].includes(ruta) && !ruta.startsWith('/api/')) {
        enviarHTML(res, await paginaSegunEstado());
        return;
      }

      if (ruta === '/sw.js') {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Service-Worker-Allowed', '/');
        res.end(app.SERVICE_WORKER);
        return;
      }

      if (ruta === '/icono.png' || ruta === '/apple-touch-icon.png') {
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=604800');
        res.end(app.ICONO_PNG);
        return;
      }

      if (ruta.startsWith('/api/') && !claveValida(leerCookie(req, COOKIE_PANEL))) {
        res.statusCode = 401;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: false, error: 'sin acceso' }));
        return;
      }

      if (!claveValida(leerCookie(req, COOKIE_PANEL))) {
        // En "/" el candado responde 200: un monitor de disponibilidad que
        // pinguee la raíz no lo toma como caída. No muestra ningún dato.
        const status = clavePanel && ruta !== '/' ? 401 : 200;
        enviarHTML(res, clavePanel ? panel.paginaAcceso() : await paginaSegunEstado(), status);
        return;
      }

      // La app es la entrada principal; el panel completo vive en /panel.
      if (ruta === '/' && metodo === 'GET') {
        redirigir(res, '/app');
        return;
      }

      if (ruta === '/panel' && metodo === 'GET') {
        enviarHTML(res, panel.paginaInicio(await estadoPanel()));
        return;
      }

      const sinConexion = () => enviarHTML(res, panel.paginaAccion({ icono: '📵', titulo: 'WhatsApp no está conectado', texto: 'Esperá a que reconecte o vinculalo de nuevo desde el inicio.' }));

      if (ruta === '/procesar' || ruta === '/historial') {
        if (!botOperativo()) return sinConexion();
        procesarMensajes().catch((err) => console.error('[Digest manual]', err.message));
        enviarHTML(res, panel.paginaAccion({ icono: '📋', titulo: 'Preparando tu resumen', texto: 'Analizo los mensajes nuevos y te lo mando por WhatsApp en uno o dos minutos.', detalle: 'Si no hubo nada nuevo, te llega un "todo tranquilo".' }));
        return;
      }

      if (ruta === '/resumen') {
        if (!botOperativo()) return sinConexion();
        const horas = Number(url.searchParams.get('h')) || 24;
        if (![24, 72, 168].includes(horas)) {
          enviarHTML(res, panel.paginaAccion({ icono: '🤔', titulo: 'Período inválido', texto: 'Elegí 24 horas, 3 días o 7 días.' }), 400);
          return;
        }
        resumenPeriodo(horas).catch((err) => console.error(`[Resumen ${horas}h]`, err.message));
        const label = horas === 24 ? 'las últimas 24 horas' : horas === 72 ? 'los últimos 3 días' : 'la última semana';
        enviarHTML(res, panel.paginaAccion({ icono: '🗂️', titulo: 'Generando resumen', texto: `Reviso todo lo de ${label}, leído o no, y te lo mando por WhatsApp.`, detalle: 'Puede tardar un par de minutos si hay muchos chats.' }));
        return;
      }

      if (ruta === '/sin-responder') {
        if (!botOperativo()) return sinConexion();
        enviarSinResponder().catch((err) => console.error(`[Sin responder]`, err.message));
        enviarHTML(res, panel.paginaAccion({ icono: '💬', titulo: 'Revisando tus chats', texto: 'Busco conversaciones de la última semana donde te escribieron y no contestaste. Te mando la lista por WhatsApp.' }));
        return;
      }

      if (ruta === '/test') {
        if (!botOperativo()) return sinConexion();
        enviarPrueba().catch((err) => console.error('[Prueba]', err.message));
        enviarHTML(res, panel.paginaAccion({ icono: '🔔', titulo: 'Prueba enviada', texto: 'Te mandé un mensaje de prueba por WhatsApp y por ntfy. Si te llegan los dos, todo funciona.' }));
        return;
      }

      if (ruta === '/sesion' || ruta === '/limpiar-sesion') {
        if (metodo === 'POST') {
          await reiniciarVinculacion();
          enviarHTML(res, panel.paginaSesion({ hecho: true }));
        } else {
          enviarHTML(res, panel.paginaSesion());
        }
        return;
      }

      if (ruta === '/reportes') {
        enviarHTML(res, panel.paginaReportes(await obtenerReportes(30), { tz: TZ }));
        return;
      }

      if (ruta === '/reporte') {
        const id = Number(url.searchParams.get('id'));
        const r = Number.isInteger(id) && id > 0 ? await obtenerReporte(id) : null;
        if (!r) {
          enviarHTML(res, panel.paginaNoEncontrado(), 404);
          return;
        }
        enviarHTML(res, panel.paginaReporte(r, String(r.contenido || '').split(SEPARADOR).map((b) => htmlDesdeTexto(b.trim())).filter(Boolean), { tz: TZ }));
        return;
      }

      if (ruta === '/pendientes') {
        if (metodo === 'POST') {
          const p = await leerBody(req);
          const accion = p.get('accion');
          const id = Number(p.get('id'));
          let msg = '';
          if (accion === 'hecho' || accion === 'descartado') msg = (await cerrarPendientes([id], accion)).length ? (accion === 'hecho' ? 'Listo, lo di por hecho.' : 'Descartado.') : '';
          else if (accion === 'posponer' && /^\d{4}-\d{2}-\d{2}$/.test(p.get('fecha') || '')) msg = (await posponerPendiente(id, p.get('fecha'))) ? 'Fecha cambiada.' : '';
          else if (accion === 'reabrir') msg = (await reabrirPendiente(id)) ? 'Reabierto.' : '';
          else if (accion === 'crear' && (p.get('titulo') || '').trim()) {
            const fecha = /^\d{4}-\d{2}-\d{2}$/.test(p.get('fecha') || '') ? p.get('fecha') : null;
            const r = await guardarPendiente({ clave: `manual:${Date.now()}`, tipo: 'recordatorio', titulo: p.get('titulo').trim().slice(0, 200), origen: 'vos', fuente: 'manual', fecha_limite: fecha });
            msg = r ? `Agregado como ${r.id}.` : '';
          }
          redirigir(res, `/pendientes${msg ? `?ok=${encodeURIComponent(msg)}` : ''}`);
          return;
        }
        const [abiertos, cerrados] = await Promise.all([obtenerPendientes(), obtenerPendientesCerrados(14, 40)]);
        const hoy = asistente.hoyISO();
        enviarHTML(res, panel.paginaPendientes({ abiertos: asistente.ordenarPendientes(abiertos, hoy), cerrados, hoy, mensaje: url.searchParams.get('ok') || '' }));
        return;
      }

      if (ruta === '/cumples') {
        if (metodo === 'POST') {
          const p = await leerBody(req);
          const accion = p.get('accion');
          let msg = '';
          if (accion === 'si' || accion === 'no') {
            const filas = await marcarCumples(p.getAll('ids'), accion === 'si' ? 1 : 0);
            msg = filas.length ? `${accion === 'si' ? '⭐ Te aviso' : '✖ Ocultos'}: ${filas.length}` : 'No elegiste ninguno.';
          } else if (accion === 'agregar') {
            const nombre = (p.get('nombre') || '').trim().slice(0, 80);
            const dia = Number(p.get('dia'));
            const mes = Number(p.get('mes'));
            if (nombre && dia >= 1 && dia <= 31 && mes >= 1 && mes <= 12) {
              const r = await guardarCumple({ clave: `m:${asistente.normalizarNombre(nombre)}`, nombre, dia, mes, anio: Number(p.get('anio')) || null, fuente: 'manual', interesa: 1 });
              if (r && !r.nuevo) await marcarCumples([r.id], 1);
              msg = r ? `Agregado: ${nombre}` : '';
            } else msg = 'Faltan datos: nombre, día y mes.';
          }
          redirigir(res, `/cumples${msg ? `?ok=${encodeURIComponent(msg)}` : ''}`);
          return;
        }
        const hoy = asistente.hoyISO();
        const cumples = (await obtenerCumples()).map((c) => ({ ...c, prox: asistente.proximoCumple(Number(c.dia), Number(c.mes), hoy) }));
        enviarHTML(res, panel.paginaCumples({ cumples, mensaje: url.searchParams.get('ok') || '' }));
        return;
      }

      if (ruta === '/app') {
        enviarApp(res);
        return;
      }

      if (ruta === '/manifest.webmanifest') {
        // start_url lleva la clave: la app instalada en el iPhone tiene su propio
        // almacenamiento (no ve la cookie de Safari) y entra con ella la primera vez.
        res.setHeader('Content-Type', 'application/manifest+json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(app.manifiesto(`/app?k=${encodeURIComponent(clavePanel || '')}`)));
        return;
      }

      if (ruta.startsWith('/api/')) {
        await manejarApi(ruta, metodo, req, res, url);
        return;
      }

      if (ruta === '/iphone') {
        const ultima = await obtenerAjuste('iphone_ultima');
        const partes = ultima ? [ultima.cumples != null ? `${ultima.cumples} cumples nuevos` : '', ultima.agenda != null ? `${ultima.agenda} eventos` : ''].filter(Boolean).join(', ') : '';
        enviarHTML(res, panel.paginaIphone({ url: urlPublica(), clave: clavePanel || '', ultima: ultima?.ts ? haceCuantoCorto(ultima.ts) : null, resumen: partes }));
        return;
      }

      if (ruta === '/google') {
        const ultima = await obtenerAjuste('google_ultima');
        let script = '';
        try {
          script = fs.readFileSync(path.join(__dirname, 'apps-script', 'BotWP.gs'), 'utf8')
            .replace('{{BOT_URL}}', urlPublica())
            .replace('{{BOT_CLAVE}}', clavePanel || '');
        } catch (err) {
          console.error(`[Google] No encontré apps-script/BotWP.gs:`, err.message);
        }
        const partes = ultima ? [`${ultima.correos ?? 0} mails nuevos`, ultima.agenda != null ? `${ultima.agenda} eventos` : '', ultima.cumples != null ? `${ultima.cumples} cumples nuevos` : ''].filter(Boolean).join(', ') : '';
        enviarHTML(res, panel.paginaGoogle({ script, ultima: ultima?.ts ? haceCuantoCorto(ultima.ts) : null, resumen: partes }));
        return;
      }

      if (ruta === '/configurar' && metodo === 'GET') {
        const [chatsDB, contactos] = await Promise.all([obtenerChatsDistintos(30), obtenerContactos()]);
        enviarHTML(res, panel.paginaConfigurar({
          chats: armarChatsConfig(chatsDB, config, contactos),
          nombreDueno: config.nombre_dueno || '',
          intereses: config.resumen?.intereses || [],
          detalleDefecto: detalleDefecto(),
          mensaje: url.searchParams.get('ok') ? 'Configuración guardada.' : '',
        }));
        return;
      }

      if (ruta === '/configurar' && metodo === 'POST') {
        const params = await leerBody(req);
        const grupos = [];
        for (const [key, value] of params.entries()) {
          if (!key.startsWith('freq_')) continue;
          const frecuencia = parseInt(value, 10);
          if (isNaN(frecuencia) || frecuencia <= 0) continue;
          const sufijo = key.slice(5);
          grupos.push({
            nombre: decodeURIComponent(sufijo),
            frecuencia_horas: frecuencia,
            ...(params.get(`modo_${sufijo}`) === 'catalogo' ? { modo: 'catalogo' } : {}),
            ...(['alto', 'normal'].includes(params.get(`det_${sufijo}`)) ? { detalle: params.get(`det_${sufijo}`) } : {}),
          });
        }
        const cu = { nombre_dueno: (params.get('nombre_dueno') || '').trim(), grupos };
        if (params.has('intereses')) cu.intereses = params.get('intereses').split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
        aplicarConfigUsuario(cu);
        const guardada = await guardarAjuste('config_usuario', cu);
        console.log(`[Config] Guardada — nombre="${cu.nombre_dueno}", ${grupos.length} grupos${guardada ? '' : ' (OJO: no se pudo guardar en Turso, se pierde en el próximo deploy)'}`);
        redirigir(res, '/configurar?ok=1');
        return;
      }

      enviarHTML(res, panel.paginaNoEncontrado(), 404);
    } catch (err) {
      console.error(`[Server] Error en ${ruta}:`, err.message);
      if (!res.headersSent) enviarHTML(res, panel.paginaAccion({ icono: '⚠️', titulo: 'Algo falló', texto: err.message }), 500);
    }
  });

  server.on('error', (err) => {
    console.error(`[Server] Error al iniciar en puerto ${PORT}:`, err.message);
  });

  server.listen(PORT, () => {
    console.log(`[Server] Escuchando en puerto ${PORT}`);
  });
}

/**
 * Analiza un conjunto de mensajes (grupales + individuales). Con
 * `sincronizar`, pasa lo encontrado a la lista de pendientes. Devuelve
 * { resumenesChats, conversaciones, coincidencias, idsProcesados,
 *   erroresAnalisis, detalle }. No envía ni marca nada.
 */
async function analizarLote(todos, etiqueta, { sincronizar = false } = {}) {
  const grupales = todos.filter((m) => m.chat_id?.endsWith('@g.us'));
  const individuales = todos.filter((m) => !m.chat_id?.endsWith('@g.us'));

  const contactos = await obtenerContactos().catch(() => new Map());
  const porRef = sincronizar ? await pendientesPorChat() : new Map();
  // Resúmenes previos (48 h) para sumar lo nuevo a lo que ya se había hablado.
  const previos = new Map((await obtenerResumenesChat(Math.floor(Date.now() / 1000) - 48 * 3600)).map((x) => [x.chat_id, x]));
  const guardarResumen = async (chatId, nombre, tipo, lista) => {
    const nuevos = lista.filter((t) => t.estado !== 'cancelado').map((t) => ({
      texto: t.resumen, relevancia: t.relevancia || 1, fecha: t.fecha_limite || null, de: t.de || null, clase: t.clase || null, resuelto: t.estado === 'resuelto',
      tipo: t.tipo || null, para_mi: t.para_mi === true, pendiente: t.estado === 'pendiente', titulo: t.titulo || null,
      cita: Array.isArray(t.cita) ? t.cita.slice(-1) : [],
    })).filter((t) => t.texto);
    if (!nuevos.length) return;
    const vistos = new Set(nuevos.map((t) => asistente.normalizarNombre(t.texto)));
    const cerradosPorVos = new Set((previos.get(chatId)?.temas || []).filter((t) => t.cerrado).map((t) => asistente.normalizarNombre(t.texto)));
    nuevos.forEach((t) => { if (cerradosPorVos.has(asistente.normalizarNombre(t.texto))) { t.cerrado = true; t.resuelto = true; } });
    const anteriores = (previos.get(chatId)?.temas || []).filter((t) => !vistos.has(asistente.normalizarNombre(t.texto)));
    await guardarResumenChat({ chatId, nombre, tipo, temas: [...nuevos, ...anteriores].slice(0, 30) });
  };
  const abiertosDe = (chatId) => (porRef.get(chatId) || []).map((p) => ({ id: p.id, titulo: p.titulo }));

  const porChat = new Map();
  for (const m of grupales) {
    if (!porChat.has(m.chat_id)) porChat.set(m.chat_id, []);
    porChat.get(m.chat_id).push(m);
  }
  const resumenesChats = [];
  const idsProcesados = [];
  let erroresAnalisis = 0;
  let triviales = 0;
  let nuevosPendientes = 0;
  // Un chat cuyos mensajes nuevos son todos "ok", "gracias", risas o emojis no
  // aporta nada: se da por leído sin gastar una llamada a Gemini.
  const soloTrivial = (lista) => {
    const nuevos = lista.filter((m) => !m.solo_contexto);
    if (!nuevos.length || !nuevos.every((m) => esTrivial(m.cuerpo))) return false;
    idsProcesados.push(...nuevos.map((m) => m.id));
    triviales++;
    return true;
  };
  for (const [chatId, mensajesChat] of porChat) {
    const chatNombre = mensajesChat[0].chat_nombre || chatId;
    if (soloTrivial(mensajesChat)) continue;
    console.log(`[Análisis${etiqueta ? ' ' + etiqueta : ''}] "${chatNombre}" (${mensajesChat.length} mensajes)`);
    try {
      const opciones = obtenerOpcionesGrupo(chatNombre);
      const abiertos = abiertosDe(chatId);
      const r = await analizarChat(chatNombre, mensajesChat, { ...opciones, intereses: config.resumen?.intereses, ...(abiertos.length ? { abiertos } : {}) });
      idsProcesados.push(...r.idsProcesados);
      erroresAnalisis += r.errores || 0;
      if (r.temas.length || (r.menores || []).length) resumenesChats.push({ chatId, chatNombre, temas: r.temas, menores: r.menores || [], ...opciones });
      await guardarResumen(chatId, chatNombre, opciones.modo === 'catalogo' ? 'catalogo' : 'grupo', [...r.temas, ...(r.menores || [])]);
      if (sincronizar) nuevosPendientes += (await sincronizarChat({ chatId, chatNombre, temas: r.temas, menores: r.menores, cerrados: r.cerrados, esGrupo: true, modo: opciones.modo }, porRef.get(chatId) || [])).nuevos;
    } catch (err) {
      erroresAnalisis++;
      console.error(`[Análisis] Error analizando "${chatNombre}":`, err.message);
    }
  }

  // Individuales
  let conversaciones = [];
  const porChatIndiv = new Map();
  for (const m of individuales) {
    if (!porChatIndiv.has(m.chat_id)) porChatIndiv.set(m.chat_id, []);
    porChatIndiv.get(m.chat_id).push(m);
  }
  const individualesUtiles = [...porChatIndiv.values()].filter((lista) => !soloTrivial(lista)).flat();
  if (triviales) console.log(`[Análisis] ${triviales} chat(s) con solo saludos, "ok" o emojis: se omiten sin usar Gemini`);
  if (individualesUtiles.length) {
    try {
      const r = await analizarIndividuales(individualesUtiles, contactos, { detalle: detalleDefecto(), ...(sincronizar ? { abiertosDe } : {}) });
      idsProcesados.push(...(r.idsProcesados || []));
      erroresAnalisis += r.errores || 0;
      conversaciones = r.conversaciones || [];
      for (const c of conversaciones) await guardarResumen(c.chatId, c.chatNombre, 'persona', [...(c.temas || []), ...(c.menores || [])]);
      if (sincronizar) {
        for (const c of conversaciones) {
          nuevosPendientes += (await sincronizarChat({ chatId: c.chatId, chatNombre: c.chatNombre, temas: c.temas, menores: c.menores, cerrados: c.cerrados }, porRef.get(c.chatId) || [])).nuevos;
        }
      }
    } catch (err) {
      erroresAnalisis++;
      console.error(`[Análisis] Error analizando individuales:`, err.message);
    }
  }

  const coincidencias = buscarIntereses(todos, config.resumen?.intereses);
  const hayDetalle = resumenesChats.length || conversaciones.some((c) => (c.temas || []).length || (c.menores || []).length) || coincidencias.length;
  const detalle = hayDetalle ? formatearDetalle(resumenesChats, coincidencias, etiqueta, conversaciones) : null;
  if (sincronizar) console.log(`[Análisis] ${nuevosPendientes} pendiente(s) nuevo(s) desde WhatsApp`);
  return { resumenesChats, conversaciones, coincidencias, idsProcesados, erroresAnalisis, detalle };
}

/**
 * Resumen a demanda por ventana de tiempo (endpoint /resumen).
 * Lee TODOS los mensajes del período (leídos y no leídos), no marca procesados
 * ni toca la lista de pendientes: muestra la lista tal como está.
 */
async function resumenPeriodo(horas) {
  const labelHoras = horas === 168 ? '7 días' : `${horas}h`;
  console.log(`\n[Resumen ${labelHoras}] Iniciando...`);
  try {
    await conTareaConectada(`resumen ${labelHoras}`, async () => {
      const desde = Math.floor(Date.now() / 1000) - horas * 3600;
      const todos = await obtenerMensajesDesde(desde);
      const lote = todos.length ? await analizarLote(todos, `últimas ${labelHoras}`) : { resumenesChats: [], coincidencias: [], detalle: null };
      const brief = await armarBrief({ etiqueta: `últimas ${labelHoras}`, resumenesChats: lote.resumenesChats, coincidencias: lote.coincidencias, pie: `_${todos.length} mensajes del período · «ayuda» para ver lo que puedo hacer_` });
      const texto = await adjuntarDetalle(brief.texto, lote.detalle, todos.length, 0);
      if (await entregarResumen(texto)) console.log(`[Resumen ${labelHoras}] Enviado`);
      const idReporte = await guardarReporte(`periodo_${horas}h`, texto, todos.length, brief.meta.pendientes);
      notificarResumen({ texto, meta: brief.meta, totalTemas: brief.vacio ? 0 : 1, idReporte, etiqueta: labelHoras });
    });
  } catch (err) {
    console.error(`[Resumen ${labelHoras}] Error general:`, err.message);
  }
}

/**
 * Botón "Chats que no respondí": actualiza la lista y la manda por WhatsApp.
 */
async function enviarSinResponder() {
  const dias = config.sin_responder?.dias ?? 7;
  console.log(`\n[Sin responder] Revisión manual (últimos ${dias} días)`);
  try {
    await conTareaConectada('sin responder', async () => {
      const r = await sincronizarSinResponder({ forzar: true });
      const abiertos = (await obtenerPendientes()).filter((p) => p.tipo === 'responder');
      const texto = r.error
        ? `⚠️ No pude revisar los chats sin responder (falló la base de datos). Probá de nuevo en un rato.`
        : abiertos.length
          ? `💬 *Te escribieron y no respondiste*\n${abiertos.map((p) => asistente.lineaPendiente(p)).join('\n')}\n\n_¿Ya lo resolviste (por ejemplo, con una llamada)? Respondé «listo N»._`
          : `✅ No tenés chats individuales sin responder en los últimos ${dias} días.`;
      await entregarResumen(texto);
      postNtfy('Chats sin responder', texto, { prioridad: abiertos.length ? 'default' : 'low', tags: ['speech_balloon'], click: `${urlPublica()}/app` });
      await guardarReporte('sin_responder', texto, 0, abiertos.length);
    });
  } catch (err) {
    console.error(`[Sin responder] Error general:`, err.message);
  }
}

/**
 * Digest programado (default 8:30 y 20:30):
 *  1. actualiza los chats sin responder y los mails que mandó Google
 *  2. analiza los mensajes nuevos y pasa lo accionable a la lista de pendientes
 *  3. detecta cumpleaños en los chats y vence lo que ya pasó
 *  4. arma un único mensaje con pendientes numerados, agenda, cumpleaños y un
 *     resumen corto de los grupos (el detalle completo va al panel)
 */
async function generarDigest(etiqueta) {
  const hora = new Date().toLocaleTimeString('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  console.log(`\n[Digest${etiqueta ? ' ' + etiqueta : ''}] Iniciando — ${hora}`);
  try {
    if (analizando) await analizando.catch(() => null);
    digestEnCurso = true;
    await conTareaConectada(`digest${etiqueta ? ' ' + etiqueta : ''}`, async () => {
      const ultimo = await ultimoReporte('digest');
      const nuevoDesde = ultimo ? Number(ultimo.creado_en) : 0;
      await sincronizarSinResponder().catch((err) => console.error(`[Digest] Error revisando chats sin responder:`, err.message));
      await sincronizarEsperandoRespuesta().catch((err) => console.error(`[Digest] Error revisando respuestas que esperás:`, err.message));
      const mails = await procesarCorreos().catch((err) => { console.error(`[Digest] Error con Gmail:`, err.message); return { revisados: 0 }; });

      const todos = await obtenerMensajesSinProcesar({ contexto: config.resumen?.mensajes_contexto ?? 12 });
      const lote = todos.length
        ? await analizarLote(todos, etiqueta, { sincronizar: true })
        : { resumenesChats: [], conversaciones: [], coincidencias: [], idsProcesados: [], erroresAnalisis: 0, detalle: null };
      // Lo que se leyó en segundo plano desde el último resumen también va.
      const acum = (await obtenerAjuste('acumulado_brief')) || {};
      lote.resumenesChats = fusionarResumenes([...(acum.resumenesChats || []), ...lote.resumenesChats]);
      lote.coincidencias = [...(acum.coincidencias || []), ...lote.coincidencias];
      lote.detalle = [acum.detalle, lote.detalle].filter(Boolean).join('\n\n') || null;
      await detectarCumplesEnChats().catch((err) => console.error(`[Digest] Error detectando cumpleaños:`, err.message));
      await vencerPendientes(asistente.hoyISO()).catch(() => 0);

      await avisarCumplesDeHoy().catch((err) => console.error(`[Cumples] Error avisando:`, err.message));
      await avisarSemana().catch((err) => console.error(`[Semana] Error avisando:`, err.message));

      const nuevos = todos.filter((m) => !m.solo_contexto).length + (Number(acum.mensajes) || 0);
      const gem = usoGemini();
      const sinCuota = gem.total >= gem.limite;
      // Si el análisis falló, decirlo: antes un fallo total de Gemini salía
      // disfrazado de "todo tranquilo" y era imposible enterarse.
      const aviso = sinCuota
        ? `⚠️ _Llegué al tope diario gratuito de Gemini (${gem.total} consultas): parte de los mensajes quedan para el próximo resumen._`
        : lote.erroresAnalisis > 0
          ? `⚠️ _Falló el análisis de ${lote.erroresAnalisis} chat(s) con Gemini; se reintentan en el próximo resumen._`
          : '';
      const pie = `_Revisé ${nuevos} mensajes${mails.revisados ? ` y ${mails.revisados} mails` : ''} · Respondé «listo 3», «posponer 3 viernes» o preguntame algo («ayuda»)._`;
      const brief = await armarBrief({ etiqueta, resumenesChats: lote.resumenesChats, coincidencias: lote.coincidencias, nuevoDesde, aviso, pie });

      let texto;
      if (brief.vacio && !aviso) {
        texto = `✅ *Todo tranquilo* — revisé ${nuevos} mensajes${mails.revisados ? ` y ${mails.revisados} mails` : ''} y no tenés nada pendiente.`;
      } else {
        texto = await adjuntarDetalle(brief.texto, lote.detalle, nuevos, brief.meta.pendientes);
        const m = /\/reporte\?id=(\d+)/.exec(texto);
        if (m) brief.datos.idDetalle = Number(m[1]);
      }

      const enviado = await entregarResumen(texto);
      if (enviado) await guardarAjuste('acumulado_brief', null);
      await guardarAjuste('ultimo_analisis', { ts: Math.floor(Date.now() / 1000), mensajes: nuevos, motivo: 'resumen' });
      const idReporte = await guardarReporte('digest', texto, nuevos, brief.meta.pendientes);
      await guardarAjuste('ultimo_brief', { ts: Math.floor(Date.now() / 1000), idReporte, ...brief.datos });
      notificarResumen({ texto, meta: brief.meta, totalTemas: brief.vacio ? 0 : 1, idReporte, etiqueta });
      if (!enviado) alertar('envio', 'No pude mandarte el resumen por WhatsApp', 'El resumen de arriba no llegó por WhatsApp. Revisá el panel: puede que haya que vincular de nuevo.', 3);

      // Solo se marcan procesados si el envío salió bien; si falló, se vuelven a
      // analizar en el próximo digest (los pendientes no se duplican: tienen clave).
      if (todos.length && !enviado) {
        console.warn(`[Digest] Envío fallido — no se marcan procesados, se reintenta en el próximo digest`);
      } else if (todos.length) {
        await marcarProcesados(lote.idsProcesados);
        // Mensajes cuyo análisis falló: se reintentan en el próximo digest, pero
        // tras varios intentos se abandonan para no gastar Gemini para siempre.
        // Si el problema fue la cuota, no es culpa de los mensajes: no cuenta.
        const hechos = new Set(lote.idsProcesados);
        const fallidos = todos.filter((m) => !m.solo_contexto && !hechos.has(m.id)).map((m) => m.id);
        const abandonados = fallidos.length && !sinCuota ? await registrarFallos(fallidos, config.resumen?.max_intentos ?? 3) : 0;
        console.log(`[Digest] Enviado — ${brief.meta.pendientes} pendientes abiertos, ${lote.idsProcesados.length} mensajes procesados${fallidos.length ? `, ${fallidos.length - abandonados} para reintentar` : ''}${abandonados ? `, ${abandonados} abandonados tras varios intentos fallidos` : ''}`);
      } else {
        console.log(`[Digest] ${enviado ? 'Enviado' : 'NO enviado'} — sin mensajes nuevos, ${brief.meta.pendientes} pendientes abiertos`);
      }
    });
  } catch (err) {
    console.error(`[Digest] Error general:`, err.message);
  } finally {
    digestEnCurso = false;
  }
}

// Alias para los endpoints de mantenimiento que disparan un digest manual.
async function procesarMensajes() {
  await generarDigest('manual');
}

async function main() {
  console.log(`[Bot] Arrancando...`);
  iniciarServidor();
  // Conectar a Turso con reintentos indefinidos: si la base está teniendo un
  // hipo (502/503) al arrancar, NO nos rendimos ni dejamos el bot inerte —
  // seguimos intentando con backoff hasta que Turso vuelva. Antes, un solo
  // fallo acá dejaba el proceso vivo pero sin WhatsApp ni cron para siempre.
  let intentoDB = 0;
  for (;;) {
    try {
      await conectar();
      break;
    } catch (err) {
      intentoDB++;
      estadoWA = 'error_db';
      const espera = Math.min(5000 * intentoDB, 60000);
      console.error(`[Bot] No se pudo conectar a Turso (intento ${intentoDB}): ${err.message} — reintento en ${espera / 1000}s`);
      await new Promise((r) => setTimeout(r, espera));
    }
  }
  try {
    aplicarConfigUsuario(await obtenerAjuste('config_usuario'));
  } catch (err) {
    console.error(`[Config] No se pudo aplicar la configuración guardada:`, err.message);
  }
  await prepararClavePanel().catch((err) => console.error(`[Panel] No se pudo preparar la clave:`, err.message));
  await cargarUsoGuardado();
  try {
    await iniciarCliente(callbacksWA = {
      onQR: (qr) => {
        estadoWA = 'qr'; qrActual = qr; tsAutenticando = null;
        console.log(`[WA] QR listo — abrí ${urlPublica()} para escanearlo`);
        alertar('qr', 'WhatsApp se desvinculó del bot', 'Para seguir recibiendo resúmenes, abrí el panel y escaneá el código QR desde WhatsApp → Dispositivos vinculados.');
      },
      onAutenticando: () => { estadoWA = 'autenticando'; qrActual = null; tsAutenticando = Date.now(); console.log(`[WA] QR escaneado — autenticando...`); },
      onListo: () => {
        const segs = tsAutenticando ? Math.round((Date.now() - tsAutenticando) / 1000) : '?';
        estadoWA = 'conectado';
        qrActual = null;
        console.log(`[WA] ¡Listo! Conectado en ${segs}s`);
        // Gracia inicial: dejar que bajen mensajes offline y contactos, y después
        // pasar a standby para que el teléfono reciba todas las notificaciones.
        programarDesconexion(config.conexion?.minutos_gracia_arranque ?? 3);
      },
      onStandby: () => { estadoWA = 'standby'; },
      // Lo que JO escribe en su chat consigo mismo: comandos para el asistente.
      onComando: (texto) => manejarComando(texto),
      onDesconectado: (code) => {
        if (code === 401 || code === 403) { estadoWA = 'qr'; qrActual = null; return; }
        if (estadoWA === 'conectado') estadoWA = 'autenticando';
      },
    });
  } catch (err) {
    console.error(`[Bot] No se pudo inicializar WhatsApp:`, err.message);
    estadoWA = 'error_wa';
    return;
  }

  // Digest a horas fijas (default 11:00 y 21:00). Cada disparo barre TODOS los
  // mensajes sin procesar (grupos + individuales) en un único mensaje consolidado.
  const horasDigest = config.resumen?.horas_digest || ['30 8 * * *', '30 20 * * *'];
  horasDigest.forEach((expr) => {
    cron.schedule(expr, () => generarDigest(), { timezone: 'America/Argentina/Buenos_Aires' });
  });
  console.log(`[Bot] Digest programado (America/Argentina/Buenos_Aires): ${horasDigest.join(' , ')}`);
  // Al arrancar, revisa los chats guardados buscando cumpleaños (sin esperar al
  // próximo resumen). Avanza con un cursor: si ya está al día, no gasta nada.
  setTimeout(async () => {
    try {
      // Nombres de chats que habían quedado mal (el tuyo, o el del perfil en vez
      // del de tu agenda) y, una sola vez, volver a buscar cumpleaños en todo lo
      // guardado con esos nombres y la lista de palabras ampliada.
      const reparados = await repararNombresChats((config.nombre_dueno || '').trim() || 'DUEÑO');
      if (reparados) console.log(`[Cumples] ${reparados} mensajes con el nombre del chat corregido (agenda o la otra persona)`);
      let vueltas;
      if (!(await obtenerAjuste('cumples_rescan_v3'))) {
        await guardarAjuste('cumples_ultimo_id', 0);
        await guardarAjuste('cumples_rescan_v3', { ts: Math.floor(Date.now() / 1000) });
        vueltas = 40;
        console.log('[Cumples] Vuelvo a revisar todos los mensajes guardados buscando cumpleaños');
      }
      await detectarCumplesEnChats(vueltas ? { vueltas } : {});
      await auditarCumplesGuardados();
      const sugeridos = await sugerirCumplesDeChats();
      if (sugeridos) console.log(`[Cumples] ${sugeridos} cumpleaños de gente con la que hablás quedaron con ⭐`);
    } catch (err) { console.error('[Cumples]', err.message); }
  }, 90 * 1000).unref?.();
  // Lectura en segundo plano cada `resumen.analisis_cada_horas` (default 2) de
  // 9:45 a 23:45, sin mandar nada: pendientes y agenda al día entre resúmenes.
  const cada = Number(config.resumen?.analisis_cada_horas ?? 2);
  if (cada > 0) {
    cron.schedule(`45 9-23/${Math.max(1, Math.round(cada))} * * *`, () => { analizarAhora('programado').catch(() => null); }, { timezone: 'America/Argentina/Buenos_Aires' });
    console.log(`[Bot] Lectura en segundo plano cada ${cada} h (9:45 a 23:45)`);
  }
  // Una sola vez: los mensajes de las últimas 48 h que leyó el sistema anterior
  // (sin pendientes) se vuelven a leer con el análisis nuevo. Y al arrancar se
  // lee lo que haya quedado sin leer.
  setTimeout(async () => {
    try {
      if (!(await obtenerAjuste('relectura_v2'))) {
        const n = await reabrirMensajesRecientes(48);
        await guardarAjuste('relectura_v2', { ts: Math.floor(Date.now() / 1000), mensajes: n });
        console.log(`[Lectura] ${n} mensajes de las últimas 48 h se vuelven a leer con el análisis nuevo`);
      }
      await planesDesdeResumenes();
      await acortarTitulosAgenda().catch((err) => console.error('[Planes] Error acortando títulos:', err.message));
      await analizarAhora('inicio');
    } catch (err) { console.error('[Lectura inicio]', err.message); }
  }, 150 * 1000).unref?.();
  // Recordatorios con hora: se revisan cada 5 minutos.
  cron.schedule('*/5 * * * *', () => {
    avisarRecordatorios().catch((err) => console.error('[Recordatorio]', err.message));
    avisarPrevios().catch((err) => console.error('[Previos]', err.message));
  }, { timezone: 'America/Argentina/Buenos_Aires' });
}

main();

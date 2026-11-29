// Punta a punta: corre el digest real de index.js con la base real (db.js sobre
// SQLite en memoria) y WhatsApp y Gemini simulados. Verifica el resumen que se
// enviaría (pendientes numerados, agenda, cumpleaños, grupos cortos), que los
// pendientes persisten sin duplicarse, los comandos del chat propio, la
// ingesta de Google y las páginas del panel (acceso con clave incluido).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { DatabaseSync } = require('node:sqlite');

process.env.GEMINI_API_KEY = 'x';
process.env.TURSO_URL = 'x';
process.env.TURSO_TOKEN = 'x';
process.env.MY_WHATSAPP_ID = '5491100000000@c.us';
process.env.NTFY_TOPIC = 'tema-de-prueba';
process.env.PUBLIC_URL = 'https://bot.ejemplo.com';
process.env.PANEL_KEY = 'clave-de-prueba';

const RUTA_CONFIG = path.join(__dirname, '../config.json');
const configOriginal = fs.readFileSync(RUTA_CONFIG, 'utf8');
const NOMBRE_ROPERITO = 'Roperito St. Xavier. (PÁG. Amarillas )';
const TZ = 'America/Argentina/Buenos_Aires';
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const sumar = (n) => { const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ahora = () => Math.floor(Date.now() / 1000);

function clienteSqlite() {
  const sqlite = new DatabaseSync(':memory:');
  return {
    async execute(params) {
      const { sql, args = [] } = typeof params === 'string' ? { sql: params } : params;
      const stmt = sqlite.prepare(sql);
      if (/^\s*(SELECT|PRAGMA|WITH)/i.test(sql)) return { rows: stmt.all(...args) };
      const r = stmt.run(...args);
      return { rows: [], rowsAffected: Number(r.changes), lastInsertRowid: BigInt(r.lastInsertRowid) };
    },
    async executeMultiple(sql) { sqlite.exec(sql); },
  };
}

const capturas = { ntfy: [], opciones: {}, enviados: [], limpiezas: 0, crons: [], callbacks: null, comandos: [] };
const item = (n, extra = {}) => ({ tema: `Art ${n}`, resumen: `Artículo ${n}, $${n}.000`, tipo: 'info', estado: 'informativo', relevancia: 2, para_mi: false, de: 'Cintia', ids: [1], clase: 'ofrecimiento', rubro: n % 2 ? 'Ropa' : 'Hogar', pid: null, ...extra });
const gem = { autorizacionResuelta: false, omitirTitulos: false };
const stubs = {
  dotenv: { config() {} },
  'node-cron': { schedule(expr, fn) { capturas.crons.push({ expr, fn }); } },
  qrcode: {},
  https: { request(opciones, cb) { const envio = { headers: opciones.headers, hostname: opciones.hostname, path: opciones.path, cuerpo: '', raw: Buffer.alloc(0) }; (opciones.hostname === 'ntfy.sh' ? capturas.ntfy : (capturas.push = capturas.push || [])).push(envio); const sumar = (b) => { if (b) { envio.cuerpo += b; envio.raw = Buffer.concat([envio.raw, Buffer.from(b)]); } }; return { on() {}, write: sumar, end(b) { sumar(b); cb && cb({ statusCode: 201, resume() {} }); } }; } },
  http: { createServer(h) { capturas.handler = h; return { on() {}, listen(_p, cb) { cb && cb(); } }; } },
  '@libsql/client': { createClient: clienteSqlite },
  '@whiskeysockets/baileys': { initAuthCreds() { return {}; }, BufferJSON: {}, proto: {} },
  './whatsapp': {
    iniciarCliente: async (cb) => { capturas.callbacks = cb; cb.onListo && cb.onListo(); },
    enviarTextoLibre: async (t) => { capturas.enviados.push(t); return true; },
    estaConectado: () => true,
    conectarBajoDemanda: async () => {},
    desconectar: async () => {},
    esperarSincronizacion: async () => {},
  },
  './gemini': {
    analizarChat: async (nombre, msgs, opciones) => {
      capturas.opciones[nombre] = opciones;
      const ids = msgs.filter((m) => !m.solo_contexto).map((m) => m.id);
      if (nombre === NOMBRE_ROPERITO) return { temas: Array.from({ length: 8 }, (_, i) => item(i + 1)), menores: [], cerrados: [], idsProcesados: ids, errores: 0 };
      const pid = opciones.abiertos?.find((p) => /autorización/.test(p.titulo))?.id || null;
      if (gem.autorizacionResuelta) {
        return { temas: [], menores: [], cerrados: [{ ...item(0), tema: 'Autorización', tipo: 'accion', estado: 'resuelto', pid }], idsProcesados: ids, errores: 0 };
      }
      return {
        temas: [
          item(0, { tema: 'Acto', resumen: 'Acto de fin de año a las 9', tipo: 'evento', fecha_limite: `${sumar(1)} 09:00`, clase: 'evento', de: 'Seño', cita: [{ de: 'Seño', ts: Math.floor(Date.now() / 1000) - 3600, texto: 'Mañana es el acto de fin de año a las 9 en el SUM' }] }),
          item(0, { tema: 'Autorización salida', resumen: 'Piden autorización firmada', accion: 'Firmar la autorización de la salida', tipo: 'accion', estado: 'pendiente', para_mi: true, fecha_limite: hoy, de: 'Seño', clase: 'aviso', pid }),
          item(0, { tema: 'Uniforme', resumen: 'Recuerdan usar el uniforme de gimnasia', clase: 'aviso', de: 'Seño' }),
        ],
        menores: [{ ...item(2), relevancia: 1, resumen: 'Saludos varios' }],
        cerrados: [],
        idsProcesados: ids,
        errores: 0,
      };
    },
    analizarIndividuales: async (msgs, _contactos, opciones) => {
      capturas.opcionesIndividuales = opciones;
      return { conversaciones: [{ chatId: 'p@s.whatsapp.net', chatNombre: 'Pedro', temas: [{ ...item(1), clase: null, rubro: null, resumen: 'Pregunta si vas el sábado', esperando_respuesta: false }, { ...item(1), tema: 'Asado', clase: null, rubro: null, tipo: 'evento', estado: 'informativo', relevancia: 2, para_mi: false, de: 'JO', titulo: 'Asado con Pedro', resumen: 'JO y Pedro acordaron hacer un asado mañana a la noche', fecha_limite: sumar(1), cita: [{ de: 'JO', ts: ahora() - 600, texto: 'Dale, mañana a la noche hacemos el asado' }] }, { ...item(1), tema: 'Turno ajeno', clase: null, rubro: null, tipo: 'evento', estado: 'informativo', relevancia: 3, para_mi: false, de: 'Pedro', resumen: 'Pedro tiene turno con el dentista el martes', fecha_limite: sumar(2), cita: [{ de: 'Pedro', ts: ahora() - 600, texto: 'Yo el martes tengo turno con el dentista' }] }, { ...item(1), tema: 'Pago ajeno', clase: null, rubro: null, tipo: 'pago', estado: 'informativo', relevancia: 3, para_mi: false, de: 'JO', resumen: 'Pedro paga el alquiler el viernes', fecha_limite: sumar(3), cita: [{ de: 'JO', ts: ahora() - 600, texto: 'Ok' }] }], menores: [{ ...item(2), relevancia: 1, resumen: 'Te saludó' }], cerrados: [] }], idsProcesados: msgs.filter((m) => !m.solo_contexto).map((m) => m.id), errores: 0 };
    },
    generarTitular: async () => 'Hoy vence la autorización.',
    acortarTitulos: async (items) => gem.omitirTitulos ? [] : items.map((x, n) => ({ n, titulo: /Alquiler largo/.test(x.texto) ? 'Alquiler con Marta' : x.texto.slice(0, 20) })),
    filtrarEsperandoRespuesta: async (chats) => chats.filter((c) => /perfumes/.test(c.mensajes.at(-1).cuerpo)).map((c) => ({ chatId: c.chatId, que_pedi: 'Le pediste que te traiga dos perfumes Clinique' })),
    filtrarSinResponder: async (chats) => chats.filter((c) => c.chatId === 'p@s.whatsapp.net').map((c) => ({ chatId: c.chatId, que_piden: 'Pregunta si vas el sábado' })),
    analizarCorreos: async (correos) => correos.map((c) => (/Visa/.test(c.asunto) ? { id: c.gmail_id, clase: 'vencimiento', titulo: 'Pagar resumen Visa $185.000', fecha_limite: sumar(3) } : { id: c.gmail_id, clase: 'descartar', titulo: c.asunto, fecha_limite: null })),
    detectarCumples: async (msgs) => [
      ...(msgs.some((m) => /Lucía/.test(m.cuerpo)) ? [{ nombre: 'Lucía', dia: 20, mes: 11, chat: '5° GRADO MIXTO', saludo_propio: false }] : []),
      ...(msgs.some((m) => /Santi/.test(m.cuerpo)) ? [{ nombre: 'Santi Loose', dia: 13, mes: 5, chat: 'Santi Loose', saludo_propio: true }] : []),
      ...(msgs.some((m) => /Facebook/.test(m.cuerpo)) ? [{ nombre: 'Contacto de Facebook', dia: 1, mes: 1, chat: 'X', saludo_propio: true }] : []),
      ...(msgs.some((m) => /Marta/.test(m.cuerpo)) ? [{ nombre: 'Marta', dia: 3, mes: 4, chat: 'Marta', saludo_propio: true }] : []),
    ],
    interpretarComando: async (texto, pendientes) => {
      capturas.comandos.push(texto);
      if (/hablé con Pedro/.test(texto)) return { accion: 'cerrar', ids: pendientes.filter((p) => p.origen === 'Pedro').map((p) => Number(p.id)), buscar: [] };
      if (/acto/.test(texto)) return { accion: 'consulta', ids: [], buscar: ['acto'] };
      return { accion: 'nada', ids: [], buscar: [], respuesta: 'Anotado en tu cabeza 🙂' };
    },
    responderConsulta: async (pregunta, { mensajes }) => `Encontré ${mensajes.length} mensaje(s): el acto es mañana a las 9.`,
    usoGemini: () => ({ dia: '2026-10-24', total: 3, limite: 900, por_tipo: { analisis: 3 } }),
    cargarUsoGuardado: async () => {},
  },
};
const original = Module._load;
Module._load = function (pedido, ...resto) {
  return Object.prototype.hasOwnProperty.call(stubs, pedido) ? stubs[pedido] : original.call(this, pedido, ...resto);
};
require('../index.js');
const db = require('../db');
Module._load = original;
const cfgEnUso = require('../config.json');
cfgEnUso.resumen.intereses = ['cochecito'];
cfgEnUso.notificaciones = { canal: 'ambos' }; // la mayoría de los tests revisa el texto que iría por WhatsApp

const COOKIE = 'botwp_k=clave-de-prueba';
function llamar(url, method = 'GET', cuerpo = null, { cookie = COOKIE, headers = {} } = {}) {
  const req = new EventEmitter();
  req.url = url;
  req.method = method;
  req.headers = { ...(cookie ? { cookie } : {}), ...headers };
  const res = { req, statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, writeHead(c) { this.statusCode = c; }, end(b) { this.body = b; } };
  const hecho = Promise.resolve(capturas.handler(req, res));
  if (cuerpo !== null) setImmediate(() => { req.emit('data', Buffer.from(cuerpo)); req.emit('end'); });
  return hecho.then(() => res);
}

async function esperar(cond, ms = 4000) {
  const fin = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > fin) throw new Error('timeout esperando condición');
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function msg(chatId, chatNombre, remitente, cuerpo, hace = 3600, propio = false) {
  await db.guardarMensaje({ chatId, chatNombre, remitente, remitenteId: propio ? '5491100000000@s.whatsapp.net' : `${remitente}@x`, cuerpo, timestamp: ahora() - hace, esPropio: propio });
}

async function digest() {
  const antes = capturas.enviados.length;
  const pagina = await llamar('/procesar');
  assert.match(pagina.body, /Preparando tu resumen/, 'responde al toque y trabaja en segundo plano');
  await esperar(() => capturas.enviados.length >= antes + 2);
  return capturas.enviados[antes];
}

async function comando(texto) {
  const antes = capturas.enviados.length;
  await capturas.callbacks.onComando(texto);
  return capturas.enviados.slice(antes).join('\n');
}

const abiertos = () => db.obtenerPendientes();

test('Google manda mails, agenda y cumpleaños por /ingesta, solo con la clave', async () => {
  await esperar(() => capturas.callbacks); // main(): base lista y WhatsApp conectado
  const datos = {
    correos: [
      { id: 'g1', de: 'Visa <avisos@visa.com>', asunto: 'Tu resumen Visa', fecha: ahora() - 3600, texto: 'Vence el ...' },
      { id: 'g2', de: 'Tienda <promo@tienda.com>', asunto: '50% OFF', fecha: ahora() - 3600, texto: 'Oferta' },
    ],
    agenda: [{ id: 'e1', titulo: 'Dentista', inicio: `${sumar(2)} 18:30`, todo_el_dia: false }],
    cumples: [
      { id: 'people/1', nombre: 'Mamá', dia: Number(hoy.slice(8)), mes: Number(hoy.slice(5, 7)) },
      { id: 'people/2', nombre: 'Contacto de Facebook', dia: Number(sumar(1).slice(8)), mes: Number(sumar(1).slice(5, 7)) },
    ],
  };
  process.env.INGESTA_KEY = 'clave-solo-ingesta';
  const conIngesta = await llamar('/ingesta', 'POST', JSON.stringify({ correos: [] }), { cookie: null, headers: { 'x-clave': 'clave-solo-ingesta' } });
  assert.equal(conIngesta.statusCode, 200, 'INGESTA_KEY sirve para mandar datos');
  assert.equal((await llamar('/pendientes', 'GET', null, { cookie: 'botwp_k=clave-solo-ingesta' })).statusCode, 401, 'pero no abre el panel');
  const sin = await llamar('/ingesta', 'POST', JSON.stringify(datos), { cookie: null, headers: { 'x-clave': 'otra' } });
  assert.equal(sin.statusCode, 401);
  const ok = await llamar('/ingesta', 'POST', JSON.stringify(datos), { cookie: null, headers: { 'x-clave': 'clave-de-prueba' } });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(JSON.parse(ok.body), { ok: true, correos: 2, agenda: 1, cumples: 2 });
  await esperar(async () => (await db.obtenerCumples()).length === 2 && (await db.obtenerAjuste('google_ultima')));
  assert.equal((await db.obtenerAgendaGoogle()).length, 1);
  assert.equal((await db.obtenerCorreosSinProcesar()).length, 2);
});

test('el digest arma pendientes numerados de WhatsApp, Gmail y chats sin responder, agenda, cumpleaños y grupos cortos', async () => {
  await msg('r@g.us', NOMBRE_ROPERITO, 'Cintia', 'Vendo bici de nena usada $30.000');
  await msg('r@g.us', NOMBRE_ROPERITO, 'Laura', 'Alguien tiene un cochecito para vender?');
  await msg('e@g.us', '5° GRADO MIXTO', 'Seño', 'Mañana acto a las 9. Traer autorización firmada');
  await msg('e@g.us', '5° GRADO MIXTO', 'Ana', 'Feliz cumple Lucía!!');
  await msg('p@s.whatsapp.net', 'Pedro', 'Pedro', 'Hola, venís el sábado?', 5 * 3600);

  const texto = await digest();
  assert.deepEqual(capturas.opciones[NOMBRE_ROPERITO], { modo: 'catalogo', detalle: 'alto', intereses: ['cochecito'] });

  const pend = await abiertos();
  const id = (re) => pend.find((p) => re.test(p.titulo))?.id;
  const [aut, visa, pedro, acto] = [id(/autorización/), id(/Visa/), id(/sábado/), id(/Acto/)];
  assert.ok(aut && visa && pedro && acto, `se guardaron los pendientes: ${pend.map((p) => p.titulo).join(' | ')}`);
  assert.equal(pend.filter((p) => !/asado/i.test(p.titulo)).length, 4, 'la promo de Gmail se descarta');
  assert.ok(pend.some((p) => p.tipo === 'evento' && /asado/i.test(p.titulo)), 'el asado acordado en un chat individual queda como plan');

  assert.match(texto, /_Hoy vence la autorización\._/);
  assert.match(texto, new RegExp(`📌 \\*Para resolver\\*\\n\\*${aut}\\* 🔴 ⚠️ \\*HOY\\* Firmar la autorización de la salida _\\(5° GRADO MIXTO · Seño\\)_`));
  assert.match(texto, new RegExp(`\\*${visa}\\* 💰 🗓️ \\*[a-zé]+ \\d+/\\d+\\* Pagar resumen Visa \\$185\\.000 _\\(📧 Visa\\)_`));
  assert.match(texto, new RegExp(`\\*${pedro}\\* 💬 Pregunta si vas el sábado _\\(Pedro\\)_`));
  assert.match(texto, /📅 \*Próximos 7 días\*\n(?:• .*\n)?• \*mañana 09:00\* — Acto de fin de año a las 9 _\(5° GRADO MIXTO\)_\n(?:• .*\n)?• \*[a-zé]+ \d+\/\d+ 18:30\* — Dentista _\(📆 Calendar\)_/);
  assert.match(texto, /🎂 \*Cumpleaños\*\n_¿Te importan\?/);
  assert.match(texto, /· Mamá — \*HOY\*\n.*· Contacto de Facebook — \*mañana\*/);
  assert.match(texto, /· Lucía — 20\/11 · _visto en 5° GRADO MIXTO_/, 'cumpleaños detectado en WhatsApp');
  assert.match(texto, /📢 \*Tus grupos\*/);
  assert.match(texto, /🛍️ \*Roperito St\. Xavier\.[^*]*\* — 8 publicaciones \(Ropa 4, Hogar 4\)/);
  assert.match(texto, /👥 \*5° GRADO MIXTO\*\n• Recuerdan usar el uniforme de gimnasia/, 'el acto ya está en la agenda: no se repite');
  assert.doesNotMatch(texto, /Artículo 1|Saludos varios|Te saludó/, 'el detalle queda en el panel');
  assert.match(texto, /🔔 \*Coincidencias con tus intereses\*/);
  assert.match(texto, /Revisé 5 mensajes y 2 mails/);
  assert.match(texto, /🔎 \*Todo lo que se habló, chat por chat:\*\nhttps:\/\/bot\.ejemplo\.com\/reporte\?id=\d+&k=clave-de-prueba$/);
  assert.equal(capturas.enviados.at(-1), '📱 *Tu app:* https://bot.ejemplo.com/app?k=clave-de-prueba');

  const reportes = await db.obtenerReportes(10);
  const detalle = reportes.find((r) => r.tipo === 'detalle');
  assert.match(detalle.contenido, /Artículo 8/);
  assert.match(detalle.contenido, /Te saludó/);
  const enviado = reportes.find((r) => r.tipo === 'digest');
  assert.ok(!enviado.contenido.includes('clave-de-prueba'), 'el historial guarda la versión sin clave');
  assert.equal(await db.contarPendientes(), 0, 'los mensajes quedan procesados');

  const aviso = capturas.ntfy.find((n) => /Resumen/.test(Buffer.from(n.headers.Title.slice(10, -2), 'base64').toString()));
  assert.ok(aviso && aviso.cuerpo.length < 600, 'ntfy recibe un aviso corto');
  assert.equal(aviso.headers.Priority, 'high', 'hay algo para HOY');
  assert.doesNotMatch(JSON.stringify(aviso), /clave-de-prueba/);
});

test('los pendientes persisten sin duplicarse y se cierran cuando el chat lo resuelve', async () => {
  const antes = (await abiertos()).length;
  await msg('e@g.us', '5° GRADO MIXTO', 'Seño', 'Recuerden la autorización');
  const texto = await digest();
  assert.equal((await abiertos()).length, antes, 'el mismo asunto actualiza el pendiente que ya existía');
  assert.ok(capturas.opciones['5° GRADO MIXTO'].abiertos.some((p) => /autorización/.test(p.titulo)), 'Gemini recibe los pendientes del chat');
  assert.doesNotMatch(texto, /🆕/, 'lo que ya estaba no se marca como nuevo');

  gem.autorizacionResuelta = true;
  await msg('e@g.us', '5° GRADO MIXTO', 'Seño', 'Ya recibimos todas las autorizaciones, gracias');
  await digest();
  gem.autorizacionResuelta = false;
  assert.ok(!(await abiertos()).some((p) => /autorización/.test(p.titulo)), 'se cerró solo');
});

test('comandos en tu chat: listo, recordatorios, cumpleaños, lenguaje natural y preguntas', async () => {
  const visa = (await abiertos()).find((p) => /Visa/.test(p.titulo));
  assert.match(await comando(`listo ${visa.id}`), /✅ Listo:\n• ~Pagar resumen Visa/);
  assert.ok(!(await abiertos()).some((p) => p.id === visa.id));
  assert.match(await comando(`listo ${visa.id}`), /No encontré pendientes abiertos/);

  const r = await comando('recordame mañana a las 18 pagar el club');
  assert.match(r, /📝 Anotado como \*\d+\* para \*[a-zé]+ \d+\/\d+ 18:00\*: Pagar el club\n_Te aviso a esa hora\._/);
  const club = (await abiertos()).find((p) => p.titulo === 'Pagar el club');
  assert.equal(club.fecha_limite, `${sumar(1)} 18:00`);
  assert.match(await comando(`posponer ${club.id} 15/12`), /pasa a/);

  assert.match(await comando('ya hablé con Pedro'), /✅ Listo:\n• ~Pregunta si vas el sábado~/, 'lo resolviste con una llamada');
  assert.ok(!(await abiertos()).some((p) => p.tipo === 'responder'));

  const [mama, fb] = (await db.obtenerCumples()).sort((x, y) => x.id - y.id);
  assert.match(await comando(`cumple sí ${mama.id}`), /⭐ Te voy a avisar: Mamá/);
  assert.match(await comando(`cumple no ${fb.id}`), /No te muestro más: Contacto de Facebook/);
  assert.match(await comando('cumple Martín 14/3'), /🎂 Anotado: \*Martín\*, 14\/3/);

  assert.match(await comando('¿qué dijeron del acto?'), /Encontré \d+ mensaje\(s\): el acto es mañana/);
  assert.match(await comando('nota suelta sin pedido'), /Anotado en tu cabeza/);
  assert.match(await comando('ayuda'), /Lo que podés pedirme/);

  const texto = await digest();
  assert.match(texto, /🎂 \*Cumpleaños\*\n• \*HOY\* — Mamá 🎉/);
  assert.doesNotMatch(texto, /Facebook/, 'lo marcado como "no" no vuelve a salir');
  assert.doesNotMatch(texto, /Pregunta si vas el sábado/, 'el chat cerrado no reaparece mientras Pedro no vuelva a escribir');
});

test('un chat cerrado vuelve si la otra persona escribe de nuevo; una respuesta tuya lo cierra', async () => {
  await msg('p@s.whatsapp.net', 'Pedro', 'Pedro', '¿Y entonces? ¿Venís?', 4 * 3600);
  await digest();
  assert.ok((await abiertos()).some((p) => p.tipo === 'responder'), 'mensaje nuevo de Pedro: vuelve a la lista');
  await msg('p@s.whatsapp.net', 'Pedro', 'JO', '[llamada]', 3 * 3600, true);
  await digest();
  assert.ok(!(await abiertos()).some((p) => p.tipo === 'responder'), 'una llamada atendida cuenta como respuesta');
});

test('si saludaste a alguien que ya estaba en Google, queda marcado como importante (salvo que lo hayas ocultado)', async () => {
  await db.guardarCumple({ clave: 'g:people/santi', nombre: 'Cumpleaños de Santi Loose'.replace('Cumpleaños de ', ''), dia: 13, mes: 5, fuente: 'google' });
  await msg('s@s.whatsapp.net', 'Santi Loose', 'JO', '¡Feliz cumple Santi! Abrazo grande', 3600, true);
  await msg('f@s.whatsapp.net', 'FB', 'JO', 'Feliz cumple Contacto de Facebook', 3600, true);
  await digest();
  const cumples = await db.obtenerCumples();
  assert.equal(Number(cumples.find((c) => c.nombre === 'Santi Loose').interesa), 1);
  assert.equal(cumples.filter((c) => /Santi/.test(c.nombre)).length, 1, 'no se duplica');
  assert.equal(Number(cumples.find((c) => c.nombre === 'Contacto de Facebook').interesa), 0, 'un «no» tuyo se respeta');
});

test('un saludo a un nombre de pila solo marca si hay una única persona con esa fecha', async () => {
  const a = await db.guardarCumple({ clave: 'g:marta1', nombre: 'Marta Gómez', dia: 3, mes: 4, fuente: 'google' });
  const b = await db.guardarCumple({ clave: 'g:marta2', nombre: 'Marta Ruiz', dia: 20, mes: 9, fuente: 'google' });
  await msg('m@s.whatsapp.net', 'Marta', 'JO', 'Feliz cumple Marta!!', 3600, true);
  await digest();
  const cumples = await db.obtenerCumples();
  assert.equal(Number(cumples.find((c) => c.id === a.id).interesa), 1, 'la Marta que cumple ese día');
  assert.equal(cumples.find((c) => c.id === b.id).interesa, null, 'la otra Marta no se toca');
});

test('los recordatorios con hora avisan una sola vez', async () => {
  const minutoPasado = new Date(Date.now() - 60000).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16);
  const r = await db.guardarPendiente({ clave: 'manual:prueba', tipo: 'recordatorio', titulo: 'Sacar la basura', fuente: 'manual', fecha_limite: minutoPasado });
  const cron = capturas.crons.find((c) => c.expr === '*/5 * * * *');
  assert.ok(cron, 'hay un cron de recordatorios');
  const antes = capturas.enviados.length;
  cron.fn();
  await esperar(() => capturas.enviados.length > antes);
  assert.match(capturas.enviados.at(-1), new RegExp(`⏰ \\*Recordatorio\\* \\(${r.id}\\): Sacar la basura`));
  cron.fn();
  await new Promise((res) => setTimeout(res, 100));
  assert.equal(capturas.enviados.filter((t) => /Sacar la basura/.test(t)).length, 1);
});

test('panel: pendientes, cumpleaños y Google', async () => {
  const p = await llamar('/pendientes');
  assert.match(p.body, /📌 Pendientes/);
  assert.match(p.body, /Pagar el club/);
  const club = (await abiertos()).find((x) => x.titulo === 'Pagar el club');
  const hecho = await llamar('/pendientes', 'POST', new URLSearchParams({ id: String(club.id), accion: 'hecho' }).toString());
  assert.equal(hecho.statusCode, 302);
  assert.ok(!(await abiertos()).some((x) => x.id === club.id));
  assert.match((await llamar('/pendientes')).body, /<s>Pagar el club<\/s>/, 'aparece en cerrados, con opción de reabrir');
  await llamar('/pendientes', 'POST', new URLSearchParams({ id: String(club.id), accion: 'reabrir' }).toString());
  assert.ok((await abiertos()).some((x) => x.id === club.id));
  await llamar('/pendientes', 'POST', new URLSearchParams({ accion: 'crear', titulo: 'Comprar <b>pan</b>', fecha: sumar(1) }).toString());
  const conPan = await llamar('/pendientes');
  assert.match(conPan.body, /Comprar &lt;b&gt;pan&lt;\/b&gt;/, 'escapado');

  const c = await llamar('/cumples');
  assert.match(c.body, /Te importan \(4\)/, 'Mamá, Martín, Santi y Marta Gómez (los saludaste)');
  assert.match(c.body, /No te importan \(1\)/);
  const lucia = (await db.obtenerCumples()).find((x) => x.nombre === 'Lucía');
  const form = new URLSearchParams();
  form.append('accion', 'si');
  form.append('ids', String(lucia.id));
  await llamar('/cumples', 'POST', form.toString());
  assert.equal(Number((await db.obtenerCumples()).find((x) => x.id === lucia.id).interesa), 1);

  const g = await llamar('/google');
  assert.match(g.body, /const BOT_URL = &#39;https:\/\/bot\.ejemplo\.com&#39;/);
  assert.match(g.body, /const BOT_CLAVE = &#39;clave-de-prueba&#39;/);
  assert.match(g.body, /Conectado · último envío/);

  const raiz = await llamar('/');
  assert.equal(raiz.statusCode, 302, 'la raíz lleva a la app');
  assert.equal(raiz.headers.Location, '/app');
  const inicio = await llamar('/panel');
  assert.match(inicio.body, /Hola, JO/);
  assert.match(inicio.body, /Calendario del iPhone<\/span><small>vía Google/, 'el iPhone entra por Google');

  const estado = JSON.parse((await llamar('/api/estado')).body);
  assert.equal(estado.whatsapp, 'conectado');
  assert.ok(estado.google && estado.google.atrasado === false);
  assert.ok(estado.iphone, 'iPhone conectado (por Atajo o por Google)');
  assert.equal(estado.notificaciones, 'ambos');
  assert.equal((await llamar('/api/estado', 'GET', null, { cookie: null })).statusCode, 401);
  assert.match(inicio.body, /📌 Pendientes<\/span><small>\d+ abiertos/);
  assert.match(inicio.body, /<b>3 <small[^>]*>\/ 900<\/small><\/b>/, 'uso de Gemini');
});

test('el resumen a demanda de 24 h usa la lista de pendientes sin tocarla', async () => {
  const antes = (await abiertos()).length;
  const n = capturas.enviados.length;
  const r = await llamar('/resumen?h=24');
  assert.match(r.body, /Generando resumen/);
  await esperar(() => capturas.enviados.length >= n + 2);
  const texto = capturas.enviados[n];
  assert.match(texto, /· últimas 24h/);
  assert.match(texto, /📌 \*Para resolver\*/);
  assert.match(texto, /mensajes del período/);
  assert.equal((await abiertos()).length, antes);
});

test('canal ntfy: el resumen no va por WhatsApp, sale como notificación con botón a la app', async () => {
  cfgEnUso.notificaciones.canal = 'ntfy';
  try {
    const antesWA = capturas.enviados.length;
    const antesNtfy = capturas.ntfy.length;
    await llamar('/procesar');
    await esperar(async () => (await db.obtenerAjuste('ultimo_brief'))?.ts && capturas.ntfy.length > antesNtfy);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(capturas.enviados.length, antesWA, 'nada por WhatsApp');
    const aviso = capturas.ntfy.at(-1);
    assert.match(aviso.headers.Actions, /^view, Abrir app, https:\/\/bot\.ejemplo\.com\/app; view, Ver resumen, https:\/\/bot\.ejemplo\.com\/reporte\?id=\d+$/);
    assert.equal(aviso.headers.Click, 'https://bot.ejemplo.com/app');
    assert.match(aviso.cuerpo, /📅 \d\d:\d\d Dentista|🎂 Cumple Mamá|Para|para resolver|\(/);
    // Los comandos siguen respondiendo por WhatsApp
    assert.match(await comando('app'), /📱 \*Tu app:\* https:\/\/bot\.ejemplo\.com\/app\?k=clave-de-prueba/);
  } finally {
    cfgEnUso.notificaciones.canal = 'ambos';
  }
});

test('iPhone: el Atajo manda cumpleaños y agenda como texto; no duplica lo que ya vino de Google', async () => {
  const mama = (await db.obtenerCumples()).find((c) => c.nombre === 'Mamá');
  const cuerpo = {
    fuente: 'iphone',
    cumples_texto: `Cumpleaños de Mamá|2027-${String(mama.mes).padStart(2, '0')}-${String(mama.dia).padStart(2, '0')}\nCumpleaños de Tío Rober|2027-03-15\nJuan’s Birthday|2027-07-01`,
    agenda_texto: `Natación Helena|${sumar(1)} 17:00|Club\nFeriado|${sumar(2)} 00:00|`,
  };
  const r = await llamar('/ingesta', 'POST', JSON.stringify(cuerpo), { cookie: null, headers: { 'x-clave': 'clave-de-prueba' } });
  assert.deepEqual(JSON.parse(r.body), { ok: true, correos: 0, agenda: 2, cumples: 3 });
  await esperar(async () => (await db.obtenerAjuste('iphone_ultima'))?.ts);
  const cumples = await db.obtenerCumples();
  assert.equal(cumples.filter((c) => c.nombre === 'Mamá').length, 1, 'Mamá ya estaba (Google): no se duplica');
  assert.ok(cumples.some((c) => c.nombre === 'Tío Rober' && c.fuente === 'iphone'));
  assert.ok(cumples.some((c) => c.nombre === 'Juan' && c.dia === 1 && c.mes === 7));
  const agenda = await db.obtenerAgendaGoogle();
  assert.ok(agenda.some((e) => e.titulo === 'Dentista' && e.fuente === 'google'), 'la agenda de Google no se borra');
  assert.ok(agenda.some((e) => e.titulo === 'Natación Helena' && e.fuente === 'iphone' && e.inicio === `${sumar(1)} 17:00`));
  assert.ok(agenda.some((e) => e.titulo === 'Feriado' && e.inicio === sumar(2)), '00:00 = todo el día');
  const pagina = await llamar('/iphone');
  assert.match(pagina.body, /Conectado · último envío/);
  assert.match(pagina.body, /value="https:\/\/bot\.ejemplo\.com\/ingesta"/);
});

test('app: página, manifiesto con acceso, ícono público y API', async () => {
  const pag = await llamar('/app');
  assert.match(pag.body, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(pag.body, /apple-mobile-web-app-capable/);
  const man = JSON.parse((await llamar('/manifest.webmanifest')).body);
  assert.equal(man.start_url, '/app?k=clave-de-prueba');
  assert.equal(man.display, 'standalone');
  const icono = await llamar('/icono.png', 'GET', null, { cookie: null });
  assert.equal(icono.headers['Content-Type'], 'image/png');
  assert.ok(icono.body.length > 1000);

  const sin = await llamar('/api/hoy', 'GET', null, { cookie: null });
  assert.equal(sin.statusCode, 401);
  assert.doesNotMatch(sin.body, /Mamá|Pagar/);

  const hoy = JSON.parse((await llamar('/api/hoy')).body);
  assert.equal(hoy.nombre, 'JO');
  assert.ok(Array.isArray(hoy.pendientes) && hoy.pendientes.every((p) => p.id && p.titulo && p.nivel));
  assert.ok(hoy.agenda.some((e) => e.titulo === 'Natación Helena' && e.nivel === 'manana' && e.hora === '17:00'));
  assert.ok(hoy.cumples.importan.some((c) => c.nombre === 'Mamá' && c.dias === 0));

  const creado = JSON.parse((await llamar('/api/pendientes', 'POST', JSON.stringify({ accion: 'crear', texto: 'llamar al electricista el viernes a las 10' }))).body);
  assert.equal(creado.ok, true);
  const p = (await abiertos()).find((x) => x.id === creado.id);
  assert.equal(p.titulo, 'Llamar al electricista');
  assert.match(p.fecha_limite, / 10:00$/);
  assert.equal(JSON.parse((await llamar('/api/pendientes', 'POST', JSON.stringify({ id: p.id, accion: 'posponer', fecha: 'mañana' }))).body).ok, true);
  assert.equal((await abiertos()).find((x) => x.id === p.id).fecha_limite, sumar(1));
  assert.equal(JSON.parse((await llamar('/api/pendientes', 'POST', JSON.stringify({ id: p.id, accion: 'hecho' }))).body).ok, true);
  assert.ok(!(await abiertos()).some((x) => x.id === p.id));
  assert.equal(JSON.parse((await llamar('/api/pendientes', 'POST', JSON.stringify({ id: p.id, accion: 'reabrir' }))).body).ok, true);

  const rober = (await db.obtenerCumples()).find((c) => c.nombre === 'Tío Rober');
  assert.equal(JSON.parse((await llamar('/api/cumples', 'POST', JSON.stringify({ accion: 'no', ids: [rober.id] }))).body).ok, true);
  assert.equal(Number((await db.obtenerCumples()).find((c) => c.id === rober.id).interesa), 0);
  assert.equal(JSON.parse((await llamar('/api/cumples', 'POST', JSON.stringify({ accion: 'nada', ids: [rober.id] }))).body).ok, true);
  assert.equal((await db.obtenerCumples()).find((c) => c.id === rober.id).interesa, null, 'se puede desmarcar');

  const anal = JSON.parse((await llamar('/api/analisis?dias=7')).body);
  assert.equal(anal.dias, 7);
  assert.ok(anal.pendientes.cerrados >= 1 && Array.isArray(anal.pendientes.serie) && anal.pendientes.serie.length === 7);
  assert.equal(anal.actividad.calor.length, 7);
  assert.ok(Array.isArray(anal.insights));
  assert.equal(anal.gemini.limite, 900);
  assert.equal((await llamar('/api/analisis', 'GET', null, { cookie: null })).statusCode, 401);
  assert.equal(typeof JSON.parse((await llamar('/api/hoy')).body).semana.cerrados, 'number');

  const resp = JSON.parse((await llamar('/api/preguntar', 'POST', JSON.stringify({ texto: '¿qué dijeron del acto? <script>' }))).body);
  assert.match(resp.html, /el acto es mañana/);
  assert.equal(JSON.parse((await llamar('/api/pendientes', 'POST', '{roto')).body).ok, false);
});

test('Chats y mails, ocultar eventos, acciones masivas, limpieza de cumpleaños y aviso de cumpleaños', async () => {
  // Resúmenes por chat que guardó el digest
  const chats = JSON.parse((await llamar('/api/chats')).body);
  assert.ok(chats.chats.some((c) => c.nombre === '5° GRADO MIXTO' && c.temas.some((t) => /uniforme/.test(t.texto))), 'el grupo tiene su resumen');
  assert.ok(chats.chats.some((c) => c.tipo === 'persona' && c.nombre === 'Pedro'));
  assert.ok(chats.mails.some((m) => /Visa/.test(m.resumen) && m.clase === 'vencimiento'), 'los mails quedan resumidos');
  assert.ok(!chats.mails.some((m) => m.clase === 'descartar'), 'la publicidad no aparece');

  // Ocultar un evento de la agenda
  const hoy1 = JSON.parse((await llamar('/api/hoy')).body);
  const ev = hoy1.agenda.find((e) => e.titulo === 'Dentista');
  assert.ok(ev && ev.clave);
  assert.equal(JSON.parse((await llamar('/api/agenda', 'POST', JSON.stringify({ accion: 'ocultar', clave: ev.clave }))).body).ok, true);
  assert.ok(!JSON.parse((await llamar('/api/hoy')).body).agenda.some((e) => e.titulo === 'Dentista'), 'ya no aparece');

  // Acciones masivas sobre pendientes
  const a1 = await db.guardarPendiente({ clave: 'masivo1', tipo: 'recordatorio', titulo: 'Uno', fuente: 'manual' });
  const a2 = await db.guardarPendiente({ clave: 'masivo2', tipo: 'recordatorio', titulo: 'Dos', fuente: 'manual' });
  const r = JSON.parse((await llamar('/api/pendientes', 'POST', JSON.stringify({ accion: 'hecho', ids: [a1.id, a2.id] }))).body);
  assert.deepEqual(r, { ok: true, cerrados: 2 });

  // Limpieza: oculta los sin marcar que no están en tus chats
  await db.guardarCumple({ clave: 'fbx', nombre: 'Página de Facebook', dia: 2, mes: 2, fuente: 'iphone' });
  const tri = JSON.parse((await llamar('/api/cumples', 'POST', JSON.stringify({ accion: 'triage' }))).body);
  assert.ok(tri.ok && tri.ocultos >= 1);
  assert.equal(Number((await db.obtenerCumples()).find((c) => c.clave === 'fbx').interesa), 0);
  assert.ok((await db.obtenerCumples()).filter((c) => Number(c.interesa) === 1).length >= 1, 'los marcados no se tocan');

  // Aviso de cumpleaños: uno por persona y día, con botón para saludar
  await db.guardarContacto('5491177770000@s.whatsapp.net', 'Mamá');
  await db.guardarAjuste('cumples_avisados', null); // los digests anteriores ya avisaron
  capturas.ntfy.length = 0;
  await digest();
  const aviso = capturas.ntfy.find((n) => /Hoy cumple Mamá/.test(Buffer.from(n.headers.Title.slice(10, -2), 'base64').toString()));
  assert.ok(aviso, 'avisa el cumpleaños de hoy');
  assert.match(aviso.headers.Actions, /view, Saludar, https:\/\/wa\.me\/5491177770000/);
  capturas.ntfy.length = 0;
  await digest();
  assert.ok(!capturas.ntfy.some((n) => /Hoy cumple Mamá/.test(Buffer.from(n.headers.Title.slice(10, -2), 'base64').toString())), 'no repite el aviso el mismo día');
  const hoy2 = JSON.parse((await llamar('/api/hoy')).body);
  assert.match(hoy2.cumples.importan.find((c) => c.nombre === 'Mamá').wa, /^https:\/\/wa\.me\/5491177770000\?text=%C2%A1Feliz%20cumple%2C%20Mam%C3%A1!/, 'la tarjeta tiene Saludar con el mensaje armado');
});

test('Pendientes trae la agenda de 30 días y el origen; tu propio cumpleaños no aparece para marcar', async () => {
  const p = JSON.parse((await llamar('/api/pendientes')).body);
  assert.ok(Array.isArray(p.agenda), 'agenda para la pestaña Pendientes');
  assert.ok(p.abiertos.every((x) => typeof x.fuente === 'string'));
  const yo = cfgEnUso.nombre_completo;
  cfgEnUso.nombre_completo = 'Yo Mismo';
  await db.guardarCumple({ clave: 'yo', nombre: 'Yo Mismo', dia: 3, mes: 3, fuente: 'iphone' });
  const c = JSON.parse((await llamar('/api/cumples')).body);
  assert.ok(!c.cumples.some((x) => x.nombre === 'Yo Mismo'));
  cfgEnUso.nombre_completo = yo;
});

test('Agenda sin duplicados: el evento del calendario que repite un pago de Gmail no aparece dos veces', async () => {
  const dia = new Date(Date.now() + 3 * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
  await db.guardarPendiente({ clave: 'gm:edenor', tipo: 'pago', titulo: 'Pagar factura Edenor', origen: '📧 Edenor', fuente: 'gmail', fecha_limite: dia });
  await llamar('/ingesta', 'POST', JSON.stringify({ agenda: [{ id: 'ed', titulo: 'Edenor vence', inicio: dia, todo_el_dia: true }, { id: 'na', titulo: 'Natación Helena', inicio: `${dia} 17:00`, todo_el_dia: false }] }), { cookie: null, headers: { 'x-clave': 'clave-de-prueba' } });
  const p = JSON.parse((await llamar('/api/pendientes')).body);
  assert.ok(!p.agenda.some((e) => /Edenor/.test(e.titulo)), 'el evento de Edenor queda como pendiente, no repetido en la agenda');
  assert.ok(p.agenda.some((e) => /Natación/.test(e.titulo)), 'lo que no se repite sigue');
  const semana = await comando('semana');
  assert.match(semana, /Tu semana/);
  assert.match(semana, /💰 Pagar factura Edenor/);
});

test('Citas, lectura a pedido y deshacer en la agenda', async () => {
  const p = JSON.parse((await llamar('/api/pendientes')).body);
  const conCita = p.agenda.find((x) => x.cita.length);
  assert.ok(conCita, 'un evento de WhatsApp trae la cita del mensaje');
  assert.match(conCita.cita[0].texto, /acto de fin de año/);
  assert.ok(conCita.cita[0].texto && conCita.cita[0].cuando, 'con el texto y cuándo se escribió');
  const r = JSON.parse((await llamar('/api/analizar', 'POST', '{}')).body);
  assert.equal(r.ok, true);
  const hoy = JSON.parse((await llamar('/api/hoy')).body);
  assert.ok(hoy.lectura && hoy.lectura.hace, 'Hoy dice cuándo leyó los chats');
  const ev = hoy.agenda[0];
  assert.ok(ev, 'hay agenda');
  await llamar('/api/agenda', 'POST', JSON.stringify({ accion: 'ocultar', clave: ev.clave }));
  assert.ok(!JSON.parse((await llamar('/api/hoy')).body).agenda.some((e) => e.clave === ev.clave));
  await llamar('/api/agenda', 'POST', JSON.stringify({ accion: 'mostrar', clave: ev.clave }));
  assert.ok(JSON.parse((await llamar('/api/hoy')).body).agenda.some((e) => e.clave === ev.clave), 'deshacer lo vuelve a mostrar');
});

test('Nombres de tu agenda: arreglan el chat que quedó con tu nombre y no se pisan con el del perfil', async () => {
  await db.guardarContacto('didi@s.whatsapp.net', 'Didi ✨', 'Diandra López');
  await db.guardarContacto('didi@s.whatsapp.net', 'Didi 🌸', null);
  assert.equal((await db.obtenerContactos()).get('didi@s.whatsapp.net'), 'Diandra López', 'el nombre de la agenda gana y no se pisa');
  // Le escribiste vos primero: el chat había quedado con tu nombre.
  await msg('didi@s.whatsapp.net', 'JO', 'JO', '¡Feliz día Didi!! 🥳 Que lo pases lindo', 5000, true);
  const n = await db.repararNombresChats('JO');
  assert.ok(n >= 1);
  const encontrados = await db.obtenerMensajesCumple(0, 500);
  const saludo = encontrados.find((m) => /Feliz día Didi/.test(m.cuerpo));
  assert.ok(saludo, '«feliz día» y 🥳 también cuentan como saludo de cumpleaños');
  assert.equal(saludo.chat_nombre, 'Diandra López', 'el chat queda con el nombre de tu agenda');
  assert.ok(db.REGEX_CUMPLE.test('Felicidades!! que la pases genial') && !db.REGEX_CUMPLE.test('Nos vemos el viernes'));
});

test('Confirmar planes, ideas de regalo y búsqueda en todo', async () => {
  const dia = sumar(2);
  const ev = await db.guardarPendiente({ clave: 'wa:asado', tipo: 'evento', titulo: 'Asado en lo de Ana', origen: 'Ana', fuente: 'wa', fecha_limite: `${dia} 13:00`, cita: JSON.stringify([{ de: 'Ana', ts: ahora() - 600, texto: 'El domingo asado en casa, ¿venís?' }]) });
  let hoyD = JSON.parse((await llamar('/api/hoy')).body);
  const plan = hoyD.porConfirmar.find((e) => e.pid === ev.id);
  assert.ok(plan, 'el plan del chat aparece para confirmar');
  assert.match(plan.gcal, /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=Asado/, 'con link para Google Calendar');
  assert.match(plan.gcal, new RegExp(`dates=${dia.replace(/-/g, '')}T130000%2F${dia.replace(/-/g, '')}T150000`));
  assert.equal(JSON.parse((await llamar('/api/pendientes', 'POST', JSON.stringify({ accion: 'confirmar', id: ev.id }))).body).ok, true);
  hoyD = JSON.parse((await llamar('/api/hoy')).body);
  assert.ok(!hoyD.porConfirmar.some((e) => e.pid === ev.id), 'confirmado: ya no pregunta');
  assert.ok(Array.isArray(hoyD.enfriando) && Array.isArray(hoyD.recurrentes));

  const mama = (await db.obtenerCumples()).find((c) => c.nombre === 'Mamá');
  assert.equal(JSON.parse((await llamar('/api/cumples', 'POST', JSON.stringify({ accion: 'ideas', id: mama.id, texto: 'Libro de cocina italiana' }))).body).ok, true);
  assert.equal(JSON.parse((await llamar('/api/cumples')).body).cumples.find((c) => c.id === Number(mama.id)).ideas, 'Libro de cocina italiana');

  const b = JSON.parse((await llamar('/api/buscar?q=asado')).body);
  assert.ok(b.agenda.some((e) => /Asado/.test(e.titulo)), 'encuentra el plan');
  const b2 = JSON.parse((await llamar('/api/buscar?q=Diandra')).body);
  assert.ok(b2.mensajes.some((m) => /Feliz día Didi/.test(m.texto)), 'encuentra el mensaje por el nombre del chat');
  assert.equal(JSON.parse((await llamar('/api/buscar?q=a')).body).total, 0, 'una letra no busca');
});

test('Te deben respuesta: lo que pediste vos y no te contestaron avisa y se cierra cuando responden', async () => {
  await msg('seba@s.whatsapp.net', 'Sebastian', 'JO', '¿Me traés dos perfumes Clinique Happy for Men de 100 ml? Sin caja está bien', 13 * 3600, true);
  capturas.ntfy.length = 0;
  await digest();
  const espera = (await abiertos()).find((p) => p.tipo === 'espera' && p.origen === 'Sebastian');
  assert.ok(espera, 'queda como «te deben respuesta»');
  assert.match(espera.titulo, /Le pediste/);
  assert.ok(capturas.ntfy.some((n) => /Sebastian no te contest/.test(Buffer.from(n.headers.Title.slice(10, -2), 'base64').toString())), 'te avisa');
  await msg('seba@s.whatsapp.net', 'Sebastian', 'Sebastian', 'Dale, te los llevo el viernes', 3600);
  await digest();
  assert.ok(!(await abiertos()).some((p) => p.tipo === 'espera' && p.origen === 'Sebastian'), 'cuando contesta, sale de la lista');
});

test('Respuestas comprimidas con gzip cuando el navegador lo acepta', async () => {
  const zlib = require('zlib');
  const r = await llamar('/api/hoy', 'GET', null, { headers: { 'accept-encoding': 'gzip, br' } });
  assert.equal(r.headers['Content-Encoding'], 'gzip');
  assert.ok(Array.isArray(JSON.parse(zlib.gunzipSync(r.body).toString()).pendientes));
  const a = await llamar('/app', 'GET', null, { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(a.headers['Content-Encoding'], 'gzip');
  assert.match(zlib.gunzipSync(a.body).toString(), /<main/);
  const sin = await llamar('/api/hoy');
  assert.equal(sin.headers['Content-Encoding'], undefined, 'sin accept-encoding va plano');
});

test('Auditoría de cumpleaños: unifica repetidos y deja elegir cuando los calendarios no coinciden', async () => {
  await db.guardarCumple({ clave: 'g:juanjg', nombre: 'Juan Jesús Gómez', dia: 12, mes: 3, fuente: 'google' });
  await db.guardarCumple({ clave: 'wa:juan gomez', nombre: 'Juan Gomez', dia: 20, mes: 7, fuente: 'wa', interesa: 1 });
  await db.guardarCumple({ clave: 'g:laura', nombre: 'Laura Sosa', dia: 1, mes: 2, fuente: 'google' });
  await db.guardarCumple({ clave: 'i:laura', nombre: 'Laura Sosa', dia: 9, mes: 4, fuente: 'iphone' });
  await llamar('/api/analizar', 'POST', '{}');
  const c = JSON.parse((await llamar('/api/cumples')).body);
  const juanes = c.cumples.filter((x) => /Juan/.test(x.nombre) && /G[oó]mez/.test(x.nombre));
  assert.equal(juanes.length, 1, 'queda uno solo');
  assert.equal(`${juanes[0].dia}/${juanes[0].mes}`, '12/3', 'con la fecha del calendario');
  assert.equal(juanes[0].interesa, 1, 'y conserva el «me importa» del repetido');
  const conf = c.conflictos.find((x) => x.nombre === 'Laura Sosa');
  assert.ok(conf && conf.opciones.length === 2, 'Laura aparece para elegir');
  const buena = conf.opciones.find((o) => o.fuente === 'google');
  assert.equal(JSON.parse((await llamar('/api/cumples', 'POST', JSON.stringify({ accion: 'elegir', id: buena.id, otros: conf.ids }))).body).ok, true);
  const c2 = JSON.parse((await llamar('/api/cumples')).body);
  assert.equal(c2.cumples.filter((x) => x.nombre === 'Laura Sosa').length, 1);
  assert.ok(!c2.conflictos.some((x) => x.nombre === 'Laura Sosa'));
  // Mismo nombre, dos personas (padre e hijo): «son distintas» y no se juntan más.
  await db.guardarCumple({ clave: 'g:jo1', nombre: 'Javier De Jesus Ortiz Restrepo', dia: 12, mes: 2, fuente: 'google' });
  await db.guardarCumple({ clave: 'i:jo2', nombre: 'Javier De Jesus Ortizrestrepo', dia: 13, mes: 12, fuente: 'iphone' });
  const c3 = JSON.parse((await llamar('/api/cumples')).body);
  const jo = c3.conflictos.find((x) => /Ortiz/.test(x.nombre));
  assert.ok(jo, 'apellidos pegados: lo detecta como la misma persona');
  assert.equal(JSON.parse((await llamar('/api/cumples', 'POST', JSON.stringify({ accion: 'distintos', ids: jo.ids }))).body).ok, true);
  await llamar('/api/analizar', 'POST', '{}');
  const c4 = JSON.parse((await llamar('/api/cumples')).body);
  assert.ok(!c4.conflictos.some((x) => /Ortiz/.test(x.nombre)), 'ya no pregunta');
  assert.equal(c4.cumples.filter((x) => /Ortiz ?Restrepo|Ortizrestrepo/.test(x.nombre)).length, 2, 'y quedan los dos');
});

test('Ocultos en tus chats: solo los de la limpieza automática, y no vuelve a preguntar', async () => {
  const a1 = await db.guardarCumple({ clave: 'fb:oc1', nombre: 'Oculto Por Limpieza', dia: 5, mes: 5, fuente: 'iphone' });
  const a2 = await db.guardarCumple({ clave: 'fb:oc2', nombre: 'Oculto Por Mi', dia: 6, mes: 6, fuente: 'iphone' });
  await db.marcarCumples([a2.id], 0); // lo ocultaste vos
  await llamar('/api/cumples', 'POST', JSON.stringify({ accion: 'triage' })); // la limpieza oculta a1
  await db.sugerirCumples([a1.id, a2.id]); // los dos aparecen en tus chats
  let c = JSON.parse((await llamar('/api/cumples')).body).cumples;
  assert.equal(c.find((x) => x.id === a1.id).autoOculto, true, 'el de la limpieza se ofrece');
  assert.equal(c.find((x) => x.id === a2.id).autoOculto, false, 'el que ocultaste vos, no');
  assert.equal(JSON.parse((await llamar('/api/cumples', 'POST', JSON.stringify({ accion: 'dejar-ocultos', ids: [a1.id] }))).body).ok, true);
  c = JSON.parse((await llamar('/api/cumples')).body).cumples;
  assert.equal(c.find((x) => x.id === a1.id).autoOculto, false, '«dejarlos ocultos»: no vuelve a preguntar');
  assert.equal(c.find((x) => x.id === a1.id).interesa, 0);
});

test('Chats: el plan de un chat individual va a la agenda; lo vivo primero; cerrar temas; mails automáticos fuera', async () => {
  const asado = (await db.obtenerPendientes({ estado: 'todos' })).find((p) => p.origen === 'Pedro' && /asado/i.test(p.titulo));
  assert.ok(asado && asado.tipo === 'evento', 'el asado acordado con Pedro quedó como plan para confirmar');
  assert.equal(asado.titulo, 'Asado con Pedro', 'el título de la agenda es corto, no el resumen entero');
  // Un plan viejo con el resumen entero de título se acorta una sola vez.
  const largo = await db.guardarPendiente({ clave: 'res:x:alquiler', tipo: 'evento', titulo: 'Alquiler largo: JO y Marta acordaron ver el departamento el sábado por la tarde y llevar los papeles', origen: 'Marta', fuente: 'wa', fecha_limite: sumar(4), cita: null });
  await llamar('/api/analizar', 'POST', '{}');
  const corto = (await db.obtenerPendientes()).find((p) => p.id === largo.id);
  assert.equal(corto.titulo, 'Alquiler con Marta', 'los títulos largos ya guardados se acortan');
  // Si Gemini omite un plan, queda para reintentar (no se descarta para siempre).
  const omitido = await db.guardarPendiente({ clave: 'res:x:omitido', tipo: 'evento', titulo: 'Plan omitido largo: JO y Luis acordaron juntarse el domingo a la tarde en la plaza', origen: 'Luis', fuente: 'wa', fecha_limite: sumar(5), cita: null });
  gem.omitirTitulos = true;
  await llamar('/api/analizar', 'POST', '{}');
  assert.match((await db.obtenerPendientes()).find((p) => p.id === omitido.id).titulo, /^Plan omitido largo/, 'Gemini lo omitió: sigue largo');
  gem.omitirTitulos = false;
  await llamar('/api/analizar', 'POST', '{}');
  assert.doesNotMatch((await db.obtenerPendientes()).find((p) => p.id === omitido.id).titulo, /juntarse/, 'en la lectura siguiente se reintenta y se acorta');
  const todos = await db.obtenerPendientes({ estado: 'todos' });
  assert.ok(!todos.some((p) => /turno con el dentista/.test(p.titulo)), 'el turno de la otra persona no se agenda');
  assert.ok(!todos.some((p) => /alquiler/.test(p.titulo)), 'un pago ajeno tampoco');

  await db.guardarResumenChat({ chatId: 'santi@s.whatsapp.net', nombre: 'Santi', tipo: 'persona', temas: [
    { texto: 'Acordaron picada el viernes a las 20', relevancia: 2, fecha: '2020-01-01 20:00' },
    { texto: 'Santi te pide el pan dulce de Famiq', relevancia: 3, para_mi: true, pendiente: true, tipo: 'accion', de: 'Santi' },
    { texto: 'Compartió un video de un recital', relevancia: 1 },
  ] });
  await db.guardarResumenChat({ chatId: 'dcos@s.whatsapp.net', nombre: 'Dcos', tipo: 'persona', temas: [{ texto: 'Charlaron del calor', relevancia: 1 }] });
  const c = JSON.parse((await llamar('/api/chats')).body);
  const santi = c.chats.find((x) => x.nombre === 'Santi');
  assert.ok(santi, 'Santi tiene algo vivo');
  const primeroSinVos = c.chats.findIndex((x) => !x.vos);
  assert.ok(primeroSinVos === -1 || c.chats.findIndex((x) => x.nombre === 'Santi') < primeroSinVos, 'los chats con algo para vos van primero');
  assert.ok(!santi.temas.some((t) => /picada/.test(t.texto)), 'lo que ya pasó no se muestra');
  assert.equal(santi.temas[0].cat, 'vos');
  assert.ok(c.quietos.some((x) => x.nombre === 'Dcos') && !c.chats.some((x) => x.nombre === 'Dcos'), 'solo charla: va a «sin novedades»');
  const pan = santi.temas.find((t) => /pan dulce/.test(t.texto));
  assert.equal(JSON.parse((await llamar('/api/chats', 'POST', JSON.stringify({ accion: 'cerrar-tema', chat: santi.id, tema: pan.id }))).body).ok, true);
  const c2 = JSON.parse((await llamar('/api/chats')).body);
  assert.ok(!(c2.chats.find((x) => x.nombre === 'Santi')?.temas || []).some((t) => /pan dulce/.test(t.texto)), 'cerrado: no se muestra más');
  await llamar('/api/chats', 'POST', JSON.stringify({ accion: 'abrir-tema', chat: santi.id, tema: pan.id }));
  assert.ok(JSON.parse((await llamar('/api/chats')).body).chats.find((x) => x.nombre === 'Santi').temas.some((t) => /pan dulce/.test(t.texto)), 'deshacer lo trae de vuelta');

  await llamar('/ingesta', 'POST', JSON.stringify({ correos: [{ id: 'gh1', de: 'GitHub <notifications@github.com>', asunto: 'Re: PR #55', texto: 'merged', fecha: new Date().toISOString() }] }), { cookie: null, headers: { 'x-clave': 'clave-de-prueba' } });
  await db.anotarCorreo('gh1', 'info', 'GitHub PR mergeado');
  const c3 = JSON.parse((await llamar('/api/chats')).body);
  assert.ok(![...c3.mails, ...c3.mailsOtros].some((m) => /GitHub/.test(m.resumen)), 'un aviso automático de GitHub no aparece');
});

test('Web Push: cifrado aes128gcm que el teléfono puede descifrar y firma VAPID válida; reemplaza a ntfy', async () => {
  const crypto = require('crypto');
  const ua = crypto.createECDH('prime256v1');
  const uaPub = ua.generateKeys();
  const auth = crypto.randomBytes(16);
  const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const { clave } = JSON.parse((await llamar('/api/push/clave')).body);
  assert.equal(Buffer.from(clave.replace(/-/g, '+').replace(/_/g, '/'), 'base64').length, 65, 'clave pública P-256 sin comprimir');
  const ok = JSON.parse((await llamar('/api/push/suscribir', 'POST', JSON.stringify({ suscripcion: { endpoint: 'https://push.ejemplo.com/s/abc', keys: { p256dh: b64u(uaPub), auth: b64u(auth) } } }))).body);
  assert.equal(ok.ok, true);
  capturas.push = [];
  capturas.ntfy.length = 0;
  assert.equal(JSON.parse((await llamar('/api/push/probar', 'POST', '{}')).body).ok, true);
  const env = capturas.push.at(-1);
  assert.equal(env.hostname, 'push.ejemplo.com');
  assert.equal(env.headers['Content-Encoding'], 'aes128gcm');
  // Descifrar como el teléfono (RFC 8291).
  const body = env.raw;
  const sal = body.subarray(0, 16); const idlen = body[20]; const asPub = body.subarray(21, 21 + idlen); const cifrado = body.subarray(21 + idlen);
  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const ikm = hmac(hmac(auth, ua.computeSecret(asPub)), Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub, Buffer.from([1])]));
  const prk = hmac(sal, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(cifrado.subarray(-16));
  const plano = Buffer.concat([d.update(cifrado.subarray(0, -16)), d.final()]);
  assert.equal(plano.at(-1), 2, 'delimitador del último registro');
  const datos = JSON.parse(plano.subarray(0, -1).toString());
  assert.match(datos.titulo, /Notificaciones activas/);
  assert.equal(datos.url, '/app', 'el toque abre la app (ruta interna)');
  // Firma VAPID.
  const [, t, k] = /vapid t=([^,]+), k=(.+)/.exec(env.headers.Authorization);
  const [h, p, s] = t.split('.');
  const der = Buffer.concat([Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex'), Buffer.from(k.replace(/-/g, '+').replace(/_/g, '/'), 'base64')]);
  const pub = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')), 'firma ES256 válida');
  assert.equal(JSON.parse(Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).aud, 'https://push.ejemplo.com');
  // Con la app suscripta, los avisos van por Web Push y no por ntfy.
  capturas.ntfy.length = 0;
  capturas.push = [];
  await comando('semana');
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(capturas.push.length >= 1 && capturas.ntfy.length === 0, 'sale por la app, no por ntfy');
});

test('/reporte muestra el detalle con formato y es seguro; un id inexistente da 404', async () => {
  const detalle = (await db.obtenerReportes(30)).find((r) => r.tipo === 'detalle');
  const ok = await llamar(`/reporte?id=${detalle.id}`);
  assert.equal(ok.statusCode, 200);
  assert.match(ok.body, /<b>Detalle completo<\/b>/);
  assert.doesNotMatch(ok.body, /<script>/);
  assert.equal((await llamar('/reporte?id=9999')).statusCode, 404);
  assert.equal((await llamar('/reporte?id=abc')).statusCode, 404);
});

test('/configurar muestra modo y detalle, y guardar no los pierde', async () => {
  try {
    const pagina = await llamar('/configurar');
    assert.match(pagina.body, /name="modo_Roperito/);
    assert.match(pagina.body, /<option value="catalogo" selected>/);
    const clave = encodeURIComponent(NOMBRE_ROPERITO);
    const form = new URLSearchParams({ nombre_dueno: 'JO', intereses: 'cochecito, bici', [`freq_${clave}`]: '8', [`modo_${clave}`]: 'catalogo', [`det_${clave}`]: 'alto' }).toString();
    assert.equal((await llamar('/configurar', 'POST', form)).statusCode, 302);
    const nueva = JSON.parse(fs.readFileSync(RUTA_CONFIG, 'utf8'));
    assert.deepEqual(nueva.grupos, [{ nombre: NOMBRE_ROPERITO, frecuencia_horas: 8, modo: 'catalogo', detalle: 'alto' }]);
    assert.deepEqual(nueva.resumen.intereses, ['cochecito', 'bici']);
    assert.equal(nueva.asistente.max_pendientes, 15, 'el resto de la config se conserva');
    assert.deepEqual((await db.obtenerAjuste('config_usuario')).grupos, nueva.grupos, 'se guarda en Turso');
  } finally {
    fs.writeFileSync(RUTA_CONFIG, configOriginal);
  }
});

test('sin la clave el panel no muestra nada privado', async () => {
  for (const ruta of ['/', '/reportes', '/pendientes', '/cumples', '/google', '/iphone', '/app', '/manifest.webmanifest', '/configurar', '/procesar']) {
    const r = await llamar(ruta, 'GET', null, { cookie: null });
    assert.equal(r.statusCode, ruta === '/' ? 200 : 401, ruta);
    assert.match(r.body, /Panel privado/);
    assert.doesNotMatch(r.body, /Roperito|clave-de-prueba|Pagar|Mamá/);
  }
  assert.equal((await llamar('/pendientes', 'POST', 'id=1&accion=hecho', { cookie: null })).statusCode, 401);
  assert.equal((await llamar('/reportes', 'GET', null, { cookie: 'botwp_k=otra-clave' })).statusCode, 401);
});

test('el link con la clave guarda la cookie por un año y la saca de la URL', async () => {
  const r = await llamar('/pendientes?k=clave-de-prueba', 'GET', null, { cookie: null });
  assert.equal(r.statusCode, 302);
  assert.equal(r.headers.Location, '/pendientes');
  assert.match(r.headers['Set-Cookie'], /^botwp_k=clave-de-prueba; Max-Age=31536000; Path=\/; HttpOnly; SameSite=Lax; Secure$/);
});

test('"mandame el link" lo envía solo al WhatsApp del dueño, como mucho uno cada 10 minutos', async () => {
  const antes = capturas.enviados.length;
  const r = await llamar('/enviar-link', 'POST', '', { cookie: null });
  assert.match(r.body, /te mandé el link/);
  assert.equal(capturas.enviados.length, antes + 1);
  const otra = await llamar('/enviar-link', 'POST', '', { cookie: null });
  assert.match(otra.body, /Ya te mandé un link/);
  assert.equal(capturas.enviados.length, antes + 1);
});

test('re-vincular pide confirmación y solo borra la sesión con POST', async () => {
  const pagina = await llamar('/sesion');
  assert.match(pagina.body, /method="POST" action="\/sesion"/);
  const hecho = await llamar('/sesion', 'POST', '');
  assert.match(hecho.body, /Sesión reiniciada/);
});

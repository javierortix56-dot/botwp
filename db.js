const { createClient } = require('@libsql/client');
const { initAuthCreds, BufferJSON, proto } = require('@whiskeysockets/baileys');
require('dotenv').config();

let db;

/**
 * Detecta errores de Turso que valen la pena reintentar: caídas transitorias
 * del servidor (5xx), cortes de stream, timeouts y fallos de red. Un 502/503
 * casi siempre es un hipo momentáneo de Turso — no un problema de datos.
 */
function esErrorTransitorio(err) {
  const msg = err?.message || '';
  const status = err?.cause?.status ?? err?.status;
  return (
    [500, 502, 503, 504].includes(Number(status)) ||
    /\b50[0234]\b/.test(msg) ||
    /SERVER_ERROR|stream|timed? ?out|ECONN|ETIMEDOUT|EAI_AGAIN|socket hang up|fetch failed|network/i.test(msg)
  );
}

/**
 * Ejecuta una operación contra Turso reintentando ante errores transitorios,
 * con backoff exponencial (1s, 2s, 4s, 8s). Si el error no es transitorio, o se
 * agotan los intentos, re-lanza. Los errores "de datos" no se reintentan.
 */
async function conReintentoTurso(fn, etiqueta = 'Turso', intentos = 4) {
  let ultimoError;
  for (let i = 1; i <= intentos; i++) {
    try {
      return await fn();
    } catch (err) {
      ultimoError = err;
      if (!esErrorTransitorio(err) || i === intentos) throw err;
      const espera = Math.min(1000 * 2 ** (i - 1), 8000);
      console.warn(`[DB] ${etiqueta}: error transitorio (intento ${i}/${intentos}), reintento en ${espera / 1000}s — ${err.message}`);
      await new Promise((r) => setTimeout(r, espera));
    }
  }
  throw ultimoError;
}

/** Wrapper de db.execute con reintentos ante hipos de Turso. */
function dbExecute(params, etiqueta = 'execute') {
  return conReintentoTurso(() => db.execute(params), etiqueta);
}

async function conectar() {
  db = createClient({
    url: process.env.TURSO_URL,
    authToken: process.env.TURSO_TOKEN,
  });

  await conReintentoTurso(() => db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS mensajes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id     TEXT    NOT NULL,
      chat_nombre TEXT,
      remitente   TEXT,
      remitente_id TEXT,
      cuerpo      TEXT    NOT NULL,
      timestamp   INTEGER NOT NULL,
      es_vip      INTEGER DEFAULT 0,
      tiene_keyword INTEGER DEFAULT 0,
      procesado   INTEGER DEFAULT 0,
      creado_en   INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS wa_auth (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS chat_seguimiento (
      chat_nombre_key TEXT PRIMARY KEY,
      ultimo_procesado INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS contactos (
      jid          TEXT PRIMARY KEY,
      nombre       TEXT,
      updated_at   INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS ajustes (
      clave      TEXT PRIMARY KEY,
      valor      TEXT NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS pendientes (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      clave          TEXT UNIQUE,
      tipo           TEXT,
      titulo         TEXT NOT NULL,
      origen         TEXT,
      fuente         TEXT,
      ref            TEXT,
      fecha_limite   TEXT,
      estado         TEXT DEFAULT 'abierto',
      creado_en      INTEGER DEFAULT (unixepoch()),
      actualizado_en INTEGER DEFAULT (unixepoch()),
      cerrado_en     INTEGER,
      avisado_en     INTEGER
    );

    CREATE TABLE IF NOT EXISTS cumples (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      clave       TEXT UNIQUE,
      nombre      TEXT NOT NULL,
      dia         INTEGER NOT NULL,
      mes         INTEGER NOT NULL,
      anio        INTEGER,
      fuente      TEXT,
      nota        TEXT,
      interesa    INTEGER,
      sugerido    INTEGER DEFAULT 0,
      creado_en   INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS correos (
      gmail_id   TEXT PRIMARY KEY,
      de         TEXT,
      asunto     TEXT,
      fecha      INTEGER,
      texto      TEXT,
      procesado  INTEGER DEFAULT 0,
      intentos   INTEGER DEFAULT 0,
      creado_en  INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS agenda_google (
      id         TEXT PRIMARY KEY,
      titulo     TEXT,
      inicio     TEXT,
      todo_el_dia INTEGER DEFAULT 0,
      lugar      TEXT,
      fuente     TEXT DEFAULT 'google'
    );

    CREATE TABLE IF NOT EXISTS resumenes_chat (
      chat_id     TEXT PRIMARY KEY,
      nombre      TEXT,
      tipo        TEXT,
      temas       TEXT,
      actualizado INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS agenda_oculta (
      clave      TEXT PRIMARY KEY,
      creado_en  INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS reportes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo        TEXT,
      contenido   TEXT NOT NULL,
      n_mensajes  INTEGER DEFAULT 0,
      n_temas     INTEGER DEFAULT 0,
      creado_en   INTEGER DEFAULT (unixepoch())
    );
  `), 'schema');

  const columnas = await dbExecute('PRAGMA table_info(mensajes)', 'columnas');
  if (!columnas.rows.some(c => c.name === 'es_propio')) {
    await dbExecute('ALTER TABLE mensajes ADD COLUMN es_propio INTEGER DEFAULT 0', 'migrar-es-propio');
  }
  // Correos: qué entendió Gemini de cada uno (para mostrarlos resumidos en la app).
  const colCorreos = await dbExecute('PRAGMA table_info(correos)', 'columnas-correos');
  if (!colCorreos.rows.some((c) => c.name === 'clase')) {
    await dbExecute('ALTER TABLE correos ADD COLUMN clase TEXT', 'migrar-correos-clase');
    await dbExecute('ALTER TABLE correos ADD COLUMN resumen TEXT', 'migrar-correos-resumen');
  }
  // Cita textual de los mensajes que respaldan un pendiente (migración propia).
  const colPendientes = await dbExecute('PRAGMA table_info(pendientes)', 'columnas-pendientes');
  if (!colPendientes.rows.some((c) => c.name === 'cita')) {
    await dbExecute('ALTER TABLE pendientes ADD COLUMN cita TEXT', 'migrar-pendientes-cita');
  }
  // Un evento detectado en un chat queda «por confirmar» hasta que JO dice que va.
  if (!colPendientes.rows.some((c) => c.name === 'confirmado')) {
    await dbExecute('ALTER TABLE pendientes ADD COLUMN confirmado INTEGER', 'migrar-pendientes-confirmado');
  }
  // Nombre con el que JO tiene guardado el contacto en la agenda del teléfono
  // (aparte del nombre que cada uno se pone en su perfil).
  const colContactos = await dbExecute('PRAGMA table_info(contactos)', 'columnas-contactos');
  if (!colContactos.rows.some((c) => c.name === 'agenda')) {
    await dbExecute('ALTER TABLE contactos ADD COLUMN agenda TEXT', 'migrar-contactos-agenda');
  }
  // Cumpleaños: ideas de regalo y si lo ocultó la limpieza automática (no JO).
  const colCumples = await dbExecute('PRAGMA table_info(cumples)', 'columnas-cumples');
  if (!colCumples.rows.some((c) => c.name === 'ideas')) {
    await dbExecute('ALTER TABLE cumples ADD COLUMN ideas TEXT', 'migrar-cumples-ideas');
  }
  // Cumpleaños repetido (la misma persona cargada dos veces): apunta al que queda.
  if (!colCumples.rows.some((c) => c.name === 'duplicado_de')) {
    await dbExecute('ALTER TABLE cumples ADD COLUMN duplicado_de INTEGER', 'migrar-cumples-duplicado');
  }
  if (!colCumples.rows.some((c) => c.name === 'auto_oculto')) {
    await dbExecute('ALTER TABLE cumples ADD COLUMN auto_oculto INTEGER DEFAULT 0', 'migrar-cumples-auto');
  }
  // Veces que el análisis de un mensaje falló: tras varios intentos se abandona
  // en vez de reintentarlo (y gastar Gemini) en cada digest para siempre.
  if (!columnas.rows.some(c => c.name === 'intentos')) {
    await dbExecute('ALTER TABLE mensajes ADD COLUMN intentos INTEGER DEFAULT 0', 'migrar-intentos');
  }

  // El botón de prueba viejo guardaba un mensaje falso ("Tester") que después
  // aparecía en los resúmenes. Ya no lo hace; se limpian los que quedaron.
  try {
    await dbExecute(`DELETE FROM mensajes WHERE chat_id = 'test@c.us'`, 'limpiar-prueba');
  } catch (err) {
    console.warn(`[DB] No se pudieron limpiar mensajes de prueba:`, err.message);
  }

  // Crear índice único para deduplicación. Si ya hay duplicados de antes
  // del fix, borramos los repetidos (conservando el de menor id) y luego
  // creamos el índice. Idempotente: si el índice ya existe, no hace nada.
  try {
    await dbExecute(`
      DELETE FROM mensajes
      WHERE id NOT IN (
        SELECT MIN(id) FROM mensajes
        GROUP BY chat_id, COALESCE(remitente_id, ''), timestamp, cuerpo
      )
    `, 'dedup-delete');
    await dbExecute(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_mensajes_dedup
        ON mensajes (chat_id, remitente_id, timestamp, cuerpo)
    `, 'dedup-index');
  } catch (err) {
    console.warn(`[DB] No se pudo crear índice de deduplicación:`, err.message);
  }

  console.log(`[DB] Conectado a Turso y tablas listas`);
}

async function guardarMensaje({ chatId, chatNombre, remitente, remitenteId, cuerpo, timestamp, esVip, tieneKeyword, esPropio = false, soloCumples = false }) {
  try {
    // soloCumples: mensaje de un chat no monitoreado que habla de un cumpleaños.
    // Se guarda ya leído: no entra al análisis, solo a la búsqueda de cumpleaños.
    const result = await dbExecute({
      sql: `INSERT OR IGNORE INTO mensajes (chat_id, chat_nombre, remitente, remitente_id, cuerpo, timestamp, es_vip, tiene_keyword, es_propio, procesado)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [chatId, chatNombre ?? null, remitente ?? null, remitenteId ?? null, cuerpo, timestamp, esVip ? 1 : 0, tieneKeyword ? 1 : 0, esPropio ? 1 : 0, soloCumples ? 1 : 0],
    }, 'guardarMensaje');
    return result.rowsAffected > 0;
  } catch (err) {
    console.error(`[DB] Error al guardar mensaje de ${chatId}:`, err.message);
    return false;
  }
}

/**
 * Mensajes pendientes de analizar + hasta `contexto` mensajes ya procesados
 * (últimos 7 días) de cada chat con novedades, marcados solo_contexto. El
 * contexto ayuda a entender respuestas, pero cada mensaje extra es tamaño de
 * prompt y, pasado el lote de 25, una llamada más a Gemini.
 */
async function obtenerMensajesSinProcesar({ contexto = 12 } = {}) {
  try {
    const result = await db.execute({
      sql: `SELECT *, CASE WHEN procesado = 1 THEN 1 ELSE 0 END AS solo_contexto
       FROM mensajes WHERE procesado = 0 OR
       id IN (SELECT id FROM (
         SELECT id, ROW_NUMBER() OVER (PARTITION BY chat_id ORDER BY timestamp DESC, id DESC) AS posicion
         FROM mensajes WHERE procesado = 1 AND timestamp >= unixepoch() - 7 * 86400
         AND chat_id IN (SELECT DISTINCT chat_id FROM mensajes WHERE procesado = 0)
       ) WHERE posicion <= ?)
       ORDER BY timestamp ASC`,
      args: [Math.max(0, Number(contexto) || 0)],
    });
    return result.rows;
  } catch (err) {
    console.error(`[DB] Error al leer mensajes sin procesar:`, err.message);
    return [];
  }
}

async function obtenerMensajesDesde(timestampDesde) {
  try {
    const result = await db.execute({
      sql: `SELECT * FROM mensajes WHERE timestamp >= ? ORDER BY timestamp ASC`,
      args: [timestampDesde],
    });
    return result.rows;
  } catch (err) {
    console.error(`[DB] Error al leer mensajes desde ${timestampDesde}:`, err.message);
    return [];
  }
}

/**
 * Chats individuales donde el último mensaje es de la otra persona y JO no
 * respondió después. El último mensaje tiene que caer dentro de los últimos
 * `dias` días y tener al menos `horasMin` horas, para no marcar una charla que
 * está en curso. Devuelve [{ chat_id, ts_ult, mensajes }] con los últimos
 * `maxMensajes` mensajes de cada chat (de los dos lados, en orden) como
 * contexto, o null si falla la consulta.
 * Depende de es_propio, que se guarda desde el 16/9/2026: antes de esa fecha no
 * hay respuestas propias guardadas y todo parecería "sin responder".
 */
async function obtenerChatsSinResponder({ dias = 7, horasMin = 3, maxChats = 30, maxMensajes = 8, excluir = [], ultimoMio = false } = {}) {
  try {
    const ahora = Math.floor(Date.now() / 1000);
    const excl = excluir.filter(Boolean);
    // ultimoMio=false: te escribieron y no contestaste. ultimoMio=true: escribiste
    // vos y la otra persona no contestó.
    const candidatos = await dbExecute({
      sql: `SELECT chat_id, MAX(timestamp) AS ts_ult,
                   MAX(CASE WHEN es_propio = 1 THEN timestamp END) AS ts_propio,
                   MAX(CASE WHEN es_propio = 0 THEN timestamp END) AS ts_ajeno
            FROM mensajes
            WHERE (chat_id LIKE '%@s.whatsapp.net' OR chat_id LIKE '%@lid')
              ${excl.length ? `AND chat_id NOT IN (${excl.map(() => '?').join(', ')})` : ''}
            GROUP BY chat_id
            HAVING ts_ult >= ? AND ts_ult <= ? AND ${ultimoMio ? '(ts_ajeno IS NULL OR ts_ajeno < ts_ult) AND ts_propio = ts_ult' : '(ts_propio IS NULL OR ts_propio < ts_ult)'}
            ORDER BY ts_ult DESC
            LIMIT ?`,
      args: [...excl, ahora - dias * 86400, ahora - horasMin * 3600, maxChats],
    }, 'chatsSinResponder');
    if (!candidatos.rows.length) return [];

    const ids = candidatos.rows.map((r) => r.chat_id);
    const mensajes = await dbExecute({
      sql: `SELECT chat_id, chat_nombre, remitente, es_propio, cuerpo, timestamp FROM (
              SELECT chat_id, chat_nombre, remitente, es_propio, cuerpo, timestamp,
                     ROW_NUMBER() OVER (PARTITION BY chat_id ORDER BY timestamp DESC, id DESC) AS pos
              FROM mensajes WHERE chat_id IN (${ids.map(() => '?').join(', ')})
            ) WHERE pos <= ? ORDER BY timestamp ASC`,
      args: [...ids, maxMensajes],
    }, 'chatsSinResponder-mensajes');

    const porChat = new Map(candidatos.rows.map((r) => [r.chat_id, { chat_id: r.chat_id, ts_ult: Number(r.ts_ult), mensajes: [] }]));
    for (const m of mensajes.rows) porChat.get(m.chat_id)?.mensajes.push(m);
    return [...porChat.values()];
  } catch (err) {
    console.error(`[DB] Error buscando chats sin responder:`, err.message);
    return null;
  }
}

async function marcarProcesados(ids) {
  if (!ids.length) return;
  try {
    const placeholders = ids.map(() => '?').join(', ');
    await db.execute({
      sql: `UPDATE mensajes SET procesado = 1 WHERE id IN (${placeholders})`,
      args: ids,
    });
  } catch (err) {
    console.error(`[DB] Error al marcar mensajes como procesados:`, err.message);
  }
}

/**
 * Devuelve chats distintos con mensajes en los últimos `dias` días,
 * ordenados por cantidad DESC. Array de { chat_id, chat_nombre, cantidad }.
 */
async function obtenerChatsDistintos(dias = 30) {
  try {
    const desde = Math.floor(Date.now() / 1000) - dias * 86400;
    const result = await db.execute({
      sql: `SELECT chat_id, chat_nombre, COUNT(*) as cantidad
            FROM mensajes
            WHERE timestamp >= ?
            GROUP BY chat_id, chat_nombre
            ORDER BY cantidad DESC`,
      args: [desde],
    });
    return result.rows;
  } catch (err) {
    console.error(`[DB] Error al obtener chats distintos:`, err.message);
    return [];
  }
}

/**
 * Último nombre conocido de un chat, sacado de los mensajes ya guardados.
 * Se usa como fallback cuando groupMetadata falla al reconectar: sin nombre,
 * el filtro de grupos monitoreados descartaba el mensaje en silencio.
 */
async function obtenerNombreChatConocido(chatId, excluir = null) {
  try {
    const result = await db.execute({
      sql: `SELECT chat_nombre FROM mensajes
            WHERE chat_id = ? AND chat_nombre IS NOT NULL AND chat_nombre != COALESCE(?, '')
            ORDER BY id DESC LIMIT 1`,
      args: [chatId, excluir],
    });
    return result.rows[0]?.chat_nombre || null;
  } catch (err) {
    console.error(`[DB] Error buscando nombre conocido de ${chatId}:`, err.message);
    return null;
  }
}

/**
 * Guarda o actualiza un contacto (jid → nombre amigable).
 * Solo actualiza si el nuevo nombre no es vacío.
 */
/**
 * Suma un intento fallido a mensajes cuyo análisis falló. Los que llegan a
 * `maximo` se dan por procesados (no se reintentan más). Devuelve cuántos se
 * abandonaron.
 */
async function registrarFallos(ids, maximo = 3) {
  if (!ids.length) return 0;
  try {
    const ph = ids.map(() => '?').join(', ');
    await dbExecute({ sql: `UPDATE mensajes SET intentos = COALESCE(intentos, 0) + 1 WHERE id IN (${ph})`, args: ids }, 'registrarFallos');
    const r = await dbExecute({
      sql: `UPDATE mensajes SET procesado = 1 WHERE id IN (${ph}) AND intentos >= ? AND procesado = 0`,
      args: [...ids, maximo],
    }, 'abandonarFallidos');
    return r.rowsAffected || 0;
  } catch (err) {
    console.error(`[DB] Error registrando fallos de análisis:`, err.message);
    return 0;
  }
}

/** Cantidad de mensajes guardados que todavía no entraron en un resumen. */
async function contarPendientes() {
  try {
    const r = await db.execute(`SELECT COUNT(*) AS n FROM mensajes WHERE procesado = 0`);
    return Number(r.rows[0]?.n || 0);
  } catch (err) {
    console.error(`[DB] Error contando pendientes:`, err.message);
    return null;
  }
}

/** Ajuste persistente (JSON) guardado en Turso, o null si no existe o falla. */
async function obtenerAjuste(clave) {
  try {
    const r = await dbExecute({ sql: `SELECT valor FROM ajustes WHERE clave = ?`, args: [clave] }, `ajuste ${clave}`);
    return r.rows[0] ? JSON.parse(r.rows[0].valor) : null;
  } catch (err) {
    console.error(`[DB] Error leyendo ajuste ${clave}:`, err.message);
    return null;
  }
}

async function guardarAjuste(clave, valor) {
  try {
    await dbExecute({
      sql: `INSERT INTO ajustes (clave, valor, updated_at) VALUES (?, ?, unixepoch())
            ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, updated_at = unixepoch()`,
      args: [clave, JSON.stringify(valor)],
    }, `guardar ajuste ${clave}`);
    return true;
  } catch (err) {
    console.error(`[DB] Error guardando ajuste ${clave}:`, err.message);
    return false;
  }
}

/** Último reporte de un tipo (ej. 'digest'), o null. */
async function ultimoReporte(tipo) {
  try {
    const r = await db.execute({
      sql: `SELECT id, tipo, n_mensajes, n_temas, creado_en FROM reportes WHERE tipo = ? ORDER BY creado_en DESC, id DESC LIMIT 1`,
      args: [tipo],
    });
    return r.rows[0] || null;
  } catch (err) {
    console.error(`[DB] Error leyendo último reporte:`, err.message);
    return null;
  }
}

async function guardarContacto(jid, nombre, agenda = null) {
  if (!jid || (!nombre && !agenda)) return;
  try {
    // El nombre de la agenda nunca se pisa con el del perfil (pushName).
    await db.execute({
      sql: `INSERT INTO contactos (jid, nombre, agenda, updated_at) VALUES (?, ?, ?, unixepoch())
            ON CONFLICT(jid) DO UPDATE SET nombre = COALESCE(excluded.nombre, nombre), agenda = COALESCE(excluded.agenda, agenda), updated_at = unixepoch()`,
      args: [jid, nombre || agenda, agenda || null],
    });
  } catch (err) {
    console.error(`[DB] Error guardando contacto ${jid}:`, err.message);
  }
}

/**
 * Devuelve un Map<jid, nombre> con todos los contactos guardados.
 */
async function obtenerContactos() {
  try {
    // Primero el nombre de tu agenda; si no está, el del perfil.
    const result = await db.execute(`SELECT jid, COALESCE(NULLIF(agenda, ''), nombre) AS nombre FROM contactos`);
    const mapa = new Map();
    for (const row of result.rows) mapa.set(row.jid, row.nombre);
    return mapa;
  } catch (err) {
    console.error(`[DB] Error leyendo contactos:`, err.message);
    return new Map();
  }
}

/**
 * Guarda un reporte enviado (digest o resumen a demanda) para poder auditarlo
 * después desde /reportes. No falla el flujo si la inserción falla.
 */
async function guardarReporte(tipo, contenido, nMensajes = 0, nTemas = 0) {
  try {
    const r = await db.execute({
      sql: `INSERT INTO reportes (tipo, contenido, n_mensajes, n_temas) VALUES (?, ?, ?, ?)`,
      args: [tipo ?? null, contenido, nMensajes, nTemas],
    });
    // id del reporte: el digest lo usa para linkear al detalle completo
    return r?.lastInsertRowid != null ? Number(r.lastInsertRowid) : null;
  } catch (err) {
    console.error(`[DB] Error guardando reporte:`, err.message);
    return null;
  }
}

/**
 * Devuelve un reporte por id, o null si no existe o falla la consulta.
 */
async function obtenerReporte(id) {
  try {
    const result = await db.execute({
      sql: `SELECT id, tipo, contenido, n_mensajes, n_temas, creado_en FROM reportes WHERE id = ?`,
      args: [id],
    });
    return result.rows[0] || null;
  } catch (err) {
    console.error(`[DB] Error leyendo reporte ${id}:`, err.message);
    return null;
  }
}

/**
 * Devuelve los últimos `limite` reportes, más recientes primero.
 */
async function obtenerReportes(limite = 20) {
  try {
    const result = await db.execute({
      sql: `SELECT id, tipo, contenido, n_mensajes, n_temas, creado_en
            FROM reportes ORDER BY creado_en DESC LIMIT ?`,
      args: [limite],
    });
    return result.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo reportes:`, err.message);
    return [];
  }
}

// Auth state para Baileys persistido en Turso.
// Permite que la sesión sobreviva reinicios del contenedor sin re-escanear QR.
async function useTursoAuthState() {
  const writeData = async (key, value) => {
    await dbExecute({
      sql: `INSERT INTO wa_auth (key, value, updated_at) VALUES (?, ?, unixepoch())
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = unixepoch()`,
      args: [key, JSON.stringify(value, BufferJSON.replacer)],
    }, `writeData ${key}`);
  };

  const readData = async (key) => {
    const result = await dbExecute({
      sql: `SELECT value FROM wa_auth WHERE key = ?`,
      args: [key],
    }, `readData ${key}`);
    if (!result.rows[0]) return null;
    return JSON.parse(result.rows[0].value, BufferJSON.reviver);
  };

  const removeData = async (key) => {
    await dbExecute({ sql: `DELETE FROM wa_auth WHERE key = ?`, args: [key] }, `removeData ${key}`);
  };

  const creds = (await readData('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          try {
            await Promise.all(ids.map(async (id) => {
              let value = await readData(`${type}-${id}`);
              if (value && type === 'app-state-sync-key') {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              if (value) data[id] = value;
            }));
          } catch (err) {
            // Nunca dejar que un hipo de Turso propague desde un handler de
            // Baileys y crashee el proceso. Devolvemos lo que se pudo leer.
            console.error(`[DB] Error leyendo keys (${type}):`, err.message);
          }
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              const key = `${category}-${id}`;
              tasks.push(value ? writeData(key, value) : removeData(key));
            }
          }
          try {
            await Promise.all(tasks);
          } catch (err) {
            console.error(`[DB] Error guardando keys (se reintentará en el próximo update):`, err.message);
          }
        },
      },
    },
    // saveCreds jamás debe tirar: se dispara desde el evento 'creds.update' de
    // Baileys, y una excepción sin capturar ahí mataba el proceso entero cuando
    // Turso devolvía 502. Si falla, se logea y se reintenta en el próximo update.
    saveCreds: async () => {
      try {
        await writeData('creds', creds);
      } catch (err) {
        console.error(`[DB] No se pudieron guardar creds (se reintentará en el próximo update):`, err.message);
      }
    },
  };
}

async function limpiarAuth() {
  try {
    await db.execute(`DELETE FROM wa_auth`);
    console.log(`[DB] Auth state borrado — próximo arranque pedirá QR`);
  } catch (err) {
    console.error(`[DB] Error al limpiar auth:`, err.message);
  }
}

// ── Pendientes persistentes ─────────────────────────────────────────────────
// Lista única de cosas para resolver (de WhatsApp, Gmail, chats sin responder y
// recordatorios propios). Cada ítem tiene una clave estable para no duplicarse
// entre digests; un ítem cerrado no se reabre aunque el análisis lo vuelva a ver.

/**
 * Crea o actualiza un pendiente por su clave. Si ya existe y está abierto,
 * actualiza título, origen y fecha (la fecha solo si viene una). Si está
 * cerrado no lo toca. Devuelve { id, nuevo } o null si falla.
 */
/** Cambia solo el título de un pendiente (acortar los largos). */
async function actualizarTituloPendiente(id, titulo) {
  try {
    await dbExecute({ sql: `UPDATE pendientes SET titulo = ? WHERE id = ?`, args: [String(titulo).slice(0, 120), Number(id)] }, 'actualizar-titulo-pendiente');
    return true;
  } catch (err) {
    console.error(`[DB] Error actualizando título:`, err.message);
    return false;
  }
}

async function guardarPendiente({ clave, tipo, titulo, origen = null, fuente = null, ref = null, fecha_limite = null, cita = null }) {
  if (!clave || !titulo) return null;
  try {
    const previo = await dbExecute({ sql: `SELECT id, estado FROM pendientes WHERE clave = ?`, args: [clave] }, 'pendiente-previo');
    const fila = previo.rows[0];
    if (fila) {
      if (fila.estado === 'abierto') {
        await dbExecute({
          sql: `UPDATE pendientes SET titulo = ?, origen = COALESCE(?, origen), fecha_limite = COALESCE(?, fecha_limite), tipo = COALESCE(?, tipo), cita = COALESCE(?, cita), actualizado_en = unixepoch() WHERE id = ?`,
          args: [titulo, origen, fecha_limite, tipo, cita, fila.id],
        }, 'pendiente-actualizar');
      }
      return { id: Number(fila.id), nuevo: false };
    }
    const r = await dbExecute({
      sql: `INSERT INTO pendientes (clave, tipo, titulo, origen, fuente, ref, fecha_limite, cita) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [clave, tipo ?? null, titulo, origen, fuente, ref, fecha_limite, cita],
    }, 'pendiente-insertar');
    return { id: Number(r.lastInsertRowid), nuevo: true };
  } catch (err) {
    console.error(`[DB] Error guardando pendiente:`, err.message);
    return null;
  }
}

/** Pendientes abiertos, o los de un estado dado. [] si falla. */
async function obtenerPendientes({ estado = 'abierto', limite = 200 } = {}) {
  try {
    const r = await dbExecute({
      sql: estado === 'todos'
        ? `SELECT * FROM pendientes ORDER BY COALESCE(cerrado_en, actualizado_en) DESC LIMIT ?`
        : `SELECT * FROM pendientes WHERE estado = ? ORDER BY id ASC LIMIT ?`,
      args: estado === 'todos' ? [limite] : [estado, limite],
    }, 'pendientes');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo pendientes:`, err.message);
    return [];
  }
}

/** Pendientes cerrados recientemente (para el panel). */
async function obtenerPendientesCerrados(dias = 14, limite = 50) {
  try {
    const r = await dbExecute({
      sql: `SELECT * FROM pendientes WHERE estado NOT IN ('abierto', 'ignorado') AND cerrado_en >= unixepoch() - ? ORDER BY cerrado_en DESC LIMIT ?`,
      args: [dias * 86400, limite],
    }, 'pendientes-cerrados');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo pendientes cerrados:`, err.message);
    return [];
  }
}

/** Pendientes (en cualquier estado) con alguna de estas claves. */
async function obtenerPendientesPorClaves(claves) {
  const lista = (claves || []).filter(Boolean);
  if (!lista.length) return [];
  try {
    const r = await dbExecute({ sql: `SELECT * FROM pendientes WHERE clave IN (${lista.map(() => '?').join(', ')})`, args: lista }, 'pendientes-claves');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error buscando pendientes por clave:`, err.message);
    return [];
  }
}

/**
 * Recordatorios abiertos con hora ("YYYY-MM-DD HH:MM") que ya llegaron y no se
 * avisaron. `ahora` en el mismo formato, hora de Argentina. Los de más de un
 * día de atraso no se avisan (el resumen ya los muestra como vencidos).
 */
async function obtenerRecordatoriosParaAvisar(ahora) {
  try {
    const r = await dbExecute({
      sql: `SELECT * FROM pendientes WHERE estado = 'abierto' AND avisado_en IS NULL AND length(fecha_limite) = 16
            AND fecha_limite <= ? AND fecha_limite >= ? ORDER BY fecha_limite`,
      args: [ahora, `${new Date(Date.parse(`${ahora.slice(0, 10)}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)}${ahora.slice(10)}`],
    }, 'recordatorios');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo recordatorios:`, err.message);
    return [];
  }
}

async function marcarRecordatorioAvisado(id) {
  try {
    await dbExecute({ sql: `UPDATE pendientes SET avisado_en = unixepoch() WHERE id = ?`, args: [Number(id)] }, 'recordatorio-avisado');
  } catch (err) {
    console.error(`[DB] Error marcando recordatorio:`, err.message);
  }
}

/**
 * Cierra pendientes abiertos por id. estado: hecho | descartado | vencido.
 * Devuelve las filas cerradas (para confirmar qué se cerró).
 */
async function cerrarPendientes(ids, estado = 'hecho') {
  const lista = (ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!lista.length) return [];
  try {
    const ph = lista.map(() => '?').join(', ');
    const filas = await dbExecute({ sql: `SELECT * FROM pendientes WHERE id IN (${ph}) AND estado = 'abierto'`, args: lista }, 'cerrar-leer');
    if (!filas.rows.length) return [];
    await dbExecute({
      sql: `UPDATE pendientes SET estado = ?, cerrado_en = unixepoch(), actualizado_en = unixepoch() WHERE id IN (${ph}) AND estado = 'abierto'`,
      args: [estado, ...lista],
    }, 'cerrar');
    return filas.rows;
  } catch (err) {
    console.error(`[DB] Error cerrando pendientes:`, err.message);
    return [];
  }
}

/** Cierra pendientes abiertos por clave (el análisis vio que se resolvieron). */
async function cerrarPendientesPorClave(claves, estado = 'hecho') {
  const lista = (claves || []).filter(Boolean);
  if (!lista.length) return 0;
  try {
    const ph = lista.map(() => '?').join(', ');
    const r = await dbExecute({
      sql: `UPDATE pendientes SET estado = ?, cerrado_en = unixepoch(), actualizado_en = unixepoch() WHERE clave IN (${ph}) AND estado = 'abierto'`,
      args: [estado, ...lista],
    }, 'cerrar-clave');
    return r.rowsAffected || 0;
  } catch (err) {
    console.error(`[DB] Error cerrando pendientes por clave:`, err.message);
    return 0;
  }
}

/** Cambia la fecha de un pendiente abierto. Devuelve la fila o null. */
async function posponerPendiente(id, fecha) {
  try {
    const r = await dbExecute({
      sql: `UPDATE pendientes SET fecha_limite = ?, avisado_en = NULL, actualizado_en = unixepoch() WHERE id = ? AND estado = 'abierto'`,
      args: [fecha, Number(id)],
    }, 'posponer');
    if (!r.rowsAffected) return null;
    const f = await dbExecute({ sql: `SELECT * FROM pendientes WHERE id = ?`, args: [Number(id)] }, 'posponer-leer');
    return f.rows[0] || null;
  } catch (err) {
    console.error(`[DB] Error posponiendo pendiente:`, err.message);
    return null;
  }
}

/** Reabre un pendiente cerrado (deshacer desde el panel). */
async function reabrirPendiente(id) {
  try {
    const r = await dbExecute({
      sql: `UPDATE pendientes SET estado = 'abierto', cerrado_en = NULL, actualizado_en = unixepoch() WHERE id = ? AND estado != 'abierto'`,
      args: [Number(id)],
    }, 'reabrir');
    return (r.rowsAffected || 0) > 0;
  } catch (err) {
    console.error(`[DB] Error reabriendo pendiente:`, err.message);
    return false;
  }
}

/**
 * Chats sin responder: cierra los abiertos de esa fuente que ya no figuran en
 * la lista actual (JO contestó o el chat dejó de esperar respuesta).
 */
async function cerrarSinResponderSalvo(clavesVigentes, fuente = 'sin_responder') {
  try {
    const vig = (clavesVigentes || []).filter(Boolean);
    const r = await dbExecute({
      sql: `UPDATE pendientes SET estado = 'hecho', cerrado_en = unixepoch(), actualizado_en = unixepoch()
            WHERE fuente = ? AND estado = 'abierto'${vig.length ? ` AND clave NOT IN (${vig.map(() => '?').join(', ')})` : ''}`,
      args: [fuente, ...vig],
    }, 'sin-responder-cerrar');
    return r.rowsAffected || 0;
  } catch (err) {
    console.error(`[DB] Error cerrando chats ya respondidos:`, err.message);
    return 0;
  }
}

/**
 * Limpieza: eventos cuya fecha ya pasó → 'pasado'; pendientes sin fecha que
 * nadie tocó en `diasSinFecha` días → 'vencido'. Devuelve cuántos cerró.
 */
async function vencerPendientes(hoy, diasSinFecha = 21) {
  try {
    const a = await dbExecute({
      sql: `UPDATE pendientes SET estado = 'pasado', cerrado_en = unixepoch() WHERE estado = 'abierto' AND tipo = 'evento' AND fecha_limite IS NOT NULL AND substr(fecha_limite, 1, 10) < ?`,
      args: [hoy],
    }, 'vencer-eventos');
    const b = await dbExecute({
      sql: `UPDATE pendientes SET estado = 'vencido', cerrado_en = unixepoch() WHERE estado = 'abierto' AND fecha_limite IS NULL AND actualizado_en < unixepoch() - ?`,
      args: [diasSinFecha * 86400],
    }, 'vencer-viejos');
    return (a.rowsAffected || 0) + (b.rowsAffected || 0);
  } catch (err) {
    console.error(`[DB] Error venciendo pendientes:`, err.message);
    return 0;
  }
}

// ── Cumpleaños ──────────────────────────────────────────────────────────────
// interesa: 1 = te importa, 0 = no (no se muestra nunca), NULL = sin marcar.

/**
 * Crea o actualiza un cumpleaños por clave. Nunca pisa `interesa` (lo que JO ya
 * marcó). Devuelve { id, nuevo } o null.
 */
async function guardarCumple({ clave, nombre, dia, mes, anio = null, fuente = null, nota = null, interesa = null }) {
  if (!clave || !nombre || !dia || !mes) return null;
  try {
    const previo = await dbExecute({ sql: `SELECT id FROM cumples WHERE clave = ?`, args: [clave] }, 'cumple-previo');
    if (previo.rows[0]) {
      await dbExecute({
        sql: `UPDATE cumples SET nombre = ?, dia = ?, mes = ?, anio = COALESCE(?, anio) WHERE id = ?`,
        args: [nombre, dia, mes, anio, previo.rows[0].id],
      }, 'cumple-actualizar');
      return { id: Number(previo.rows[0].id), nuevo: false };
    }
    const r = await dbExecute({
      sql: `INSERT INTO cumples (clave, nombre, dia, mes, anio, fuente, nota, interesa) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [clave, nombre, dia, mes, anio, fuente, nota, interesa],
    }, 'cumple-insertar');
    return { id: Number(r.lastInsertRowid), nuevo: true };
  } catch (err) {
    console.error(`[DB] Error guardando cumpleaños:`, err.message);
    return null;
  }
}

async function obtenerCumples({ incluirDuplicados = false } = {}) {
  try {
    // Los repetidos (duplicado_de) no se muestran ni se cuentan en ningún lado.
    const r = await dbExecute(`SELECT * FROM cumples ${incluirDuplicados ? '' : 'WHERE duplicado_de IS NULL'} ORDER BY mes, dia, nombre`, 'cumples');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo cumpleaños:`, err.message);
    return [];
  }
}

/** Marca cumpleaños como de interés (1), no (0) o sin marcar (null). Devuelve las filas tocadas. */
async function marcarCumples(ids, interesa) {
  const lista = (ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!lista.length) return [];
  try {
    const ph = lista.map(() => '?').join(', ');
    // Una decisión tuya deja de ser «oculto por la limpieza automática».
    await dbExecute({ sql: `UPDATE cumples SET interesa = ?, auto_oculto = 0 WHERE id IN (${ph})`, args: [interesa, ...lista] }, 'marcar-cumples');
    const r = await dbExecute({ sql: `SELECT * FROM cumples WHERE id IN (${ph})`, args: lista }, 'marcar-cumples-leer');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error marcando cumpleaños:`, err.message);
    return [];
  }
}

/** Marca como "sugerido" (aparece en tus chats de WhatsApp) los ids dados. */
async function sugerirCumples(ids) {
  const lista = (ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!lista.length) return 0;
  try {
    const r = await dbExecute({ sql: `UPDATE cumples SET sugerido = 1 WHERE sugerido = 0 AND id IN (${lista.map(() => '?').join(', ')})`, args: lista }, 'sugerir-cumples');
    return r.rowsAffected || 0;
  } catch (err) {
    console.error(`[DB] Error sugiriendo cumpleaños:`, err.message);
    return 0;
  }
}

/**
 * Mensajes que hablan de cumpleaños, desde `desdeId` (exclusivo), para detectar
 * cumpleaños que JO no tiene agendados. Filtro barato por palabra clave en SQL.
 */
// Palabras con las que se habla de un cumpleaños o se saluda por uno. Amplia a
// propósito: Gemini descarta lo que no sea; lo que no entra acá no se ve nunca.
const PALABRAS_CUMPLE = ['cumple', 'cumpla', 'birthday', 'bday', 'hbd', 'felices % años', 'feliz dia', 'feliz día', 'felicidades', 'felicitaciones', 'vuelta al sol', 'añito', '🎂', '🥳', 'que lo pases', 'que la pases', 'feliz feliz'];
const FILTRO_CUMPLE_SQL = PALABRAS_CUMPLE.map((p) => `lower(cuerpo) LIKE '%${p}%'`).join(' OR ');
const REGEX_CUMPLE = /cumple|cumpla|birthday|b-?day|hbd|felices .* años|feliz d[ií]a|felicidades|felicitaciones|vuelta al sol|añito|🎂|🥳|que l[oa] pases|feliz feliz/i;

async function obtenerMensajesCumple(desdeId = 0, limite = 80) {
  try {
    const r = await dbExecute({
      sql: `SELECT id, chat_id, chat_nombre, remitente, remitente_id, es_propio, cuerpo, timestamp FROM mensajes
            WHERE id > ? AND (${FILTRO_CUMPLE_SQL})
            ORDER BY id ASC LIMIT ?`,
      args: [Number(desdeId) || 0, limite],
    }, 'mensajes-cumple');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error buscando mensajes de cumpleaños:`, err.message);
    return [];
  }
}

/** jid → última vez que JO escribió en ese chat individual (para sugerir cumples). */
async function obtenerChatsConRespuestaPropia(dias = 365) {
  try {
    const r = await dbExecute({
      sql: `SELECT chat_id, MAX(timestamp) AS ts FROM mensajes WHERE es_propio = 1 AND chat_id NOT LIKE '%@g.us' AND timestamp >= unixepoch() - ? GROUP BY chat_id`,
      args: [dias * 86400],
    }, 'chats-propios');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo chats propios:`, err.message);
    return [];
  }
}

// ── Gmail y Google Calendar (llegan por /ingesta desde Apps Script) ─────────

/** Guarda correos nuevos (ignora los ya vistos). Devuelve cuántos eran nuevos. */
async function guardarCorreos(correos) {
  let nuevos = 0;
  for (const c of correos || []) {
    if (!c?.id) continue;
    try {
      const r = await dbExecute({
        sql: `INSERT OR IGNORE INTO correos (gmail_id, de, asunto, fecha, texto) VALUES (?, ?, ?, ?, ?)`,
        args: [String(c.id), String(c.de || '').slice(0, 200), String(c.asunto || '').slice(0, 300), Number(c.fecha) || Math.floor(Date.now() / 1000), String(c.texto || '').slice(0, 2500)],
      }, 'guardar-correo');
      nuevos += r.rowsAffected || 0;
    } catch (err) {
      console.error(`[DB] Error guardando correo:`, err.message);
    }
  }
  return nuevos;
}

async function obtenerCorreosSinProcesar(limite = 40) {
  try {
    const r = await dbExecute({ sql: `SELECT * FROM correos WHERE procesado = 0 ORDER BY fecha ASC LIMIT ?`, args: [limite] }, 'correos');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo correos:`, err.message);
    return [];
  }
}

/** Marca correos procesados; los fallidos suman un intento y tras `maximo` se abandonan. */
async function marcarCorreos(ids, { fallo = false, maximo = 3 } = {}) {
  const lista = (ids || []).map(String).filter(Boolean);
  if (!lista.length) return;
  const ph = lista.map(() => '?').join(', ');
  try {
    if (fallo) {
      await dbExecute({ sql: `UPDATE correos SET intentos = intentos + 1, procesado = CASE WHEN intentos + 1 >= ? THEN 1 ELSE 0 END WHERE gmail_id IN (${ph})`, args: [maximo, ...lista] }, 'correos-fallo');
    } else {
      await dbExecute({ sql: `UPDATE correos SET procesado = 1 WHERE gmail_id IN (${ph})`, args: lista }, 'correos-ok');
    }
  } catch (err) {
    console.error(`[DB] Error marcando correos:`, err.message);
  }
}

/**
 * Reemplaza la agenda de una fuente ('google' = Apps Script, 'iphone' = Atajo)
 * con la lista recibida (próximos días). Las otras fuentes no se tocan.
 */
async function reemplazarAgendaGoogle(eventos, fuente = 'google') {
  try {
    await dbExecute({ sql: `DELETE FROM agenda_google WHERE COALESCE(fuente, 'google') = ?`, args: [fuente] }, 'agenda-borrar');
    for (const e of eventos || []) {
      if (!e?.id || !e.inicio) continue;
      await dbExecute({
        sql: `INSERT OR REPLACE INTO agenda_google (id, titulo, inicio, todo_el_dia, lugar, fuente) VALUES (?, ?, ?, ?, ?, ?)`,
        args: [String(e.id), String(e.titulo || '(sin título)').slice(0, 200), String(e.inicio).slice(0, 16), e.todo_el_dia ? 1 : 0, e.lugar ? String(e.lugar).slice(0, 150) : null, fuente],
      }, 'agenda-insertar');
    }
    return true;
  } catch (err) {
    console.error(`[DB] Error guardando agenda de Google:`, err.message);
    return false;
  }
}

async function obtenerAgendaGoogle() {
  try {
    const r = await dbExecute(`SELECT * FROM agenda_google ORDER BY inicio ASC`, 'agenda');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo agenda de Google:`, err.message);
    return [];
  }
}

/**
 * Mensajes de los últimos `dias` días que contienen alguna de las palabras
 * (sin distinguir mayúsculas), para responder preguntas de JO sobre sus chats.
 */
async function buscarMensajes(palabras, { dias = 30, limite = 80 } = {}) {
  const lista = (palabras || []).map((p) => String(p).trim().toLowerCase()).filter((p) => p.length >= 3).slice(0, 6);
  if (!lista.length) return [];
  try {
    const r = await dbExecute({
      sql: `SELECT id, chat_nombre, remitente, es_propio, cuerpo, timestamp FROM mensajes
            WHERE timestamp >= unixepoch() - ? AND (${lista.map(() => 'lower(cuerpo) LIKE ?').join(' OR ')})
            ORDER BY timestamp DESC LIMIT ?`,
      args: [dias * 86400, ...lista.map((p) => `%${p}%`), limite],
    }, 'buscar-mensajes');
    return r.rows.reverse();
  } catch (err) {
    console.error(`[DB] Error buscando mensajes:`, err.message);
    return [];
  }
}

// ── Analítica (pestaña Análisis de la app) ──────────────────────────────────

/** Pendientes que importan para un período: abiertos, o creados/cerrados desde `desde`. */
async function obtenerPendientesParaAnalisis(desde) {
  try {
    const r = await dbExecute({
      sql: `SELECT id, tipo, fuente, estado, fecha_limite, creado_en, cerrado_en FROM pendientes
            WHERE estado = 'abierto' OR creado_en >= ? OR cerrado_en >= ?`,
      args: [desde, desde],
    }, 'analisis-pendientes');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo pendientes para análisis:`, err.message);
    return [];
  }
}

/** Mensajes desde `desde` (solo lo necesario para contar), con tope de filas. */
async function obtenerActividad(desde, limite = 40000) {
  try {
    const r = await dbExecute({
      sql: `SELECT chat_id, chat_nombre, es_propio, timestamp FROM mensajes WHERE timestamp >= ? ORDER BY timestamp DESC LIMIT ?`,
      args: [desde, limite],
    }, 'analisis-actividad');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo actividad:`, err.message);
    return [];
  }
}

// ── Resúmenes por chat y por mail (pestaña Chats) ──────────────────────────

/** Guarda lo último que se habló en un chat: temas = [{ texto, relevancia, fecha, de, clase }]. */
async function guardarResumenChat({ chatId, nombre, tipo, temas }) {
  if (!chatId) return false;
  try {
    await dbExecute({
      sql: `INSERT INTO resumenes_chat (chat_id, nombre, tipo, temas, actualizado) VALUES (?, ?, ?, ?, unixepoch())
            ON CONFLICT(chat_id) DO UPDATE SET nombre = excluded.nombre, tipo = excluded.tipo, temas = excluded.temas, actualizado = unixepoch()`,
      args: [chatId, nombre || chatId, tipo, JSON.stringify(temas || [])],
    }, 'guardar-resumen-chat');
    return true;
  } catch (err) {
    console.error(`[DB] Error guardando resumen de chat:`, err.message);
    return false;
  }
}

/** Guarda los temas de un chat sin tocar la fecha de actualización (cerrar a mano). */
async function actualizarTemasChat(chatId, temas) {
  try {
    await dbExecute({ sql: `UPDATE resumenes_chat SET temas = ? WHERE chat_id = ?`, args: [JSON.stringify(temas || []), chatId] }, 'actualizar-temas-chat');
    return true;
  } catch (err) {
    console.error(`[DB] Error actualizando temas del chat:`, err.message);
    return false;
  }
}

async function obtenerResumenesChat(desde) {
  try {
    const r = await dbExecute({ sql: `SELECT * FROM resumenes_chat WHERE actualizado >= ? ORDER BY actualizado DESC LIMIT 80`, args: [desde] }, 'resumenes-chat');
    return r.rows.map((x) => ({ ...x, temas: (() => { try { return JSON.parse(x.temas || '[]'); } catch { return []; } })() }));
  } catch (err) {
    console.error(`[DB] Error leyendo resúmenes de chats:`, err.message);
    return [];
  }
}

/** Anota qué entendió Gemini de un correo (clase y una línea de resumen). */
async function anotarCorreo(gmailId, clase, resumen) {
  try {
    await dbExecute({ sql: `UPDATE correos SET clase = ?, resumen = ? WHERE gmail_id = ?`, args: [clase, resumen, String(gmailId)] }, 'anotar-correo');
  } catch (err) {
    console.error(`[DB] Error anotando correo:`, err.message);
  }
}

/** Correos recibidos desde `desde` que no son publicidad (para la pestaña Chats). */
async function obtenerCorreosRecientes(desde) {
  try {
    const r = await dbExecute({
      sql: `SELECT gmail_id, de, asunto, fecha, clase, resumen FROM correos WHERE fecha >= ? AND COALESCE(clase, '') != 'descartar' ORDER BY fecha DESC LIMIT 40`,
      args: [desde],
    }, 'correos-recientes');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error leyendo correos recientes:`, err.message);
    return [];
  }
}

/** Eventos de la agenda que JO marcó como resueltos u ocultos («fecha|título»). */
/** Vuelve a mostrar un evento oculto (deshacer). */
async function mostrarEvento(clave) {
  try {
    await dbExecute({ sql: `DELETE FROM agenda_oculta WHERE clave = ?`, args: [String(clave).slice(0, 200)] }, 'mostrar-evento');
    return true;
  } catch (err) {
    console.error(`[DB] Error mostrando evento:`, err.message);
    return false;
  }
}

/**
 * Vuelve a dejar sin leer los mensajes de las últimas `horas` (no los de
 * contexto viejo): sirve para que el análisis nuevo vea lo que el sistema
 * anterior ya había leído. Devuelve cuántos reabrió.
 */
async function reabrirMensajesRecientes(horas) {
  try {
    const r = await dbExecute({ sql: `UPDATE mensajes SET procesado = 0 WHERE procesado = 1 AND timestamp >= unixepoch() - ?`, args: [Math.round(horas * 3600)] }, 'reabrir-mensajes');
    return Number(r.rowsAffected) || 0;
  } catch (err) {
    console.error(`[DB] Error reabriendo mensajes:`, err.message);
    return 0;
  }
}

async function ocultarEvento(clave) {
  try {
    await dbExecute({ sql: `INSERT OR IGNORE INTO agenda_oculta (clave) VALUES (?)`, args: [String(clave).slice(0, 200)] }, 'ocultar-evento');
    return true;
  } catch (err) {
    console.error(`[DB] Error ocultando evento:`, err.message);
    return false;
  }
}

async function obtenerEventosOcultos() {
  try {
    const r = await dbExecute(`SELECT clave FROM agenda_oculta`, 'eventos-ocultos');
    return new Set(r.rows.map((x) => x.clave));
  } catch (err) {
    console.error(`[DB] Error leyendo eventos ocultos:`, err.message);
    return new Set();
  }
}

/** Oculta (interesa = 0) todos los cumpleaños sin marcar que no están en tus chats. */
async function ocultarCumplesSinChat() {
  try {
    const r = await dbExecute(`UPDATE cumples SET interesa = 0, auto_oculto = 1 WHERE interesa IS NULL AND COALESCE(sugerido, 0) = 0`, 'triage-cumples');
    return r.rowsAffected || 0;
  } catch (err) {
    console.error(`[DB] Error ocultando cumpleaños:`, err.message);
    return 0;
  }
}

/**
 * Chats individuales donde el nombre quedó mal: el de JO (cuando él escribió
 * primero, se guardaba su propio nombre) o vacío. Se corrige con el nombre de
 * la agenda o, si no hay, con el nombre de la otra persona en ese chat.
 */
async function repararNombresChats(yo) {
  try {
    const a = await dbExecute(`UPDATE mensajes SET chat_nombre = (SELECT COALESCE(NULLIF(c.agenda, ''), c.nombre) FROM contactos c WHERE c.jid = mensajes.chat_id)
      WHERE chat_id NOT LIKE '%@g.us' AND EXISTS (SELECT 1 FROM contactos c WHERE c.jid = mensajes.chat_id AND COALESCE(NULLIF(c.agenda, ''), c.nombre) IS NOT NULL)
      AND COALESCE(chat_nombre, '') != (SELECT COALESCE(NULLIF(c.agenda, ''), c.nombre) FROM contactos c WHERE c.jid = mensajes.chat_id)`, 'reparar-nombres-agenda');
    const b = await dbExecute({
      sql: `UPDATE mensajes SET chat_nombre = (SELECT m2.remitente FROM mensajes m2 WHERE m2.chat_id = mensajes.chat_id AND m2.es_propio = 0 AND m2.remitente IS NOT NULL AND m2.remitente != ? ORDER BY m2.id DESC LIMIT 1)
        WHERE chat_id NOT LIKE '%@g.us' AND (chat_nombre IS NULL OR chat_nombre = ?)
        AND EXISTS (SELECT 1 FROM mensajes m2 WHERE m2.chat_id = mensajes.chat_id AND m2.es_propio = 0 AND m2.remitente IS NOT NULL AND m2.remitente != ?)`,
      args: [yo, yo, yo],
    }, 'reparar-nombres-propios');
    return (Number(a.rowsAffected) || 0) + (Number(b.rowsAffected) || 0);
  } catch (err) {
    console.error(`[DB] Error reparando nombres de chats:`, err.message);
    return 0;
  }
}

/** Ideas de regalo de un cumpleaños. */
async function guardarIdeasCumple(id, texto) {
  try {
    await dbExecute({ sql: `UPDATE cumples SET ideas = ? WHERE id = ?`, args: [String(texto || '').slice(0, 600) || null, Number(id)] }, 'cumple-ideas');
    return true;
  } catch (err) {
    console.error(`[DB] Error guardando ideas:`, err.message);
    return false;
  }
}

/** Confirma (1) o deja por confirmar (null) un evento detectado en un chat. */
async function confirmarPendiente(id, valor = 1) {
  try {
    const r = await dbExecute({ sql: `UPDATE pendientes SET confirmado = ?, actualizado_en = unixepoch() WHERE id = ? AND estado = 'abierto'`, args: [valor, Number(id)] }, 'confirmar-pendiente');
    return Number(r.rowsAffected) > 0;
  } catch (err) {
    console.error(`[DB] Error confirmando pendiente:`, err.message);
    return false;
  }
}

/**
 * Chats individuales con los que JO hablaba seguido y que se enfriaron: al
 * menos `minPropios` mensajes suyos en `dias` días y nada en los últimos `frio`.
 */
async function chatsEnfriando({ dias = 120, frio = 21, minPropios = 5, limite = 5 } = {}) {
  try {
    const r = await dbExecute({
      sql: `SELECT chat_id, MAX(timestamp) AS ultimo, SUM(es_propio) AS propios,
              (SELECT chat_nombre FROM mensajes m2 WHERE m2.chat_id = mensajes.chat_id AND chat_nombre IS NOT NULL ORDER BY id DESC LIMIT 1) AS nombre
            FROM mensajes WHERE chat_id NOT LIKE '%@g.us' AND timestamp >= unixepoch() - ?
            GROUP BY chat_id HAVING propios >= ? AND ultimo < unixepoch() - ?
            ORDER BY propios DESC LIMIT ?`,
      args: [dias * 86400, minPropios, frio * 86400, limite],
    }, 'chats-enfriando');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error buscando chats que se enfrían:`, err.message);
    return [];
  }
}

/** Mensajes guardados que contienen el texto (búsqueda de la app). */
async function buscarTextoEnMensajes(texto, { dias = 90, limite = 25 } = {}) {
  const q = String(texto || '').trim().toLowerCase();
  if (q.length < 2) return [];
  try {
    const r = await dbExecute({
      sql: `SELECT id, chat_id, chat_nombre, remitente, es_propio, cuerpo, timestamp FROM mensajes
            WHERE timestamp >= unixepoch() - ? AND (lower(cuerpo) LIKE ? OR lower(COALESCE(chat_nombre, '')) LIKE ?)
            ORDER BY timestamp DESC LIMIT ?`,
      args: [dias * 86400, `%${q}%`, `%${q}%`, limite],
    }, 'buscar-mensajes');
    return r.rows;
  } catch (err) {
    console.error(`[DB] Error buscando mensajes:`, err.message);
    return [];
  }
}

/**
 * Unifica cumpleaños repetidos: los duplicados apuntan al que queda y dejan de
 * mostrarse. Si alguno estaba marcado como importante o tenía ideas de regalo,
 * eso pasa al que queda.
 */
async function unificarCumples(queda, duplicados) {
  const ids = (duplicados || []).map(Number).filter((n) => n > 0 && n !== Number(queda));
  if (!ids.length) return 0;
  try {
    const ph = ids.map(() => '?').join(', ');
    const dups = (await dbExecute({ sql: `SELECT interesa, ideas FROM cumples WHERE id IN (${ph})`, args: ids }, 'unificar-leer')).rows;
    if (dups.some((c) => Number(c.interesa) === 1)) await dbExecute({ sql: `UPDATE cumples SET interesa = 1 WHERE id = ? AND (interesa IS NULL OR auto_oculto = 1)`, args: [Number(queda)] }, 'unificar-interesa');
    const ideas = dups.map((c) => c.ideas).filter(Boolean).join(' · ');
    if (ideas) await dbExecute({ sql: `UPDATE cumples SET ideas = COALESCE(ideas, ?) WHERE id = ?`, args: [ideas, Number(queda)] }, 'unificar-ideas');
    const r = await dbExecute({ sql: `UPDATE cumples SET duplicado_de = ? WHERE id IN (${ph})`, args: [Number(queda), ...ids] }, 'unificar');
    return Number(r.rowsAffected) || 0;
  } catch (err) {
    console.error(`[DB] Error unificando cumpleaños:`, err.message);
    return 0;
  }
}

/** Ocultos que JO ya vio y quiere dejar así: no se vuelven a ofrecer. */
async function confirmarOcultos(ids) {
  const lista = (ids || []).map(Number).filter((n) => n > 0);
  if (!lista.length) return false;
  try {
    await dbExecute({ sql: `UPDATE cumples SET auto_oculto = 0 WHERE interesa = 0 AND id IN (${lista.map(() => '?').join(', ')})`, args: lista }, 'confirmar-ocultos');
    return true;
  } catch (err) {
    console.error(`[DB] Error confirmando ocultos:`, err.message);
    return false;
  }
}

module.exports = {
  actualizarTituloPendiente,
  actualizarTemasChat,
  confirmarOcultos,
  unificarCumples,
  REGEX_CUMPLE,
  repararNombresChats,
  guardarIdeasCumple,
  confirmarPendiente,
  chatsEnfriando,
  buscarTextoEnMensajes,
  mostrarEvento,
  reabrirMensajesRecientes,
  guardarResumenChat,
  obtenerResumenesChat,
  anotarCorreo,
  obtenerCorreosRecientes,
  ocultarEvento,
  obtenerEventosOcultos,
  ocultarCumplesSinChat,
  obtenerPendientesParaAnalisis,
  obtenerActividad,
  guardarPendiente,
  obtenerPendientes,
  obtenerPendientesCerrados,
  obtenerPendientesPorClaves,
  obtenerRecordatoriosParaAvisar,
  marcarRecordatorioAvisado,
  cerrarPendientes,
  cerrarPendientesPorClave,
  posponerPendiente,
  reabrirPendiente,
  cerrarSinResponderSalvo,
  vencerPendientes,
  guardarCumple,
  obtenerCumples,
  marcarCumples,
  sugerirCumples,
  obtenerMensajesCumple,
  obtenerChatsConRespuestaPropia,
  guardarCorreos,
  obtenerCorreosSinProcesar,
  marcarCorreos,
  reemplazarAgendaGoogle,
  obtenerAgendaGoogle,
  buscarMensajes,
  conectar,
  guardarMensaje,
  obtenerMensajesSinProcesar,
  obtenerMensajesDesde,
  obtenerChatsSinResponder,
  marcarProcesados,
  useTursoAuthState,
  limpiarAuth,
  obtenerChatsDistintos,
  obtenerNombreChatConocido,
  guardarContacto,
  obtenerContactos,
  guardarReporte,
  obtenerReportes,
  obtenerReporte,
  registrarFallos,
  contarPendientes,
  obtenerAjuste,
  guardarAjuste,
  ultimoReporte,
};

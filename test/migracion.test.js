// Una base que ya existía (con las migraciones anteriores hechas) recibe la
// columna `pendientes.cita` y puede guardar pendientes con su cita.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { DatabaseSync } = require('node:sqlite');

process.env.TURSO_URL = 'x';
process.env.TURSO_TOKEN = 'x';

const sqlite = new DatabaseSync(':memory:');
// Esquema viejo: pendientes sin `cita`, correos que ya tienen `clase` y `resumen`.
sqlite.exec(`
  CREATE TABLE pendientes (id INTEGER PRIMARY KEY AUTOINCREMENT, clave TEXT UNIQUE, tipo TEXT, titulo TEXT NOT NULL, origen TEXT, fuente TEXT, ref TEXT, fecha_limite TEXT, estado TEXT DEFAULT 'abierto', creado_en INTEGER DEFAULT (unixepoch()), actualizado_en INTEGER DEFAULT (unixepoch()), cerrado_en INTEGER, avisado_en INTEGER);
  CREATE TABLE correos (gmail_id TEXT PRIMARY KEY, de TEXT, asunto TEXT, cuerpo TEXT, fecha INTEGER, procesado INTEGER DEFAULT 0, clase TEXT, resumen TEXT);
`);
const cliente = {
  async execute(params) {
    const { sql, args = [] } = typeof params === 'string' ? { sql: params } : params;
    const stmt = sqlite.prepare(sql);
    if (/^\s*(SELECT|PRAGMA|WITH)/i.test(sql)) return { rows: stmt.all(...args) };
    const r = stmt.run(...args);
    return { rows: [], rowsAffected: Number(r.changes), lastInsertRowid: BigInt(r.lastInsertRowid) };
  },
  async executeMultiple(sql) { sqlite.exec(sql); },
};
const original = Module._load;
Module._load = function (p, ...r) {
  if (p === '@libsql/client') return { createClient: () => cliente };
  if (p === 'dotenv') return { config() {} };
  if (p === '@whiskeysockets/baileys') return { initAuthCreds() { return {}; }, BufferJSON: {}, proto: {} };
  return original.call(this, p, ...r);
};
const db = require('../db');
Module._load = original;

test('agrega pendientes.cita aunque correos ya esté migrado', async () => {
  await db.conectar();
  const cols = sqlite.prepare('PRAGMA table_info(pendientes)').all().map((c) => c.name);
  assert.ok(cols.includes('cita'));
  const r = await db.guardarPendiente({ clave: 'x', tipo: 'evento', titulo: 'Asado', fuente: 'wa', fecha_limite: '2026-11-30', cita: '[{"texto":"Mañana asado"}]' });
  assert.ok(r && r.nuevo, 'el pendiente se guarda');
  assert.equal(sqlite.prepare('SELECT cita FROM pendientes WHERE id = ?').get(r.id).cita, '[{"texto":"Mañana asado"}]');
});

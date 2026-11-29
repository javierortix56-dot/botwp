// Analítica de la app: métricas calculadas sobre filas de la base, sin Gemini.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const an = require('../analitica');
const { proximoCumple } = require('../asistente');

const AHORA = Date.parse('2026-12-01T15:00:00Z') / 1000; // martes 1/12, 12:00 en Argentina
const D = 86400;

test('pendientes: creados vs cerrados, tasa, mediana de días y comparación con el período anterior', () => {
  const p = [
    { id: 1, tipo: 'accion', fuente: 'wa', estado: 'hecho', creado_en: AHORA - 5 * D, cerrado_en: AHORA - 3 * D },
    { id: 2, tipo: 'pago', fuente: 'gmail', estado: 'hecho', creado_en: AHORA - 4 * D, cerrado_en: AHORA - 4 * D + 3600 },
    { id: 3, tipo: 'responder', fuente: 'sin_responder', estado: 'descartado', creado_en: AHORA - 2 * D, cerrado_en: AHORA - D },
    { id: 4, tipo: 'mail', fuente: 'gmail', estado: 'abierto', fecha_limite: '2026-11-20', creado_en: AHORA - D },
    { id: 5, tipo: 'accion', fuente: 'wa', estado: 'hecho', creado_en: AHORA - 12 * D, cerrado_en: AHORA - 10 * D },
    { id: 6, tipo: 'responder', fuente: 'sin_responder', estado: 'ignorado', creado_en: AHORA - D, cerrado_en: AHORA - D },
    { id: 7, tipo: 'evento', fuente: 'wa', estado: 'abierto', creado_en: AHORA - D },
  ];
  const r = an.analizarPendientes(p, { ahora: AHORA, dias: 7, hoy: '2026-12-01' });
  assert.equal(r.abiertos, 1, 'los eventos y lo ignorado no cuentan');
  assert.equal(r.vencidos, 1);
  assert.equal(r.creados, 4);
  assert.equal(r.cerrados, 3);
  assert.equal(r.hechos, 2);
  assert.equal(r.descartados, 1);
  assert.equal(r.cerradosPrev, 1);
  assert.equal(r.tasaCierre, 75);
  assert.equal(r.diasCierre, 1, 'mediana entre 2 días y 1 hora');
  assert.deepEqual(r.porFuente.map((f) => [f.fuente, f.abiertos, f.cerrados]), [['wa', 0, 1], ['gmail', 1, 1], ['sin_responder', 0, 1]]);
  assert.equal(r.serie.length, 7, 'en 7 días la serie es diaria');
  assert.equal(r.serie.at(-1).etiqueta, 'mar');
  assert.equal(r.serie.reduce((a, s) => a + s.cerrados, 0), 3);
});

test('cortes: semanales en 30 y 90 días', () => {
  assert.equal(an.cortes('2026-12-01', 30).length, 5);
  assert.equal(an.cortes('2026-12-01', 90).length, 13);
  assert.deepEqual(an.cortes('2026-12-01', 30).at(-1), { desde: '2026-11-25', hasta: '2026-12-01', etiqueta: '25/11' });
});

test('actividad: chats con más movimiento, mapa de calor en hora argentina y tiempo de respuesta', () => {
  const m = [
    { chat_id: 'g@g.us', chat_nombre: 'Grupo', es_propio: 0, timestamp: AHORA - 3600 },
    { chat_id: 'g@g.us', chat_nombre: 'Grupo', es_propio: 0, timestamp: AHORA - 7200 },
    { chat_id: 'p@s.whatsapp.net', chat_nombre: 'Pedro', es_propio: 0, timestamp: AHORA - 10 * 3600 },
    { chat_id: 'p@s.whatsapp.net', chat_nombre: 'Pedro', es_propio: 0, timestamp: AHORA - 9 * 3600 },
    { chat_id: 'p@s.whatsapp.net', chat_nombre: 'JO', es_propio: 1, timestamp: AHORA - 6 * 3600 },
    { chat_id: 'm@s.whatsapp.net', chat_nombre: 'Marta', es_propio: 0, timestamp: AHORA - 5 * 3600 },
    { chat_id: 'm@s.whatsapp.net', chat_nombre: 'JO', es_propio: 1, timestamp: AHORA - 4 * 3600 },
  ];
  const r = an.analizarActividad(m, { dias: 7, hoy: '2026-12-01' });
  assert.equal(r.recibidos, 5);
  assert.equal(r.enviados, 2);
  assert.deepEqual(r.topChats.map((c) => [c.nombre, c.n]).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])), [['Grupo', 2], ['Pedro', 2], ['Marta', 1]]);
  assert.equal(r.topChats.at(-1).nombre, 'Marta');
  assert.equal(r.respuestaHoras, 2.5, 'mediana entre 4 h (Pedro, desde su primer mensaje) y 1 h (Marta)');
  assert.equal(r.calor[2][11], 1, 'martes 11 h en Argentina');
  assert.equal(r.calor.flat().reduce((a, b) => a + b, 0), 5);
});

test('cumpleaños por mes e insights', () => {
  const c = an.analizarCumples([
    { dia: 5, mes: 12, interesa: 1 }, { dia: 20, mes: 12, interesa: null }, { dia: 1, mes: 3, interesa: 0 },
  ], { hoy: '2026-12-01', proximoCumple });
  assert.equal(c.porMes[11].importan, 1);
  assert.equal(c.porMes[11].sinMarcar, 1);
  assert.equal(c.proximos30, 1);
  assert.equal(c.marcadoPct, 67);
  const todo = an.calcular({ pendientes: [], mensajes: [], cumples: [{ dia: 5, mes: 12, interesa: null }], ahora: AHORA, dias: 30, proximoCumple });
  assert.ok(todo.insights.some((i) => /sin marcar/.test(i.texto)));
  assert.ok(todo.insights.every((i) => ['bien', 'ojo', 'neutro'].includes(i.tono)));
});

test('actividad: lo anterior al 16/9/2026 (sin dato de quién lo escribió) no se cuenta', () => {
  const viejo = an.SEGUIMIENTO_PROPIO - D;
  const r = an.analizarActividad([
    { chat_id: 'g@g.us', chat_nombre: 'Grupo', es_propio: 0, timestamp: viejo },
    { chat_id: 'g@g.us', chat_nombre: 'Grupo', es_propio: 0, timestamp: AHORA - D },
  ], { dias: 90, hoy: '2026-12-01', ahora: AHORA });
  assert.equal(r.recibidos, 1);
  assert.ok(r.diasReales < 90 && r.diasReales >= 76, `días reales ${r.diasReales}`);
});

// Respuestas JSON de Gemini: un array cortado por el límite de salida se rescata.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const stubs = { dotenv: { config() {} }, '@google/generative-ai': { GoogleGenerativeAI: class { getGenerativeModel() { return {}; } } } };
const original = Module._load;
Module._load = function (p, ...r) { return Object.prototype.hasOwnProperty.call(stubs, p) ? stubs[p] : original.call(this, p, ...r); };
const { parsearJSON } = require('../gemini');
Module._load = original;

test('array completo, con bloque de código', () => {
  assert.deepEqual(parsearJSON('```json\n[{"a":1}]\n```'), [{ a: 1 }]);
});

test('array cortado: se quedan los objetos completos', () => {
  assert.deepEqual(parsearJSON('[{"nombre":"Marta","dia":1},{"nombre":"Juan","dia":2},{"nombre":"Lu'), [{ nombre: 'Marta', dia: 1 }, { nombre: 'Juan', dia: 2 }]);
  assert.equal(parsearJSON('[{"a":1},{"a":').cortado, true, 'queda marcado para reintentar');
  assert.equal(parsearJSON('[{"a":1}]').cortado, undefined);
  assert.deepEqual(parsearJSON('['), []);
  assert.throws(() => parsearJSON('no es json'), /Respuesta inesperada/);
});

// whatsapp.js con un socket de Baileys simulado: lo que JO escribe en su chat
// consigo mismo se toma como comando (y no se guarda), el eco de los mensajes
// del bot no, y una llamada atendida queda como respuesta en ese chat.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

process.env.MY_WHATSAPP_ID = '5491100000000@c.us';

const capturas = { guardados: [], enviados: [], nodos: [] };
let sock;
const stubs = {
  '@whiskeysockets/baileys': {
    default: () => {
      sock = {
        ev: new EventEmitter(),
        ws: new EventEmitter(),
        async sendNode(nodo) { capturas.nodos.push(nodo); },
        user: { id: '5491100000000:7@s.whatsapp.net', lid: '99887766:7@lid' },
        async sendMessage(destino, contenido) {
          capturas.enviados.push(contenido.text);
          // Eco inmediato: WhatsApp manda el mensaje propio por upsert ANTES de que sendMessage devuelva.
          sock.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { id: `bot${capturas.enviados.length}`, fromMe: true, remoteJid: destino }, message: { conversation: contenido.text }, messageTimestamp: Math.floor(Date.now() / 1000) }] });
          await new Promise((r) => setTimeout(r, 5));
          return { key: { id: `bot${capturas.enviados.length}` }, message: { conversation: contenido.text } };
        },
        async sendPresenceUpdate() {},
        async groupFetchAllParticipating() { return {}; },
        end() {},
      };
      return sock;
    },
    DisconnectReason: {},
    fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1] }),
    downloadMediaMessage() {},
  },
  pino: () => ({}),
  dotenv: { config() {} },
  './db': {
    useTursoAuthState: async () => ({ state: {}, saveCreds() {} }),
    guardarMensaje: async (m) => { capturas.guardados.push(m); return true; },
    guardarContacto: async () => {},
    obtenerNombreChatConocido: async () => null,
    limpiarAuth: async () => {},
  },
  './filtros': { debeAnalizarse: () => true, obtenerFlags: () => ({ esVip: false, tieneKeyword: false }) },
  './gemini': { describirImagen: async () => '' },
};
const cargaOriginal = Module._load;
Module._load = function (pedido, ...resto) {
  return Object.prototype.hasOwnProperty.call(stubs, pedido) ? stubs[pedido] : cargaOriginal.call(this, pedido, ...resto);
};
const wa = require('../whatsapp');
Module._load = cargaOriginal;

const comandos = [];
const ahora = () => Math.floor(Date.now() / 1000);
const llega = (remoteJid, texto, { fromMe = true, type = 'notify', ts = ahora(), id = `m${Math.random()}` } = {}) =>
  sock.ev.emit('messages.upsert', { type, messages: [{ key: { id, fromMe, remoteJid }, message: { conversation: texto }, messageTimestamp: ts, pushName: 'Pedro' }] });
const pausa = () => new Promise((r) => setTimeout(r, 20));

test('arranque', async () => {
  await wa.iniciarCliente({ onComando: (t) => comandos.push(t) });
  sock.ev.emit('connection.update', { connection: 'open' });
  await pausa();
  assert.ok(wa.estaConectado());
});

test('los estados de contactos (<status>) se confirman con ack para que WhatsApp no corte el stream', async () => {
  sock.ws.emit('CB:status', { tag: 'status', attrs: { id: 'S1', from: '5491122223333@s.whatsapp.net', type: 'text' } });
  sock.ws.emit('CB:status', { tag: 'status', attrs: {} });
  await pausa();
  assert.deepEqual(capturas.nodos, [{ tag: 'ack', attrs: { id: 'S1', to: '5491122223333@s.whatsapp.net', class: 'status', type: 'text' } }]);
});

test('lo que escribís en tu chat (por número o por LID) es un comando y no se guarda', async () => {
  llega('5491100000000@s.whatsapp.net', 'listo 3');
  llega('99887766@lid', 'recordame mañana pagar el club');
  await pausa();
  assert.deepEqual(comandos, ['listo 3', 'recordame mañana pagar el club']);
  assert.equal(capturas.guardados.length, 0);
});

test('el eco de lo que manda el bot no se toma como comando', async () => {
  const antes = comandos.length;
  assert.equal(await wa.enviarTextoLibre('📌 *Para resolver*\n*3* Pagar el club'), true);
  await pausa();
  assert.equal(comandos.length, antes);
});

test('mensajes viejos que llegan al reconectar o de otra persona no son comandos', async () => {
  const antes = comandos.length;
  llega('5491100000000@s.whatsapp.net', 'listo 9', { type: 'append' });
  llega('5491100000000@s.whatsapp.net', 'listo 9', { ts: ahora() - 3600 });
  llega('5491100000000@s.whatsapp.net', 'listo 9', { fromMe: false });
  await pausa();
  assert.equal(comandos.length, antes);
});

test('los demás chats se siguen guardando normalmente', async () => {
  llega('5491122223333@s.whatsapp.net', 'Hola, ¿venís el sábado?', { fromMe: false });
  await pausa();
  assert.equal(capturas.guardados.at(-1).cuerpo, 'Hola, ¿venís el sábado?');
});

test('una llamada atendida queda como respuesta tuya en ese chat; una perdida no', async () => {
  const antes = capturas.guardados.length;
  sock.ev.emit('call', [{ id: 'c1', chatId: '5491122223333@s.whatsapp.net', from: '5491122223333@s.whatsapp.net', status: 'offer', date: new Date() }]);
  sock.ev.emit('call', [{ id: 'c1', chatId: '5491122223333@s.whatsapp.net', from: '5491122223333@s.whatsapp.net', status: 'accept', date: new Date() }]);
  sock.ev.emit('call', [{ id: 'c1', chatId: '5491122223333@s.whatsapp.net', from: '5491122223333@s.whatsapp.net', status: 'terminate', date: new Date() }]);
  sock.ev.emit('call', [{ id: 'c2', chatId: '5491144445555@s.whatsapp.net', from: '5491144445555@s.whatsapp.net', status: 'offer', date: new Date() }]);
  sock.ev.emit('call', [{ id: 'c2', chatId: '5491144445555@s.whatsapp.net', from: '5491144445555@s.whatsapp.net', status: 'timeout', date: new Date() }]);
  await pausa();
  const nuevos = capturas.guardados.slice(antes);
  assert.equal(nuevos.length, 1, 'una sola marca por llamada atendida');
  assert.deepEqual({ chatId: nuevos[0].chatId, cuerpo: nuevos[0].cuerpo, esPropio: nuevos[0].esPropio }, { chatId: '5491122223333@s.whatsapp.net', cuerpo: '[llamada]', esPropio: true });
});

test('cierre (libera el intervalo de presencia)', async () => {
  await wa.desconectar();
  sock.ev.emit('connection.update', { connection: 'close' });
  assert.equal(wa.estaConectado(), false);
});

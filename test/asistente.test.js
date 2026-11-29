// Lógica pura del asistente: comandos, fechas en castellano, cumpleaños y las
// secciones del resumen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const a = require('../asistente');

const HOY = '2026-11-29'; // domingo

test('comandos rápidos: listo, descartar, posponer, cumples, recordatorios', () => {
  assert.deepEqual(a.parsearComando('listo 3', HOY), { tipo: 'cerrar', ids: [3], estado: 'hecho' });
  assert.deepEqual(a.parsearComando('Listo 3 y 5', HOY), { tipo: 'cerrar', ids: [3, 5], estado: 'hecho' });
  assert.deepEqual(a.parsearComando('ya está 7', HOY), { tipo: 'cerrar', ids: [7], estado: 'hecho' });
  assert.deepEqual(a.parsearComando('descartar 2', HOY), { tipo: 'cerrar', ids: [2], estado: 'descartado' });
  assert.deepEqual(a.parsearComando('posponer 4 viernes', HOY), { tipo: 'posponer', id: 4, fecha: '2026-12-04' });
  assert.deepEqual(a.parsearComando('posponer 4 para el 15/1', HOY), { tipo: 'posponer', id: 4, fecha: '2027-01-15' });
  assert.deepEqual(a.parsearComando('cumple sí 12 15', HOY), { tipo: 'marcar_cumple', ids: [12, 15], interesa: 1 });
  assert.deepEqual(a.parsearComando('cumple no 3', HOY), { tipo: 'marcar_cumple', ids: [3], interesa: 0 });
  assert.deepEqual(a.parsearComando('cumple Martín Pérez 14/3', HOY), { tipo: 'agregar_cumple', nombre: 'Martín Pérez', dia: 14, mes: 3, anio: null });
  assert.deepEqual(a.parsearComando('recordame el jueves llamar al plomero', HOY), { tipo: 'crear', titulo: 'Llamar al plomero', fecha: '2026-12-03' });
  assert.deepEqual(a.parsearComando('Recordá mañana a las 18 pagar el club', HOY), { tipo: 'crear', titulo: 'Pagar el club', fecha: '2026-11-30 18:00' });
  assert.deepEqual(a.parsearComando('anotá comprar regalo para Helena 15/12', HOY), { tipo: 'crear', titulo: 'Comprar regalo para Helena', fecha: '2026-12-15' });
  assert.equal(a.parsearComando('ayuda').tipo, 'ayuda');
  assert.equal(a.parsearComando('pendientes').tipo, 'lista');
  // Lo que no es un comando conocido lo interpreta Gemini
  assert.equal(a.parsearComando('ya hablé con Marta', HOY), null);
  assert.equal(a.parsearComando('¿qué dijeron del acto?', HOY), null);
  assert.equal(a.parsearComando('listo', HOY), null, 'sin número no cierra nada');
});

test('fechas: días de la semana van al próximo, nunca a hoy', () => {
  assert.equal(a.fechaDesdeTexto('el domingo', HOY).fecha, '2026-12-06');
  assert.equal(a.fechaDesdeTexto('el lunes', HOY).fecha, '2026-11-30');
  assert.equal(a.fechaDesdeTexto('pasado mañana', HOY).fecha, '2026-12-01');
  assert.equal(a.fechaDesdeTexto('en 10 días', HOY).fecha, '2026-12-09');
  assert.equal(a.fechaDesdeTexto('la semana que viene', HOY).fecha, '2026-12-06');
  assert.equal(a.fechaDesdeTexto('el 1/2', HOY).fecha, '2027-02-01', 'una fecha ya pasada este año es del que viene');
  assert.equal(a.fechaDesdeTexto('comprar pan', HOY).fecha, null);
});

test('próximo cumpleaños, incluido el 29 de febrero', () => {
  assert.deepEqual(a.proximoCumple(1, 12, HOY), { iso: '2026-12-01', dias: 2 });
  assert.deepEqual(a.proximoCumple(29, 11, HOY), { iso: '2026-11-29', dias: 0 });
  assert.deepEqual(a.proximoCumple(28, 11, HOY), { iso: '2027-11-28', dias: 364 });
  assert.equal(a.proximoCumple(29, 2, HOY).iso, '2027-02-28');
});

test('cumpleaños: muestra los que te importan y pide marcar los nuevos; los "no" nunca salen', () => {
  const cumples = [
    { id: 1, nombre: 'Mamá', dia: 29, mes: 11, anio: 1960, interesa: 1, fuente: 'google' },
    { id: 2, nombre: 'Juan', dia: 2, mes: 12, interesa: 1, fuente: 'manual' },
    { id: 3, nombre: 'Contacto de Facebook', dia: 30, mes: 11, interesa: 0, fuente: 'google' },
    { id: 4, nombre: 'Carla Gómez', dia: 1, mes: 12, interesa: null, sugerido: 1, fuente: 'google' },
    { id: 5, nombre: 'Pepe', dia: 3, mes: 12, interesa: null, fuente: 'google' },
    { id: 6, nombre: 'Lucía', dia: 20, mes: 11, interesa: null, fuente: 'wa', nota: 'visto en Familia', creado_en: 2000 },
    { id: 7, nombre: 'Lejano', dia: 20, mes: 1, interesa: 1, fuente: 'google' },
  ];
  const t = a.seccionCumples(cumples, { hoy: HOY, recienDesde: 1000 });
  assert.match(t, /• \*HOY\* — Mamá \(cumple 66\) 🎉/);
  assert.match(t, /• \*mié 2\/12\* — Juan/);
  assert.doesNotMatch(t, /Facebook/);
  assert.doesNotMatch(t, /Lejano/);
  assert.ok(t.indexOf('*4* · Carla') < t.indexOf('*5* · Pepe'), 'los que están en tus chats van primero');
  assert.match(t, /\*6\* · Lucía — .* · _visto en Familia_/, 'lo detectado en WhatsApp se pregunta aunque la fecha ya haya pasado');
  assert.equal(a.seccionCumples(cumples.filter((c) => c.interesa === 0), { hoy: HOY }), '');
});

test('cumpleaños conocidos: mismo nombre, apellido incluido o nombre de pila', () => {
  const lista = [{ nombre: 'Marta Pérez' }, { nombre: 'José Luis García' }];
  assert.ok(a.cumpleConocido('marta perez', lista));
  assert.ok(a.cumpleConocido('Marta', lista), 'solo el nombre de pila');
  assert.equal(a.cumpleConocido('José García', lista), null, 'dos palabras que no están seguidas no alcanzan');
  assert.equal(a.cumpleConocido('Lucía', lista), null);
});

test('pendientes: numerados, por urgencia, con 🆕 en lo que llegó desde el último resumen', () => {
  const p = [
    { id: 4, tipo: 'mail', titulo: 'Firmar autorización', origen: '📧 Colegio', fecha_limite: null, creado_en: 50 },
    { id: 2, tipo: 'pago', titulo: 'Pagar cuota club', origen: 'Club', fecha_limite: '2026-11-29', creado_en: 10 },
    { id: 9, tipo: 'responder', titulo: 'Pregunta si vas el sábado', origen: 'Pedro', fecha_limite: null, creado_en: 200 },
    { id: 1, tipo: 'accion', titulo: 'Mandar foto', origen: 'Grupo', fecha_limite: '2026-11-27', creado_en: 5 },
    { id: 7, tipo: 'evento', titulo: 'Acto', fecha_limite: '2026-12-01' },
  ];
  const { texto, total, urgentes } = a.seccionPendientes(p, { hoy: HOY, nuevoDesde: 100 });
  const lineas = texto.split('\n');
  assert.equal(total, 4, 'los eventos van a la agenda, no a "para resolver"');
  assert.equal(urgentes, 2);
  assert.match(lineas[1], /^\*1\* 🔴 ⚠️ \*VENCIÓ\* Mandar foto _\(Grupo\)_$/);
  assert.match(lineas[2], /^\*2\* 💰 ⚠️ \*HOY\* Pagar cuota club/);
  assert.match(texto, /\*9\* 💬 🆕 Pregunta si vas el sábado _\(Pedro\)_/);
  assert.match(a.seccionPendientes([], { hoy: HOY }).texto, /Nada pendiente/);
});

test('agenda: solo los próximos 7 días, en orden y sin repetir', () => {
  const t = a.seccionAgenda([
    { titulo: 'Acto de fin de año', fecha: '2026-12-04 10:00', origen: '5° GRADO' },
    { titulo: 'Acto de fin de año', fecha: '2026-12-04 10:00', origen: 'Calendar' },
    { titulo: 'Dentista', fecha: '2026-11-29 18:30', origen: 'Calendar' },
    { titulo: 'Viaje', fecha: '2026-12-20' },
    { titulo: 'Pasado', fecha: '2026-11-20' },
  ], { hoy: HOY });
  assert.match(t, /^📅 \*Próximos 7 días\*\n• \*HOY 18:30\* — Dentista/);
  assert.equal((t.match(/Acto de fin de año/g) || []).length, 1);
  assert.doesNotMatch(t, /Viaje|Pasado/);
});

test('grupos: un resumen corto por grupo, no un catálogo', () => {
  const temas = Array.from({ length: 6 }, (_, i) => ({ tema: `t${i}`, resumen: `Novedad ${i}`, relevancia: i === 0 ? 3 : 2, estado: 'informativo', tipo: 'info' }));
  const catalogo = [
    ...Array.from({ length: 5 }, (_, i) => ({ resumen: `Ropa ${i}`, rubro: 'Ropa', estado: 'informativo' })),
    { resumen: 'Cuna', rubro: 'Hogar', estado: 'informativo' },
    { resumen: 'Vendida', rubro: 'Hogar', estado: 'resuelto' },
  ];
  const { texto } = a.seccionGruposCorta([
    { chatNombre: '5° GRADO', temas },
    { chatNombre: 'Roperito', modo: 'catalogo', temas: catalogo },
  ], { hoy: HOY });
  assert.match(texto, /👥 \*5° GRADO\* _\(\+3\)_\n• ❗ Novedad 0\n• Novedad 1\n• Novedad 2/);
  assert.match(texto, /🛍️ \*Roperito\* — 6 publicaciones \(Ropa 5, Hogar 1\)/);
  assert.doesNotMatch(texto, /Ropa 0|Vendida/);
});

test('el resumen junta las secciones con separadores y un pie con la ayuda', () => {
  const t = a.formatearBrief({ nombre: 'JO', titular: 'Hoy vence el club.', pendientes: '📌 *Para resolver*\n*1* x', agenda: '📅 a', cumples: '', grupos: 'g', ahora: new Date('2026-11-29T12:00:00Z') });
  assert.match(t, /^☀️ \*Buen día, JO\* — domingo/);
  assert.match(t, /_Hoy vence el club\._/);
  assert.match(t, /📢 \*Tus grupos\*\ng/);
  assert.match(t, /«ayuda»/);
  assert.equal((t.match(/━━━━━━━━━━━━━━/g) || []).length, 4);
});

test('iPhone: títulos del calendario Cumpleaños en castellano e inglés, y agenda por líneas', () => {
  assert.equal(a.nombreDeCumple('Cumpleaños de Juan Pérez'), 'Juan Pérez');
  assert.equal(a.nombreDeCumple('40.º cumpleaños de Ana'), 'Ana');
  assert.equal(a.nombreDeCumple('Marta’s Birthday'), 'Marta');
  assert.equal(a.nombreDeCumple('Marta\'s 40th Birthday'), 'Marta');
  assert.equal(a.nombreDeCumple('Daniel Nieves Vergara - Cumpleaños'), 'Daniel Nieves Vergara', 'formato de los cumpleaños de Contactos en Google Calendar');
  assert.deepEqual(a.parsearCumplesTexto('Cumpleaños de Juan|2026-12-04\nCumpleaños de Juan|2027-12-04\nbasura\nCumpleaños de Ana|4/1/2027'), [
    { nombre: 'Juan', dia: 4, mes: 12 }, { nombre: 'Ana', dia: 4, mes: 1 },
  ]);
  const ag = a.parsearAgendaTexto('Dentista|2026-12-02 18:30|Av. Santa Fe\nFeriado|2026-12-08 00:00|\nsin fecha|');
  assert.deepEqual(ag.map((e) => [e.titulo, e.inicio, e.todo_el_dia, e.lugar]), [['Dentista', '2026-12-02 18:30', false, 'Av. Santa Fe'], ['Feriado', '2026-12-08', true, null]]);
});

test('misma fecha anual con tolerancia, también entre el 31/12 y el 1/1', () => {
  assert.equal(a.mismaFechaAnual(13, 5, 13, 5), true);
  assert.equal(a.mismaFechaAnual(13, 5, 14, 5, 1), true);
  assert.equal(a.mismaFechaAnual(13, 5, 15, 5, 1), false);
  assert.equal(a.mismaFechaAnual(31, 12, 1, 1, 1), true);
});

test('mismoAsunto y textoSaludo', () => {
  assert.equal(a.mismoAsunto('Pagar factura Edenor', 'Edenor vence'), true);
  assert.equal(a.mismoAsunto('Reunión de padres', 'Reunión de trabajo'), false);
  assert.equal(a.mismoAsunto('Pagar factura', 'Factura Metrogas'), false);
  assert.equal(a.textoSaludo('Juan Ignacio (Facebook)'), '¡Feliz cumple, Juan! 🎂 Que pases un día hermoso. Un abrazo grande.');
});

test('vencimientosRecurrentes: avisa lo que llega todos los meses y este mes todavía no', () => {
  const hist = [
    { tipo: 'pago', origen: '📧 Edenor', fecha_limite: '2026-09-02' },
    { tipo: 'pago', origen: '📧 Edenor', fecha_limite: '2026-10-01' },
    { tipo: 'pago', origen: '📧 Visa', fecha_limite: '2026-10-20' },
    { tipo: 'pago', origen: '📧 Metrogas', fecha_limite: '2026-10-03' },
    { tipo: 'pago', origen: '📧 Metrogas', fecha_limite: '2026-11-03' },
  ];
  const r = a.vencimientosRecurrentes(hist, '2026-11-29');
  assert.deepEqual(r, []);
  const r2 = a.vencimientosRecurrentes(hist, '2026-12-28');
  assert.deepEqual(r2, [], 'el 2 de enero todavía está lejos del 28 de diciembre');
  const r3 = a.vencimientosRecurrentes([...hist, { tipo: 'pago', origen: '📧 Edenor', fecha_limite: '2026-11-02' }], '2026-12-29');
  assert.deepEqual(r3, []);
  const r4 = a.vencimientosRecurrentes(hist, '2026-11-28');
  assert.deepEqual(r4.map((x) => x.nombre), [], 'Edenor vence el 1-2: no está dentro de 5 días del 28 sin cruzar mes');
  const r5 = a.vencimientosRecurrentes(hist.filter((p) => p.origen !== '📧 Metrogas'), '2026-11-29');
  assert.deepEqual(r5, []);
  const r6 = a.vencimientosRecurrentes([{ tipo: 'pago', origen: 'Club', fecha_limite: '2026-09-10' }, { tipo: 'pago', origen: 'Club', fecha_limite: '2026-10-10' }], '2026-11-07');
  assert.deepEqual(r6, [{ nombre: 'Club', dia: 10, cuando: 'en 3 días' }]);
  assert.deepEqual(a.vencimientosRecurrentes([{ tipo: 'pago', origen: 'Club', fecha_limite: '2026-10-10' }], '2026-11-07'), [], 'con un solo mes no alcanza');
});

test('linkGoogleCalendar', () => {
  const l = a.linkGoogleCalendar({ titulo: 'Asado', dia: '2026-11-30', hora: '13:00', detalle: '«llevo carbón»' });
  assert.match(l, /dates=20261130T130000%2F20261130T150000/);
  assert.match(l, /ctz=America%2FArgentina%2FBuenos_Aires/);
  assert.match(a.linkGoogleCalendar({ titulo: 'Acto', dia: '2026-12-31', hora: '' }), /dates=20261231%2F20270101/);
  assert.equal(a.linkGoogleCalendar({ titulo: 'x', dia: 'mañana' }), null);
});

test('auditarCumples: misma persona en varias fechas, manda el calendario', () => {
  const c = (id, nombre, dia, mes, fuente, extra = {}) => ({ id, nombre, dia, mes, fuente, ...extra });
  const r = a.auditarCumples([
    c(1, 'Juan Jesús Gómez', 12, 3, 'google'),
    c(2, 'Juan Gomez', 20, 7, 'wa', { interesa: 1 }),
    c(3, 'Cumpleaños de Juan Jesús Gomez', 12, 3, 'iphone'),
    c(4, 'Jesús', 2, 5, 'wa'),
    c(5, 'Jesús Villa', 9, 9, 'google'),
    c(6, 'Ana Pérez', 1, 1, 'google'),
    c(7, 'Ana Pérez', 5, 6, 'iphone'),
    c(8, 'Didi', 3, 12, 'wa'),
    c(9, 'Didi', 4, 12, 'wa'),
  ]);
  const juan = r.unificar.find((u) => u.queda === 1);
  assert.ok(juan, 'queda el de Contactos');
  assert.deepEqual(juan.duplicados.sort(), [2, 3], 'el de WhatsApp con otra fecha y el del iPhone igual se unifican');
  assert.ok(!r.unificar.some((u) => [u.queda, ...u.duplicados].includes(4)), '«Jesús» solo no se mezcla con Jesús Villa');
  assert.deepEqual(r.conflictos.map((x) => x.nombre), ['Ana Pérez'], 'dos calendarios con fechas distintas: elige JO');
  assert.equal(r.conflictos[0].opciones.length, 2);
  assert.ok(r.unificar.some((u) => u.queda === 8 && u.duplicados[0] === 9), 'misma fecha ±1 de WhatsApp: se unifican');
});

test('mismaPersonaCumple: iniciales y apellidos pegados', () => {
  const p = (n) => n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').split(' ').filter(Boolean);
  assert.equal(a.mismaPersonaCumple(p('Juan J. Gomez Vargas'), p('Juan Jesús Gómez')), true);
  assert.equal(a.mismaPersonaCumple(p('Javier De Jesus Ortizrestrepo'), p('Javier De Jesus Ortiz Restrepo')), true);
  assert.equal(a.mismaPersonaCumple(p('Juan J.'), p('Juan Jesús Gómez')), false, 'nombre + inicial sola no alcanza');
  assert.equal(a.mismaPersonaCumple(p('Javier Gomez Vargas'), p('Juan J. Gomez Vargas')), false, 'otro nombre de pila');
  assert.equal(a.mismaPersonaCumple(p('Jesús'), p('Jesús Villa')), false);
});

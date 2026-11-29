/**
 * BotWP — puente con tu cuenta de Google (Gmail, Calendar y cumpleaños de Contactos).
 *
 * Corre GRATIS en tu propia cuenta (script.google.com), cada 30 minutos, y le manda
 * al bot SOLO esto:
 *   - Mails de los últimos 2 días de la bandeja de entrada (sin Promociones, Social
 *     ni Foros): remitente, asunto, fecha y los primeros 1500 caracteres.
 *   - Eventos de tu calendario principal de los próximos 14 días.
 *   - Una vez por día, los cumpleaños cargados en Google Contactos.
 * El bot nunca tiene acceso a tu cuenta: solo recibe lo que este script le envía.
 *
 * Instalación (una sola vez, ~5 minutos):
 *   1. Entrá a https://script.google.com → "Nuevo proyecto". Pegá TODO este archivo.
 *   2. A la izquierda, "Servicios" (+) → "People API" → Agregar (para los cumpleaños).
 *   3. Arriba elegí la función "instalar" y tocá "Ejecutar". Aceptá los permisos
 *      (Google avisa "app no verificada" porque es tuya: "Configuración avanzada" →
 *      "Ir a BotWP").
 *   4. Listo: queda corriendo cada 30 minutos. Para probarlo ya, ejecutá "enviar".
 */

const BOT_URL = '{{BOT_URL}}';
const BOT_CLAVE = '{{BOT_CLAVE}}';

// Búsqueda de Gmail: ajustala si querés (ej. agregar -from:alguien@ejemplo.com).
const BUSQUEDA_GMAIL = 'in:inbox newer_than:2d -category:promotions -category:social -category:forums';
const MAX_HILOS = 40;
const DIAS_AGENDA = 14;

function instalar() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === 'enviar') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('enviar').timeBased().everyMinutes(30).create();
  PropertiesService.getScriptProperties().deleteProperty('cumples_dia');
  enviar();
}

function enviar() {
  const datos = { correos: leerCorreos(), agenda: leerAgenda() };
  const props = PropertiesService.getScriptProperties();
  const hoy = Utilities.formatDate(new Date(), 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd');
  if (props.getProperty('cumples_dia') !== hoy) {
    datos.cumples = leerCumples();
  }
  const r = UrlFetchApp.fetch(BOT_URL.replace(/\/$/, '') + '/ingesta', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'X-Clave': BOT_CLAVE },
    payload: JSON.stringify(datos),
    muteHttpExceptions: true,
  });
  const codigo = r.getResponseCode();
  if (codigo === 200 && datos.cumples) props.setProperty('cumples_dia', hoy);
  console.log('BotWP respondió ' + codigo + ': ' + r.getContentText().slice(0, 200));
}

function leerCorreos() {
  const salida = [];
  GmailApp.search(BUSQUEDA_GMAIL, 0, MAX_HILOS).forEach((hilo) => {
    const mensajes = hilo.getMessages();
    const m = mensajes[mensajes.length - 1];
    let texto = '';
    try { texto = m.getPlainBody() || ''; } catch (e) { texto = ''; }
    salida.push({
      id: m.getId(),
      de: m.getFrom(),
      asunto: m.getSubject(),
      fecha: Math.floor(m.getDate().getTime() / 1000),
      texto: texto.replace(/\s+/g, ' ').slice(0, 1500),
    });
  });
  return salida;
}

function leerAgenda() {
  const desde = new Date();
  const hasta = new Date(desde.getTime() + DIAS_AGENDA * 86400000);
  const tz = 'America/Argentina/Buenos_Aires';
  return CalendarApp.getDefaultCalendar().getEvents(desde, hasta).map((e) => ({
    id: e.getId() + '|' + e.getStartTime().getTime(),
    titulo: e.getTitle(),
    inicio: Utilities.formatDate(e.getStartTime(), tz, e.isAllDayEvent() ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm'),
    todo_el_dia: e.isAllDayEvent(),
    lugar: e.getLocation() || null,
  }));
}

function leerCumples() {
  const salida = [];
  let pagina;
  try {
    do {
      const r = People.People.Connections.list('people/me', { personFields: 'names,birthdays', pageSize: 1000, pageToken: pagina });
      (r.connections || []).forEach((p) => {
        const b = (p.birthdays || []).find((x) => x.date && x.date.day && x.date.month);
        const n = (p.names || [])[0];
        if (!b || !n) return;
        salida.push({ id: p.resourceName, nombre: n.displayName, dia: b.date.day, mes: b.date.month, anio: b.date.year || null });
      });
      pagina = r.nextPageToken;
    } while (pagina);
  } catch (e) {
    console.log('No pude leer Contactos (¿agregaste el servicio People API?): ' + e);
    return undefined;
  }
  return salida;
}

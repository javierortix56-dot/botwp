# Instrucciones para Claude Code

## Asistente personal (vigente desde dic 2026)
El bot dejó de ser un resumidor de WhatsApp: es un asistente que junta lo que JO tiene que resolver desde WhatsApp, Gmail y Google Calendar, lo recuerda hasta que lo cierra y le deja manejarlo escribiendo en su propio chat. Especificación en RESUMENES.md («Asistente»). Piezas:
- **Pendientes persistentes** (tabla `pendientes`): acciones y pagos de JO, chats sin responder, mails con acción o vencimiento, eventos con fecha y recordatorios propios. Cada uno tiene número y clave estable; no se duplican entre digests y uno cerrado no se reabre. Gemini recibe los pendientes abiertos del chat y los referencia con `pid` para actualizarlos o cerrarlos.
- **Comandos en el chat propio** (`whatsapp.js` → `onComando`, lógica en `asistente.js`): «listo 3», «posponer 3 viernes», «recordame…», «cumple sí 12», preguntas libres. Lo rápido se resuelve sin IA; lo demás con `interpretarComando`. El bot responde SOLO en el chat de JO consigo mismo, nunca a terceros.
- **Gmail + Calendar + cumpleaños**: los manda una tarea programada de Claude (rutina «BotWP · sincronizar Gmail y Calendar», 8:07 y 20:07, antes de cada resumen) que lee con los conectores de Gmail y Google Calendar de JO y hace `POST /ingesta` con `X-Clave: INGESTA_KEY`. Lee el calendario principal, «Familia» y «JaviePhone» (el calendario del iPhone sincronizado con Google, que trae los cumpleaños de Facebook); los cumpleaños, solo en la corrida de la mañana. Alternativa sin Claude: el Apps Script de `apps-script/BotWP.gs` (pasos en `/google`). El bot nunca tiene credenciales de Google.
- **Cumpleaños** (tabla `cumples`): `interesa` 1/0/NULL; JO marca desde WhatsApp, la app (selección múltiple y «Limpiar») o `/cumples`. Los marcados que son hoy salen como push de ntfy con botón «Saludar» (`avisarCumplesDeHoy`). Se detectan también en los chats («feliz cumple X») y se sugieren (⭐) los de gente con la que habla.
- **App** (`app.js`, ruta `/app`, API `/api/*`): interfaz principal, instalable en el iPhone (Safari → «Agregar a inicio»; el manifiesto lleva la clave en `start_url` porque la app instalada no comparte cookies con Safari). Mismo lenguaje visual que FinanzasClaude (paleta nórdica, vidrio, dock flotante con botón central, tarjeta héroe, hojas inferiores, fuente Geist). Pestañas Hoy, Pendientes (filtro por origen, deslizar → hecho / ← posponer, agenda de 30 días por día), Chats (resúmenes por chat en `resumenes_chat` y mails resumidos; búsqueda, orden, «Preguntar» por chat) y Cumples (cinta de 12 meses que filtra, orden fecha/A–Z agrupado, filtros por origen, y «Revisar de a uno»: mazo de cartas para marcar deslizando); Análisis va en el encabezado. Tu propio cumpleaños (`config.nombre_completo`) no aparece para marcar; el botón central abre el asistente (nuevo pendiente o pregunta) y el engranaje, Ajustes. Sin dependencias ni build: el JS del cliente es una función real (`cliente`) que se inyecta con `toString()`, y los gráficos son SVG propios.
- **Análisis** (`analitica.js`, `/api/analisis?dias=7|30|90`): métricas puras sobre la base (pendientes creados vs. cerrados, tasa y días para cerrar, origen, mensajes por día, chats con más movimiento, mapa de calor día/hora, tiempo de respuesta en individuales, cumpleaños por mes) e insights armados con reglas. No usa Gemini.
- **Notificaciones** (`config.json` → `notificaciones.canal`): `"ntfy"` (default: el resumen sale como push corto con botón a la app y WhatsApp queda solo para comandos), `"whatsapp"` o `"ambos"`. Sin `NTFY_TOPIC` cae siempre a WhatsApp.
- **iPhone**: un Atajo de iOS (pasos en `/iphone`) manda el calendario Cumpleaños y la agenda de 14 días a `/ingesta` con `fuente: "iphone"`, como texto por líneas. No pisa lo de Google y no duplica cumpleaños iguales.
- **Lectura en segundo plano** (`analizarAhora`): cada `resumen.analisis_cada_horas` (default 2, de 9:45 a 23:45), al arrancar y a pedido (`POST /api/analizar`, botón «Leer ahora» en Hoy) analiza los mensajes nuevos sin mandar nada; lo leído se acumula en el ajuste `acumulado_brief` y entra en el próximo resumen. `ultimo_analisis` dice en la app cuándo se leyó por última vez. Una sola vez (ajuste `relectura_v2`) se reabrieron los mensajes de 48 h que había leído el sistema anterior.
- **Citas**: cada tema trae `cita` (texto, autor y hora de los mensajes que lo respaldan, `analisis.js`); se guarda en `pendientes.cita` y en los resúmenes por chat, y la app la muestra en «De dónde sale».
- **Nombres de la agenda**: `contactos.agenda` guarda el nombre con el que JO tiene a cada uno en el teléfono (`c.name` de Baileys) y nunca se pisa con el del perfil (`notify`); `obtenerContactos` lo devuelve primero. Los chats individuales se nombran con la agenda; si JO escribió primero ya no quedan con su propio nombre (`nombreChatIndividual`), y `repararNombresChats` corrige los viejos al arrancar.
- **Cumpleaños en chats**: palabras ampliadas (`PALABRAS_CUMPLE`/`REGEX_CUMPLE` en db.js: «feliz día», «felicidades», 🎂, 🥳…); los saludos en grupos no monitoreados se guardan ya leídos (`soloCumples`) solo para esta búsqueda. Nombre idéntico = misma persona; parecido, solo con la misma fecha (±2). Lo que aparece en tus chats queda con ⭐ aunque estuviera oculto, y Cumples ofrece revisarlo.
- **Auditoría de cumpleaños** (`asistente.auditarCumples`, `auditarCumplesGuardados`): misma persona = nombre igual o uno contenido en el otro con 2+ palabras y mismo primer nombre. Si hay calendario (manual > Contactos > iPhone) y coincide (±1 día), queda esa fecha y el resto (incluido lo sacado de WhatsApp) pasa a `duplicado_de` (no se muestra; el «me importa» y las ideas se pasan al que queda). Calendarios con fechas distintas o solo WhatsApp con fechas distintas → `conflictos` en `/api/cumples` para que JO elija. Corre al arrancar, en cada lectura y tras la ingesta.
- **Títulos de agenda cortos**: Gemini devuelve `titulo` (máx. 6 palabras, «Asado con Alejandro») para temas de tipo evento/acción y ese es el título del plan; el resumen largo queda en el chat y en la cita. Los planes que ya tenían el resumen entero de título (> 45 caracteres) se acortan una vez con una sola llamada (`acortarTitulosAgenda`; el ajuste `titulos_intentados` guarda id → intentos, un plan omitido o con guardado fallido se reintenta hasta 3 veces).
- **Planes y extras**: los eventos de WhatsApp quedan «¿van?» (`pendientes.confirmado`) hasta confirmarlos; link a Google Calendar (`linkGoogleCalendar`); push 2 h antes de los planes con hora (`avisarPrevios`); «Hace rato que no hablás con» (`chatsEnfriando`); «Suele vencer» (`vencimientosRecurrentes`); ideas de regalo (`cumples.ideas`); búsqueda en todo (`/api/buscar`).
- **Te deben respuesta** (`sincronizarEsperandoRespuesta`, fuente `esperando`, tipo `espera`): chats individuales donde el último mensaje es de JO y Gemini (`filtrarEsperandoRespuesta`) ve que pidió o preguntó algo; tras `esperando.horas_minimas` (12) h sin respuesta → pendiente «⏳» y push. Se cierra solo cuando la otra persona contesta o pasan `esperando.dias` (7). La consulta distingue quién pidió qué: lo que JO pidió no es tarea suya.
- **Fluidez de la app** (no romper): los datos de cada vista se marcan «viejos» y se refrescan por detrás (`invalidar`/`refrescar`, nunca poner `estado.x = null` para recargar: eso trae esqueleto y parpadeo); `pintar` no toca el DOM si el HTML no cambió; la animación de entrada es solo al cambiar de pestaña. Hoy se guarda en `localStorage` (`cache:hoy`) para arrancar al instante y las otras pestañas se precargan. El servidor comprime con gzip (`enviarCuerpo`), arma la página una vez (`enviarApp`) y guarda 10 min lo pesado de Hoy (`memo`). Diagnóstico de navegación: Playwright en iPhone 13, claro y oscuro (errores, desbordes, toques < 32 px, tiempos, esqueletos al volver).
- **Notificaciones de la app (Web Push)**: sin dependencias (`enviarWebPush` en index.js: claves VAPID P-256 en el ajuste `vapid`, JWT ES256 y cifrado aes128gcm RFC 8291 con `crypto`). Service worker en `/sw.js` (público, `app.SERVICE_WORKER`): al tocar la notificación abre la app instalada (ntfy en el iPhone abre Safari). Se activan en Ajustes → «Notificaciones de la app» (`/api/push/*`); con al menos un dispositivo suscripto (`push_subs`), `postNtfy` manda por Web Push y usa ntfy solo como respaldo.
- **Pestaña Chats** (`organizarChats`): por chat, temas vivos en «para vos» (te piden o prometiste), «próximo» (fecha por delante), «contexto» y «charla»; lo resuelto, lo vencido y lo que JO cerró (✓ por tema o «Ya vi todo», `POST /api/chats`, se conserva al reanalizar) no se muestra. Los chats sin nada vivo van a «Sin novedades». Mails: solo acción/vence/evento arriba, informativos plegados, avisos automáticos (`esRemitenteAutomatico`: GitHub, no-reply…) fuera. Un acuerdo con fecha en un chat individual entra a la agenda como «¿va?» aunque Gemini lo deje como info (`planesDesdeResumenes` hizo lo mismo una vez con lo ya resumido).
- **Brief**: pendientes numerados + agenda 7 días + cumpleaños + un resumen corto por grupo (máx. `asistente.temas_por_grupo`, catálogos como conteo por rubro). El detalle completo va al panel.
- **Baileys 7.2.0** (fijado, sin `^`): desde dic 2026 WhatsApp manda los estados de contactos como stanzas `<status>`; Baileys 6.7.x no las procesaba, el servidor frenaba la entrega de todo lo que venía detrás y cortaba cada ~50 min («Stream Errored (ack)»): la conexión quedaba sorda y no llegaba ningún `messages.upsert`. La 7.x las maneja (`CB:status`). Es ESM, se carga con `require()` (Node ≥ 20.19). En el log: «[WA] WhatsApp terminó de entregar lo pendiente» confirma que los eventos se liberan; «[WA] Detalle del corte» dice qué stanza reclamó WhatsApp si vuelve a cortar.
Pruebas: `npm test`.

## Qué es este proyecto
Asistente personal sobre WhatsApp: monitorea mensajes (y Gmail/Calendar vía Apps Script), analiza con Gemini, guarda lo accionable como pendientes persistentes y manda **dos resúmenes por día — 8:30 y 20:30** (`config.json` → `resumen.horas_digest`) al chat privado de JO, donde además responde a sus comandos. Cada resumen es un único mensaje: saludo + titular (Gemini), «📌 Para resolver» (pendientes numerados por urgencia: VENCIÓ / HOY / MAÑANA primero), «📅 Próximos 7 días» (eventos de WhatsApp, Gmail y Calendar), «🎂 Cumpleaños» (los que le importan y los nuevos para marcar), «📢 Tus grupos» (resumen corto; el detalle de todos los temas queda en el panel) e intereses. Si no hay nada manda «✅ Todo tranquilo», así JO sabe que el bot está vivo. Las **imágenes** de los chats monitoreados se describen con Gemini (multimodal) al capturarlas (`vision.describir_imagenes`). **Links** e imágenes/videos/documentos sin caption también se capturan.

## Stack — no cambiar sin preguntar
- Node.js (CommonJS, no ESModules)
- @whiskeysockets/baileys para automatizar WhatsApp
- @google/generative-ai para Gemini 2.5 Flash Lite
- @libsql/client para Turso (base de datos)
- node-cron para el scheduler de los digests (11:00 y 21:00)
- dotenv para variables de entorno

## Hosting — no cambiar sin preguntar
- Render.com (servidor 24/7)
- Turso (base de datos SQLite en nube)
- GitHub (repositorio, auto-deploy a Render)

## Estructura de archivos — respetar siempre
```
index.js       → arranque, inicializa todo, corre el cron
whatsapp.js    → leer mensajes, enviar resumen
gemini.js      → llamadas a Gemini API
db.js          → todas las operaciones con Turso
filtros.js     → lógica de VIPs y palabras clave, opciones por grupo e intereses
formato.js     → formato puro de la sección de grupos, intereses y detalle (con tests)
panel.js       → páginas HTML del panel web (funciones puras, un solo estilo, mobile-first)
analisis.js    → motor de análisis por conversación (estado consolidado por chat)
app.js         → la app (HTML + JS del cliente en un solo archivo) y su manifiesto; app-icono.png es el ícono
analitica.js   → métricas de la pestaña Análisis (funciones puras, con tests)
asistente.js   → lógica pura del asistente: comandos, fechas en castellano, cumpleaños, secciones del brief (con tests)
apps-script/   → BotWP.gs: script para la cuenta de Google de JO (Gmail, Calendar, Contactos → /ingesta)
config.json    → configuración editable por el usuario
.env           → API keys (nunca tocar ni subir a GitHub)
```

## Reglas importantes

1. Nunca modificar .env ni sugerir poner API keys en el código
2. Nunca usar ESModules (import/export), solo require()
3. Siempre manejar errores con try/catch — el bot no debe caerse por un mensaje raro
4. Los logs deben ser claros: indicar qué hora es, cuántos mensajes se procesaron, si hubo errores
5. No agregar dependencias nuevas sin preguntar primero
6. Gemini en batches de ~25 mensajes por llamada (`config.max_mensajes_por_batch`). Se subió desde 5 para darle más contexto al modelo: menos fragmentación de temas, menos duplicados y menos llamadas (más barato, no más)
7. La sesión de WhatsApp se guarda en Turso y se restaura al arrancar
8. Cada digest enviado se persiste en la tabla `reportes` y se puede auditar en el endpoint `/reportes`
9. **Modo ahorro de notificaciones** (`config.json` → `conexion.modo_ahorro_notificaciones`): **AHORA DESACTIVADO por default.** Se apagó porque desconectaba el bot casi todo el día y se perdía la mayoría de los mensajes (capturaba solo los pocos que WhatsApp reenviaba al reconectar). Con conexión **24/7** el bot captura todo en vivo; para no perder las push del teléfono re-afirma presencia `unavailable` cada 4 min (`presenciaInterval`). Si JO reporta que dejan de llegarle notificaciones al teléfono, volver a poner `modo_ahorro_notificaciones: true`. La descripción de abajo aplica solo cuando el modo ahorro está en `true`: el bot se desconecta de WhatsApp entre tareas para que el teléfono de JO quede como único dispositivo activo y las push nunca se supriman. Se conecta solo para los digests programados y los pedidos manuales; al reconectar espera a que baje la cola de mensajes offline (`esperarSincronizacion`) antes de analizar, así el digest no sale incompleto. Los mensajes que llegan mientras está desconectado los entrega WhatsApp como `append` al reconectar — no se pierde nada. No cambiar este comportamiento sin preguntar: existe porque a JO le dejaban de llegar notificaciones al teléfono. **Ventanas de conexión (aflojadas para no perder mensajes):** el bot queda conectado `conexion.minutos_conectado_tras_tarea` (default 10) minutos tras cada tarea y `esperarSincronizacion` espera hasta `conexion.sync_max_segundos` (default 240) con `conexion.sync_quiet_segundos` (default 20) de silencio. Son ventanas largas a propósito: con muchos mensajes acumulados (grupos archivados) y fallos de descifrado `Bad MAC`, Baileys reintenta pidiendo los mensajes de nuevo y esos reenvíos tardan; quedarse conectado más tiempo deja que el backlog completo y los reintentos terminen antes de desconectar. Si estas ventanas se bajan mucho, vuelve el digest "casi vacío".

10. **Panel privado**: todo el panel (salvo /health y las pantallas de estado/QR) exige la clave. El link con la clave va al final de cada resumen de WhatsApp (nunca a ntfy ni al historial) y deja una cookie de 1 año. Sin clave, el panel ofrece "mandame el link" solo al WhatsApp del dueño. No agregar rutas que muestren chats sin pasar por esa verificación.
11. **Economía de Gemini (plan gratis)**: todas las llamadas pasan por `callGemini` (cola con `gemini.min_ms_entre_llamadas`, tope `gemini.max_llamadas_dia`, reintento de 429 por minuto, corte en cuota diaria). No llamar al modelo por fuera de esa función. Contexto acotado (`resumen.mensajes_contexto`), chats con solo saludos/ok/emojis no se analizan (`esTrivial`), mensajes que fallan `resumen.max_intentos` veces se abandonan, imágenes con caché por hash y tope `vision.max_por_dia`.
12. **Config del panel en Turso** (tabla `ajustes`, clave `config_usuario`): lo que se edita en /configurar se vuelve a aplicar al arrancar; config.json en Render se pierde en cada deploy.
13. Nunca loguear objetos de sesión de Signal/Baileys: tienen claves privadas (whatsapp.js las filtra).
14. **Comandos**: solo se aceptan mensajes `fromMe`, en vivo (`notify`, últimos 10 min), en el chat de JO consigo mismo (número o LID). El eco de lo que manda el bot se filtra con `textosEnviando`. Ese chat nunca se guarda en `mensajes`. `asistente.comandos: false` los apaga.
15. **/ingesta** es la única ruta privada que no usa la cookie: exige el header `X-Clave` igual a la clave del panel o a `INGESTA_KEY`. La clave solo se muestra en `/google` (página privada), nunca en logs.
16. **/api/*** responde 401 en JSON sin la cookie; `/icono.png` es la única ruta pública nueva (no muestra datos).

## Variables de entorno disponibles
- GEMINI_API_KEY
- TURSO_URL
- TURSO_TOKEN
- MY_WHATSAPP_ID
- NTFY_TOPIC (opcional: notificaciones push y alertas)
- PANEL_KEY (opcional: clave fija del panel; si falta se genera una y se guarda en Turso)
- PUBLIC_URL (opcional: URL pública; si falta se usa RENDER_EXTERNAL_URL)
- INGESTA_KEY (opcional: clave que solo permite `POST /ingesta`; la usa la tarea programada de Gmail/Calendar y no abre el panel)

## Cómo probar cambios
1. Correr localmente con `node index.js`
2. Verificar logs en consola
3. `npm test` (corre todos los tests de a uno)
4. Si funciona, hacer commit — Render despliega automáticamente

## Lo que NO hace este bot
- No responde mensajes de otras personas: solo contesta los comandos que JO escribe en su propio chat
- No monitorea todos los chats, solo los de config.json
- No usa WhatsApp Business API (usa Baileys)
- No compara precios ni busca productos en supermercados

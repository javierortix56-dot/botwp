# Asistente (vigente)

Reemplaza a «resumir todo» como foco del bot. Lo de abajo («Resúmenes centrados en JO») sigue vigente para el análisis por chat y el detalle del panel.

## Pendientes
- Tabla `pendientes` (`tipo`: accion, pago, responder, mail, recordatorio, evento; `estado`: abierto, hecho, descartado, vencido, pasado, ignorado). Cada ítem tiene número (id) y una `clave` estable: `wa:<chat>|<tema>`, `sr:<chat>:<ts>`, `gm:<gmail_id>`, `manual:…`.
- WhatsApp: entra lo `para_mi` pendiente (acción/pago) y los eventos con fecha (los de JO y, en grupos que no son de compraventa, los de relevancia 2+). Al analizar, Gemini recibe los pendientes abiertos del chat y marca con `pid` el que corresponde: así se actualiza o se cierra el mismo ítem (temas `resuelto`/`cancelado` → `cerrados`).
- Un pendiente cerrado no se reabre aunque el análisis lo vuelva a ver. Los eventos pasan a `pasado` al vencer; lo que no tiene fecha y nadie tocó en 21 días, a `vencido`.
- 🆕 marca lo creado después del último digest.

## Chats sin responder
- Antes era una lista recalculada en cada digest, sin forma de decir «ya lo hablé por teléfono». Ahora cada chat es un pendiente `responder` (la clave lleva el timestamp del último mensaje ajeno).
- Sale de la lista si JO contesta (texto, audio, sticker, reacción), si atiende una **llamada** de esa persona (se guarda `[llamada]` como mensaje propio; solo se ven las llamadas que WhatsApp avisa a los dispositivos vinculados, en la práctica las entrantes), con «listo N» / «ya hablé con X», o al pasar `sin_responder.dias`. Si la persona vuelve a escribir, vuelve.
- Gemini decide una sola vez por mensaje si espera respuesta; lo que no espera queda `ignorado` y no se vuelve a consultar.

## Gmail y Calendar
- `apps-script/BotWP.gs` corre en la cuenta de Google de JO cada 30 min y hace `POST /ingesta` (header `X-Clave`): mails de 2 días sin Promociones/Social/Foros (1500 caracteres), agenda de 14 días y, una vez por día, cumpleaños de Contactos (People API). Instrucciones con la URL y la clave ya completas en `/google`.
- En cada digest, una llamada a Gemini por hasta 40 mails: `accion` → 📧, `vencimiento` → 💰 con fecha, `evento` → agenda; `info` y `descartar` no generan pendientes. Cada mail queda con su clase y un resumen de una línea en `correos` (pestaña Chats → Mails; la publicidad no se muestra).
- Un evento de la agenda (Calendar, mail o WhatsApp) se puede sacar desde la app («Ya está, sacarlo»): queda en `agenda_oculta` por fecha+título y no vuelve a aparecer aunque la rutina lo mande de nuevo.

## Cumpleaños
- Tabla `cumples`; `interesa` 1 (avisar), 0 (no mostrar nunca), NULL (sin marcar). Fuentes: Google, WhatsApp (detectados con «feliz cumple…», hasta 3 llamadas por digest; si JO saludó, quedan marcados), manual.
- El brief muestra los que importan en 7 días y hasta 6 sin marcar con su número para «cumple sí N» / «cumple no N». ⭐ = la persona está en tus chats de WhatsApp. El calendario del iPhone llega por Google (calendario «JaviePhone») o por el Atajo.
- Aviso: en cada digest, una push de ntfy por cada cumpleaños marcado que es hoy, con botón «Saludar» (wa.me) si el nombre coincide con un único contacto de WhatsApp. Uno por persona y día (ajuste `cumples_avisados`).
- «Limpiar»: `POST /api/cumples {accion:'triage'}` oculta de un saque los sin marcar que no aparecen en tus chats; los marcados no se tocan.

## Comandos (chat de JO consigo mismo)
Rápidos, sin IA: `ayuda`, `pendientes`, `cumples`, `semana`, `resumen`, `listo 3 5`, `descartar 4`, `posponer 3 viernes|mañana|15/12|en 3 días`, `cumple sí 12`, `cumple no 12`, `cumple Martín 14/3`, `recordame … [fecha] [a las HH]`. El resto lo interpreta Gemini (cerrar, posponer, crear, consulta, cumple). Las consultas usan los mensajes guardados de 30 días que coinciden con la pregunta, más los resúmenes por chat de 3 días y los últimos 15 mails resumidos (Gemini, misma cola `callGemini`). Los recordatorios con hora avisan por WhatsApp y ntfy (cron cada 5 min).

## App y notificaciones
- `/app` es la interfaz principal: Hoy (titular, pendientes con un toque para cerrar o posponer, agenda de 7 días, cumpleaños, grupos), Pendientes (alta en lenguaje natural: «llamar al electricista el viernes a las 10»), Cumples (filtro sin marcar / ⭐ / ✖, buscador, desmarcar), Preguntar (mismo motor que los comandos de WhatsApp) y Más.
- Por defecto (`notificaciones.canal: "ntfy"`) el resumen ya no se manda por WhatsApp: llega una push de ntfy con lo de hoy y los 5 pendientes más urgentes, y el toque abre la app. Los recordatorios con hora también van por ntfy. WhatsApp sigue respondiendo comandos («app» devuelve el link).
- Domingo a la noche (resumen de las 20:30): push «📅 Tu semana» con eventos, vencimientos y cumpleaños marcados de los próximos 7 días, una vez por domingo (ajuste `semana_avisada`). El comando `semana` devuelve lo mismo cuando quieras.
- Agenda sin duplicados: un mismo asunto el mismo día (palabra significativa en común, `mismoAsunto`) sale una sola vez, y un evento del calendario que repite un pago o acción de Gmail con esa fecha no se muestra (ya está en pendientes).
- «Saludar» abre WhatsApp con el mensaje armado («¡Feliz cumple, Juan! 🎂…»). En Hoy, si cumple alguien que te importa, los cumpleaños van arriba.
- **Al día entre resúmenes**: los chats se leen cada 2 h (9:45–23:45) sin notificar; Hoy muestra «Al día: leí tus chats hace X» o «N mensajes nuevos sin leer» con un botón «Leer ahora». «Nada para resolver» significa que leyó todo y no encontró nada, no que falte sincronizar.
- **De dónde sale**: al tocar un pendiente o un evento se ve la cita textual del mensaje (quién y cuándo). Las fechas relativas («mañana», «el viernes») se calculan desde la fecha de ese mensaje.
- Los eventos de la agenda tienen su círculo para sacarlos sin abrirlos (con Deshacer).
- **Planes**: lo que se detecta en un chat entra como «¿va?» (Hoy → «Planes que vi en tus chats»): ✓ lo confirma, ✕ lo descarta; desde el evento, «Agregar a Google Calendar». 2 h antes de un plan con hora llega una push con lo que se habló.
- **Hoy** suma «Suele vencer» (pagos que llegan todos los meses y este todavía no; necesita 2 meses de historia) y «Hace rato que no hablás con» (chats con 5+ mensajes tuyos en 120 días y nada en 3 semanas).
- **Cumpleaños**: tocá uno para anotar ideas de regalo (salen en la push del día). Búsqueda (lupa) en pendientes, agenda, cumpleaños, temas, mails y mensajes.
- **Te deben respuesta**: si pediste o preguntaste algo en un chat individual y en 12 h no te contestaron, aparece en Pendientes con ⏳ y llega una push («Sebastian no te contestó: le pediste que te traiga…»). Se va solo cuando contestan.
- Pestaña **Chats** (`/api/chats`): un resumen vivo por grupo y por persona (tabla `resumenes_chat`, hasta 30 temas, se va acumulando en cada análisis) y los mails resumidos con etiqueta Acción/Vence/Evento/Info.
- Selección múltiple en Pendientes (Hecho/Descartar, `POST /api/pendientes {ids, accion}`) y en Cumples (Avisar/Ocultar).
- El último resumen guarda titular, grupos e intereses en el ajuste `ultimo_brief`, que la app muestra; lo demás lo lee en vivo de la base.

## Análisis
Pestaña de la app con período de 7, 30 o 90 días (`/api/analisis`, `analitica.js`): pendientes cerrados (hechos y descartados) contra los nuevos, mediana de días para cerrar, comparación con el período anterior, abiertos por origen, mensajes recibidos por día o semana, chats con más mensajes, mapa de calor por día y hora (hora argentina), mediana de horas hasta que JO contesta en chats individuales (tope 7 días), cumpleaños por mes y uso de Gemini del día. Los «insights» salen de reglas, sin IA. Lo `ignorado` (chats que no esperaban respuesta) y los eventos no cuentan como pendientes.

## iPhone
Atajo de iOS (pasos con URL y clave en `/iphone`), automatizado a las 7:00: `POST /ingesta` con `{ fuente: "iphone", cumples_texto, agenda_texto }`. Cumpleaños: líneas `Título|AAAA-MM-DD` («Cumpleaños de X», «X’s Birthday»); agenda: `Título|AAAA-MM-DD HH:MM|Lugar` (00:00 = todo el día). La agenda se reemplaza por fuente; un cumpleaños igual (nombre y fecha) a uno ya cargado no se duplica.

## Grupos
En el resumen va un resumen corto: hasta `asistente.temas_por_grupo` (3) temas de relevancia 2+ por grupo, sin repetir lo que ya está en pendientes o agenda; los grupos de compraventa como «N publicaciones (Ropa 4, Hogar 2…)». Todo lo demás, en el detalle del panel.

# Resúmenes centrados en JO

- Se capturan mensajes recibidos y enviados; `es_propio` se agrega de forma aditiva a Turso al arrancar. No cambia la sesión de WhatsApp.
- Cada chat se analiza por separado. Cada bloque actualiza un estado consolidado, incluyendo resoluciones y cancelaciones posteriores.
- Solo acciones y pagos explícitamente aplicables a JO y pendientes aparecen en «Para resolver». Fechas relativas usan la fecha del mensaje en Buenos Aires.
- Se agregan novedades relevantes de grupos y síntesis de conversaciones individuales. La selección usa los grupos configurados, no el estado archivado de WhatsApp.
- El digest automático lee hasta 50 mensajes ya procesados de los últimos siete días por chat activo como contexto. No los marca de nuevo ni repite temas sin evidencia nueva.
- **Chats sin responder** (`config.sin_responder`): cada digest incluye «💬 Te escribieron y no respondiste», con los chats individuales de los últimos 7 días cuyo último mensaje es de la otra persona, tiene al menos 3 horas y no tiene respuesta de JO. Se calcula con `es_propio`, no con el estado de leído, así que cuenta aunque JO lo haya leído. Gemini descarta en una sola llamada los que no esperan respuesta (agradecimientos, stickers, avisos automáticos, códigos). No marca nada: el chat sigue apareciendo hasta que JO contesta. Si Gemini falla, se muestran todos con un aviso. El botón «Chats sin responder» de la página del bot (`/sin-responder`) manda solo esa lista. Solo aplica a chats individuales, no a grupos.
- **Detalle de grupos** (en `config.json`, por grupo, editable desde `/configurar`):
  - `"modo": "catalogo"` para grupos de compraventa (ej. el Roperito): cada artículo ofrecido o buscado es un ítem propio, agrupado por vendedor, con precio y datos si se mencionan; los vendidos se ocultan en WhatsApp y se muestran tachados en el detalle. Tope en WhatsApp: `resumen.max_items_catalogo` (20).
  - `"detalle": "alto"`: no se filtra por interés ni se descartan ofertas, cumpleaños ni temas de relevancia 1, y cada tema puede ocupar hasta 2 frases. Tope en WhatsApp: `resumen.max_temas_grupo_alto` (40). `"detalle": "normal"` vuelve al resumen estricto (tope `max_temas_grupo`, máximo 5).
  - **Defecto**: `resumen.detalle_defecto: "alto"` aplica el detalle alto a todo chat sin `detalle` propio, individuales incluidos (de esos se muestran hasta `resumen.max_temas_conversacion`, 8). Para volver al resumen estricto en todos: `"detalle_defecto": "normal"`.
  - Cuando el mensaje de WhatsApp deja ítems afuera se guarda el **detalle completo** (sin topes, con vendidos y charla menor) como reporte y se agrega al final el link `/reporte?id=N`. La base URL sale de `PUBLIC_URL` o `RENDER_EXTERNAL_URL`.
  - **Intereses** (`resumen.intereses`, lista de palabras): cualquier mensaje recibido que las mencione, en cualquier chat, aparece en «🔔 Coincidencias con tus intereses». Búsqueda sin acentos ni mayúsculas, desde inicio de palabra; no usa Gemini.
- **Formato por chat** (formato.js): cada grupo se ordena por clase — 📢 Avisos, 📅 Fechas y eventos, 🙋 Piden o buscan, 🎁 Ofrecen, 🎉 Social, 💬 Charla — y, dentro de pedidos y ofrecimientos, por rubro (🏠 Alquileres, 👕 Ropa, 🍪 Comida…), con el nombre de quien publica al final de cada línea. Gemini asigna `clase` y `rubro` a cada tema. Precios en negrita, ❗ en lo de relevancia 3, ⚠️ HOY / ⏰ MAÑANA / 🗓️ día en lo que tiene fecha, y separadores entre secciones.
- **Tus conversaciones**: en WhatsApp solo va lo sustancial (relevancia 2+); saludos, agradecimientos y charla de cortesía quedan en el detalle web. Si preguntaste o pediste algo concreto y no te contestaron, Gemini lo marca (`esperando_respuesta`) y sale primero con ⏳ *Esperás respuesta*.
- Tus audios, stickers y reacciones en chats individuales se guardan con un marcador (`[nota de voz]`, `[sticker]`, `[reacción 👍]`) para que cuenten como respuesta en «sin responder».
- Cada tema requiere ids válidos de evidencia. Un fallo de análisis deja el chat pendiente y evita publicar un estado parcial.
- Sin dependencias o servicios pagos nuevos. El contexto y separar chats pueden aumentar el uso de la cuota existente de Gemini; no se modifica facturación ni modelo.

## Panel y costos

- **Panel** (`/`): estado en vivo (conexión, último y próximo resumen, mensajes en espera, uso de Gemini del día), resúmenes a demanda (lo nuevo, 24 h, 3 días, 7 días), chats sin responder, historial, configuración, prueba y re-vinculación. Las acciones largas corren en segundo plano y la página responde al instante.
- **Acceso**: privado con clave; el link llega en un mensaje corto aparte justo después de cada resumen de WhatsApp (pegado al final de un resumen largo quedaba escondido bajo «Leer más»). Re-vincular WhatsApp ya no requiere reiniciar Render: borra la sesión y muestra el QR solo.
- **Alertas ntfy**: un aviso corto (titular, lo más urgente y conteos) con botón «Ver resumen» que abre el resumen completo en el panel, donde se ve como una tarjeta por sección. Prioridad según urgencia (alta si hay algo para HOY o vencido, baja si está todo tranquilo), y avisos urgentes si WhatsApp se desvincula o un resumen no se pudo mandar.
- **Gemini gratis**: uso típico ~20-30 consultas por día contra un tope propio de 900 (el gratuito de Google es ~1000). Si se agota, el resumen lo dice y los mensajes quedan para el siguiente.

## Límites

La clasificación sigue dependiendo de Gemini. Las pruebas simulan sus respuestas: validan aislamiento, consolidación y fallos, no garantizan su precisión semántica real. Las respuestas propias descartadas anteriormente no están disponibles salvo que WhatsApp las reenvíe. Audios y contenido interno de documentos no se transcriben. No es un gestor persistente de tareas: el contexto es limitado y no recuerda indefinidamente pendientes antiguos.

## Verificación

`npm test` (corre los tests de a uno: uno de ellos escribe config.json)

Después del despliegue, verificar conexión y revisar el siguiente digest con conversaciones reales, especialmente solicitudes ya contestadas y pagos de terceros.

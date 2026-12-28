# Sitio MG Eventos (mgeventos.co) — contexto para Claude

Frontend estático (HTML, CSS y JS puros, sin build) publicado con GitHub Pages
en **https://mgeventos.co** (archivo `CNAME`). El backend es el repo hermano
`ticketera-apps-script` (Google Apps Script + Google Sheets).

**Este repo es público:** todo lo que se escribe aquí, incluido este archivo y
su historial, lo puede leer cualquiera. El contexto interno (negocio,
protección de datos, dominio y correo, ambiente de pruebas, historial de
decisiones, Plan de auditoría) está en el `CLAUDE.md` de
`ticketera-apps-script`, que es privado: leerlo antes de cambiar algo aquí.
No volver a poner en este archivo correos personales, ids de hojas o
carpetas, configuración de cuentas ni detalles de la operación.

**⚠️ Importante:** varias conversaciones de Claude editan estos repos en
paralelo. En las sesiones en la nube no se commitea directo a `main`: se trabaja
en la rama `claude/...` de la sesión y se abre un PR para revisión. Al fusionar
a `main`, GitHub Pages publica solo (no hay más pasos).

## Qué es cada cosa

- `config.js`: URL única de la API (la implementación de Apps Script). Las tres
  claves apuntan a la misma URL; no crear otra implementación.
- `_config.yml`: le dice a GitHub Pages que no publique este `CLAUDE.md`.
- Páginas públicas: `index.html` (inicio con intro animada y video),
  `eventos/` (cartelera; las tarjetas realizadas usan `.event-card.realizado`
  con el sello «EVENTO REALIZADO» y SOLD OUT: Adviento y, desde el 20/12/2026,
  Retiro de Parejas), `eventos/adviento/` (evento actual; los videos de los
  sacerdotes están en la lista `SLIDES` al final del HTML), `servicios/`,
  `contacto/`, `politica-privacidad.html`, `terminos-servicio.html`,
  `eliminacion-datos.html`. Si cambia un proveedor que trata datos, actualizar
  la política y su versión.
- Páginas de operación (con sesión): `panel.html` (login y panel),
  `reportes.html` (ventas, compradores, reenvío de entradas, "Ventas por
  fecha", almuerzos; escribir «cortesías» en Buscar comprador las lista todas; `reportes.html#ventas` abre esa pestaña; REP-C2: la tarjeta «Compras» cuenta cobros y «Asistentes» cédulas), `usuarios.html`
  (usuarios y roles), `activar.html` (enlace de un solo uso para definir la
  contraseña), `politica-password.js` (política de claves).
- `sesion-recordada.js`: casilla «Recordar en este celular (12 horas)» del
  acceso (`index.html`): copia la sesión a `localStorage` y la restaura en
  `panel`, `reportes`, `usuarios` y `configuracion`. Se carga antes de los
  scripts de cada página; cerrar sesión la borra. Al cambiarlo, subir su `?v=`.
- `lector/`: lector de QR de la puerta (`mgeventos.co/lector`). Vive aquí porque
  la sesión se guarda por dominio. Librería html5-qrcode guardada en
  `lector/vendor/` y CSP estricta. `lector/puerta.js` valida en el Worker de
  Cloudflare con respaldo en Apps Script y en una lista guardada en el
  celular; la franja `#estadoPuerta` dice qué capa está activa. Reglas:
  - Al cambiar `lector.js`, `puerta.js` o `lector.css`, subir su `?v=` en
    `lector/index.html`.
  - La CSP solo deja conectar a Google y a la dirección exacta del Worker: si
    cambia, cambiarla en `lector/index.html`.
  - Los archivos `config-pruebas.js` y `entrar.*` del repo de pruebas no se
    copian aquí.
- `envivo/`: página de la transmisión en vivo (`mgeventos.co/envivo`) para
  quien compró una entrada virtual: pide el código personal (o lo trae el QR
  con `?c=`), habla con el Worker de la transmisión (`config-envivo.js`) y
  muestra el video firmado de Cloudflare Stream. Reglas:
  - Copia exacta de `mg-eventos-pruebas/envivo/`: los cambios se prueban
    allá primero.
  - hls.js **completo** en `vendor/` (el *light* no lee la pista de audio
    aparte de Stream). La firma solo se renueva en las listas `.m3u8`.
  - Botón «Temario y talleres del retiro» (25/12/2026): abre
    `../materiales/fin-de-ano/` en otra pestaña; sale debajo del video y en
    la espera (`.material-espera`, oculto en los demás avisos). La portada del
    video es `poster-envivo.jpg` (1600×900; al cambiarla subir su `?v=`).
    La misma imagen va en la pantalla del código y en la espera
    (`.flyer.ancha`, en lugar del flyer vertical), y la pantalla del código
    también trae el botón del temario.
    El Retiro de Fin de Año se hizo directo aquí: `mg-eventos-pruebas/envivo/`
    sigue con la versión de Adviento.
  - Sin señal en el vivo (25/12/2026): letrero sobre el video («La producción
    del evento aún no ha iniciado»; si ya se había visto video, «Se fue la
    señal un momento») y `envivo.js` vuelve a pedir el video solo (hls.js no
    reintenta la lista si falló la primera vez). La tarjeta lateral dice el
    tiempo por entrada (1.200 min desde el 27/12/2026, antes 1.080; `MAX_MINUTOS` del Worker) y hasta cuándo
    queda la grabación (30/12 11:59 p. m., Bogotá): cambiarlos con el Worker.
  - Pregunta escrita (26/12/2026, en vivo): la caja ya no trae el ejemplo
    «Tu ciudad o país» (confundía con la intención); dice «Escribe tu
    respuesta». El Worker sigue pidiendo solo letras y máximo 25.
  - Grabación (26/12/2026, GRAB-FDA): con el video en pausa en la
    grabación la página deja de latir, así no gasta los minutos del tope
    (el Worker cobra por latido con la página abierta). Al dar play vuelve
    a latir y, si la pausa pasó de 10 h, recarga en el minuto donde iba.
    `envivo.js` v=20. Desde el 27/12/2026 la parte 1 de la grabación
    arranca en el minuto 25 y no deja devolverse antes (`SALTAR_INICIO`;
    los primeros 25 min eran espera). Si se sube un video ya editado,
    quitarlo. Desde el mismo día también salta 1:11:36–1:16:35 y 2:28:00–2:59:00 (lista `SALTOS`). `envivo.js` v=24.
  - Grabación trabada (28/12/2026): si el video lleva 15 s quieto (45 s si
    siguen llegando pedazos) se recarga solo en el mismo minuto. Un solo
    intento de «entrar» a la vez y se manda la sesión anterior para que el
    Worker no lo cuente como cambio de pantalla. `envivo.js` v=25.
  - CSP estricta y sin analítica. Al cambiar `envivo.js` o `envivo.css`,
    subir su `?v=` en `envivo/index.html`; si cambia la dirección del
    Worker, cambiarla en `config-envivo.js` y en la CSP.
  - `envivo/panel/`: panel de quien transmite (señal, pregunta del
    momento y resultados; solo SUPERADMIN). Carga `../../config.js`; en
    pruebas, `../../lector/config-pruebas.js` (única diferencia con la
    copia de pruebas).
- `eventos/fin-de-ano/`: inscripción y pago en línea del Retiro de Fin de Año
  (copia de `mg-eventos-pruebas/eventos/fin-de-ano/`; los cambios se prueban
  allá primero). Habla solo con el Worker de pagos (`config-pagos.js`) y su
  CSP solo deja conectar a esa dirección: si cambia, cambiarla en
  `config-pagos.js` y en la CSP de `index.html`. Sin analítica (la CSP la
  bloquea). `condiciones.html` son las condiciones de compra. Al cambiar
  `compra.js` o `compra.css`, subir su `?v=`.
  Modo virtual: cuando `compra_info` dice que la presencial está agotada y la
  virtual abierta, la página muestra la franja «PRESENCIAL AGOTADO», la
  tarjeta «Vive el retiro desde casa», la ventana de lectura obligatoria y el
  formulario virtual (clases `pres-agotado` y `modo-virtual`). El selector de
  países del celular está en `assets/paises-telefono.*`.
  Invitación en video del padre (`invitacion.js`, `<dialog>` con
  `videos/invitacion-padre-freddy.mp4`; `#invitacion` la abre): la CSP
  lleva `media-src 'self'`. Al cambiar `invitacion.js`, subir su `?v=`.
  `como-comprar-presencial/`: el paso a paso de la inscripción presencial (agotada;
  queda como consulta, sus tarjetas son las 12 de `img/`). `como-comprar/`: paso a paso de la compra de la **entrada virtual** desde el
  20/12/2026 (antes explicaba la inscripción presencial, ya agotada; las 10
  tarjetas en `img/` y el mismo paso escrito al lado, porque el agente de
  WhatsApp lee texto). Atajos `#paso-1` … `#paso-8` y `#si-algo-sale-mal`. Página normal (sin CSP, con analítica). Si cambia la
  compra, cambiar aquí la tarjeta y el texto del paso.
- `eventos/retiro-parejas/`: inscripción del Retiro de Parejas con Sed (copia
  de `mg-eventos-pruebas/eventos/retiro-parejas/`; los cambios se prueban allá
  primero). Una inscripción = una pareja, con reserva (abono) o pago total, y
  pago del saldo con el código WEB (`?saldo=`). El QR del encuentro trae
  `?c=<código>`: hasta la hora pública solo entra quien lo trae. Habla solo con
  el Worker de pagos (`config-pagos.js`, evento PAR-2026) y su CSP solo deja
  conectar a esa dirección. No aparece en la cartelera. Al cambiar `compra.js`
  o `compra.css`, subir su `?v=`.
- `configuracion.html`: datos, cupos, precios, fechas de venta, transporte e
  interruptor de compra en línea de cada evento (solo SUPERADMIN).
  `panel.html` muestra una ficha por evento y `reportes.html` y
  `usuarios.html` mandan el evento escogido. `panel.html` tiene dos vistas:
  primero «Tus eventos» (solo las fichas) y, al tocar una, el panel de ese
  evento con sus módulos (`#evento`; «← Mis eventos» vuelve). «Volver al
  panel» abre los módulos del evento ya escogido; `panel.html#zonaEventos`
  («Cambiar de evento») abre las fichas; el login de `index.html` olvida el
  evento. El Resumen de `reportes.html` pinta el bloque de virtuales, de
  transporte (bus) y de almuerzos solo si el evento los tiene.
- `materiales/`: material de los retiros (`mgeventos.co/materiales/?e=<ID del evento>`).
  Lo abre el botón «Ver material» de la plantilla de WhatsApp `material_retiro`.
  Pide la lista a la acción pública `material_listar` de la API: solo llegan los
  temas cuya hora ya pasó (el candado está en el servidor, los PDF viven en
  Drive y no en este repo). Cada tema trae solo «Abrir PDF» (abre el visor de Drive en otra pestaña; desde ahí se descarga); la página
  se actualiza sola cada minuto. Sin CSP propia, con analítica, `noindex`.
  `materiales/fin-de-ano/`: página propia del Retiro de Fin de Año (cada tema con su taller en un recuadro «TEMA N» (un título que empieza por «Taller» se agrupa con el tema anterior; se ordena por la columna Orden); con ventana «Recomendaciones» para presencial y virtual: sale sola la primera vez, se recuerda en `localStorage` con la clave `mg_rec_fda_v1` y se reabre con una franja dorada bajo las imágenes y, en celular, un botón fijo abajo; al final, el recuadro «MEMORIAS» con las 6 láminas de la introducción, `img/memorias-1.jpg` a `memorias-6.jpg`; sin enlace a /envivo) (colores del flyer;
  la portada y el minuto a minuto van como imágenes abiertas en `img/`, el resto igual
  que arriba con el evento fijo). `materiales/?e=FDA-2026` redirige a ella, así que el
  enlace de las plantillas no cambia. Parejas conserva `?e=PAR-2026`.
- `adviento/almuerzo/`: destino del botón "Pedir mi almuerzo" de la plantilla
  de WhatsApp (Meta no acepta enlaces wa.me en los botones). La página
  redirige al chat de quien toma los pedidos. No cambiar la URL mientras la
  plantilla esté en uso; el número sí se puede cambiar aquí.
- `assets/`: encabezado y pie compartidos (`mg-header.*`) e intro del eslogan
  (`intro-eslogan.*`).
- `images/` y `videos/`: flyers, pósters y videos del evento. El flyer vigente
  de Adviento es `flyer_adviento_v4.jpg` (y su versión de 600 px).
  `flyer-almuerzo-adviento.jpg` es el encabezado de la plantilla de WhatsApp
  del almuerzo: Meta lo descarga de esta URL en cada envío, no renombrarlo ni
  borrarlo mientras la campaña esté activa.
  `recomendaciones-adviento-whatsapp.jpg` es el encabezado de la plantilla
  de WhatsApp del recordatorio del evento (`recordatorio_evento`): Meta lo
  descarga de esta URL en cada envío, no renombrarlo ni borrarlo antes del
  evento. `revisa-tu-entrada-bus.jpg` (los dos sellos del bus del Retiro)
  la manda por enlace el agente de WhatsApp: no renombrarla ni borrarla
  mientras el agente la use. Videos en 720p con faststart.
- Cloudflare Web Analytics en el `<head>` de todas las páginas (sin cookies; no
  usar Google Analytics), menos en `lector/` y `envivo/`, cuyas CSP lo bloquean.

## Lenguaje de cara al cliente

Todo texto que lee el comprador dice **"entrada(s)"**, no "boleta(s)". El
contacto público es contacto@mgeventos.co.

## Trazabilidad

Todo cambio queda documentado en el `CLAUDE.md` de `ticketera-apps-script` (si
cambia la estructura o una decisión) y en el Plan de auditoría (el enlace está
en ese archivo). Aquí solo se actualiza lo técnico de la lista de arriba.

## Convenciones

- Todo en español: textos, comentarios y mensajes de commit (qué y por qué).
- Pensado primero para celular; probar el ancho de un teléfono antes de subir.
- Imágenes y videos optimizados para la web antes de subirlos.
- Nunca poner llaves, tokens ni datos personales en el código:
  lo que se sube aquí se publica tal cual en la web.

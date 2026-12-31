/* Transmisión en vivo · Retiro Espiritual de Fin de Año (MG Eventos)
 *
 * Flujo (Plan de auditoría VIR-1, 18/11/2026):
 * 1. La persona escribe su código (o llega en el enlace ?c=...).
 * 2. POST /api/entrar: el Worker revisa el código, abre una sesión
 *    para este aparato y devuelve la dirección firmada del video.
 * 3. Cada 15 s, POST /api/latido: si el código se abrió en otro
 *    aparato, este se detiene (el último que entra gana). Si sigue
 *    siendo este, llega una dirección firmada nueva (vence en 10 min)
 *    y el reproductor la usa en las siguientes descargas sin cortar.
 *
 * Se guarda en el celular solo el código y la sesión (localStorage),
 * para volver a entrar sin escribirlo.
 */
(function () {
  "use strict";

  var API = String(window.ENVIVO_API || "").replace(/\/+$/, "");
  var CLAVE_CODIGO = "mg_envivo_codigo";
  var CLAVE_SESION = "mg_envivo_sesion";

  var $ = function (id) { return document.getElementById(id); };
  var pCodigo = $("pCodigo"), pVideo = $("pVideo"), pAviso = $("pAviso");
  var inputCodigo = $("inputCodigo"), btnEntrar = $("btnEntrar"), errorCodigo = $("errorCodigo");
  var video = $("video"), chip = $("chip"), conexion = $("conexion");
  var btnSonido = $("btnSonido");

  var estado = { codigo: "", sesion: "", token: "", base: "", modo: "", latido: 15, parte: 1 };
  var hls = null;
  var temporizadorLatido = null;
  var temporizadorReloj = null;
  var fallasSeguidas = 0;
  var urlVideo = "";
  var hayImagen = false;      // ¿ya llegó video desde la última carga?
  var huboImagen = false;     // ¿alguna vez se vio video en esta visita?
  var ultimaSenal = 0;        // última vez que llegó o avanzó el video
  var temporizadorSenal = null;
  var entrando = false;       // hay un «entrar» en camino: no mandar otro
  var posicion = 0;           // último minuto del video que sí avanzó
  var ultimoAvance = 0;       // cuándo avanzó por última vez (grabación)

  /* ---------- almacenamiento (puede fallar en modo privado) ---------- */
  function leer(clave) { try { return localStorage.getItem(clave) || ""; } catch (e) { return ""; } }
  function guardar(clave, valor) { try { localStorage.setItem(clave, valor); } catch (e) { /* sin memoria: igual funciona */ } }
  function borrar(clave) { try { localStorage.removeItem(clave); } catch (e) { /* nada */ } }

  /* ---------- utilidades ---------- */
  function normalizar(codigo) { return String(codigo || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  function bonito(codigo) {
    var c = normalizar(codigo);
    if (c.length === 11 && /^(ADV|FDA)/.test(c)) return c.slice(0, 3) + "-" + c.slice(3, 7) + "-" + c.slice(7);
    return c;
  }
  function oculto(el, si) { el.classList.toggle("oculto", !!si); }
  function mostrar(panel) {
    [pCodigo, pVideo, pAviso].forEach(function (p) { oculto(p, p !== panel); });
    window.scrollTo(0, 0);
  }

  function llamar(ruta, cuerpo) {
    var controlador = ("AbortController" in window) ? new AbortController() : null;
    var espera = setTimeout(function () { if (controlador) controlador.abort(); }, 12000);
    return fetch(API + ruta, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
      signal: controlador ? controlador.signal : undefined,
      cache: "no-store"
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, estado: "ERROR", mensaje: "Respuesta no válida." }; });
    }).finally(function () { clearTimeout(espera); });
  }

  /* ---------- 1. entrar ---------- */
  function entrar(codigo) {
    codigo = normalizar(codigo);
    if (codigo.length < 6) {
      errorCodigo.textContent = "Escribe el código completo, como aparece en tu entrada virtual.";
      oculto(errorCodigo, false);
      inputCodigo.focus();
      return;
    }
    // Un solo intento a la vez: varios toques seguidos contaban como
    // varias pantallas y bloqueaban el código (28/12/2026).
    if (entrando) return;
    entrando = true;
    oculto(errorCodigo, true);
    btnEntrar.disabled = true;
    $("btnAviso").disabled = true;
    btnEntrar.textContent = "Conectando…";
    // La sesión guardada en este navegador: si sigue siendo la activa, el
    // Worker sabe que es el mismo aparato y no cuenta cambio de pantalla.
    var pedido = { codigo: codigo };
    if (leer(CLAVE_CODIGO) === codigo && leer(CLAVE_SESION)) pedido.anterior = leer(CLAVE_SESION);
    llamar("/api/entrar", pedido).then(function (r) {
      if (r.ok) {
        estado.codigo = codigo;
        estado.sesion = r.sesion;
        guardar(CLAVE_CODIGO, codigo);
        guardar(CLAVE_SESION, r.sesion);
        empezar(r);
      } else if (r.estado === "NO_VALIDO" || r.estado === "ESPERA") {
        mostrar(pCodigo);
        errorCodigo.textContent = r.mensaje;
        oculto(errorCodigo, false);
      } else {
        guardar(CLAVE_CODIGO, codigo);
        estado.codigo = codigo;
        avisar(r);
      }
    }).catch(function () {
      mostrar(pCodigo);
      errorCodigo.textContent = "No pudimos conectar. Revisa tu internet e intenta de nuevo.";
      oculto(errorCodigo, false);
    }).finally(function () {
      entrando = false;
      btnEntrar.disabled = false;
      $("btnAviso").disabled = false;
      btnEntrar.innerHTML = "▶&nbsp; Ver transmisión";
    });
  }

  /* ---------- 2. reproducir ---------- */
  function partir(hlsUrl) {
    // https://customer-xxx.cloudflarestream.com/<token>/manifest/video.m3u8
    var m = /^(https:\/\/[^/]+)\/([^/]+)\//.exec(hlsUrl);
    return m ? { base: m[1], token: m[2] } : { base: "", token: "" };
  }

  function empezar(r) {
    var p = partir(r.video.hls);
    estado.base = p.base;
    estado.token = p.token;
    estado.reconectar = false;
    estado.modo = r.modo;
    estado.parte = r.parte || 1;
    estado.latido = r.latido || 15;
    pintarModo(r.modo);
    pintarPartes(r);
    pintarEscenario(r.escenario);
    (r.respondidas || []).forEach(function (id) { respondidas[id] = true; });
    pintarPregunta(r.pregunta);
    pintarConexion(true);
    mostrar(pVideo);
    cargarVideo(r.video.hls);
    programarLatido();
  }

  function conFirmaNueva(u) {
    if (!estado.base || !estado.token || u.indexOf(estado.base + "/") !== 0) return u;
    var resto = u.slice(estado.base.length + 1);
    var primero = resto.split("/")[0];
    var ruta = resto.split("?")[0];
    var esFirma = /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(primero);
    if (!esFirma || !/\.m3u8$/.test(ruta)) return u;
    return estado.base + "/" + estado.token + resto.slice(primero.length);
  }

  /* ---------- «Esperando la señal» ----------
     Si el vivo aún no tiene señal (o se cae), se muestra el letrero y se
     vuelve a pedir el video cada 10 s: hls.js no reintenta solo la lista
     cuando falló la primera vez. */
  function llegoVideo() {
    hayImagen = huboImagen = true;
    ultimaSenal = Date.now();
    oculto($("sinSenal"), true);
  }
  function vigilarSenal() {
    if (estado.modo === "GRABACION") { vigilarGrabacion(); return; }
    if (estado.modo !== "VIVO" || pVideo.classList.contains("oculto") || document.hidden) return;
    if (hayImagen && (video.paused || video.ended)) return; // pausó la persona
    if (fallasSeguidas) { oculto($("sinSenal"), true); return; } // sin internet: lo dice «Reconectando»
    var sin = Date.now() - ultimaSenal;
    if (sin < (hayImagen ? 20000 : 4000)) return;
    if (huboImagen) { // ya había empezado: se cortó la señal
      $("sinSenalTitulo").textContent = "Se fue la señal un momento";
      $("sinSenalTexto").textContent = "El video vuelve solo; no cierres esta página.";
    }
    oculto($("sinSenal"), false);
    if (sin >= (hayImagen ? 30000 : 10000)) cargarVideo(conFirmaNueva(urlVideo), true);
  }
  /* ---------- grabación trabada ----------
     Si el video debería estar andando y lleva 15 s sin avanzar, se vuelve a
     cargar en el mismo minuto, sin que la persona toque nada (28/12/2026). */
  function vigilarGrabacion() {
    if (pVideo.classList.contains("oculto") || document.hidden || fallasSeguidas ||
        (!video.error && (video.paused || video.ended))) { ultimoAvance = Date.now(); return; }
    var quieto = Date.now() - ultimoAvance;
    // Con internet lento los pedazos siguen llegando: ahí se espera más.
    if (quieto < 15000 || (quieto < 45000 && Date.now() - ultimaSenal < 10000)) return;
    var minuto = posicion;
    cargarVideo(conFirmaNueva(urlVideo), true);
    posicion = minuto;
    if (minuto > 1) {
      video.addEventListener("loadedmetadata", function volver() {
        video.removeEventListener("loadedmetadata", volver);
        try { video.currentTime = minuto; } catch (e) { /* nada */ }
      });
    }
  }
  video.addEventListener("timeupdate", function () {
    if (video.currentTime > 0 && !video.paused && Math.abs(video.currentTime - posicion) > 0.2) {
      posicion = video.currentTime;
      ultimoAvance = Date.now();
    }
  });
  video.addEventListener("loadeddata", llegoVideo);
  video.addEventListener("playing", llegoVideo);
  video.addEventListener("timeupdate", function () { if (video.currentTime > 0 && !video.paused) llegoVideo(); });
  // GRAB-FDA (27/12/2026, pedidos de Maurigar): tramos vacíos de la
  // grabación del Retiro que se saltan solos (segundos, parte 1): los
  // 25 min de espera del comienzo y 1:11:36–1:16:35. Si se sube un video
  // ya editado, vaciar esta lista.
  var SALTOS = [[0, 25 * 60], [1 * 3600 + 11 * 60 + 36, 1 * 3600 + 16 * 60 + 35], [2 * 3600 + 28 * 60, 2 * 3600 + 59 * 60]];
  function saltarInicio() {
    if (estado.modo !== "GRABACION" || (estado.parte || 1) !== 1) return;
    if (!(video.duration > 3600)) return;
    var t = video.currentTime;
    for (var i = 0; i < SALTOS.length; i++) {
      if (t >= SALTOS[i][0] && t < SALTOS[i][1] - 1) {
        try { video.currentTime = SALTOS[i][1]; } catch (e) { /* nada */ }
        return;
      }
    }
  }
  video.addEventListener("loadedmetadata", saltarInicio);
  video.addEventListener("timeupdate", saltarInicio);
  video.addEventListener("seeking", saltarInicio);

  function cargarVideo(url, reintento) {
    detenerVideo();
    urlVideo = url;
    hayImagen = false;
    ultimaSenal = ultimoAvance = Date.now();
    posicion = 0;
    if (!reintento) oculto($("sinSenal"), true);
    temporizadorSenal = setInterval(vigilarSenal, 2000);
    if (window.Hls && window.Hls.isSupported()) {
      hls = new window.Hls({
        lowLatencyMode: false,
        // La grabación dura horas: no guardar en memoria lo ya visto.
        backBufferLength: 90,
        // Si alguien se queda atrás (red lenta, volvió de otra app) más de
        // 10 pedazos, salta solo al momento en vivo (18/11/2026).
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 10,
        // No baja más calidad de la que cabe en la pantalla: ahorra datos
        // en celular y deja más internet para que no se trabe.
        capLevelToPlayerSize: true,
        // Cada descarga usa la firma más reciente: así el video sigue
        // aunque la primera dirección ya haya vencido.
        // Solo las listas (.m3u8) llevan nuestra firma en la ruta; los
        // pedazos de video traen su propio permiso (?p=...) y no se tocan
        // (cambiarlos causaba "demasiadas redirecciones", 18/11/2026).
        xhrSetup: function (xhr, u) {
          xhr.open("GET", conFirmaNueva(u), true);
        }
      });
      hls.on(window.Hls.Events.ERROR, function (evento, datos) {
        if (!datos.fatal) return;
        if (datos.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
          pintarConexion(false);
          setTimeout(function () { if (hls) hls.startLoad(); }, 3000);
        } else if (datos.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          latido(); // pide firma nueva y vuelve a cargar
        }
      });
      hls.on(window.Hls.Events.FRAG_LOADED, function () { ultimaSenal = Date.now(); pintarConexion(true); });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      // iPhone viejo sin MediaSource: reproductor nativo.
      video.src = url;
    } else {
      avisar({ estado: "ERROR", mensaje: "Este navegador no puede reproducir la transmisión. Prueba con Chrome o Safari actualizados." });
      return;
    }
    var intento = video.play();
    if (intento && intento.catch) {
      intento.catch(function () {
        // El navegador pide un toque antes de sonar: arranca en silencio.
        video.muted = true;
        video.play().catch(function () { /* el usuario toca play */ });
        oculto(btnSonido, false);
      });
    }
  }

  function detenerVideo() {
    clearInterval(temporizadorSenal);
    if (hls) { try { hls.destroy(); } catch (e) { /* nada */ } hls = null; }
    try { video.pause(); video.removeAttribute("src"); video.load(); } catch (e) { /* nada */ }
  }

  btnSonido.addEventListener("click", function () {
    video.muted = false;
    video.play().catch(function () { /* nada */ });
    oculto(btnSonido, true);
  });

  function pintarModo(modo) {
    var grabacion = modo === "GRABACION";
    oculto($("comoLlega"), grabacion);
    if (grabacion) oculto($("graciasSenal"), true);
    pintarChip("", grabacion ? "Grabación" : "● En vivo");
    chip.classList.toggle("vivo", !grabacion);
  }

  // VIR-8: la grabación puede venir en varias partes (el Worker dice
  // cuántas y cuánto dura cada una); botones bajo el video para cambiar.
  function pintarPartes(r) {
    var caja = $("partes");
    var n = r.modo === "GRABACION" && r.partes > 1 ? r.partes : 0;
    caja.innerHTML = "";
    oculto(caja, !n);
    if (!n) return;
    var et = document.createElement("span");
    et.className = "etiqueta";
    et.textContent = "Grabación del evento";
    caja.appendChild(et);
    for (var i = 1; i <= n; i++) {
      (function (num) {
        var b = document.createElement("button");
        var dur = r.etiquetas && r.etiquetas[num - 1] ? " · " + r.etiquetas[num - 1] : "";
        b.type = "button";
        b.className = "chipbtn" + (num === estado.parte ? " activo" : "");
        b.textContent = "Parte " + num + dur;
        b.addEventListener("click", function () { cambiarParte(num, r); });
        caja.appendChild(b);
      })(i);
    }
  }

  function cambiarParte(num, r) {
    if (num === estado.parte) return;
    llamar("/api/latido", { codigo: estado.codigo, sesion: estado.sesion, parte: num }).then(function (res) {
      if (!res.ok) { detenerVideo(); avisar(res); return; }
      var p = partir(res.video.hls);
      estado.parte = res.parte || num;
      estado.base = p.base;
      estado.token = p.token;
      pintarPartes(res);
      cargarVideo(res.video.hls);
    }).catch(function () { /* sin internet un momento: se queda en la parte actual */ });
  }

  function pintarConexion(bien) {
    conexion.classList.toggle("alerta", !bien);
    conexion.lastChild.textContent = bien
      ? "Conectado · código " + bonito(estado.codigo).replace(/^([A-Z]{3}-)\w{4}/, "$1••••")
      : "Reconectando…";
  }

  function pintarEscenario(e) {
    var ahora = e && e.ahora ? e.ahora : "";
    var anteriores = e && e.anteriores ? e.anteriores : [];
    oculto($("escenario"), !ahora && !anteriores.length);
    $("ahora").textContent = ahora || "En unos minutos";
    pintarFoto(ahora);
    var lista = $("listaAntes");
    lista.textContent = "";
    anteriores.forEach(function (nombre) {
      var li = document.createElement("li");
      li.textContent = nombre;
      lista.appendChild(li);
    });
    oculto($("antes"), !anteriores.length);
  }

  // Foto del sacerdote que está en el escenario: se busca por el apellido
  // en el texto que se escoge en el menú de la hoja.
  var FOTOS = [
    { clave: "bustamante", foto: "img/sacerdote-freddy.jpg" },
    { clave: "montoya", foto: "img/sacerdote-montoya.jpg" },
    { clave: "zapata", foto: "img/sacerdote-zapata.jpg" },
    { clave: "lopera", foto: "img/sacerdote-lopera.jpg" }
  ];
  function pintarFoto(texto) {
    var t = String(texto || "").toLowerCase();
    var img = $("fotoAhora"), hallada = "";
    FOTOS.forEach(function (f) { if (!hallada && t.indexOf(f.clave) !== -1) hallada = f.foto; });
    if (hallada) {
      if (img.getAttribute("src") !== hallada) img.setAttribute("src", hallada);
      img.setAttribute("alt", texto);
    }
    oculto(img, !hallada);
  }

  // Texto del chip del encabezado: en celular solo se ve la parte corta.
  function pintarChip(largo, corto) {
    chip.textContent = "";
    if (largo) {
      var span = document.createElement("span");
      span.className = "largo";
      span.textContent = largo;
      chip.appendChild(span);
    }
    chip.appendChild(document.createTextNode(corto));
  }

  /* ---------- VIR-6: «¿Cómo te llega?» ----------
     Sin chat abierto (decisión de Mauricio): un toque de botón. El Worker
     guarda el último botón de cada código y Mauricio ve los conteos de
     los últimos 2 minutos en su panel. */
  var GRACIAS_SENAL = {
    OK: "¡Gracias! Que lo disfrutes.",
    CONGELA: "Gracias, ya lo sabemos. Si sigue congelado, recarga la página: no tienes que volver a escribir el código.",
    SONIDO: "Gracias, ya lo sabemos. Revisa también que el volumen esté arriba y que el video no esté en silencio."
  };
  var botonesSenal = Array.prototype.slice.call(document.querySelectorAll("#comoLlega .chipbtn"));
  botonesSenal.forEach(function (b) {
    b.addEventListener("click", function () {
      var valor = b.getAttribute("data-valor");
      botonesSenal.forEach(function (o) { o.disabled = true; });
      llamar("/api/senal", { codigo: estado.codigo, sesion: estado.sesion, valor: valor }).then(function (r) {
        if (r.ok) {
          botonesSenal.forEach(function (o) { o.classList.toggle("activo", o === b); });
          $("graciasSenal").textContent = GRACIAS_SENAL[valor] || "";
        } else {
          $("graciasSenal").textContent = r.mensaje || "No se pudo enviar. Intenta de nuevo.";
        }
        oculto($("graciasSenal"), false);
      }).catch(function () {
        $("graciasSenal").textContent = "No se pudo enviar. Revisa tu internet.";
        oculto($("graciasSenal"), false);
      }).finally(function () {
        setTimeout(function () { botonesSenal.forEach(function (o) { o.disabled = false; }); }, 3000);
      });
    });
  });

  /* ---------- VIR-6: pregunta del momento ----------
     Llega en cada latido (o null). Solo se vuelve a pintar si cambia, para
     no borrar lo que la persona está escribiendo. */
  var preguntaActual = 0;
  // Preguntas ya respondidas con este código: la tarjeta se cierra y no
  // vuelve a salir (VIR-6b, pedido de Mauricio: «para no confundir»).
  var respondidas = {};
  var cerrarPregunta = 0;
  function pintarPregunta(p) {
    var caja = $("pregunta");
    var lado = caja.parentNode;
    if (p && p.id && respondidas[p.id]) p = null;
    if (!p || !p.id) {
      clearTimeout(cerrarPregunta);
      preguntaActual = 0;
      oculto(caja, true);
      lado.classList.remove("con-pregunta");
      return;
    }
    if (p.id === preguntaActual) return;
    preguntaActual = p.id;
    clearTimeout(cerrarPregunta);
    $("preguntaTexto").textContent = p.texto;
    var nota = $("preguntaNota");
    nota.classList.remove("error", "listo");
    var opciones = $("preguntaOpciones");
    opciones.textContent = "";
    if (p.tipo === "BOTONES") {
      (p.opciones || []).forEach(function (texto, i) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "chipbtn";
        b.textContent = texto;
        b.addEventListener("click", function () { responder(p.id, i, b); });
        opciones.appendChild(b);
      });
      nota.textContent = "";
    } else {
      $("preguntaInput").value = "";
      nota.textContent = "Solo lo ve el equipo de la transmisión.";
    }
    oculto(opciones, p.tipo !== "BOTONES");
    oculto($("preguntaForm"), p.tipo === "BOTONES");
    oculto(caja, false);
    lado.classList.add("con-pregunta");
  }

  function responder(id, respuesta, boton) {
    var nota = $("preguntaNota");
    var botones = Array.prototype.slice.call(document.querySelectorAll("#preguntaOpciones .chipbtn"));
    var enviar = $("preguntaForm").querySelector("button");
    botones.forEach(function (b) { b.disabled = true; });
    enviar.disabled = true;
    llamar("/api/responder", { codigo: estado.codigo, sesion: estado.sesion, pregunta: id, respuesta: respuesta }).then(function (r) {
      nota.classList.toggle("error", !r.ok);
      if (r.ok || r.estado === "CERRADA") {
        // Respondida (o ya cerrada): gracias 3 s y la tarjeta se cierra sola.
        respondidas[id] = true;
        oculto($("preguntaOpciones"), true);
        oculto($("preguntaForm"), true);
        nota.classList.remove("error");
        nota.classList.toggle("listo", !!r.ok);
        nota.textContent = r.ok ? "✓ ¡Gracias por responder!" : "Esa pregunta ya se cerró.";
        clearTimeout(cerrarPregunta);
        cerrarPregunta = setTimeout(function () { pintarPregunta(null); }, 3000);
      } else {
        nota.textContent = r.mensaje || "No se pudo enviar. Intenta de nuevo.";
      }
    }).catch(function () {
      nota.classList.add("error");
      nota.textContent = "No se pudo enviar. Revisa tu internet.";
    }).finally(function () {
      botones.forEach(function (b) { b.disabled = false; });
      enviar.disabled = false;
    });
  }

  $("preguntaForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var texto = $("preguntaInput").value.trim();
    var nota = $("preguntaNota");
    if (texto.length < 2) {
      nota.classList.add("error");
      nota.textContent = "Escribe tu respuesta (máximo 25 letras).";
      return;
    }
    if (/\d/.test(texto)) {
      nota.classList.add("error");
      nota.textContent = "Escribe solo letras, sin números.";
      return;
    }
    responder(preguntaActual, texto, null);
  });

  /* ---------- latido: un aparato a la vez y firma nueva ---------- */
  function programarLatido() {
    clearTimeout(temporizadorLatido);
    // GRAB-FDA (26/12/2026): en la grabación, si la persona pausó el video
    // no se late. El Worker suma los minutos del tope (1.200) por latido
    // con la página abierta, así que una pausa larga gastaba su tiempo. Al
    // darle play se vuelve a latir (ver «play» abajo); si la pausa pasó de
    // 3 min, el Worker no cobra ese rato.
    if (estado.modo === "GRABACION" && hayImagen && video.paused) {
      estado.enPausa = Date.now();
      return;
    }
    temporizadorLatido = setTimeout(latido, estado.latido * 1000);
  }

  video.addEventListener("play", function () {
    if (!estado.enPausa) return;
    var pausa = Date.now() - estado.enPausa;
    estado.enPausa = 0;
    if (pVideo.classList.contains("oculto")) return;
    // Pausa corta: sigue el latido normal. Pausa larga: firma nueva (y, si
    // pasó de 10 h, video recargado en el minuto donde iba, porque los
    // pedazos traen el permiso de la firma vieja, que dura 12 h).
    if (pausa >= 15000) {
      estado.reconectar = true;
      estado.recargar = pausa >= 10 * 60 * 60 * 1000;
      clearTimeout(temporizadorLatido);
      latido();
    } else {
      programarLatido();
    }
  });

  function latido() {
    llamar("/api/latido", { codigo: estado.codigo, sesion: estado.sesion, parte: estado.parte }).then(function (r) {
      fallasSeguidas = 0;
      if (!r.ok) {
        detenerVideo();
        avisar(r);
        return;
      }
      var p = partir(r.video.hls);
      estado.token = p.token;
      if (estado.reconectar) {
        // Volvió de otra app o de la pantalla bloqueada: video nuevo con
        // la firma recién pedida, en el momento en vivo.
        estado.reconectar = false;
        var mismoModo = r.modo === estado.modo;
        var minuto = video.currentTime || 0;
        var sano = !!hls && !video.error && !video.ended && !estado.recargar;
        estado.recargar = false;
        estado.modo = r.modo;
        estado.base = p.base;
        pintarModo(r.modo);
        // VIR-9 (29/11/2026): en la grabación, al volver a la pestaña el
        // video se reiniciaba desde el principio. Si el reproductor sigue
        // sano solo se renueva la firma (ya quedó en estado.token); si hay
        // que recargarlo, vuelve al minuto donde iba.
        if (r.modo === "GRABACION" && mismoModo && sano) {
          // nada: sigue sonando donde iba
        } else {
          cargarVideo(r.video.hls);
          if (r.modo === "GRABACION" && mismoModo && minuto > 1) {
            video.addEventListener("loadedmetadata", function volver() {
              video.removeEventListener("loadedmetadata", volver);
              try { video.currentTime = minuto; } catch (e) { /* nada */ }
            });
          }
        }
      } else if (r.modo !== estado.modo) {
        // Pasó de vivo a grabación: se carga el video nuevo.
        estado.modo = r.modo;
        estado.parte = r.parte || 1;
        estado.base = p.base;
        pintarModo(r.modo);
        pintarPartes(r);
        cargarVideo(r.video.hls);
      } else if (!hls && video.src) {
        // Reproductor nativo: no se puede cambiar la firma por dentro.
        // Solo se recarga si el video se detuvo por la firma vencida.
        if (video.error || video.paused && video.readyState < 2) cargarVideo(r.video.hls);
      }
      pintarEscenario(r.escenario);
      pintarPregunta(r.pregunta);
      pintarConexion(true);
      programarLatido();
    }).catch(function () {
      // Sin internet un momento: se sigue viendo lo que hay en memoria.
      fallasSeguidas++;
      pintarConexion(false);
      clearTimeout(temporizadorLatido);
      temporizadorLatido = setTimeout(latido, Math.min(5000 * fallasSeguidas, 30000));
    });
  }

  /* ---------- volver a la página ----------
     En iPhone, al salir de Safari la página se congela: no late, la firma
     del video vence y al volver el video no arranca (prueba del
     18/11/2026). Al volver tras más de 15 s afuera se pide firma nueva y
     se recarga el video. */
  var ocultaDesde = 0;
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { ocultaDesde = Date.now(); return; }
    if (!ocultaDesde || pVideo.classList.contains("oculto")) { ocultaDesde = 0; return; }
    var fuera = Date.now() - ocultaDesde;
    ocultaDesde = 0;
    if (fuera < 15000) return;
    estado.reconectar = true;
    clearTimeout(temporizadorLatido);
    latido();
  });

  /* ---------- 3. avisos ---------- */
  var AVISOS = {
    OTRO_APARATO: { icono: "⧉", clase: "", eyebrow: "Una pantalla a la vez", titulo: "Tu código se abrió en otra pantalla",
      boton: "Ver aquí", ayuda: "Si tocas «Ver aquí», la otra pantalla se detiene. Si no fuiste tú, alguien tiene tu código: escribe al WhatsApp de MG Eventos +57 300 101 4450." },
    ANTES: { icono: "◷", clase: "dorado", eyebrow: "Todo listo", titulo: "Tu código funciona", boton: "", ayuda: "" },
    GRABACION_PRONTO: { icono: "◷", clase: "dorado", eyebrow: "Gracias por acompañarnos", titulo: "La transmisión en vivo terminó", boton: "Revisar de nuevo", ayuda: "" },
    TERMINO: { icono: "✓", clase: "", eyebrow: "Retiro Espiritual de Fin de Año", titulo: "La grabación ya no está disponible", boton: "", ayuda: "" },
    BLOQUEADO: { icono: "!", clase: "rojo", eyebrow: "Código bloqueado", titulo: "Este código se abrió en demasiadas pantallas", boton: "",
      ayuda: "Escribe al WhatsApp de MG Eventos +57 300 101 4450 para revisarlo." },
    SIN_MINUTOS: { icono: "◷", clase: "rojo", eyebrow: "Tiempo agotado", titulo: "Este código ya usó todo su tiempo de transmisión", boton: "",
      ayuda: "Cada entrada virtual incluye un tiempo limitado, que se gasta al verla y también si el código se comparte. Escribe al WhatsApp de MG Eventos +57 300 101 4450 si crees que es un error." },
    SIN_CONFIGURAR: { icono: "◷", clase: "dorado", eyebrow: "Un momento", titulo: "La transmisión se está preparando", boton: "Intentar de nuevo", ayuda: "" },
    ERROR: { icono: "!", clase: "rojo", eyebrow: "Algo falló", titulo: "No pudimos conectar", boton: "Intentar de nuevo", ayuda: "" }
  };

  // La grabación cerró (igual que GRABACION_HASTA del Worker). La casilla
  // del código solo sale al abrir un enlace con ?c=: el Worker decide quién
  // entra todavía (códigos autorizados).
  var CIERRE_GRABACION = Date.parse("2026-12-30T23:59:59-05:00");

  function cerrar() {
    oculto($("formCodigo"), true);
    oculto($("cerrado"), false);
    oculto(chip, true);
    $("cuandoTipo").textContent = "Transmisión finalizada";
    $("soporteTexto").textContent = "¿Tienes alguna pregunta?";
    mostrar(pCodigo);
  }

  function avisar(r) {
    clearTimeout(temporizadorLatido);
    clearInterval(temporizadorReloj);
    if (r.estado === "TERMINO") { detenerVideo(); cerrar(); return; }
    var a = AVISOS[r.estado] || AVISOS.ERROR;
    var icono = $("avisoIcono");
    icono.className = "icono " + a.clase;
    oculto(icono, r.estado === "ANTES");
    oculto($("frase"), r.estado !== "ANTES");
    // Espera: sacerdotes y flyer (en computador, flyer a la izquierda)
    var espera = r.estado === "ANTES";
    pAviso.classList.toggle("espera", espera);
    oculto($("acompanan"), !espera);
    oculto($("flyerEspera"), !espera);
    icono.textContent = a.icono;
    $("avisoEyebrow").textContent = a.eyebrow;
    $("avisoTitulo").textContent = a.titulo;
    // Aviso de la grabación (27/12/2026): quitar al publicar la grabación.
    $("avisoTexto").textContent = r.estado === "GRABACION_PRONTO"
      ? "La grabación estará disponible hoy domingo 27 de diciembre a las 9:00 a. m., en este mismo enlace y con tu mismo código."
      : (r.mensaje || "");
    $("avisoAyuda").textContent = a.ayuda;
    var btn = $("btnAviso");
    btn.textContent = a.boton;
    oculto(btn, !a.boton);
    oculto($("reloj"), r.estado !== "ANTES" || !r.desde);
    if (r.estado === "ANTES" && r.desde) correrReloj(r.desde);
    pintarChip("Transmisión ", "en vivo");
    chip.classList.remove("vivo");
    mostrar(pAviso);
  }

  $("btnAviso").addEventListener("click", function () { entrar(estado.codigo); });

  function correrReloj(desde) {
    function pintar() {
      var falta = Math.max(0, desde - Date.now());
      $("rDias").textContent = Math.floor(falta / 86400000);
      $("rHoras").textContent = Math.floor(falta / 3600000) % 24;
      $("rMin").textContent = Math.floor(falta / 60000) % 60;
      if (falta === 0) { clearInterval(temporizadorReloj); entrar(estado.codigo); }
    }
    pintar();
    temporizadorReloj = setInterval(pintar, 20000);
  }

  function otroCodigo() {
    clearTimeout(temporizadorLatido);
    clearInterval(temporizadorReloj);
    detenerVideo();
    borrar(CLAVE_CODIGO);
    borrar(CLAVE_SESION);
    estado.codigo = estado.sesion = "";
    inputCodigo.value = "";
    oculto(errorCodigo, true);
    mostrar(pCodigo);
    inputCodigo.focus();
  }
  $("btnSalir").addEventListener("click", otroCodigo);
  $("btnOtroCodigo").addEventListener("click", otroCodigo);

  $("formCodigo").addEventListener("submit", function (e) {
    e.preventDefault();
    entrar(inputCodigo.value);
  });
  inputCodigo.addEventListener("input", function () {
    var pos = inputCodigo.value.length;
    inputCodigo.value = bonito(inputCodigo.value) || inputCodigo.value.toUpperCase();
    if (pos >= inputCodigo.value.length) inputCodigo.setSelectionRange(inputCodigo.value.length, inputCodigo.value.length);
  });

  /* ---------- arranque ---------- */
  // ?c=CODIGO (enlace del QR de la entrada): se usa y se quita de la
  // barra de direcciones para que no quede a la vista ni en capturas.
  var params = new URLSearchParams(location.search);
  var desdeEnlace = normalizar(params.get("c"));
  if (desdeEnlace) {
    try { history.replaceState(null, "", location.pathname); } catch (e) { /* nada */ }
  }
  var guardado = leer(CLAVE_CODIGO);
  var sesionGuardada = leer(CLAVE_SESION);

  // Quien todavía puede entrar (código autorizado) no ve la fecha de cierre.
  if (Date.now() > CIERRE_GRABACION) oculto(document.querySelector(".minutos .hasta"), true);

  if (!desdeEnlace && Date.now() > CIERRE_GRABACION && !(guardado && sesionGuardada)) {
    cerrar();
    return;
  }

  if (desdeEnlace && desdeEnlace !== guardado) {
    inputCodigo.value = bonito(desdeEnlace);
    entrar(desdeEnlace);
  } else if (guardado && sesionGuardada) {
    // Volvió a abrir la página en el mismo aparato: si sigue siendo el
    // activo, continúa sin abrir otra sesión (no cuenta como cambio).
    estado.codigo = guardado;
    estado.sesion = sesionGuardada;
    inputCodigo.value = bonito(guardado);
    llamar("/api/latido", { codigo: guardado, sesion: sesionGuardada, inicio: true }).then(function (r) {
      // Si otro aparato tomó el código, se avisa con «Ver aquí» en vez de
      // quitárselo solo (una pestaña vieja no debe sacar a nadie).
      if (r.ok) { empezar(r); } else if (r.estado === "NO_VALIDO") { if (!desdeEnlace && Date.now() > CIERRE_GRABACION) cerrar(); else mostrar(pCodigo); } else { avisar(r); }
    }).catch(function () { mostrar(pCodigo); });
  } else if (guardado) {
    inputCodigo.value = bonito(guardado);
  }
})();

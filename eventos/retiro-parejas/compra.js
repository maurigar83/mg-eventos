/* Inscripción en línea del retiro de parejas (PAR-1, copia de la compra del
 * Retiro de Fin de Año, WEB-1): cada inscripción es una pareja (2
 * asistentes) y se puede pagar la reserva (abono) o el total.
 * Habla solo con el Worker de pagos (config-pagos.js). El Worker aparta el
 * cupo en Apps Script, crea el link de Bold y, al volver de Bold con
 * ?orden=WEB-XXXX-XXXX, esta página consulta el estado hasta que llegan las
 * entradas. Aquí no se guarda nada del comprador en el navegador. */
(function () {
  "use strict";
  var CFG = window.MG_PAGOS || {};
  var API = String(CFG.url || "").replace(/\/+$/, "");
  var EVENTO = CFG.evento || "";
  var CONSULTA_MS = 4000;
  var CONSULTA_MAX_MS = 10 * 60 * 1000;

  var info = { precio: 180000, maximo: 5, transporte: { activo: false } };
  var cantidad = 2;
  // PAR-1: "RESERVA" (abono) o "TOTAL". El monto lo pone el servidor.
  var modalidad = "TOTAL";
  var enviando = false;
  // SEG-P4: verificación «no soy un robot» de Cloudflare Turnstile. El
  // Worker no crea la orden sin el token (vale una vez y 5 minutos).
  var tsId = null;
  var tsToken = "";
  var tsIntentos = 0;
  var pendiente = false;
  // PAR-2: código de acceso que trae el QR del encuentro (?c=). Se guarda
  // solo en esta pestaña y se quita de la barra de direcciones para que no
  // quede a la vista si alguien comparte el enlace.
  var ACCESO = (function () {
    var c = "";
    try {
      var u = new URL(location.href);
      c = (u.searchParams.get("c") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
      if (c) {
        sessionStorage.setItem("mgAcceso", c);
        u.searchParams.delete("c");
        history.replaceState(null, "", u.pathname + u.search + u.hash);
      } else {
        c = sessionStorage.getItem("mgAcceso") || "";
      }
    } catch (e) { /* sin sessionStorage: solo vale el enlace */ }
    return c;
  })();

  function $(id) { return document.getElementById(id); }
  function todos(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function pesos(n) { return "$" + Math.round(Number(n) || 0).toLocaleString("es-CO").replace(/,/g, "."); }
  function texto(el, t) { if (el) el.textContent = t; }
  /* Botón ocupado: círculo que gira + texto, para que se note que sigue trabajando. */
  function cargando(el, t) {
    if (!el) return;
    el.textContent = "";
    var giro = document.createElement("span");
    giro.className = "giro";
    giro.setAttribute("aria-hidden", "true");
    el.appendChild(giro);
    el.appendChild(document.createTextNode(t));
    el.setAttribute("aria-busy", "true");
  }

  function mostrar(id) {
    todos(".pantalla").forEach(function (p) { p.hidden = p.id !== id; });
    if (id === "p-form") montarTurnstile();
    window.scrollTo(0, 0);
  }

  function api(metodo, ruta, cuerpo) {
    var opciones = { method: metodo, headers: {} };
    if (cuerpo) {
      opciones.headers["Content-Type"] = "application/json";
      opciones.body = JSON.stringify(cuerpo);
    }
    return fetch(API + ruta, opciones).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        j.status = r.status;
        return j;
      });
    });
  }

  /* ---------------- Página del retiro ---------------- */
  function cargarEvento() {
    api("GET", "/api/evento?evento=" + encodeURIComponent(EVENTO) + (ACCESO ? "&c=" + encodeURIComponent(ACCESO) : "")).then(function (r) {
      if (!r.ok) return cerrarVenta("La inscripción en línea no está disponible en este momento.");
      info = r;
      todos(".js-precio").forEach(function (el) { texto(el, pesos(r.precio)); });
      // TRA-2: hora y punto de salida del bus salen de la Configuración
      // del evento (una sola fila); el HTML trae los de hoy por si falla.
      var tr = r.transporte || {};
      if (tr.hora) todos(".js-bus-hora").forEach(function (el) { texto(el, String(tr.hora).trim()); });
      if (tr.salida) todos(".js-bus-salida").forEach(function (el) { texto(el, tr.salida); });
      // PAR-1: inscripción de tamaño fijo (pareja) y abono de reserva.
      if (r.personasPorInscripcion > 0) cantidad = r.personasPorInscripcion;
      todos(".js-abono").forEach(function (el) { texto(el, pesos(r.abono)); });
      todos(".js-total-pareja").forEach(function (el) { texto(el, pesos(cantidad * (Number(r.precio) || 0))); });
      todos(".js-saldo").forEach(function (el) { texto(el, pesos(cantidad * (Number(r.precio) || 0) - (Number(r.abono) || 0))); });
      $("cajaModalidad").hidden = !(r.abono > 0);
      pintarTransporte();
      if (!(r.abono > 0)) modalidad = "TOTAL";
      if (r.agotado) return cerrarVenta("Los cupos se agotaron.");
      if (!r.abierta && (r.abre || r.privada)) return avisoApertura(r);
      if (!r.abierta) return cerrarVenta(r.motivo || "La inscripción en línea no está abierta.");
      todos(".js-inscribirme").forEach(function (b) { fijarBoton(b, "Inscribirme", false); });
      pintarAsistentes();
    }).catch(function () {
      cerrarVenta("No pudimos conectarnos. Revisa tu conexión y recarga la página.");
    });
  }

  // El botón arranca en "Cargando…" (index.html) y solo dice "Inscribirme"
  // cuando el servidor confirma que la venta está abierta: antes salía
  // "Inscribirme" unos segundos y luego cambiaba a "Abre el…" (WEB-5).
  function fijarBoton(b, txt, apagado) {
    b.disabled = apagado;
    texto(b, txt);
  }

  function cerrarVenta(motivo) {
    todos(".js-inscribirme").forEach(function (b) { fijarBoton(b, "Inscripción cerrada", true); });
    var aviso = $("avisoCerrada");
    texto(aviso, motivo);
    aviso.classList.remove("oculto");
  }

  // Aún no abre (fila "Venta abre" de la Configuración del evento): aviso
  // azul con la fecha, no el recuadro rojo de error, y el botón dice cuándo.
  function avisoApertura(r) {
    var dia = String(r.abreTexto || "").replace(/ (a las?|al) .*$/, "");
    // PAR-1: si abre hoy, el botón dice la hora (abre a las 8:00 p. m. del encuentro).
    var hoy = new Date();
    var hoyTxt = hoy.getFullYear() + "-" + ("0" + (hoy.getMonth() + 1)).slice(-2) + "-" + ("0" + hoy.getDate()).slice(-2);
    var hora = (String(r.abreTexto || "").match(/ (a las? .*)$/) || [])[1];
    var txt = String(r.abre || "").slice(0, 10) === hoyTxt && hora ? "Abre hoy " + hora.replace(/\.$/, "") : dia ? "Abre el " + dia : "Abre pronto";
    todos(".js-inscribirme").forEach(function (b) {
      fijarBoton(b, txt, true);
    });
    var aviso = $("avisoCerrada");
    aviso.textContent = "";
    aviso.className = "cerrada abre";
    aviso.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>');
    var caja = document.createElement("div");
    var b = document.createElement("b");
    b.textContent = r.motivo;
    var span = document.createElement("span");
    // PAR-2: inscripción privada (solo con el QR del encuentro) y sin fecha.
    span.textContent = r.abre
      ? "Vuelve a esta página a esa hora. Los cupos se asignan por orden de inscripción."
      : "Muy pronto abrimos las inscripciones para todos. Los cupos se asignan por orden de inscripción.";
    caja.appendChild(b);
    caja.appendChild(span);
    aviso.appendChild(caja);
  }

  /* ---------------- Formulario ---------------- */
  function hayTransporte() { return !!(info.transporte && info.transporte.activo); }

  function pintarAsistentes() {
    var caja = $("asistentes");
    var tpl = $("tplAsistente");
    // Conserva lo escrito al subir o bajar la cantidad.
    var antes = todos("#asistentes .asistente").map(leerAsistente);
    caja.textContent = "";
    for (var i = 0; i < cantidad; i++) {
      var nodo = tpl.content.firstElementChild.cloneNode(true);
      var n = i + 1;
      texto(nodo.querySelector(".js-tit"), "Persona " + n);
      ["nombre", "apellido", "cedula", "edad"].forEach(function (campo) {
        var input = nodo.querySelector(".js-" + campo);
        var label = input.closest(".campo").querySelector("label");
        input.id = "a" + n + "-" + campo;
        label.setAttribute("for", input.id);
      });
      nodo.querySelector(".js-tipodoc").id = "a" + n + "-tipodoc";
      // WEB-8: la persona 1 dice «Soy yo»; las demás, «A mi nombre» (aún no
      // sabe quién va: la entrada sale con los datos de quien inscribe).
      // PAR-1: en la pareja solo la persona 1 dice «Soy yo»; la 2 va con sus datos.
      if (i > 0) nodo.querySelector(".js-soyyo").remove();
      var previo = antes[i];
      if (previo) {
        nodo.querySelector(".js-nombre").value = previo.nombre;
        nodo.querySelector(".js-apellido").value = previo.apellido;
        nodo.querySelector(".js-cedula").value = previo.cedula;
        nodo.querySelector(".js-tipodoc").value = previo.tipoDocumento;
        nodo.querySelector(".js-edad").value = previo.edad;
        ajustarDocumento(nodo.querySelector(".js-tipodoc"));
        var soy = nodo.querySelector(".js-soyyo-check");
        if (soy) soy.checked = previo.soyYo;
      }
      caja.appendChild(nodo);
    }
    copiarSoyYo();
    actualizarResumen();
  }

  // PAR-1: una sola pregunta de transporte para la pareja, sin opción marcada
  // al principio: hay que escoger una para poder pagar (en Fin de Año a
  // algunos se les olvidó marcar la casilla).
  function transporteElegido() {
    var r = document.querySelector("[name=transporte]:checked");
    return r ? r.value : "";
  }

  function pintarTransporte() {
    $("cajaTransporte").hidden = !hayTransporte();
    if (!hayTransporte()) return;
    var t = info.transporte;
    var hora = String(t.hora || "").replace(/\.+\s*$/, "");
    var detalle = "Los dos van en el bus";
    if (t.salida || hora) detalle += ": sale" + (t.salida ? " desde " + t.salida : "") + (hora ? " a las " + hora : "");
    texto($("transDetalle"), detalle + ".");
  }

  function leerAsistente(nodo) {
    var soy = nodo.querySelector(".js-soyyo-check");
    return {
      nombre: nodo.querySelector(".js-nombre").value.trim(),
      apellido: nodo.querySelector(".js-apellido").value.trim(),
      tipoDocumento: nodo.querySelector(".js-tipodoc").value,
      cedula: limpiarDocumento(nodo.querySelector(".js-tipodoc").value, nodo.querySelector(".js-cedula").value),
      edad: nodo.querySelector(".js-edad").value.replace(/\D/g, ""),
      transporte: hayTransporte() && transporteElegido() === "SI",
      soyYo: !!(soy && soy.checked)
    };
  }

  // Copia los datos de quien inscribe en cada persona con «Soy yo» o «A mi
  // nombre» marcado y los deja de solo lectura mientras siga marcado.
  function copiarSoyYo() {
    todos("#asistentes .asistente").forEach(function (nodo) {
      var soy = nodo.querySelector(".js-soyyo-check");
      var marcado = !!(soy && soy.checked);
      var campos = [".js-nombre", ".js-apellido", ".js-cedula"].map(function (c) { return nodo.querySelector(c); });
      var tipo = nodo.querySelector(".js-tipodoc");
      if (marcado) {
        campos[0].value = $("cNombre").value;
        campos[1].value = $("cApellido").value;
        campos[2].value = $("cCedula").value;
        tipo.value = $("cTipoDoc").value;
        ajustarDocumento(tipo);
      } else if (campos[2].readOnly) {
        // Al desmarcar, se limpia para que escriba los datos de esa persona.
        campos.forEach(function (el) { el.value = ""; });
      }
      campos.forEach(function (el) { el.readOnly = marcado; el.classList.toggle("copiado", marcado); });
      tipo.disabled = marcado;
      nodo.classList.toggle("a-mi-nombre", marcado);
    });
  }

  /* ---------------- Documento y nombres (DOC-1) ---------------- */
  // CC y TI: solo números. CE, pasaporte y PPT pueden llevar letras.
  function soloNumeros(tipo) { return tipo === "CC" || tipo === "TI"; }
  function limpiarDocumento(tipo, valor) {
    return soloNumeros(tipo) ? String(valor).replace(/\D/g, "") : String(valor).replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  }
  function documentoMalo(tipo, numero) {
    return soloNumeros(tipo) ? !/^\d{5,15}$/.test(numero) : !/^[0-9A-Z]{4,15}$/.test(numero);
  }
  function ajustarDocumento(select) {
    var input = select.parentNode.querySelector("input");
    input.value = limpiarDocumento(select.value, input.value);
    input.inputMode = soloNumeros(select.value) ? "numeric" : "text";
    input.autocapitalize = soloNumeros(select.value) ? "off" : "characters";
  }
  // "mAURICIO  alejandro" → "Mauricio Alejandro"; "MARÍA DE LOS ÁNGELES" → "María de los Ángeles".
  var UNION = ["de", "del", "la", "las", "los", "y", "e", "da", "das", "do", "dos", "van", "von"];
  function nombrePropio(valor) {
    return String(valor || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("es").split(" ").map(function (p, i) {
      if (!p || (i > 0 && UNION.indexOf(p) >= 0)) return p;
      return p.replace(/(^|[-'’])(\S)/g, function (m, sep, letra) { return sep + letra.toLocaleUpperCase("es"); });
    }).join(" ");
  }
  function esCampoNombre(el) {
    return el && (el.id === "cNombre" || el.id === "cApellido" ||
      (el.classList && (el.classList.contains("js-nombre") || el.classList.contains("js-apellido"))));
  }

  function actualizarResumen() {
    var total = cantidad * (Number(info.precio) || 0);
    var reserva = modalidad === "RESERVA" && Number(info.abono) > 0;
    var ahora = reserva ? Number(info.abono) : total;
    texto($("lineaDonacion"), "Inscripción de la pareja");
    texto($("subtotal"), pesos(total));
    $("lineaSaldo").hidden = !reserva;
    texto($("saldo"), pesos(total - ahora));
    texto($("etiquetaTotal"), reserva ? "Pagas hoy (reserva)" : "Total");
    texto($("total"), pesos(ahora));
    texto($("pagar"), (reserva ? "Reservar con " : "Pagar ") + pesos(ahora));
    todos("[name=transporte]").forEach(function (r) {
      r.addEventListener("change", function () {
        $("cajaTransporte").classList.remove("malo");
        $("avisoTransporte").hidden = true;
        actualizarResumen();
      });
    });
    todos("[name=modalidad]").forEach(function (r) { r.closest(".opcion").classList.toggle("activa", r.checked); });
    todos("[name=transporte]").forEach(function (r) { r.closest(".opcion").classList.toggle("activa", r.checked); });
    texto($("textoApartado"), "el cupo de la pareja queda apartado");
  }

  function marcarMalo(input, malo) {
    if (input) input.classList.toggle("malo", !!malo);
    return !malo;
  }

  function validar() {
    var errores = [];
    var nombre = $("cNombre"), apellido = $("cApellido"), cedula = $("cCedula");
    var tel = $("cTelefono"), correo = $("cCorreo");
    [nombre, apellido].forEach(function (el) { el.value = nombrePropio(el.value); });
    if (!marcarMalo(nombre, nombre.value.trim().length < 2)) errores.push("tus nombres");
    if (!marcarMalo(apellido, apellido.value.trim().length < 2)) errores.push("tus apellidos");
    var tipoDoc = $("cTipoDoc").value;
    var ced = limpiarDocumento(tipoDoc, cedula.value);
    if (!marcarMalo(cedula, documentoMalo(tipoDoc, ced))) errores.push("tu número de documento" + (soloNumeros(tipoDoc) ? " (solo números)" : ""));
    var digitos = tel.value.replace(/\D/g, "");
    if ($("cPais").value === "57" && digitos.indexOf("57") === 0 && digitos.length === 12) digitos = digitos.slice(2);
    var telOk = $("cPais").value === "57" ? /^3\d{9}$/.test(digitos) : digitos.length >= 6 && digitos.length <= 13;
    if (!marcarMalo(tel, !telOk)) errores.push("un celular válido");
    if (!marcarMalo(correo, !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo.value.trim()))) errores.push("un correo válido");

    var cedulas = {};
    var asistentes = todos("#asistentes .asistente").map(function (nodo, i) {
      ["js-nombre", "js-apellido"].forEach(function (c) { var el = nodo.querySelector("." + c); el.value = nombrePropio(el.value); });
      var a = leerAsistente(nodo);
      var malos = false;
      malos = !marcarMalo(nodo.querySelector(".js-nombre"), a.nombre.length < 2) || malos;
      malos = !marcarMalo(nodo.querySelector(".js-apellido"), a.apellido.length < 2) || malos;
      // Edad (para ubicar a las parejas por pisos): años cumplidos, de 10 a 99.
      var edadMala = !a.edad || Number(a.edad) < 10 || Number(a.edad) > 99;
      if (!marcarMalo(nodo.querySelector(".js-edad"), edadMala)) errores.push("la edad de la persona " + (i + 1) + " (años cumplidos)");
      var cedMala = documentoMalo(a.tipoDocumento, a.cedula);
      var repetida = false;
      // WEB-8: el documento de quien inscribe se puede repetir (entradas a su nombre).
      if (!cedMala && cedulas[a.cedula] && a.cedula !== ced) {
        cedMala = repetida = true;
        errores.push("un documento distinto para la persona " + (i + 1) + " (está repetido)");
      }
      cedulas[a.cedula] = true;
      malos = !marcarMalo(nodo.querySelector(".js-cedula"), cedMala) || malos;
      if (malos && !cedMala) errores.push("los datos de la persona " + (i + 1));
      else if (cedMala && !repetida) errores.push("el documento de la persona " + (i + 1));
      return { nombre: a.nombre, apellido: a.apellido, tipoDocumento: a.tipoDocumento, cedula: a.cedula, edad: Number(a.edad), transporte: a.transporte };
    });
    if (hayTransporte()) {
      var sinElegir = !transporteElegido();
      $("cajaTransporte").classList.toggle("malo", sinElegir);
      $("avisoTransporte").hidden = !sinElegir;
      if (sinElegir) errores.push("escoger si necesitan transporte o llegan por su cuenta");
    }
    if (!$("aceptaCondiciones").checked) errores.push("aceptar las condiciones");
    if (!$("autorizaDatos").checked) errores.push("autorizar el tratamiento de datos");

    return {
      errores: errores,
      pedido: {
        evento: EVENTO,
        comprador: {
          nombre: nombre.value.trim(),
          apellido: apellido.value.trim(),
          tipoDocumento: tipoDoc,
          cedula: ced,
          telefono: $("cPais").value + digitos,
          correo: correo.value.trim()
        },
        asistentes: asistentes,
        modalidad: modalidad,
        acceso: ACCESO,
        aceptaCondiciones: $("aceptaCondiciones").checked,
        autorizaDatos: $("autorizaDatos").checked,
        volver: location.pathname.replace(/index\.html$/, "").replace(/([^/])$/, "$1/")
      }
    };
  }

  function montarTurnstile() {
    if (tsId !== null || !CFG.turnstile) return;
    if (!window.turnstile) {
      // El script de Cloudflare carga aparte; se espera hasta ~30 s.
      if (++tsIntentos < 100) setTimeout(montarTurnstile, 300);
      return;
    }
    tsId = window.turnstile.render("#turnstile", {
      sitekey: CFG.turnstile,
      language: "es",
      theme: "light",
      size: "flexible",
      action: "inscripcion",
      callback: function (t) { tsToken = t; },
      "expired-callback": function () { tsToken = ""; },
      "error-callback": function () { tsToken = ""; }
    });
  }

  function reiniciarTurnstile() {
    tsToken = "";
    if (window.turnstile && tsId !== null) window.turnstile.reset(tsId);
  }

  function errorForm(mensaje, enlace) {
    var caja = $("errorForm");
    texto(caja, mensaje || "");
    if (enlace) {
      // Ya tenía una inscripción esperando pago: botón para retomarla.
      var a = document.createElement("a");
      a.href = enlace;
      a.className = "retomar";
      a.textContent = "Ir a mi pago pendiente";
      caja.appendChild(document.createElement("br"));
      caja.appendChild(a);
    }
    caja.classList.toggle("ver", !!mensaje);
  }

  function enviar(ev) {
    ev.preventDefault();
    if (enviando) return;
    copiarSoyYo();
    var v = validar();
    if (v.errores.length) {
      errorForm("Falta " + v.errores.slice(0, 3).join(", ") + (v.errores.length > 3 ? " y más." : "."));
      var malo = document.querySelector(".input.malo");
      if (malo) malo.focus();
      return;
    }
    if (CFG.turnstile && !tsToken) {
      errorForm("Espera un momento: estamos verificando que no eres un robot (la casilla de abajo del formulario).");
      return;
    }
    v.pedido.turnstile = tsToken;
    errorForm("");
    enviando = true;
    var boton = $("pagar");
    boton.disabled = true;
    cargando(boton, "Apartando tus cupos…");
    api("POST", "/api/orden", v.pedido).then(function (r) {
      if (r.ok && r.url && /^https:\/\//.test(r.url)) {
        cargando(boton, "Te llevamos a Bold…");
        location.href = r.url;
        return;
      }
      var mensaje = r.mensaje || "No pudimos apartar tus cupos. Intenta de nuevo.";
      if (r.status === 429) mensaje = "Hiciste varios intentos seguidos. Espera unos minutos y vuelve a intentarlo.";
      var error = new Error(mensaje);
      if (r.status === 409 && r.url && /^https:\/\/checkout\.bold\.co\//.test(r.url)) error.url = r.url;
      throw error;
    }).catch(function (e) {
      enviando = false;
      reiniciarTurnstile();
      boton.disabled = false;
      boton.removeAttribute("aria-busy");
      actualizarResumen();
      errorForm(e && e.message && e.message !== "Failed to fetch" ? e.message : "No pudimos conectarnos. Revisa tu conexión e intenta de nuevo.", e && e.url);
      // Ya tiene un pago pendiente: el botón queda apagado para que use
      // «Ir a mi pago pendiente». Se prende si cambia el documento o el
      // celular de quien inscribe (es otra persona).
      if (e && e.url) {
        pendiente = true;
        boton.disabled = true;
      }
    });
  }

  /* ---------------- Al volver de Bold ---------------- */
  var inicioConsulta = 0;
  var temporizador = null;

  function consultarOrden(orden) {
    clearTimeout(temporizador);
    api("GET", "/api/orden/" + encodeURIComponent(orden)).then(function (r) {
      if (!r.ok) {
        if (r.status === 404 || r.status === 400) return pintarFallo(orden, "No encontramos esa inscripción", "Revisa el enlace o escríbenos a contacto@mgeventos.co.", false);
        return seguir(orden);
      }
      pintarEstado(orden, r);
    }).catch(function () { seguir(orden); });
  }

  function seguir(orden) {
    if (Date.now() - inicioConsulta > CONSULTA_MAX_MS) {
      texto($("esperaTitulo"), "Tu pago sigue en revisión");
      texto($("esperaTexto"), "Bold todavía no nos confirma. Si se aprueba, te llegan las entradas solas por WhatsApp y por correo; no tienes que pagar de nuevo.");
      return;
    }
    temporizador = setTimeout(function () { consultarOrden(orden); }, CONSULTA_MS);
  }

  function pintarEstado(orden, r) {
    var estado = r.estado;
    if (estado === "ENVIADA" || estado === "ABONADA" || (estado === "PAGADA" && r.entradas && r.entradas.length)) {
      return pintarListo(r);
    }
    if (estado === "RESERVADA" || estado === "PROCESANDO" || estado === "PAGADA") {
      mostrar("p-espera");
      var volver = $("volverPagar");
      if (estado === "RESERVADA" && r.url && /^https:\/\//.test(r.url)) {
        texto($("esperaTitulo"), "Aún no vemos tu pago");
        texto($("esperaTexto"), "Si no terminaste de pagar en Bold, puedes volver al pago. Si ya pagaste, espera aquí: con PSE puede tardar unos minutos.");
        volver.href = r.url;
        volver.classList.remove("oculto");
      } else {
        volver.classList.add("oculto");
        texto($("esperaTitulo"), estado === "PAGADA" ? "¡Pago aprobado! Estamos generando tus entradas" : "Estamos confirmando tu pago");
        texto($("esperaTexto"), estado === "PAGADA"
          ? "Esto tarda menos de un minuto. No cierres esta página."
          : "Bold aún no nos confirma el pago de tu inscripción. Con PSE puede tardar unos minutos.");
      }
      return seguir(orden);
    }
    if (estado === "SIN_CUPO") {
      return pintarFallo(orden, "Tu pago llegó, pero los cupos ya se habían agotado",
        "Te devolvemos el valor pagado al mismo medio de pago. Te escribiremos a tu correo; si tienes dudas, escríbenos a contacto@mgeventos.co con tu referencia.", false);
    }
    if (estado === "REVISAR") {
      return pintarFallo(orden, "Estamos revisando tu pago",
        "Recibimos tu pago, pero necesitamos revisarlo antes de enviar las entradas. Escríbenos a contacto@mgeventos.co con tu referencia y lo resolvemos.", false);
    }
    // CANCELADA, VENCIDA o ERROR
    if (r.esSaldo) {
      pintarFallo(orden, "El pago del saldo no se completó",
        "No se les cobró nada y su reserva sigue vigente. Pueden pagar el saldo de nuevo con su código " + ordenBase(orden) + " antes del miércoles 16 de diciembre a las 11:59 p. m. Si no se paga a tiempo, el abono se pierde (no hay devolución) y el cupo pasa a la lista de espera.", true);
      $("reintentar").href = "./?saldo=" + encodeURIComponent(ordenBase(orden));
      $("reintentar").textContent = "Pagar el saldo de nuevo";
      return;
    }
    pintarFallo(orden, estado === "VENCIDA" ? "Se acabó el tiempo para pagar" : "El pago no se completó",
      "No se te cobró nada y tus cupos quedaron libres. Puedes intentarlo de nuevo.", true);
  }

  function pintarListo(r) {
    mostrar("p-listo");
    var n = (r.entradas || []).length || r.cantidad || 1;
    // PAR-3: con la reserva no se envía la entrada; sale al pagar el saldo.
    var abonada = r.estado === "ABONADA";
    var esReserva = abonada;
    var codigo = ordenBase(r.orden);
    todos(".js-orden").forEach(function (el) { texto(el, codigo); });
    texto($("listoTitulo"), esReserva ? "¡Listo! Su cupo quedó reservado" : "¡Listo! Ya están inscritos");
    texto($("listoTexto"), (r.nombre ? r.nombre + ", " : "") + (esReserva
      ? "recibimos el abono de " + pesos(r.monto) + ". Su código de reserva es " + codigo +
        ": tomen un pantallazo. Saldo por pagar: " + pesos(r.saldo) + " antes del miércoles 16 de diciembre a las 11:59 p. m.; si no se paga a tiempo, el abono se pierde (no hay devolución) y el cupo pasa a la lista de espera. " +
        "Cuando paguen el saldo les enviamos las entradas con QR."
      : (r.esSaldo ? "recibimos el saldo de " : r.modalidad === "RESERVA" ? "ya pagaron la totalidad (abono de " : "recibimos el pago de ") +
        pesos(r.monto) + (r.modalidad === "RESERVA" && !r.esSaldo ? " y saldo)" : "") + ". " +
        (r.estado === "ENVIADA" ? "Ya te enviamos " + (n === 1 ? "la entrada" : "las " + n + " entradas") + "." : (n === 1 ? "En unos minutos te llega la entrada" : "En unos minutos te llegan las " + n + " entradas") + ".")));
    var lista = $("listaEntradas");
    lista.textContent = "";
    /* Desde 4 entradas: dos columnas compactas (nombre y «serial · Bus N»). */
    var varias = (r.entradas || []).length >= 4;
    lista.className = varias ? "varias" : "";
    texto($("tituloEntradas"), varias ? "TUS " + r.entradas.length + " ENTRADAS" : "TUS ENTRADAS");
    (r.entradas || []).forEach(function (e) {
      var fila = document.createElement("div");
      fila.className = "entrada";
      var izq = document.createElement("div");
      var b = document.createElement("b");
      b.textContent = e.nombre;
      var s = document.createElement("small");
      var t = String(e.transporte || "");
      s.textContent = varias ? e.serial : "Entrada " + e.serial;
      if (varias && /^Bus: puesto/.test(t)) {
        var bus = document.createElement("span");
        bus.className = "bus";
        bus.textContent = " · Bus " + t.replace(/^Bus: puesto\s*/, "");
        s.appendChild(bus);
      }
      izq.appendChild(b);
      izq.appendChild(s);
      fila.appendChild(izq);
      var pill = document.createElement("span");
      pill.className = "pill " + (/^Bus: puesto/.test(t) ? "bus" : "no");
      pill.textContent = t;
      if (t && (hayTransporte() || t !== "Sin transporte")) fila.appendChild(pill);
      lista.appendChild(fila);
    });
    texto($("envioTel"), "WhatsApp " + (r.telefono || ""));
    texto($("envioCorreo"), "Correo " + (r.correo || ""));
    $("fichaEnvio").hidden = abonada || !(r.telefono || r.correo);
    texto($("tituloEntradas"), abonada ? "PERSONAS INSCRITAS" : $("tituloEntradas").textContent);
    pintarBotonesListo(codigo, abonada);
    var botonSaldo = $("pagarSaldo");
    botonSaldo.classList.toggle("oculto", !abonada);
    if (abonada) {
      botonSaldo.textContent = "Pagar el saldo (" + pesos(r.saldo) + ")";
      botonSaldo.onclick = function () {
        pagarSaldo(codigo, botonSaldo, function (m) { if (m) pintarFallo(codigo, "No se pudo abrir el pago del saldo", m, false); });
      };
    }
    if (r.estado !== "ENVIADA" && !abonada) seguir(r.orden);
  }

  /* WhatsApp de ayuda: el de atención de MG Eventos (+57 300 101 4450). */
  var WHATSAPP_AYUDA = "573001014450";

  function pintarBotonesListo(orden, abonada) {
    var ayuda = $("ayudaWa").parentNode;
    if (abonada && ayuda.firstChild && ayuda.firstChild.nodeType === 3) ayuda.firstChild.nodeValue = "¿Quieren pagar el saldo o tienen dudas? ";
    var pagina = location.origin + location.pathname;
    $("invitarWa").href = "https://wa.me/?text=" + encodeURIComponent(
      "Nos inscribimos al retiro de parejas 🙏 18 y 19 de diciembre. Inscríbete aquí: " + pagina);
    $("ayudaWa").href = "https://wa.me/" + WHATSAPP_AYUDA + "?text=" + encodeURIComponent(
      (abonada
        ? "Hola, reservé el cupo del retiro de parejas y quiero pagar el saldo. Mi código es "
        : "Hola, me inscribí al retiro de parejas y no me llegó la entrada. Mi referencia es ") + (orden || "") + ".");
  }

  function copiarReferencia() {
    var boton = $("copiarRef");
    var ref = $("refListo").textContent;
    function listo() {
      boton.textContent = "¡Copiada!";
      boton.classList.add("ok");
      setTimeout(function () { boton.textContent = "Copiar"; boton.classList.remove("ok"); }, 2500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ref).then(listo, function () { seleccionar(); });
    } else seleccionar();
    function seleccionar() {
      var rango = document.createRange();
      rango.selectNodeContents($("refListo"));
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(rango);
      try { if (document.execCommand("copy")) listo(); } catch (e) { /* queda seleccionada para copiar a mano */ }
    }
  }

  function pintarFallo(orden, titulo, mensaje, reintentar) {
    clearTimeout(temporizador);
    mostrar("p-fallo");
    texto($("falloTitulo"), titulo);
    texto($("falloTexto"), mensaje);
    $("reintentar").classList.toggle("oculto", !reintentar);
  }

  /* ---------------- Arranque ---------------- */
  function iniciar() {
    $("formulario").addEventListener("submit", enviar);
    $("copiarRef").addEventListener("click", copiarReferencia);
    todos(".js-inscribirme").forEach(function (b) {
      b.addEventListener("click", function () { mostrar("p-form"); $("cNombre").focus(); });
    });
    $("volverEvento").addEventListener("click", function (ev) { ev.preventDefault(); mostrar("p-evento"); });
    todos("[name=modalidad]").forEach(function (r) {
      r.addEventListener("change", function () { if (r.checked) { modalidad = r.value; actualizarResumen(); } });
    });
    $("asistentes").addEventListener("change", function (ev) {
      if (ev.target.classList.contains("js-soyyo-check")) copiarSoyYo();
      actualizarResumen();
    });
    ["cNombre", "cApellido", "cCedula"].forEach(function (id) { $(id).addEventListener("input", copiarSoyYo); });
    // DOC-1: tipo de documento (teclado numérico o de letras) y mayúscula
    // inicial en nombres y apellidos al salir del campo.
    document.addEventListener("change", function (ev) {
      var el = ev.target;
      if (el.classList && el.classList.contains("js-tipodoc")) {
        ajustarDocumento(el);
        if (el.id === "cTipoDoc") copiarSoyYo();
      } else if (esCampoNombre(el)) {
        el.value = nombrePropio(el.value);
        if (el.id === "cNombre" || el.id === "cApellido") copiarSoyYo();
      }
    });
    // DOC-1: en CC y TI el número se queda solo con dígitos mientras se escribe.
    document.addEventListener("input", function (ev) {
      var el = ev.target;
      if (!el.parentNode || !el.parentNode.classList || !el.parentNode.classList.contains("doc") || el.tagName !== "INPUT") return;
      var tipo = el.parentNode.querySelector(".js-tipodoc").value;
      var limpio = soloNumeros(tipo) ? el.value.replace(/\D/g, "") : el.value.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
      if (limpio !== el.value) el.value = limpio;
    });
    document.addEventListener("input", function (ev) {
      if (ev.target.classList && ev.target.classList.contains("malo")) ev.target.classList.remove("malo");
    });
    ["cTipoDoc", "cCedula", "cPais", "cTelefono"].forEach(function (id) {
      ["input", "change"].forEach(function (tipo) {
        $(id).addEventListener(tipo, function () {
          if (!pendiente) return;
          pendiente = false;
          $("pagar").disabled = false;
          errorForm("");
        });
      });
    });
    $("formSaldo").addEventListener("submit", function (ev) {
      ev.preventDefault();
      pagarSaldo($("codigoSaldo").value, $("botonSaldo"), errorSaldo);
    });
    $("codigoSaldo").addEventListener("input", function () { errorSaldo(""); });
    // ?saldo=WEB-XXXX-XXXX (enlace de WhatsApp): deja el código escrito.
    var saldoUrl = normalCodigo(new URLSearchParams(location.search).get("saldo"));
    if (saldoUrl) {
      $("codigoSaldo").value = saldoUrl;
      setTimeout(function () { $("formSaldo").scrollIntoView({ block: "center" }); $("botonSaldo").focus(); }, 300);
    }
    $("reconsultar").addEventListener("click", function () {
      var o = ordenDeLaUrl();
      if (o) { inicioConsulta = Date.now(); consultarOrden(o); }
    });

    var orden = ordenDeLaUrl();
    if (orden) {
      todos(".js-orden").forEach(function (el) { texto(el, ordenBase(orden)); });
      mostrar("p-espera");
      inicioConsulta = Date.now();
      consultarOrden(orden);
      cargarEvento();
    } else {
      cargarEvento();
    }
  }

  function ordenDeLaUrl() {
    var o = new URLSearchParams(location.search).get("orden") || "";
    o = o.toUpperCase().trim();
    return /^WEB-[A-Z0-9]{4}-[A-Z0-9]{4}(-S[1-9])?$/.test(o) ? o : "";
  }

  /* ---------------- PAR-4: pago del saldo de una reserva ---------------- */
  // El pago del saldo es otra orden <código>-S<n>; a la pareja se le muestra
  // siempre su código de reserva (sin el -S).
  function ordenBase(o) { return String(o || "").replace(/-S[1-9]$/, ""); }
  function normalCodigo(v) {
    var c = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (/^WEB[A-Z0-9]{8}$/.test(c)) return "WEB-" + c.slice(3, 7) + "-" + c.slice(7);
    return "";
  }
  var pagandoSaldo = false;
  function pagarSaldo(codigo, boton, mostrarError) {
    if (pagandoSaldo) return;
    var orden = normalCodigo(codigo);
    if (!orden) return mostrarError("Escriban el código como aparece: WEB-XXXX-XXXX.");
    pagandoSaldo = true;
    var textoAntes = boton.textContent;
    boton.disabled = true;
    cargando(boton, "Abriendo el pago…");
    mostrarError("");
    api("POST", "/api/saldo", { evento: EVENTO, orden: orden, volver: location.pathname }).then(function (r) {
      if (r.ok && r.url && /^https:\/\//.test(r.url)) {
        cargando(boton, "Te llevamos a Bold…");
        location.href = r.url;
        return;
      }
      if (r.ok && r.orden) {
        // Ya se pagó o está en proceso: se muestra el estado.
        location.href = location.pathname + "?orden=" + encodeURIComponent(r.orden);
        return;
      }
      if (r.pagada && r.orden) {
        location.href = location.pathname + "?orden=" + encodeURIComponent(r.orden);
        return;
      }
      throw new Error(r.status === 429 && !r.mensaje ? "Hiciste varios intentos seguidos. Espera unos minutos." : (r.mensaje || "No pudimos abrir el pago del saldo."));
    }).catch(function (e) {
      pagandoSaldo = false;
      boton.disabled = false;
      boton.removeAttribute("aria-busy");
      boton.textContent = textoAntes;
      mostrarError(e && e.message && e.message !== "Failed to fetch" ? e.message : "No pudimos conectarnos. Revisa tu conexión e intenta de nuevo.");
    });
  }
  function errorSaldo(m) {
    var caja = $("errorSaldo");
    texto(caja, m || "");
    caja.classList.toggle("ver", !!m);
  }

  // Al volver atrás desde Bold, el navegador muestra la página tal como
  // quedó («Te llevamos a Bold…» y el botón apagado). Se suelta el botón y
  // se pide una verificación nueva (el token de Turnstile ya se usó).
  window.addEventListener("pageshow", function (ev) {
    if (!ev.persisted || !enviando) return;
    enviando = false;
    var boton = $("pagar");
    if (boton) {
      boton.disabled = false;
      boton.removeAttribute("aria-busy");
    }
    actualizarResumen();
    reiniciarTurnstile();
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();

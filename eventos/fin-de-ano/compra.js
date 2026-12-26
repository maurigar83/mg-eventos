/* Compra en línea del Retiro Espiritual de Fin de Año (WEB-1).
 * Habla solo con el Worker de pagos (config-pagos.js). El Worker aparta el
 * cupo en Apps Script, crea el link de Bold y, al volver de Bold con
 * ?orden=WEB-XXXX-XXXX, esta página consulta el estado hasta que llegan las
 * entradas. Aquí no se guarda nada del comprador en el navegador. */
(function () {
  "use strict";
  var CFG = window.MG_PAGOS || {};
  var API = String(CFG.url || "").replace(/\/+$/, "");
  var EVENTO = CFG.evento || "";
  // Vista de demostración (solo en pruebas): ?demo=virtual simula la respuesta
  // del servidor para ver la compra virtual sin depender de la API. No paga ni
  // crea órdenes.
  var DEMO = /(^|[?&])demo=virtual(&|$)/.test(location.search) && /(pages\.dev|localhost)$/.test(location.hostname);
  // ENL-1: ?demo=enlace simula un enlace único (solo en pruebas, sin API).
  var DEMO_ENLACE = /(^|[?&])demo=enlace(&|$)/.test(location.search) && /(pages\.dev|localhost)$/.test(location.hostname);
  var CONSULTA_MS = 4000;
  var CONSULTA_MAX_MS = 10 * 60 * 1000;

  var info = { precio: 180000, maximo: 5, transporte: { activo: false } };
  var cantidad = 1;
  var enviando = false;
  // VIR-FDA: modo «entrada virtual» (la página de la compra se reutiliza).
  var virtualModo = false;
  // ENL-1 (21/12/2026): enlace único de cupos extra (?c=<código>). Trae la
  // cantidad fija, el primer nombre y sin transporte; null = compra normal.
  var ENLACE = null;
  function virt() { return info.virtual || {}; }
  function precioActual() { return Number(virtualModo ? virt().precio : info.precio) || 0; }
  function maximoActual() { return Number(virtualModo ? virt().maximo : info.maximo) || 5; }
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
  // El sello «AGOTADO» ya viene puesto sobre el QR del flyer desde el HTML (así
  // no se ve el QR un instante y luego se tapa). Solo se quita cuando la venta
  // NO está agotada.
  function quitarSello() {
    var sello = $("selloAgotado");
    if (sello) sello.classList.add("oculto");
  }

  // VIR-FDA: aviso grande de presencial agotado y bloque de la entrada virtual.
  function pintarVirtual(r) {
    var v = r.virtual || {};
    var agotadoPres = !!(r.agotado || (r.privada && !r.abierta && !r.abre));
    var modoVirtual = agotadoPres && !!v.activa;
    var sec = $("p-evento");
    // Presencial agotado: franja vino bajo el flyer. Con la virtual activa, la
    // página pasa a «modo virtual»: se esconde todo lo de la inscripción
    // presencial y se muestra la tarjeta de compra y «Así funciona».
    sec.classList.toggle("pres-agotado", agotadoPres);
    sec.classList.toggle("modo-virtual", modoVirtual);
    todos(".fijo-cel").forEach(function (el) { el.hidden = agotadoPres; });
    if (!v.activa) return;
    texto($("precioVirtual"), pesos(v.precio));
    todos(".js-precio-virtual").forEach(function (el) { texto(el, pesos(v.precio)); });
    var b = $("abrirVirtual"), f = $("abrirVirtualFijo");
    if (v.abierta) { fijarBoton(b, "Quiero verlo desde casa", false); fijarBoton(f, "Comprar", false); }
    else {
      // VIR-FDA-C (26/12/2026): la venta virtual se cierra por la fila «Venta
      // cierra» de la Configuración; el servidor manda «La venta se cerró…».
      var cerrada = !v.agotado && /cerr/i.test(v.motivo || "");
      var t = v.agotado ? "Entradas virtuales agotadas" : cerrada ? "Venta cerrada" : "Aún no abre";
      fijarBoton(b, t, true); fijarBoton(f, v.agotado ? "Agotadas" : cerrada ? "Cerrada" : t, true);
    }
  }

  function aplicarModo() {
    var v = virtualModo;
    $("cajaVirtual").classList.toggle("oculto", !v);
    $("cajaAsistentes").classList.toggle("oculto", v);
    $("filaEntiendoVirtual").classList.toggle("oculto", !v);
    $("avisoCesion").classList.toggle("oculto", v);
    $("subCantidad2").classList.toggle("oculto", v);
    $("lineaTransporte").hidden = v || !hayTransporte();
    texto($("tituloCantidad"), v ? "¿Cuántos códigos virtuales?" : "¿Cuántas personas van?");
    texto($("tituloComprador"), v ? "Quien compra" : "Quien hace la inscripción");
    texto($("subComprador"), v ? "A este WhatsApp y correo llegan los códigos." : "A este WhatsApp y correo llegan las entradas. Documento: CC cédula de ciudadanía, CE cédula de extranjería, PPT permiso por protección temporal, TI tarjeta de identidad (menores).");
    texto($("subCantidad1"), v ? "Máximo " + maximoActual() + " por compra. Cada código se usa en una sola pantalla a la vez." : "Máximo " + (Number(info.maximo) || 5) + " por inscripción. Cada entrada va a nombre de quien asiste, o a tu nombre si aún no sabes quién va.");
    // Con enlace a las condiciones (texto fijo nuestro, sin datos del usuario).
    $("textoAcepta").innerHTML = v
      ? 'Leí y acepto las <a href="condiciones.html#entrada-virtual" target="_blank" rel="noopener">condiciones de la entrada virtual</a>.'
      : 'Leí y acepto las <a href="condiciones.html" target="_blank" rel="noopener">condiciones de la donación y de la entrada</a>: no hay devoluciones si decido no asistir; puedo ceder mi entrada a otra persona hasta el 22 de diciembre.';
    texto($("paso3"), v ? "3. TU CÓDIGO" : "3. TU ENTRADA");
    // La entrada virtual no lleva transporte ni ingreso al Seminario.
    texto($("lugarResumen"), v ? "Sáb. 26 dic · Transmisión en vivo" : "Sáb. 26 dic · Seminario Mayor");
    texto($("textoAutoriza"), v
      ? "mis datos para emitir y enviar mi código y dar acceso a la transmisión"
      : "mis datos y los de los asistentes para emitir las entradas, organizar el transporte y controlar el ingreso");
    cantidad = 1;
    if (!v) pintarAsistentes(); else actualizarResumen();
  }

  function abrirLectura() {
    var d = $("lectura");
    $("entendiLectura").checked = false;
    $("continuarVirtual").disabled = true;
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }

  function cerrarLectura() {
    var d = $("lectura");
    if (d.close) d.close(); else d.removeAttribute("open");
  }

  function cargarEvento() {
    var pedir = DEMO_ENLACE
      ? Promise.resolve({ ok: true, precio: 180000, maximo: 2, agotado: false, abierta: true, privada: true, personasPorInscripcion: 2,
          transporte: { activo: false }, virtual: { activa: true, abierta: true, agotado: false, precio: 55000, maximo: 5 },
          evento: { enlace: { nombre: "Ana", cantidad: 2, estado: "DISPONIBLE", venceTexto: "9:15 p. m." } } })
      : DEMO
      ? Promise.resolve({ ok: true, precio: 180000, maximo: 5, agotado: true, abierta: false,
          transporte: { activo: true }, virtual: { activa: true, abierta: true, agotado: false, precio: 55000, maximo: 5 } })
      : api("GET", "/api/evento?evento=" + encodeURIComponent(EVENTO) + (ACCESO ? "&c=" + encodeURIComponent(ACCESO) : ""));
    pedir.then(function (r) {
      if (!r.ok) { quitarSello(); return cerrarVenta("La inscripción en línea no está disponible en este momento."); }
      info = r;
      ENLACE = (r.evento && r.evento.enlace) || null;
      if (!ENLACE) pintarVirtual(r);
      todos(".js-precio").forEach(function (el) { texto(el, pesos(r.precio)); });
      texto($("maximo"), String(r.maximo || 5));
      // TRA-2: hora y punto de salida del bus salen de la Configuración
      // del evento (una sola fila); el HTML trae los de hoy por si falla.
      var tr = r.transporte || {};
      if (tr.hora) todos(".js-bus-hora").forEach(function (el) { texto(el, String(tr.hora).trim()); });
      if (tr.salida) todos(".js-bus-salida").forEach(function (el) { texto(el, tr.salida); });
      if (ENLACE) return pintarEnlace(r);
      // Con código de acceso (cupos reasignados): quien no trae el enlace
      // correcto ve «agotado», no «abren pronto».
      if (r.agotado || (r.privada && !r.abierta && !r.abre)) return marcarAgotado();
      quitarSello();
      if (!r.abierta && r.abre) return avisoApertura(r);
      if (!r.abierta) return cerrarVenta(r.motivo || "La inscripción en línea no está abierta.");
      todos(".js-inscribirme").forEach(function (b) { fijarBoton(b, "Inscribirme", false); });
      pintarAsistentes();
    }).catch(function () {
      quitarSello();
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

  function cerrarVenta(motivo, botonTxt) {
    todos(".js-inscribirme").forEach(function (b) { fijarBoton(b, botonTxt || "Inscripción cerrada", true); });
    var aviso = $("avisoCerrada");
    texto(aviso, motivo);
    aviso.classList.remove("oculto");
  }

  // Agotado: botón «Cupos agotados», sello sobre el QR del flyer y fuera
  // los textos que invitan a inscribirse o pagar (.js-venta).
  function marcarAgotado() {
    cerrarVenta("Los cupos se agotaron.", "Cupos agotados");
    todos(".js-venta").forEach(function (el) { el.classList.add("oculto"); });
  }

  // ENL-1: enlace único. Abierto: aviso azul con el nombre, la cantidad fija y
  // la hora en que vence. Usado, vencido o anulado: el motivo del servidor.
  function pintarEnlace(r) {
    quitarSello();
    // La página llega en «agotado / modo virtual» (index.html): con el enlace
    // se ve la inscripción presencial normal.
    var sec = $("p-evento");
    sec.classList.remove("pres-agotado");
    sec.classList.remove("modo-virtual");
    todos(".fijo-cel").forEach(function (el) { el.hidden = !r.abierta; });
    if (!r.abierta) {
      cerrarVenta(r.motivo || "Este enlace ya no está disponible.", "Enlace no disponible");
      todos(".js-venta").forEach(function (el) { el.classList.add("oculto"); });
      return;
    }
    cantidad = Math.max(1, Number(ENLACE.cantidad) || 1);
    var n = cantidad === 1 ? "1 persona" : cantidad + " personas";
    var aviso = $("avisoCerrada");
    aviso.textContent = "";
    aviso.className = "cerrada abre";
    aviso.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>');
    var caja = document.createElement("div");
    var b = document.createElement("b");
    b.textContent = (ENLACE.nombre ? "Hola " + ENLACE.nombre + ": este" : "Este") + " es tu enlace personal para " + n + ".";
    var span = document.createElement("span");
    span.textContent = "Es de un solo uso" + (ENLACE.venceTexto ? " y vence a las " + String(ENLACE.venceTexto).replace(/\.$/, "") : "") +
      ". Este cupo no incluye transporte en bus: llegas por tu cuenta al Seminario Mayor.";
    caja.appendChild(b);
    caja.appendChild(span);
    aviso.appendChild(caja);
    texto($("tituloCantidad"), "Personas de tu enlace");
    texto($("subCantidad1"), "Tu enlace es para " + n + ". Cada entrada va a nombre de quien asiste, o a tu nombre si aún no sabes quién va.");
    todos(".js-inscribirme").forEach(function (b2) { fijarBoton(b2, "Inscribirme", false); });
    pintarAsistentes();
  }

  // Aún no abre (fila "Venta abre" de la Configuración del evento): aviso
  // azul con la fecha, no el recuadro rojo de error, y el botón dice cuándo.
  function avisoApertura(r) {
    var dia = String(r.abreTexto || "").replace(/ (a las?|al) .*$/, "");
    todos(".js-inscribirme").forEach(function (b) {
      fijarBoton(b, dia ? "Abre el " + dia : "Aún no abre", true);
    });
    var aviso = $("avisoCerrada");
    aviso.textContent = "";
    aviso.className = "cerrada abre";
    aviso.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>');
    var caja = document.createElement("div");
    var b = document.createElement("b");
    b.textContent = r.motivo;
    var span = document.createElement("span");
    span.textContent = "Vuelve a esta página a esa hora. Los cupos se asignan por orden de inscripción.";
    caja.appendChild(b);
    caja.appendChild(span);
    aviso.appendChild(caja);
  }

  /* ---------------- Formulario ---------------- */
  function hayTransporte() { return !!(info.transporte && info.transporte.activo); }

  function pintarAsistentes() {
    if (virtualModo) { actualizarResumen(); return; }
    var caja = $("asistentes");
    var tpl = $("tplAsistente");
    // Conserva lo escrito al subir o bajar la cantidad.
    var antes = todos("#asistentes .asistente").map(leerAsistente);
    caja.textContent = "";
    for (var i = 0; i < cantidad; i++) {
      var nodo = tpl.content.firstElementChild.cloneNode(true);
      var n = i + 1;
      texto(nodo.querySelector(".js-tit"), "Persona " + n);
      ["nombre", "apellido", "cedula"].forEach(function (campo) {
        var input = nodo.querySelector(".js-" + campo);
        var label = input.closest(".campo").querySelector("label");
        input.id = "a" + n + "-" + campo;
        label.setAttribute("for", input.id);
      });
      nodo.querySelector(".js-tipodoc").id = "a" + n + "-tipodoc";
      // WEB-8: la persona 1 dice «Soy yo»; las demás, «A mi nombre» (aún no
      // sabe quién va: la entrada sale con los datos de quien inscribe).
      if (i > 0) texto(nodo.querySelector(".js-soyyo-texto"), "A mi nombre");
      var trans = nodo.querySelector(".js-trans-label");
      if (!hayTransporte()) {
        trans.remove();
      } else {
        var t = info.transporte;
        var detalle = "Tienes puesto garantizado en el bus.";
        var hora = String(t.hora || "").replace(/\.+\s*$/, ""); // "6:30 a.m." no deja doble punto
        if (t.salida || hora) detalle = "Salida" + (t.salida ? " desde " + t.salida : "") + (hora ? " a las " + hora : "") + ". " + detalle;
        texto(nodo.querySelector(".js-trans-texto"), detalle);
      }
      var previo = antes[i];
      if (previo) {
        nodo.querySelector(".js-nombre").value = previo.nombre;
        nodo.querySelector(".js-apellido").value = previo.apellido;
        nodo.querySelector(".js-cedula").value = previo.cedula;
        nodo.querySelector(".js-tipodoc").value = previo.tipoDocumento;
        ajustarDocumento(nodo.querySelector(".js-tipodoc"));
        var chk = nodo.querySelector(".js-transporte");
        if (chk) chk.checked = previo.transporte;
        var soy = nodo.querySelector(".js-soyyo-check");
        if (soy) soy.checked = previo.soyYo;
      }
      caja.appendChild(nodo);
    }
    texto($("subAsistentes"), hayTransporte()
      ? "Marca el transporte de cada persona que lo necesite."
      : "Escribe los datos de cada persona que va a asistir.");
    $("lineaTransporte").hidden = !hayTransporte();
    copiarSoyYo();
    actualizarResumen();
  }

  function leerAsistente(nodo) {
    var chk = nodo.querySelector(".js-transporte");
    var soy = nodo.querySelector(".js-soyyo-check");
    return {
      nombre: nodo.querySelector(".js-nombre").value.trim(),
      apellido: nodo.querySelector(".js-apellido").value.trim(),
      tipoDocumento: nodo.querySelector(".js-tipodoc").value,
      cedula: limpiarDocumento(nodo.querySelector(".js-tipodoc").value, nodo.querySelector(".js-cedula").value),
      transporte: !!(chk && chk.checked),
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
    var total = cantidad * precioActual();
    texto($("cantidad"), String(cantidad));
    texto($("lineaDonacion"), virtualModo
      ? cantidad + " × entrada virtual de " + pesos(precioActual())
      : cantidad + " × donación de " + pesos(info.precio));
    texto($("subtotal"), pesos(total));
    texto($("total"), pesos(total));
    texto($("pagar"), (virtualModo ? "Pagar " : "Donar ") + pesos(total));
    var conBus = todos("#asistentes .js-transporte").filter(function (c) { return c.checked; }).length;
    texto($("cuantosTransporte"), conBus === 1 ? "1 persona" : conBus + " personas");
    texto($("textoApartado"), virtualModo
      ? (cantidad === 1 ? "tu código queda apartado" : "tus " + cantidad + " códigos quedan apartados")
      : (cantidad === 1 ? "tu cupo queda apartado" : "tus " + cantidad + " cupos quedan apartados"));
    // ENL-1: con enlace único la cantidad no se cambia.
    $("menos").disabled = !!ENLACE || cantidad <= 1;
    $("mas").disabled = !!ENLACE || cantidad >= maximoActual();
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
    var asistentes = virtualModo ? [] : todos("#asistentes .asistente").map(function (nodo, i) {
      ["js-nombre", "js-apellido"].forEach(function (c) { var el = nodo.querySelector("." + c); el.value = nombrePropio(el.value); });
      var a = leerAsistente(nodo);
      var malos = false;
      malos = !marcarMalo(nodo.querySelector(".js-nombre"), a.nombre.length < 2) || malos;
      malos = !marcarMalo(nodo.querySelector(".js-apellido"), a.apellido.length < 2) || malos;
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
      return { nombre: a.nombre, apellido: a.apellido, tipoDocumento: a.tipoDocumento, cedula: a.cedula, transporte: a.transporte };
    });
    if (virtualModo && !$("entiendoVirtual").checked) errores.push("confirmar que entiendes que el código es personal");
    if (!$("aceptaCondiciones").checked) errores.push("aceptar las condiciones");
    if (!$("autorizaDatos").checked) errores.push("autorizar el tratamiento de datos");

    return {
      errores: errores,
      pedido: {
        evento: EVENTO,
        acceso: ACCESO,
        comprador: {
          nombre: nombre.value.trim(),
          apellido: apellido.value.trim(),
          tipoDocumento: tipoDoc,
          cedula: ced,
          telefono: $("cPais").value + digitos,
          correo: correo.value.trim()
        },
        asistentes: asistentes,
        tipo: virtualModo ? "VIRTUAL" : "GENERAL",
        cantidad: cantidad,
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
    if (DEMO) { errorForm("Vista de demostración: aquí no se paga ni se crea ninguna orden."); return; }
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
    if (estado === "ENVIADA" || (estado === "PAGADA" && r.entradas && r.entradas.length)) {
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
        "Te devolvemos la donación completa al mismo medio de pago. Te escribiremos a tu correo; si tienes dudas, escríbenos a contacto@mgeventos.co con tu referencia.", false);
    }
    if (estado === "REVISAR") {
      return pintarFallo(orden, "Estamos revisando tu pago",
        "Recibimos tu pago, pero necesitamos revisarlo antes de enviar las entradas. Escríbenos a contacto@mgeventos.co con tu referencia y lo resolvemos.", false);
    }
    // CANCELADA, VENCIDA o ERROR
    pintarFallo(orden, estado === "VENCIDA" ? "Se acabó el tiempo para pagar" : "El pago no se completó",
      "No se te cobró nada y tus cupos quedaron libres. Puedes intentarlo de nuevo.", true);
  }

  function pintarListo(r) {
    mostrar("p-listo");
    var n = (r.entradas || []).length || r.cantidad || 1;
    var esVirtual = r.tipo === "VIRTUAL" || r.modalidad === "VIRTUAL";
    texto($("listoTitulo"), esVirtual
      ? (n === 1 ? "¡Listo! Tu entrada virtual está pagada" : "¡Listo! Tus entradas virtuales están pagadas")
      : (n === 1 ? "¡Listo! Ya estás inscrito" : "¡Listo! Ya están inscritos"));
    texto($("listoTexto"), (r.nombre ? r.nombre + ", " : "") + (esVirtual ? "gracias por tu compra de " : "gracias por tu donación de ") + pesos(r.monto) + ". " +
      (esVirtual ? "Tu código personal llega por WhatsApp y correo; entras con él en mgeventos.co/envivo el sábado 26 de diciembre desde las 8:00 a. m. Recuerda: es para ver desde casa, no para asistir, y no lo compartas. " : "") +
      (r.estado === "ENVIADA" ? "Ya te enviamos " + (n === 1 ? "la entrada" : "las " + n + " entradas") + "." : (n === 1 ? "En unos minutos te llega la entrada" : "En unos minutos te llegan las " + n + " entradas") + "."));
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
    $("fichaEnvio").hidden = !(r.telefono || r.correo);
    pintarBotonesListo(r.orden);
    if (r.estado !== "ENVIADA") seguir(r.orden);
  }

  /* WhatsApp de ayuda: el de atención de MG Eventos (+57 300 101 4450). */
  var WHATSAPP_AYUDA = "573001014450";

  function pintarBotonesListo(orden) {
    var pagina = location.origin + location.pathname;
    $("invitarWa").href = "https://wa.me/?text=" + encodeURIComponent(
      "Me inscribí al Retiro Espiritual de Fin de Año 🙏 Sábado 26 de diciembre, Seminario Mayor de Medellín. Inscríbete aquí: " + pagina);
    $("ayudaWa").href = "https://wa.me/" + WHATSAPP_AYUDA + "?text=" + encodeURIComponent(
      "Hola, me inscribí al Retiro de Fin de Año y no me llegó la entrada. Mi referencia es " + (orden || "") + ".");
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
      b.addEventListener("click", function () {
        if (virtualModo) { virtualModo = false; aplicarModo(); }
        mostrar("p-form"); $("cNombre").focus();
      });
    });
    $("volverEvento").addEventListener("click", function (ev) {
      ev.preventDefault();
      if (virtualModo) { virtualModo = false; aplicarModo(); }
      mostrar("p-evento");
    });
    $("abrirVirtual").addEventListener("click", abrirLectura);
    $("abrirVirtualFijo").addEventListener("click", abrirLectura);
    // La barra fija del celular se esconde mientras la tarjeta de compra se ve.
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (e) {
        $("fijoVirtual").classList.toggle("tapada", e[0].isIntersecting);
      }).observe($("abrirVirtual"));
    }
    $("cerrarLectura").addEventListener("click", cerrarLectura);
    $("entendiLectura").addEventListener("change", function () { $("continuarVirtual").disabled = !$("entendiLectura").checked; });
    $("continuarVirtual").addEventListener("click", function () {
      if (!$("entendiLectura").checked) return;
      cerrarLectura();
      virtualModo = true;
      aplicarModo();
      mostrar("p-form");
      $("cNombre").focus();
    });
    $("menos").addEventListener("click", function () { if (!ENLACE && cantidad > 1) { cantidad--; pintarAsistentes(); } });
    $("mas").addEventListener("click", function () { if (!ENLACE && cantidad < maximoActual()) { cantidad++; pintarAsistentes(); } });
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
    $("reconsultar").addEventListener("click", function () {
      var o = ordenDeLaUrl();
      if (o) { inicioConsulta = Date.now(); consultarOrden(o); }
    });

    var orden = ordenDeLaUrl();
    if (orden) {
      todos(".js-orden").forEach(function (el) { texto(el, orden); });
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
    return /^WEB-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(o) ? o : "";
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

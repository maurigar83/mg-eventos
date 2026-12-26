// SES-R1 (26/12/2026, pedido de Maurigar): «Recordar en este celular».
// La sesión del panel vive en sessionStorage, que iOS borra al cerrar la
// pestaña, al liberar memoria o al cerrar el navegador de otra app
// (WhatsApp). Si al entrar se marca la casilla, se guarda una copia en
// localStorage por máximo RECORDAR_HORAS (o hasta que venza la sesión del
// servidor, lo que pase primero) y se trae de vuelta al abrir la página.
// El servidor sigue revisando el token en cada llamada; «Cerrar sesión»,
// una sesión vencida o un login sin la casilla borran la copia.
// Sin la casilla todo queda como antes (solo sessionStorage).
// Debe cargarse antes de los scripts de la página que leen la sesión.
(function () {
  var CLAVE = "mg_sesion_recordada_v1";
  var RECORDAR_HORAS = 12;
  var CAMPOS = ["token", "usuario", "nombre", "nombre_real", "rol", "permisos", "expira"];
  var EXTRA = ["evento", "evento_nombre", "qr_token", "qr_validado"];

  function leer() {
    try {
      return JSON.parse(localStorage.getItem(CLAVE) || "null");
    } catch (error) {
      return null;
    }
  }

  function olvidar() {
    try {
      localStorage.removeItem(CLAVE);
    } catch (error) {}
  }

  function guardar() {
    try {
      var token = sessionStorage.getItem("mg_eventos_token");
      if (!token) return;
      var hasta = Date.now() + RECORDAR_HORAS * 60 * 60 * 1000;
      var expira = new Date(sessionStorage.getItem("mg_eventos_expira") || "").getTime();
      if (isFinite(expira)) hasta = Math.min(hasta, expira);
      var copia = { hasta: hasta };
      CAMPOS.forEach(function (campo) {
        copia[campo] = sessionStorage.getItem("mg_eventos_" + campo) || "";
      });
      localStorage.setItem(CLAVE, JSON.stringify(copia));
    } catch (error) {}
  }

  function restaurar() {
    var copia = leer();
    if (!copia) return;
    var vigente = copia.token && Number(copia.hasta) > Date.now();
    var tokenActual = "";
    try {
      tokenActual = sessionStorage.getItem("mg_eventos_token") || "";
    } catch (error) {}

    if (!vigente) {
      olvidar();
      // Pasadas las horas, esta pestaña tampoco sigue con la sesión recordada.
      if (tokenActual && tokenActual === copia.token) {
        CAMPOS.concat(EXTRA).forEach(function (campo) {
          sessionStorage.removeItem("mg_eventos_" + campo);
        });
      }
      return;
    }

    if (tokenActual) return;
    CAMPOS.forEach(function (campo) {
      if (copia[campo]) sessionStorage.setItem("mg_eventos_" + campo, copia[campo]);
    });
  }

  try {
    restaurar();
  } catch (error) {}

  window.MGSesionRecordada = {
    guardar: guardar,
    olvidar: olvidar,
    horas: RECORDAR_HORAS
  };
})();

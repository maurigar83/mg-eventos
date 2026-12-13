/* VID-1: ventana con la invitación del Pbro. Freddy Bustamante.
 * El video no se descarga hasta que alguien abre la ventana (data-src) y
 * nunca arranca solo. «Compartir» manda el enlace de esta página con
 * #invitacion (abre la ventana): en el celular con el menú de compartir del
 * teléfono y, si no hay, por WhatsApp. */
(function () {
  "use strict";
  var dlg = document.getElementById("invitacion");
  var video = document.getElementById("videoInvitacion");
  var abrir = document.getElementById("abrirInvitacion");
  var cerrar = document.getElementById("cerrarInvitacion");
  var compartir = document.getElementById("compartirInvitacion");
  if (!dlg || !video || !abrir || typeof dlg.showModal !== "function") {
    if (abrir) abrir.hidden = true;
    return;
  }
  var ENLACE = "https://mgeventos.co/eventos/fin-de-ano/#invitacion";
  var TEXTO = "El padre Freddy Bustamante te invita al Retiro Espiritual de Fin de Año, el sábado 26 de diciembre. Mira su invitación e inscríbete:";

  function mostrar() {
    if (!video.getAttribute("src")) video.setAttribute("src", video.getAttribute("data-src"));
    if (!dlg.open) dlg.showModal();
  }
  function ocultar() { if (dlg.open) dlg.close(); }

  abrir.addEventListener("click", mostrar);
  cerrar.addEventListener("click", ocultar);
  dlg.addEventListener("close", function () {
    video.pause();
    if (location.hash === "#invitacion") history.replaceState(null, "", location.pathname + location.search);
  });
  // Tocar fuera del video cierra la ventana.
  dlg.addEventListener("click", function (e) { if (e.target === dlg) ocultar(); });

  compartir.addEventListener("click", function () {
    if (navigator.share) {
      navigator.share({ title: "Retiro Espiritual de Fin de Año", text: TEXTO, url: ENLACE }).catch(function () {});
      return;
    }
    window.open("https://wa.me/?text=" + encodeURIComponent(TEXTO + " " + ENLACE), "_blank", "noopener");
  });

  if (location.hash === "#invitacion") mostrar();
})();

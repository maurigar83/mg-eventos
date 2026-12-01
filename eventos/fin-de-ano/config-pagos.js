// Dirección del Worker de pagos (pagos-cloudflare en ticketera-apps-script).
// Si cambia, cambiarla también en la CSP de index.html.
window.MG_PAGOS = {
  url: "https://mg-eventos-pagos.maurigar.workers.dev",
  evento: "FDA-2026",
  nombreEvento: "Retiro Espiritual de Fin de Año",
  // Llave de sitio de Cloudflare Turnstile («no soy un robot», SEG-P4). Es
  // pública (va en la página); la llave secreta solo va en el Worker. Por
  // ahora es la llave de prueba de Cloudflare, que siempre pasa: cambiarla
  // por la del widget real.
  turnstile: "1x00000000000000000000AA"
};

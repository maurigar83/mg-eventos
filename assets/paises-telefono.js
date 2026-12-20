/* Selector de país del teléfono con buscador, ~200 países (copia del VEN-P4 del panel de Ventas, 19/12/2026, pedido de Maurigar: el formulario solo traía 12). Toma el <select id="cPais">; compra.js sigue leyendo su .value (el indicativo). Si falla, queda el selector corto. Avisa si el número no cuadra pero NO bloquea. */
(function () {
  // [ISO, nombre, indicativo, mínimo de dígitos, máximo de dígitos]
  // Dígitos del número sin el indicativo (celular). null = no se revisa.
  const PT_PAISES = [
    ["AF","Afganistán","93",9,9],["AL","Albania","355",9,9],["DE","Alemania","49",10,11],
    ["AD","Andorra","376",6,6],["AO","Angola","244",9,9],["AG","Antigua y Barbuda","1",10,10],
    ["SA","Arabia Saudita","966",9,9],["DZ","Argelia","213",9,9],["AR","Argentina","54",10,11],
    ["AM","Armenia","374",8,8],["AW","Aruba","297",7,7],["AU","Australia","61",9,9],
    ["AT","Austria","43",null,null],["AZ","Azerbaiyán","994",9,9],["BS","Bahamas","1",10,10],
    ["BD","Bangladés","880",10,10],["BB","Barbados","1",10,10],["BH","Baréin","973",8,8],
    ["BE","Bélgica","32",9,9],["BZ","Belice","501",7,7],["BJ","Benín","229",null,null],
    ["BM","Bermudas","1",10,10],["BY","Bielorrusia","375",9,9],["BO","Bolivia","591",8,8],
    ["BA","Bosnia y Herzegovina","387",8,9],["BW","Botsuana","267",8,8],["BR","Brasil","55",10,11],
    ["BN","Brunéi","673",7,7],["BG","Bulgaria","359",8,9],["BF","Burkina Faso","226",8,8],
    ["BI","Burundi","257",8,8],["BT","Bután","975",8,8],["CV","Cabo Verde","238",7,7],
    ["KH","Camboya","855",8,9],["CM","Camerún","237",9,9],["CA","Canadá","1",10,10],
    ["QA","Catar","974",8,8],["TD","Chad","235",8,8],["CL","Chile","56",9,9],
    ["CN","China","86",11,11],["CY","Chipre","357",8,8],["CO","Colombia","57",10,10],
    ["KM","Comoras","269",7,7],["CG","Congo","242",9,9],["CD","Congo (Rep. Democrática)","243",9,9],
    ["KR","Corea del Sur","82",9,10],["CI","Costa de Marfil","225",10,10],["CR","Costa Rica","506",8,8],
    ["HR","Croacia","385",8,9],["CU","Cuba","53",8,8],["CW","Curazao","599",7,7],
    ["DK","Dinamarca","45",8,8],["DM","Dominica","1",10,10],["EC","Ecuador","593",9,9],
    ["EG","Egipto","20",10,10],["SV","El Salvador","503",8,8],["AE","Emiratos Árabes Unidos","971",9,9],
    ["ER","Eritrea","291",7,7],["SK","Eslovaquia","421",9,9],["SI","Eslovenia","386",8,8],
    ["ES","España","34",9,9],["US","Estados Unidos","1",10,10],["EE","Estonia","372",7,8],
    ["SZ","Esuatini","268",8,8],["ET","Etiopía","251",9,9],["PH","Filipinas","63",10,10],
    ["FI","Finlandia","358",null,null],["FJ","Fiyi","679",7,7],["FR","Francia","33",9,9],
    ["GA","Gabón","241",7,8],["GM","Gambia","220",7,7],["GE","Georgia","995",9,9],
    ["GH","Ghana","233",9,9],["GI","Gibraltar","350",8,8],["GD","Granada","1",10,10],
    ["GR","Grecia","30",10,10],["GL","Groenlandia","299",6,6],["GP","Guadalupe","590",9,9],
    ["GT","Guatemala","502",8,8],["GF","Guayana Francesa","594",9,9],["GN","Guinea","224",9,9],
    ["GQ","Guinea Ecuatorial","240",9,9],["GW","Guinea-Bisáu","245",null,null],["GY","Guyana","592",7,7],
    ["HT","Haití","509",8,8],["HN","Honduras","504",8,8],["HK","Hong Kong","852",8,8],
    ["HU","Hungría","36",9,9],["IN","India","91",10,10],["ID","Indonesia","62",null,null],
    ["IQ","Irak","964",10,10],["IR","Irán","98",10,10],["IE","Irlanda","353",9,9],
    ["KY","Islas Caimán","1",10,10],["IS","Islandia","354",7,7],["IL","Israel","972",9,9],
    ["IT","Italia","39",9,11],["JM","Jamaica","1",10,10],["JP","Japón","81",10,10],
    ["JO","Jordania","962",9,9],["KZ","Kazajistán","7",10,10],["KE","Kenia","254",9,9],
    ["KG","Kirguistán","996",9,9],["KW","Kuwait","965",8,8],["LA","Laos","856",null,null],
    ["LS","Lesoto","266",8,8],["LV","Letonia","371",8,8],["LB","Líbano","961",7,8],
    ["LR","Liberia","231",null,null],["LY","Libia","218",9,9],["LI","Liechtenstein","423",7,7],
    ["LT","Lituania","370",8,8],["LU","Luxemburgo","352",null,null],["MO","Macao","853",8,8],
    ["MK","Macedonia del Norte","389",8,8],["MG","Madagascar","261",9,9],["MY","Malasia","60",9,10],
    ["MW","Malaui","265",9,9],["MV","Maldivas","960",7,7],["ML","Malí","223",8,8],
    ["MT","Malta","356",8,8],["MA","Marruecos","212",9,9],["MQ","Martinica","596",9,9],
    ["MU","Mauricio","230",8,8],["MR","Mauritania","222",8,8],["MX","México","52",10,10],
    ["MD","Moldavia","373",8,8],["MC","Mónaco","377",8,9],["MN","Mongolia","976",8,8],
    ["ME","Montenegro","382",8,8],["MZ","Mozambique","258",9,9],["MM","Myanmar","95",null,null],
    ["NA","Namibia","264",9,9],["NP","Nepal","977",10,10],["NI","Nicaragua","505",8,8],
    ["NE","Níger","227",8,8],["NG","Nigeria","234",10,10],["NO","Noruega","47",8,8],
    ["NZ","Nueva Zelanda","64",null,null],["OM","Omán","968",8,8],["NL","Países Bajos","31",9,9],
    ["PK","Pakistán","92",10,10],["PS","Palestina","970",9,9],["PA","Panamá","507",7,8],
    ["PG","Papúa Nueva Guinea","675",null,null],["PY","Paraguay","595",9,9],["PE","Perú","51",9,9],
    ["PL","Polonia","48",9,9],["PT","Portugal","351",9,9],["PR","Puerto Rico","1",10,10],
    ["GB","Reino Unido","44",10,10],["CF","República Centroafricana","236",8,8],["CZ","República Checa","420",9,9],
    ["DO","República Dominicana","1",10,10],["RW","Ruanda","250",9,9],["RO","Rumania","40",9,9],
    ["RU","Rusia","7",10,10],["WS","Samoa","685",null,null],["KN","San Cristóbal y Nieves","1",10,10],
    ["SM","San Marino","378",null,null],["VC","San Vicente y las Granadinas","1",10,10],["LC","Santa Lucía","1",10,10],
    ["ST","Santo Tomé y Príncipe","239",7,7],["SN","Senegal","221",9,9],["RS","Serbia","381",8,9],
    ["SC","Seychelles","248",7,7],["SL","Sierra Leona","232",8,8],["SG","Singapur","65",8,8],
    ["SY","Siria","963",9,9],["SO","Somalia","252",null,null],["LK","Sri Lanka","94",9,9],
    ["ZA","Sudáfrica","27",9,9],["SD","Sudán","249",9,9],["SS","Sudán del Sur","211",9,9],
    ["SE","Suecia","46",7,9],["CH","Suiza","41",9,9],["SR","Surinam","597",7,7],
    ["TH","Tailandia","66",8,9],["TW","Taiwán","886",9,9],["TZ","Tanzania","255",9,9],
    ["TJ","Tayikistán","992",9,9],["TL","Timor Oriental","670",null,null],["TG","Togo","228",8,8],
    ["TT","Trinidad y Tobago","1",10,10],["TN","Túnez","216",8,8],["TM","Turkmenistán","993",8,8],
    ["TR","Turquía","90",10,10],["UA","Ucrania","380",9,9],["UG","Uganda","256",9,9],
    ["UY","Uruguay","598",8,8],["UZ","Uzbekistán","998",9,9],["VE","Venezuela","58",10,10],
    ["VN","Vietnam","84",9,10],["YE","Yemen","967",9,9],["DJ","Yibuti","253",8,8],
    ["ZM","Zambia","260",9,9],["ZW","Zimbabue","263",9,9]
  ];
  // Los que salen arriba (en este orden).
  const PT_FRECUENTES = ["CO", "VE", "US", "ES"];

  function bandera(iso) {
    return String.fromCodePoint.apply(null, iso.split("").map(function (c) { return 127397 + c.charCodeAt(0); }));
  }
  function sinTildes(texto) {
    return String(texto).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  function escaparHtml(texto) {
    return String(texto).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  try {
    const select = document.getElementById("cPais");
    const telefono = document.getElementById("cTelefono");
    if (!select || !telefono) return;

    const paises = PT_PAISES.map(function (p) {
      return { iso: p[0], nombre: p[1], codigo: p[2], min: p[3], max: p[4], bandera: bandera(p[0]), clave: sinTildes(p[1]) };
    });
    const porIso = {};
    paises.forEach(function (p) { porIso[p.iso] = p; });

    // 1. Cargar todos los países en el <select> (frecuentes primero, para
    //    que paisTelefono.value = "57" o "1" caiga en Colombia y EE. UU.).
    const ordenados = PT_FRECUENTES.map(function (iso) { return porIso[iso]; })
      .concat(paises.filter(function (p) { return PT_FRECUENTES.indexOf(p.iso) < 0; }));
    select.innerHTML = "";
    ordenados.forEach(function (p) {
      const opcion = document.createElement("option");
      opcion.value = p.codigo;
      opcion.dataset.iso = p.iso;
      opcion.textContent = p.bandera + " +" + p.codigo + " " + p.nombre;
      select.appendChild(opcion);
    });
    select.value = "57";

    function paisActual() {
      const opcion = select.options[select.selectedIndex];
      return (opcion && porIso[opcion.dataset.iso]) || porIso.CO;
    }

    // 2. Botón que reemplaza al <select> a la vista.
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "pt-boton";
    boton.setAttribute("aria-haspopup", "dialog");
    select.parentNode.insertBefore(boton, select);
    select.style.display = "none";
    select.classList.add("pt-oculto");

    // 3. Ayuda y aviso de longitud debajo del teléfono.
    const ayuda = document.createElement("div");
    ayuda.className = "pt-ayuda";
    ayuda.setAttribute("aria-live", "polite");
    const grupo = select.parentNode;
    grupo.parentNode.insertBefore(ayuda, grupo.nextSibling);

    function revisarNumero() {
      const pais = paisActual();
      const digitos = telefono.value.replace(/\D/g, "");
      boton.innerHTML = '<span>' + pais.bandera + " +" + pais.codigo + '</span><span class="pt-flecha">▼</span>';
      boton.setAttribute("aria-label", "País del teléfono: " + pais.nombre + " +" + pais.codigo + ". Cambiar");

      const largo = pais.min === pais.max ? String(pais.min) : pais.min + " a " + pais.max;
      if (pais.min === null) {
        ayuda.className = "pt-ayuda";
        ayuda.textContent = pais.nombre + " +" + pais.codigo;
        return;
      }
      if (!digitos || (digitos.length >= pais.min && digitos.length <= pais.max)) {
        ayuda.className = "pt-ayuda";
        ayuda.textContent = pais.nombre + ": " + largo + " dígitos" + (digitos ? " ✓" : "");
        return;
      }
      ayuda.className = "pt-aviso";
      const conIndicativo = digitos.indexOf(pais.codigo) === 0 &&
        digitos.length - pais.codigo.length >= pais.min &&
        digitos.length - pais.codigo.length <= pais.max;
      if (conIndicativo) {
        ayuda.textContent = "⚠ Parece que escribiste el indicativo " + pais.codigo +
          " dentro del número. Escribe solo el número, sin el " + pais.codigo + ".";
      } else {
        ayuda.textContent = "⚠ " + pais.nombre + " usa " + largo + " dígitos y escribiste " + digitos.length +
          ". ¿El país es el correcto? Si el número está bien, puedes seguir.";
      }
    }

    telefono.addEventListener("input", revisarNumero);
    // limpiarFormulario() de Index.html vuelve a Colombia y avisa con "change".
    select.addEventListener("change", revisarNumero);

    // 4. Ventana con buscador.
    let velo = null;
    let campoBuscar = null;
    let lista = null;

    function itemHtml(p, termino) {
      let nombre = escaparHtml(p.nombre);
      if (termino && !/^\d+$/.test(termino)) {
        const i = p.clave.indexOf(termino);
        if (i >= 0) {
          nombre = escaparHtml(p.nombre.slice(0, i)) + "<mark>" + escaparHtml(p.nombre.slice(i, i + termino.length)) +
            "</mark>" + escaparHtml(p.nombre.slice(i + termino.length));
        }
      }
      const actual = p.iso === paisActual().iso ? " pt-actual" : "";
      return '<button type="button" class="pt-item' + actual + '" data-iso="' + p.iso + '">' +
        '<span class="pt-bandera" aria-hidden="true">' + p.bandera + "</span><span>" + nombre + "</span>" +
        '<span class="pt-codigo">+' + p.codigo + "</span></button>";
    }

    function pintarLista() {
      const termino = sinTildes(campoBuscar.value.trim()).replace(/^\+/, "");
      let html = "";
      if (!termino) {
        html += '<div class="pt-seccion">Más usados</div>';
        html += PT_FRECUENTES.map(function (iso) { return itemHtml(porIso[iso], ""); }).join("");
        html += '<div class="pt-seccion">Todos los países</div>';
        html += paises.map(function (p) { return itemHtml(p, ""); }).join("");
      } else {
        const esNumero = /^\d+$/.test(termino);
        const encontrados = paises.filter(function (p) {
          return esNumero ? p.codigo.indexOf(termino) === 0 : p.clave.indexOf(termino) >= 0;
        });
        // Primero los que empiezan por lo escrito.
        encontrados.sort(function (a, b) {
          const ea = esNumero ? (a.codigo === termino ? 0 : 1) : (a.clave.indexOf(termino) === 0 ? 0 : 1);
          const eb = esNumero ? (b.codigo === termino ? 0 : 1) : (b.clave.indexOf(termino) === 0 ? 0 : 1);
          return ea - eb;
        });
        html = encontrados.length
          ? encontrados.map(function (p) { return itemHtml(p, termino); }).join("")
          : '<div class="pt-vacio">No encontramos ese país. Prueba con otra parte del nombre o con el indicativo, por ejemplo 504.</div>';
      }
      lista.innerHTML = html;
      lista.scrollTop = 0;
    }

    function elegir(iso) {
      const opcion = Array.prototype.find.call(select.options, function (o) { return o.dataset.iso === iso; });
      if (opcion) {
        select.selectedIndex = opcion.index;
        select.dispatchEvent(new Event("change"));
      }
      cerrar();
      telefono.focus();
    }

    function abrir() {
      velo = document.createElement("div");
      velo.className = "pt-velo";
      velo.innerHTML =
        '<div class="pt-hoja" role="dialog" aria-modal="true" aria-labelledby="ptTitulo">' +
          '<div class="pt-titulo"><span id="ptTitulo">Elegir país</span>' +
          '<button type="button" class="pt-cerrar" aria-label="Cerrar">✕</button></div>' +
          '<input type="search" class="pt-buscar" placeholder="Buscar país o indicativo…" autocomplete="off" aria-label="Buscar país o indicativo">' +
          '<div class="pt-lista"></div>' +
        "</div>";
      document.body.appendChild(velo);
      document.body.style.overflow = "hidden";
      campoBuscar = velo.querySelector(".pt-buscar");
      lista = velo.querySelector(".pt-lista");
      pintarLista();

      campoBuscar.addEventListener("input", pintarLista);
      campoBuscar.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          const primero = lista.querySelector(".pt-item");
          if (primero) elegir(primero.dataset.iso);
        }
      });
      lista.addEventListener("click", function (e) {
        const item = e.target.closest(".pt-item");
        if (item) elegir(item.dataset.iso);
      });
      velo.querySelector(".pt-cerrar").addEventListener("click", function () { cerrar(); boton.focus(); });
      velo.addEventListener("click", function (e) { if (e.target === velo) { cerrar(); boton.focus(); } });
      velo.addEventListener("keydown", function (e) { if (e.key === "Escape") { cerrar(); boton.focus(); } });

      // En computador el cursor va directo al buscador; en celular no,
      // para que el teclado no tape la lista de los más usados.
      if (!window.matchMedia || !window.matchMedia("(pointer: coarse)").matches) {
        campoBuscar.focus();
      } else {
        velo.querySelector(".pt-cerrar").focus();
      }
    }

    function cerrar() {
      if (!velo) return;
      velo.remove();
      velo = null;
      document.body.style.overflow = "";
    }

    boton.addEventListener("click", abrir);
    revisarNumero();
  } catch (error) {
    // Respaldo: si algo falla, vuelve a la vista el selector de siempre.
    const select = document.getElementById("cPais");
    if (select) select.style.display = "";
    const botonCreado = document.querySelector(".pt-boton");
    if (botonCreado) botonCreado.remove();
    console.error("Selector de países:", error);
  }
})();

/*
 * CSS y JS que viajan DENTRO del HTML de cada pantalla (ver htmlPantalla.ts).
 *
 * Reglas para que vaya fluido 24/7 en una Raspberry Pi 4 con Chromium:
 *   · solo se animan transform y opacity (nada de filtros, blur ni sombras
 *     animadas); las fotos son las del servidor (≈ 50 KB);
 *   · cada escena es una capa nueva; la anterior se funde y se BORRA del DOM
 *     (no se acumulan nodos), y las cifras que cuentan paran solas cuando su
 *     nodo ya no está;
 *   · nada fijo durante horas: el logo deriva, los fondos cambian cada pocos
 *     segundos, y la página se recarga suavemente cada `recargaHoras`.
 *
 * Estas cadenas no pueden llevar comillas invertidas, «${» ni barras
 * invertidas: van dentro de un template literal de TypeScript.
 */

export const CSS_PANTALLA = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#140c0f;cursor:none}
:root{--granate:#6f263d;--granate-osc:#511a2c;--crema:#fff6ed;--rosa:#f6d3d6;--rosa-fuerte:#e9a7b2;--negro:#17100f;--pie:0px}
body{font-family:'Manrope LC',Manrope,'Segoe UI','DejaVu Sans',system-ui,sans-serif;-webkit-font-smoothing:antialiased;color:var(--negro);font-variant-numeric:tabular-nums}
body.con-ticker{--pie:76px}
#escena{position:absolute;left:50%;top:50%;width:1920px;height:1080px;overflow:hidden;transform-origin:50% 50%;background:var(--granate)}
.capa{position:absolute;left:0;top:0;width:1920px;height:1080px;overflow:hidden;animation:aparece .9s ease-out both;z-index:2}
.capa.sale{animation:desaparece .9s ease-in both;z-index:1}
.capa.clara{background:var(--crema);color:var(--granate)}
.capa.rosa{background:var(--rosa);color:var(--granate)}
.capa.oscura{background:var(--granate);color:var(--crema)}
.capa.tras-cortina{animation:apareceTarde 1.5s linear both}
@keyframes aparece{from{opacity:0}to{opacity:1}}
@keyframes apareceTarde{0%,44%{opacity:0}45%,100%{opacity:1}}
@keyframes desaparece{from{opacity:1}to{opacity:0}}
@keyframes sube{from{transform:translateY(108%)}to{transform:none}}
@keyframes entra{from{opacity:0;transform:translateY(70px)}to{opacity:1;transform:none}}
@keyframes entraLado{from{opacity:0;transform:translateX(120px)}to{opacity:1;transform:none}}
@keyframes entraZoom{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:none}}
@keyframes derivaX{from{transform:translateX(0)}to{transform:translateX(-36px)}}
@keyframes derivaY{from{transform:translateY(0)}to{transform:translateY(-14px)}}
@keyframes deriva{0%{transform:translate(0,0)}25%{transform:translate(-18px,10px)}50%{transform:translate(-6px,-8px)}75%{transform:translate(10px,6px)}100%{transform:translate(0,0)}}
@keyframes gira{from{transform:rotate(-8deg) scale(1)}to{transform:rotate(6deg) scale(1.08)}}
@keyframes kb{from{transform:scale(1.03) translate(0,0)}to{transform:scale(1.17) translate(-1.6%,-2.4%)}}
@keyframes colSube{from{transform:translateY(0)}to{transform:translateY(-260px)}}
@keyframes colBaja{from{transform:translateY(-260px)}to{transform:translateY(0)}}
@keyframes progreso{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes cinta{from{transform:translateX(0)}to{transform:translateX(-50%)}}
@keyframes cortina{0%{transform:translateX(-101%)}42%,58%{transform:translateX(0)}100%{transform:translateX(101%)}}
@keyframes brillo{0%,100%{opacity:.08}50%{opacity:.16}}

.linea{display:block;overflow:hidden;padding-bottom:.06em}
.linea>span{display:inline-block;animation:sube 1s cubic-bezier(.2,.75,.1,1) both}
.progreso{position:absolute;left:0;top:0;width:100%;height:6px;background:var(--rosa-fuerte);transform-origin:0 50%;animation-name:progreso;animation-timing-function:linear;animation-fill-mode:both;z-index:6}
.oscura .progreso{background:var(--rosa)}

.logo{position:absolute;top:46px;right:60px;width:290px;height:94px;background:currentColor;-webkit-mask:var(--img-logo) center/contain no-repeat;mask:var(--img-logo) center/contain no-repeat;animation:deriva 420s ease-in-out infinite;z-index:5}
.leo-fondo{position:absolute;width:1100px;height:595px;background:currentColor;-webkit-mask:var(--img-leo) center/contain no-repeat;mask:var(--img-leo) center/contain no-repeat;opacity:.07;animation:gira 40s ease-in-out infinite alternate;pointer-events:none}

.cab{position:absolute;left:72px;right:420px;top:44px;z-index:4}
.cab-fila{display:flex;align-items:center;gap:28px}
.cab-top{font-size:66px;font-weight:800;letter-spacing:-.015em;line-height:1.05;white-space:nowrap}
.cab-sub{font-size:30px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;margin-top:12px;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.medida{display:inline-block;font-size:32px;font-weight:800;letter-spacing:.1em;padding:8px 24px 7px;border-radius:999px;background:var(--granate);color:var(--crema);white-space:nowrap}
.oscura .medida{background:var(--crema);color:var(--granate)}

.foto{position:relative;overflow:hidden;background:var(--rosa)}
.foto img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;object-position:50% 18%;display:block}
.sinfoto{position:absolute;left:0;top:0;width:100%;height:100%;background:var(--rosa);color:var(--granate);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:10%}
.sinfoto-leo{width:62%;height:0;padding-bottom:34%;background:var(--granate);-webkit-mask:var(--img-leo) center/contain no-repeat;mask:var(--img-leo) center/contain no-repeat}
.sinfoto-alias{font-size:34px;font-weight:800;letter-spacing:.06em;margin-top:8%;line-height:1.05;word-break:break-word}
.sinfoto-familia{font-size:28px;font-weight:500;margin-top:10px;opacity:.8}

.flecha{display:inline-block;font-size:28px;font-weight:800;letter-spacing:.04em;padding:3px 16px 2px;border-radius:999px;white-space:nowrap}
.flecha.sube{background:var(--rosa-fuerte);color:var(--granate-osc)}
.flecha.baja{background:transparent;box-shadow:inset 0 0 0 3px currentColor;opacity:.75}
.flecha.nuevo{background:var(--crema);color:var(--granate)}
.clara .flecha.nuevo,.rosa .flecha.nuevo{background:var(--granate);color:var(--crema)}
.flecha.igual{opacity:.65;box-shadow:inset 0 0 0 3px currentColor}

/* portada */
.port-texto{position:absolute;left:96px;top:150px;width:1000px;z-index:3}
.port-kicker{font-size:30px;font-weight:700;letter-spacing:.3em;text-transform:uppercase}
.port-top{font-size:236px;line-height:.92;font-weight:800;letter-spacing:-.045em;margin-top:14px;white-space:nowrap}
.port-top .fino{font-weight:200;margin-right:.12em}
.port-periodo{font-size:76px;font-weight:800;letter-spacing:-.01em;margin-top:10px}
.port-rango{font-size:40px;font-weight:500;opacity:.85;margin-top:4px}
.chips{display:flex;gap:14px;margin-top:36px;flex-wrap:wrap}
.chip{font-size:30px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;border-radius:999px;padding:9px 26px 8px;box-shadow:inset 0 0 0 3px currentColor;animation:entra .8s cubic-bezier(.2,.75,.1,1) both}
.chip.medida-chip{background:var(--granate);color:var(--crema);box-shadow:none;font-weight:800}
.port-total{margin-top:28px;animation:entra 1s cubic-bezier(.2,.75,.1,1) both}
.port-total-cifra{font-size:124px;font-weight:800;letter-spacing:-.035em;line-height:1}
.port-total-label{font-size:32px;font-weight:600;margin-top:10px;opacity:.85}
.port-fotos{position:absolute;right:-70px;top:-180px;width:900px;height:1440px;display:flex;gap:26px;transform:rotate(5deg);z-index:1}
.port-col{flex:1;display:flex;flex-direction:column;gap:26px}
.port-col.a{animation:colSube 30s linear both}
.port-col.b{animation:colBaja 30s linear both;margin-top:-120px}
.port-col .foto{height:560px;flex:none;animation:entraZoom 1.4s cubic-bezier(.2,.75,.1,1) both}
.port-col .sinfoto-alias{font-size:56px}
.portada .logo{left:96px;right:auto;top:40px;width:230px;height:74px}
.portada .leo-fondo{left:-260px;bottom:-200px;color:var(--rosa-fuerte);opacity:.22}
#cortina{position:absolute;left:0;top:0;width:1920px;height:1080px;background:var(--granate);z-index:9;transform:translateX(-101%);color:var(--rosa)}
#cortina.va{animation:cortina 1.5s cubic-bezier(.7,0,.3,1) both}
#cortina .leo-fondo{left:410px;top:242px;opacity:.35;animation:none}

/* cuenta atrás */
.cuenta{position:absolute;left:56px;right:56px;top:300px;bottom:calc(var(--pie) + 40px);display:flex;gap:22px;animation:derivaX 24s ease-in-out both}
.tarjeta{flex:1;min-width:0;display:flex;flex-direction:column;position:relative;animation:entraLado 1s cubic-bezier(.2,.75,.1,1) both}
.tarjeta .foto{flex:1;min-height:0;border-radius:3px}
.tarjeta .num{position:absolute;left:-6px;top:-128px;font-size:124px;font-weight:200;line-height:1;letter-spacing:-.05em;z-index:2}
.tarjeta .num b{font-weight:800}
.t-alias{font-size:34px;font-weight:800;letter-spacing:.02em;margin-top:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.t-familia{font-size:28px;font-weight:500;opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.t-cifra{font-size:42px;font-weight:800;margin-top:8px;letter-spacing:-.01em;white-space:nowrap}
.t-pie{margin-top:10px;height:40px}
.cuenta-leo{right:-200px;top:-80px;color:var(--rosa)}

/* podio 3-2 */
.podio{position:absolute;left:72px;right:72px;top:250px;bottom:calc(var(--pie) + 44px);display:flex;gap:64px}
.pod{flex:1;min-width:0;display:flex;gap:36px;animation:entra 1.1s cubic-bezier(.2,.75,.1,1) both}
.pod .foto{width:410px;flex:none;border-radius:3px}
.pod .sinfoto-alias{font-size:54px}
.pod-texto{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:flex-end}
.pod-num{font-size:280px;font-weight:200;line-height:.8;letter-spacing:-.06em;margin-bottom:18px}
.pod-alias{font-size:60px;font-weight:800;line-height:1.02;letter-spacing:.01em;word-break:break-word}
.pod-familia{font-size:34px;font-weight:600;margin-top:10px;opacity:.9}
.pod-nombre{font-size:28px;font-weight:500;margin-top:8px;opacity:.75;line-height:1.25;max-height:2.5em;overflow:hidden}
.pod-cifra{font-size:76px;font-weight:800;letter-spacing:-.03em;margin-top:22px;line-height:1}
.pod-sec{font-size:32px;font-weight:600;opacity:.8;margin-top:6px}
.pod-pie{margin-top:14px}
.podio-leo{left:600px;top:120px;color:var(--rosa-fuerte)}

/* nº 1 */
.uno .foto{position:absolute;left:0;top:0;width:1000px;height:1080px}
.uno .foto img{animation-name:kb;animation-timing-function:linear;animation-fill-mode:both}
.uno .sinfoto-alias{font-size:110px}
.uno .sinfoto-familia{font-size:40px}
.uno-panel{position:absolute;left:1000px;top:0;width:920px;height:1080px;background:var(--granate);color:var(--crema);padding:190px 80px 0 90px;overflow:hidden}
.uno-fondo{position:absolute;right:-60px;bottom:-250px;font-size:1000px;font-weight:800;line-height:1;letter-spacing:-.06em;color:var(--crema);animation:brillo 9s ease-in-out infinite;pointer-events:none}
.uno-kicker{font-size:34px;font-weight:800;letter-spacing:.3em;color:var(--rosa);text-transform:uppercase}
.uno-contexto{font-size:28px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;opacity:.8;margin-top:12px}
.uno-alias{font-size:130px;font-weight:800;line-height:.95;letter-spacing:-.02em;margin-top:36px;word-break:break-word}
.uno-familia{font-size:44px;font-weight:600;color:var(--rosa);margin-top:22px}
.uno-nombre{font-size:30px;font-weight:500;opacity:.85;margin-top:14px;line-height:1.3;max-height:2.6em;overflow:hidden;max-width:740px}
.uno-cifra{font-size:150px;font-weight:800;letter-spacing:-.04em;line-height:1;margin-top:46px;white-space:nowrap}
.uno-sec{font-size:40px;font-weight:600;opacity:.85;margin-top:10px;display:flex;align-items:center;gap:22px;flex-wrap:wrap}
.uno-sec .flecha{font-size:32px}
.uno-codigo{font-size:28px;font-weight:600;letter-spacing:.06em;opacity:.6;margin-top:24px}
.uno .medida{background:var(--crema);color:var(--granate);font-size:30px}
.uno .logo{color:var(--crema)}

/* rejilla */
.rejilla{position:absolute;left:64px;right:64px;top:240px;bottom:calc(var(--pie) + 30px);display:grid;gap:26px 24px;animation:derivaY 20s ease-in-out both}
.rj{display:flex;flex-direction:column;min-height:0;min-width:0;animation:entraZoom .9s cubic-bezier(.2,.75,.1,1) both}
.rj .foto{flex:1;min-height:0;border-radius:3px}
.rj .sinfoto-familia{display:none}
.rj .sinfoto-alias{font-size:30px}
.rj-num{position:absolute;left:12px;top:12px;width:70px;height:70px;border-radius:50%;background:var(--granate);color:var(--crema);font-size:38px;font-weight:800;display:flex;align-items:center;justify-content:center;z-index:2}
.rj.primero .rj-num{background:var(--crema);color:var(--granate);box-shadow:inset 0 0 0 4px var(--granate)}
.rj-fila{display:flex;flex-direction:column;margin-top:8px;line-height:1.15}
.rj-alias{font-size:30px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;letter-spacing:.01em}
.rj-cifra{font-size:30px;font-weight:600;white-space:nowrap;opacity:.85}
.rj .flecha{font-size:28px;padding:1px 12px}

/* vacío */
.vacio{display:flex;align-items:center;justify-content:center;flex-direction:column;text-align:center}
.vacio-titulo{font-size:72px;font-weight:800}
.vacio-texto{font-size:36px;font-weight:500;margin-top:20px;opacity:.85}

#ticker{position:absolute;left:0;bottom:0;width:1920px;height:76px;background:var(--negro);color:var(--crema);overflow:hidden;z-index:20;display:none;align-items:center}
body.con-ticker #ticker{display:flex}
#ticker .cinta{display:flex;flex:none;white-space:nowrap;animation-name:cinta;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform}
#ticker .item{font-size:30px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;padding:0 30px}
#ticker .sep{font-size:22px;color:var(--rosa-fuerte);align-self:center}
#ticker .item b{color:var(--rosa);font-weight:800}
#aviso{position:absolute;left:72px;top:6px;z-index:21;font-size:28px;font-weight:700;background:var(--crema);color:var(--granate);padding:3px 18px;border-radius:999px;box-shadow:inset 0 0 0 3px var(--granate);display:none;opacity:.92}
body.antiguo #aviso{display:block}
`;

export const JS_PANTALLA = `
(function () {
  'use strict';
  var D = JSON.parse(document.getElementById('datos-pantalla').textContent);
  var escena = document.getElementById('escena');
  var enMarco = window.parent !== window;
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  function miles(n) {
    var negativo = n < 0;
    var s = String(Math.round(Math.abs(n)));
    var salida = '';
    while (s.length > 3) { salida = '.' + s.slice(-3) + salida; s = s.slice(0, -3); }
    return (negativo ? '-' : '') + s + salida;
  }
  function cifra(n, medida) {
    if (medida === 'importe') return miles(n) + ' €';
    return miles(n) + (Math.round(n) === 1 ? ' ud.' : ' uds.');
  }
  function otra(medida) { return medida === 'importe' ? 'unidades' : 'importe'; }
  function valor(p, medida) { return medida === 'importe' ? p.importe : p.unidades; }
  function fechaTexto(iso) {
    var partes = String(iso || '').split('-');
    if (partes.length !== 3) return iso || '';
    return Number(partes[2]) + ' ' + MESES[Number(partes[1]) - 1] + ' ' + partes[0];
  }
  function el(tag, clase, texto) {
    var n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto !== undefined && texto !== null) n.textContent = String(texto);
    return n;
  }
  function linea(clase, texto, retraso) {
    var l = el('div', 'linea ' + clase);
    var s = el('span', '', texto);
    s.style.animationDelay = retraso + 'ms';
    l.appendChild(s);
    return l;
  }
  function ajustar(nodo, texto, maximo, ancho, factor) {
    var largo = Math.max(1, String(texto).length);
    nodo.style.fontSize = Math.max(28, Math.min(maximo, Math.floor(ancho / (largo * factor)))) + 'px';
  }

  // ---------------------------------------------------------- escala 16:9
  function escalar() {
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    escena.style.transform = 'translate(-50%, -50%) scale(' + s + ')';
  }
  window.addEventListener('resize', escalar);
  escalar();

  // ---------------------------------------------------------------- fotos
  var fotos = {};
  function precargar(url) {
    if (!url || fotos[url]) return;
    fotos[url] = 'cargando';
    var im = new Image();
    im.decoding = 'async';
    im.onload = function () { fotos[url] = 'ok'; im.onload = im.onerror = null; };
    im.onerror = function () { fotos[url] = 'mal'; im.onload = im.onerror = null; };
    im.src = url;
  }
  function precargarVista(v) {
    if (!v) return;
    for (var i = 0; i < v.productos.length; i++) precargar(v.productos[i].imagen);
  }
  function sinFoto(p) {
    var d = el('div', 'sinfoto');
    d.appendChild(el('div', 'sinfoto-leo'));
    d.appendChild(el('div', 'sinfoto-alias', p.alias));
    if (p.familia) d.appendChild(el('div', 'sinfoto-familia', p.familia));
    return d;
  }
  function foto(p, clase, msKb) {
    var caja = el('div', 'foto' + (clase ? ' ' + clase : ''));
    if (p.imagen && fotos[p.imagen] !== 'mal') {
      var img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      if (msKb) img.style.animationDuration = msKb + 'ms';
      img.onerror = function () {
        fotos[p.imagen] = 'mal';
        img.onerror = null;
        if (img.parentNode) img.parentNode.replaceChild(sinFoto(p), img);
      };
      img.src = p.imagen;
      caja.appendChild(img);
    } else {
      caja.appendChild(sinFoto(p));
    }
    return caja;
  }

  // ------------------------------------------------------------- piezas
  function contar(nodo, hasta, medida, ms, retraso) {
    var inicio = null;
    nodo.textContent = cifra(0, medida);
    function paso(t) {
      if (!nodo.isConnected) return;
      if (inicio === null) inicio = t + (retraso || 0);
      var x = Math.min(1, Math.max(0, (t - inicio) / ms));
      var e = 1 - Math.pow(1 - x, 3);
      nodo.textContent = cifra(hasta * e, medida);
      if (x < 1) window.requestAnimationFrame(paso);
    }
    window.requestAnimationFrame(paso);
  }
  function flecha(v, p) {
    if (!D.opciones.flechas || !v.conAnterior) return null;
    if (p.anterior === null || p.anterior === undefined) return el('span', 'flecha nuevo', 'NUEVO');
    var dif = p.anterior - p.puesto;
    if (dif > 0) return el('span', 'flecha sube', '▲ ' + dif);
    if (dif < 0) return el('span', 'flecha baja', '▼ ' + (-dif));
    return el('span', 'flecha igual', '= REPITE');
  }
  function logo(capa) {
    if (!D.opciones.logo) return;
    var l = el('div', 'logo');
    l.style.animationDelay = (-(Date.now() / 1000) % 420) + 's';
    capa.appendChild(l);
  }
  function progreso(capa, ms) {
    var b = el('div', 'progreso');
    b.style.animationDuration = ms + 'ms';
    capa.appendChild(b);
  }
  function etiquetaMedida(v) { return v.medida === 'importe' ? 'IMPORTE €' : 'UNIDADES'; }
  function cabecera(v) {
    var c = el('header', 'cab');
    var fila = el('div', 'cab-fila');
    fila.appendChild(el('div', 'cab-top', v.tituloTop));
    fila.appendChild(el('div', 'medida', etiquetaMedida(v)));
    c.appendChild(fila);
    c.appendChild(el('div', 'cab-sub', [v.canalTexto, v.marcaTexto, v.categoriaTexto, v.periodo.titulo, v.periodo.rango].join('  ·  ')));
    return c;
  }
  function leoFondo(clase) { return el('div', 'leo-fondo ' + (clase || '')); }
  function capaNueva(clases, paso) {
    var c = el('section', 'capa ' + clases);
    progreso(c, paso.ms);
    logo(c);
    return c;
  }
  function productosDe(v, desde, hasta) {
    return v.productos.filter(function (p) { return p.puesto >= desde && p.puesto <= hasta; });
  }

  // ------------------------------------------------------------ escenas
  var cortina = el('div', '');
  cortina.id = 'cortina';
  cortina.appendChild(leoFondo(''));
  escena.appendChild(cortina);
  function correrCortina() {
    cortina.classList.remove('va');
    void cortina.offsetWidth;
    cortina.classList.add('va');
  }

  var ESCENAS = {
    portada: function (v, paso) {
      var c = capaNueva('clara portada tras-cortina', paso);
      c.appendChild(leoFondo(''));
      var col = el('div', 'port-fotos');
      var a = el('div', 'port-col a');
      var b = el('div', 'port-col b');
      var lista = v.productos.slice(0, 6);
      while (lista.length < 6) lista = lista.concat(v.productos).slice(0, 6);
      for (var i = 0; i < 6; i++) {
        var f = foto(lista[i]);
        f.style.animationDelay = (700 + i * 140) + 'ms';
        (i % 2 ? b : a).appendChild(f);
      }
      col.appendChild(a);
      col.appendChild(b);
      c.appendChild(col);

      var t = el('div', 'port-texto');
      var base = 650;
      t.appendChild(linea('port-kicker', D.titulo + '  ·  ranking ' + v.periodo.adjetivo, base));
      var top = el('div', 'linea port-top');
      var s = el('span', '');
      s.style.animationDelay = (base + 120) + 'ms';
      s.appendChild(el('span', 'fino', 'TOP'));
      s.appendChild(document.createTextNode(String(v.productos.length)));
      top.appendChild(s);
      t.appendChild(top);
      t.appendChild(linea('port-periodo', v.periodo.titulo, base + 260));
      t.appendChild(linea('port-rango', v.periodo.rango, base + 360));
      var chips = el('div', 'chips');
      [v.canalTexto, v.marcaTexto, v.categoriaTexto].forEach(function (texto, i) {
        var chip = el('span', 'chip', texto);
        chip.style.animationDelay = (base + 480 + i * 110) + 'ms';
        chips.appendChild(chip);
      });
      var m = el('span', 'chip medida-chip', etiquetaMedida(v));
      m.style.animationDelay = (base + 820) + 'ms';
      chips.appendChild(m);
      t.appendChild(chips);
      if (D.opciones.total) {
        var tot = el('div', 'port-total');
        tot.style.animationDelay = (base + 900) + 'ms';
        var n = el('div', 'port-total-cifra');
        var total = v.medida === 'importe' ? v.totalImporte : v.totalUnidades;
        tot.appendChild(n);
        var etiqueta = v.medida === 'importe'
          ? (v.canal === 'B2B' ? 'en pedidos multimarca' : 'de venta retail & online')
          : (v.canal === 'B2B' ? 'unidades en pedidos multimarca' : 'unidades vendidas');
        tot.appendChild(el('div', 'port-total-label', etiqueta + '  ·  ' + miles(v.productosVendidos) + ' modelos con venta'));
        t.appendChild(tot);
        contar(n, total, v.medida, 2200, base + 900);
      }
      c.appendChild(t);
      correrCortina();
      return c;
    },

    cuenta: function (v, paso) {
      var c = capaNueva('oscura', paso);
      c.appendChild(leoFondo('cuenta-leo'));
      c.appendChild(cabecera(v));
      var fila = el('div', 'cuenta');
      fila.style.animationDuration = paso.ms + 'ms';
      var lista = productosDe(v, paso.desde, paso.hasta).sort(function (x, y) { return y.puesto - x.puesto; });
      lista.forEach(function (p, i) {
        var t = el('article', 'tarjeta');
        t.style.animationDelay = (250 + i * 260) + 'ms';
        var num = el('div', 'num');
        num.appendChild(el('b', '', p.puesto));
        t.appendChild(num);
        t.appendChild(foto(p));
        t.appendChild(el('div', 't-alias', p.alias));
        t.appendChild(el('div', 't-familia', p.familia));
        t.appendChild(el('div', 't-cifra', cifra(valor(p, v.medida), v.medida)));
        var pie = el('div', 't-pie');
        var fl = flecha(v, p);
        if (fl) pie.appendChild(fl);
        t.appendChild(pie);
        fila.appendChild(t);
      });
      c.appendChild(fila);
      return c;
    },

    podio: function (v, paso) {
      var c = capaNueva('clara', paso);
      c.appendChild(leoFondo('podio-leo'));
      c.appendChild(cabecera(v));
      var caja = el('div', 'podio');
      var lista = productosDe(v, paso.desde, paso.hasta).sort(function (x, y) { return y.puesto - x.puesto; });
      lista.forEach(function (p, i) {
        var pod = el('article', 'pod');
        var retraso = 300 + i * 1400;
        pod.style.animationDelay = retraso + 'ms';
        pod.appendChild(foto(p));
        var tx = el('div', 'pod-texto');
        tx.appendChild(el('div', 'pod-num', p.puesto));
        var alias = el('div', 'pod-alias', p.alias);
        ajustar(alias, p.alias, 60, 420, 0.66);
        tx.appendChild(alias);
        if (p.familia) tx.appendChild(el('div', 'pod-familia', p.familia));
        if (p.nombre) tx.appendChild(el('div', 'pod-nombre', p.nombre));
        var n = el('div', 'pod-cifra');
        tx.appendChild(n);
        contar(n, valor(p, v.medida), v.medida, 1500, retraso + 400);
        tx.appendChild(el('div', 'pod-sec', cifra(valor(p, otra(v.medida)), otra(v.medida))));
        var pie = el('div', 'pod-pie');
        var fl = flecha(v, p);
        if (fl) { pie.appendChild(fl); tx.appendChild(pie); }
        pod.appendChild(tx);
        caja.appendChild(pod);
      });
      c.appendChild(caja);
      return c;
    },

    uno: function (v, paso) {
      var p = productosDe(v, 1, 1)[0];
      var c = capaNueva('oscura uno', paso);
      c.appendChild(foto(p, '', paso.ms + 1500));
      var panel = el('div', 'uno-panel');
      panel.appendChild(el('div', 'uno-fondo', '1'));
      panel.appendChild(linea('uno-kicker', 'Nº 1  ·  ' + v.tituloTop, 300));
      panel.appendChild(linea('uno-contexto', [v.canalTexto, v.marcaTexto, v.categoriaTexto].join('  ·  '), 420));
      var alias = linea('uno-alias', p.alias, 560);
      ajustar(alias, p.alias, 130, 760, 0.7);
      panel.appendChild(alias);
      if (p.familia) panel.appendChild(linea('uno-familia', p.familia, 700));
      if (p.nombre) panel.appendChild(linea('uno-nombre', p.nombre, 800));
      var n = el('div', 'uno-cifra');
      var texto = cifra(valor(p, v.medida), v.medida);
      ajustar(n, texto, 150, 760, 0.62);
      panel.appendChild(n);
      contar(n, valor(p, v.medida), v.medida, 2200, 900);
      var sec = el('div', 'uno-sec');
      sec.appendChild(el('span', 'medida', etiquetaMedida(v)));
      sec.appendChild(el('span', '', cifra(valor(p, otra(v.medida)), otra(v.medida))));
      var fl = flecha(v, p);
      if (fl) sec.appendChild(fl);
      panel.appendChild(sec);
      panel.appendChild(el('div', 'uno-codigo', p.codigo + (p.marca ? '  ·  ' + p.marca : '')));
      c.appendChild(panel);
      var lg = c.querySelector('.logo');
      if (lg) c.appendChild(lg);
      return c;
    },

    rejilla: function (v, paso) {
      var c = capaNueva('rosa', paso);
      c.appendChild(cabecera(v));
      var lista = productosDe(v, paso.desde, paso.hasta);
      var n = lista.length;
      var columnas = n <= 5 ? n : n <= 12 ? Math.ceil(n / 2) : Math.ceil(n / 3);
      var filas = Math.ceil(n / columnas);
      var g = el('div', 'rejilla');
      g.style.gridTemplateColumns = 'repeat(' + columnas + ', 1fr)';
      g.style.gridTemplateRows = 'repeat(' + filas + ', 1fr)';
      g.style.animationDuration = paso.ms + 'ms';
      lista.forEach(function (p, i) {
        var t = el('article', 'rj' + (p.puesto === 1 ? ' primero' : ''));
        t.style.animationDelay = (250 + i * 110) + 'ms';
        var f = foto(p);
        f.appendChild(el('div', 'rj-num', p.puesto));
        t.appendChild(f);
        var fila = el('div', 'rj-fila');
        fila.appendChild(el('div', 'rj-alias', p.alias));
        fila.appendChild(el('div', 'rj-cifra', cifra(valor(p, v.medida), v.medida)));
        t.appendChild(fila);
        g.appendChild(t);
      });
      c.appendChild(g);
      return c;
    }
  };

  function vacio() {
    var c = el('section', 'capa oscura vacio');
    c.appendChild(leoFondo(''));
    c.appendChild(el('div', 'vacio-titulo', D.titulo));
    c.appendChild(el('div', 'vacio-texto', 'No hay rankings con ventas que enseñar. Regenera el fichero desde el portal.'));
    logo(c);
    return c;
  }

  // -------------------------------------------------------------- ticker
  var ticker = el('div', '');
  ticker.id = 'ticker';
  var aviso = el('div', '', 'Datos del ' + fechaTexto(D.fechaDatos) + '  ·  regenerar');
  aviso.id = 'aviso';
  escena.appendChild(ticker);
  escena.appendChild(aviso);
  function montarTicker() {
    if (!D.opciones.ticker || !D.vistas.length) return;
    document.body.classList.add('con-ticker');
    var cinta = el('div', 'cinta');
    function bloque() {
      var f = document.createDocumentFragment();
      D.vistas.forEach(function (v) {
        var item = el('span', 'item');
        item.appendChild(document.createTextNode(v.tituloTop + '  ·  ' + v.canalTexto + '  ·  ' + v.marcaTexto + '  ·  ' + v.categoriaTexto + '   '));
        var total = v.medida === 'importe' ? v.totalImporte : v.totalUnidades;
        if (D.opciones.total) item.appendChild(el('b', '', cifra(total, v.medida) + '   '));
        item.appendChild(document.createTextNode('Nº 1 ' + (v.productos[0] ? v.productos[0].alias : '')));
        f.appendChild(item);
        f.appendChild(el('span', 'sep', '◆'));
      });
      var fecha = el('span', 'item', 'Datos hasta el ' + fechaTexto(D.fechaDatos));
      f.appendChild(fecha);
      f.appendChild(el('span', 'sep', '◆'));
      return f;
    }
    cinta.appendChild(bloque());
    cinta.appendChild(bloque());
    ticker.appendChild(cinta);
    var ancho = cinta.scrollWidth / 2;
    cinta.style.animationDuration = Math.max(20, Math.round(ancho / 85)) + 's';
  }
  montarTicker();

  function comprobarAviso() {
    if (!D.opciones.avisoAntiguos || !D.fechaDatos) return;
    var partes = D.fechaDatos.split('-');
    var datos = Date.UTC(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
    var dias = (Date.now() - datos) / 86400000;
    document.body.classList.toggle('antiguo', dias > D.diasAviso);
  }

  // ---------------------------------------------------------- secuencia
  var pasos = D.pasos || [];
  var indice = -1;
  var actual = null;
  var temporizador = null;
  var pausado = false;
  // Reloj monótono: la Raspberry no tiene RTC y ajusta la hora por red al
  // arrancar; con Date.now() ese salto adelantaba la recarga o la descuadraba.
  function reloj() {
    return window.performance && performance.now ? performance.now() : Date.now();
  }
  var inicio = reloj();
  var ultimoCambio = reloj();

  function limpiarSalientes() {
    var viejas = escena.querySelectorAll('.capa.sale');
    for (var i = 0; i < viejas.length; i++) {
      if (viejas[i].parentNode) viejas[i].parentNode.removeChild(viejas[i]);
    }
  }
  function poner(nueva) {
    limpiarSalientes();
    if (actual) {
      var vieja = actual;
      vieja.classList.add('sale');
      window.setTimeout(function () { if (vieja.parentNode) vieja.parentNode.removeChild(vieja); }, 1200);
    }
    escena.insertBefore(nueva, cortina);
    actual = nueva;
  }
  function avisarMarco() {
    if (!enMarco) return;
    try {
      window.parent.postMessage({ pantalla: 'paso', paso: indice, total: pasos.length, pausado: pausado }, '*');
    } catch (e) { /* sin marco que escuche */ }
  }
  function programar() {
    window.clearTimeout(temporizador);
    temporizador = null;
    if (!pausado && pasos.length) temporizador = window.setTimeout(siguiente, pasos[indice].ms);
  }
  function mostrar(n) {
    if (!pasos.length) return;
    indice = ((n % pasos.length) + pasos.length) % pasos.length;
    var paso = pasos[indice];
    ultimoCambio = reloj();
    // Pase lo que pase al pintar, la siguiente diapositiva queda programada:
    // un fallo en una escena no puede parar el bucle.
    try {
      var v = D.vistas[paso.v];
      var nueva = null;
      try { nueva = ESCENAS[paso.escena](v, paso); } catch (e) { nueva = null; }
      if (nueva) poner(nueva);
      precargarVista(D.vistas[(paso.v + 1) % D.vistas.length]);
      comprobarAviso();
      avisarMarco();
    } catch (e) { /* se sigue con la siguiente */ }
    programar();
  }
  function siguiente() {
    var horas = (reloj() - inicio) / 3600000;
    if (!enMarco && indice + 1 >= pasos.length && horas >= D.recargaHoras) {
      window.location.reload();
      return;
    }
    mostrar(indice + 1);
  }

  window.addEventListener('message', function (e) {
    var m = e.data;
    if (!m || typeof m !== 'object' || m.pantalla === undefined) return;
    if (m.pantalla === 'ir' && typeof m.paso === 'number') mostrar(m.paso);
    if (m.pantalla === 'pausa') { pausado = true; programar(); avisarMarco(); }
    if (m.pantalla === 'seguir') { pausado = false; programar(); avisarMarco(); }
  });

  // #paso=3&pausa=1: para revisar una escena concreta sin esperar el ciclo.
  var hash = {};
  String(window.location.hash || '').replace(/^#/, '').split('&').forEach(function (par) {
    var kv = par.split('=');
    if (kv[0]) hash[kv[0]] = kv[1] || '1';
  });
  if (hash.pausa === '1') pausado = true;

  D.vistas.forEach(precargarVista);
  if (!pasos.length) {
    poner(vacio());
    comprobarAviso();
    // Sin datos se reintenta cargando el fichero de nuevo, por si lo han sustituido.
    if (!enMarco) window.setTimeout(function () { window.location.reload(); }, 600000);
  } else {
    mostrar(Number(hash.paso) || 0);
    // Vigilante: si por lo que sea el temporizador se pierde (navegador que
    // congela timers, error inesperado), se fuerza la siguiente diapositiva.
    window.setInterval(function () {
      if (pausado || !pasos.length) return;
      var paso = pasos[indice] || pasos[0];
      if (reloj() - ultimoCambio > (paso.ms || 10000) + 15000) siguiente();
    }, 5000);
  }
})();
`;

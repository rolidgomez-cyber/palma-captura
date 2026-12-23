/* Formulario de campo para líderes · Sanidad Vegetal La Sultana
 * Guarda todo en el teléfono y lo envía a la hoja cuando hay señal.
 * v1.23 (22/12/2026): en el listado de Censo, la palma que YA tiene control en el SIGAIND (cirugia, error de diagnostico o erradicacion) y solo le falta el censo de alta sale con tijera y fondo verde claro (depuracion.gs v1.1 la manda con tipo 0 desde la columna 'Control' de DEPURACION PC).
 * v1.22 (21/12/2026): las palmas que un líder ya reportó (eqRep de coordinador.gs v1.8, ronda de 15 días) salen como reportadas para todos y no cuentan como faltantes; antes, en Censo, al reportarlas volvían a salir sin revisar. No se pueden volver a pasar a otro reporte.
 * v1.21 (06/12/2026): Recorrido de verificación en Hallazgos (lo arma el computador a las 3 p. m. para el día siguiente: bloques de 4 líneas donde trabajó cada operario; ✓ conforme / ✗ hallazgo / ? no la encontré, sin señal) y 'Enviar al operario': solo ese hallazgo le llega a la persona en su app con la foto, y ella responde 'Ya lo corregí' (hallazgos.gs v1.1).
 * v1.20 (05/12/2026): pestaña Hallazgos, solo con el PIN del coordinador: sus hallazgos de supervisión con lote, línea, palma, GPS, hasta 3 fotos livianas, responsable, fecha límite y seguimiento (Abierto / En proceso / Cerrado). Funciona sin señal: las fotos esperan en el teléfono (IndexedDB) y se mandan una por una al puente v2.30 (accion=hallazgo), que las guarda en un libro APARTE y en su Drive; nada va a RENDIMIENTO_SEMANAL.
 * v1.19 (03/12/2026): revisa línea y palma contra el plan de siembra (planos/lineas.json: líneas por lote y palmas por línea) antes de anotar; 📍 Dónde estoy en los planos con el GPS (georreferencia de los PDF de Hidratec) y, en Y01–Y03, la línea y palma más cercana.
 * v1.18 (01/12/2026): mapas y planos de Hidratec (ortofoto por lote con línea y palma, mapa general por proyecto) en un visor por capas (Leaflet, planos/); se guardan para usar sin señal.
 * v1.17 (26/11/2026): Proyectos con dos tablas (Lotes como la hoja LOTES | Casos activos de PC y Strategus por lote) con subtotal por proyecto, total y filtro por proyecto; tarjetas debajo sin 'solo app'; Strategus activo = sin control en el SIGAIND.
 * v1.16 (25/11/2026): pestaña Equipo (solo coordinador): bloque Proyectos con lotes, has, palmas, casos activos de PC y Strategus por proyecto y por lote (?action=coord&solo=proyectos, coordinador.gs v1.7).
 * v1.15 (24/11/2026): el número rojo de cada lote cuenta solo las palmas que FALTAN (sin control/cirugía en la ronda, sin marcar por mí ni por el equipo); si faltan 0 no sale número.
 * v1.14 (10/11/2026): la palma marcada o ya trabajada sale del listado (Deshacer / Ver también las marcadas); marcas del equipo al día al abrir el lote.
 * v1.13 (10/11/2026): PIN de operario: ve las cuatro labores, marca palmas y las marcas van al libro (MARCAS EQUIPO); el líder incluye las marcas del equipo en su reporte.
 * v1.5 (02/11/2026): Strategus por línea - palma; palmas con posible error de escritura en el listado de censo.
 * v1.4 (02/11/2026): listado de casos por lote (línea - palma) para Control PC, Censo y Strategus.
 * Habla con el puente de Apps Script v2.9:
 *   GET  ?action=captura&pin=XXXXXX
 *   GET  ?action=casos&pin=XXXXXX   (listados de casos, se guardan para usar sin señal)
 *   POST {pin, items:[{uid, tipo:'registro'|'novedad', ...}]}
 */
(function () {
  'use strict';

  const K = { cfg: 'captura_cfg', sesion: 'captura_sesion', cola: 'captura_cola', enviados: 'captura_enviados', ultimo: 'captura_ultimo',
             casos: 'captura_casos', marcas: 'captura_marcas', proyectos: 'captura_proyectos', hz: 'captura_hallazgos', hzMio: 'captura_hz_mios' };
  const CANTIDAD = { 'Control PC': 'Cirugías', 'Control Strategus': 'Controles / galerías' };
  const MAX_ENVIADOS = 150;
  const LIMITE_CANTIDAD = 300;   // cirugías o controles por lote en un día
  let modoCambioPin = false;
  const $ = (id) => document.getElementById(id);

  // ---------- Almacenamiento ----------
  function leer(k, def) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function guardar(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { avisar('El teléfono no tiene espacio para guardar'); return false; }
  }

  let cfg = leer(K.cfg, {});
  let sesion = leer(K.sesion, null);
  let cola = leer(K.cola, []);
  let enviados = leer(K.enviados, []);
  let ultimo = leer(K.ultimo, {});
  let enviando = false;
  let ultimoFallo = '';

  function urlPuente() { return (window.PUENTE_URL || cfg.url || '').trim(); }

  // ---------- Utilidades ----------
  function hoy() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fechaCorta(iso) {
    const p = String(iso).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] : iso;
  }
  function uid() {
    return 'F' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function proyectoCorto(p) { return String(p).replace(/^Altagracia\s*/i, 'Alt '); }
  function loteCorto(l) {
    const s = String(l).replace(/^LOTE\s*/i, '').trim();
    return /^\d+$/.test(s) ? String(Number(s)) : s;
  }
  function has(n) { return Number(n).toLocaleString('es-CO', { maximumFractionDigits: 1 }); }
  function el(tag, attrs, html) {
    const e = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (k === 'text') e.textContent = v; else e.setAttribute(k, v); });
    if (html) e.innerHTML = html;
    return e;
  }

  let tAviso;
  function avisar(msg) {
    const a = $('aviso');
    a.textContent = msg;
    a.classList.add('visible');
    clearTimeout(tAviso);
    tAviso = setTimeout(() => a.classList.remove('visible'), 3200);
  }

  async function pedir(url, opciones, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms || 25000);
    try {
      const r = await fetch(url, Object.assign({ signal: ctl.signal, redirect: 'follow' }, opciones || {}));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  // ---------- Ingreso con PIN ----------
  let pin = '';
  function pintarPin() {
    [...$('pin-puntos').children].forEach((s, i) => s.classList.toggle('lleno', i < pin.length));
  }
  function errorIngreso(msg) {
    $('ingreso-error').textContent = msg;
    const p = $('pin-puntos');
    p.classList.remove('sacude'); void p.offsetWidth; p.classList.add('sacude');
    pin = ''; pintarPin();
  }

  async function intentarIngreso() {
    const url = $('cfg-url').value.trim() || urlPuente();
    if (!url) {
      $('ingreso-config').open = true;
      errorIngreso('Falta la dirección de conexión. Pídela al coordinador.');
      return;
    }
    if (!navigator.onLine) { errorIngreso('Necesitas señal para entrar la primera vez.'); return; }
    $('teclado').classList.add('ocupado');
    $('ingreso-error').textContent = 'Revisando…';
    try {
      const r = await pedir(url + (url.includes('?') ? '&' : '?') + 'action=captura&pin=' + encodeURIComponent(pin));
      if (!r.ok) { errorIngreso(r.error === 'PIN no válido o inactivo' ? 'PIN incorrecto o desactivado.' : (r.error || 'No se pudo entrar.')); return; }
      if (!window.PUENTE_URL) { cfg.url = url; guardar(K.cfg, cfg); }
      const antes = sesion && sesion.lider ? sesion.lider.nombre : '';
      sesion = { pin: pin, lider: r.lider, lotes: r.lotes || [], labores: r.labores || [], estados: r.estados || [], tipos: r.tipos || [], pcSiembraDesde: r.pcSiembraDesde || 0, actualizado: Date.now() };
      guardar(K.sesion, sesion);
      pin = ''; pintarPin();
      $('ingreso-error').textContent = '';
      const eraCambio = modoCambioPin;
      modoCambioPin = false;
      ultimoFallo = '';
      iniciarApp();
      if (eraCambio) {
        avisar(antes && antes !== r.lider.nombre ? 'Entraste como ' + r.lider.nombre + '. Enviando lo pendiente.' : 'PIN actualizado. Enviando lo pendiente.');
        enviar(true);
      }
    } catch (e) {
      errorIngreso('No hubo respuesta. Revisa la señal e intenta otra vez.');
    } finally {
      $('teclado').classList.remove('ocupado');
    }
  }

  $('teclado').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    const k = b.dataset.k;
    if (k === 'borrar') pin = pin.slice(0, -1);
    else if (pin.length < 6) pin += k;
    $('ingreso-error').textContent = '';
    pintarPin();
    if (pin.length === 6) intentarIngreso();
  });
  document.addEventListener('keydown', (ev) => {
    if ($('v-ingreso').hidden || ev.target.tagName === 'INPUT') return;
    if (/^\d$/.test(ev.key) && pin.length < 6) { pin += ev.key; pintarPin(); if (pin.length === 6) intentarIngreso(); }
    if (ev.key === 'Backspace') { pin = pin.slice(0, -1); pintarPin(); }
  });

  // ---------- Datos de la sesión ----------
  function proyectos() {
    const vistos = [];
    sesion.lotes.forEach((l) => { if (!vistos.includes(l.proyecto)) vistos.push(l.proyecto); });
    return vistos;
  }
  function lotesDe(p) { return sesion.lotes.filter((l) => l.proyecto === p); }
  function lotePorId(id) { return sesion.lotes.find((l) => l.id === id); }
  function labores() {
    const fijas = ['Censo Enfermedades', 'Monitoreo Plagas', 'Control PC', 'Control Strategus', 'Recolección PC', 'Lectura freatímetros', 'Otra labor'];
    const lista = (sesion.labores || []).filter((x) => x && fijas.includes(x));
    const todas = lista.length ? lista : fijas;
    // cada líder solo trabaja su labor (más "Otra labor"); coordinador o "Puede registrar cualquier labor" ven todas
    if (veTodo()) return todas;
    if (esOperario()) return ['Control PC', 'Censo Enfermedades', 'Monitoreo Plagas', 'Control Strategus'];
    const suya = sesion.lider && sesion.lider.labor;
    return todas.includes(suya) ? [suya].concat(todas.includes('Otra labor') ? ['Otra labor'] : []) : todas;
  }
  function esConsulta() { return !!(sesion && sesion.lider && /consulta/i.test(sesion.lider.notas || '')); }
  function esOperario() { return !!(sesion && sesion.lider && /operario/i.test(sesion.lider.notas || '')); }
  function soloMarca() { return esConsulta() || esOperario(); }   // no reporta labor ni novedades
  function veTodo() { return !!(sesion && sesion.lider && (/coordinador/i.test(sesion.lider.labor + ' ' + sesion.lider.nombre) || /cualquier/i.test(sesion.lider.notas || ''))); }
  function estados() { return (sesion.estados && sesion.estados.length) ? sesion.estados : ['Terminado', 'En avance', 'Revisión']; }
  function tipos() { return (sesion.tipos && sesion.tipos.length) ? sesion.tipos : ['Foco PC', 'Plaga', 'Strategus', 'Clima / día perdido', 'Seguridad', 'Otro']; }

  // ---------- Confirmación antes de guardar ----------
  function confirmar(sub, lineas, avisos) {
    return new Promise((ok) => {
      const d = $('confirmar');
      $('conf-sub').textContent = sub;
      const ul = $('conf-lista');
      ul.innerHTML = '';
      lineas.forEach((l) => ul.appendChild(el('li', {}, l)));
      const av = $('conf-avisos');
      av.innerHTML = '';
      av.hidden = !avisos.length;
      avisos.forEach((a) => av.appendChild(el('p', { text: '⚠ ' + a })));
      d.returnValue = '';
      d.addEventListener('close', () => ok(d.returnValue === 'ok'), { once: true });
      d.showModal();
    });
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function diasAtras(fecha) {
    return Math.round((new Date(hoy() + 'T12:00:00') - new Date(fecha + 'T12:00:00')) / 86400000);
  }
  function yaTerminado(labor, loteId, fecha) {
    const mes = fecha.slice(0, 7);
    return cola.concat(enviados).find((x) => x.tipo === 'registro' && x.labor === labor && x.lote === loteId &&
      x.estado === 'Terminado' && String(x.fecha || '').slice(0, 7) === mes);
  }

  // ---------- Formulario de labor ----------
  const fl = { proyecto: '', lotes: [], estado: '' };

  function pintarLabor() {
    $('l-fecha').value = $('l-fecha').value || hoy();
    $('l-fecha').max = hoy();

    const sel = $('l-labor');
    sel.innerHTML = '';
    labores().forEach((l) => sel.appendChild(el('option', { value: l, text: l })));
    sel.value = ultimo.labor && labores().includes(ultimo.labor) ? ultimo.labor : (labores().includes(sesion.lider.labor) ? sesion.lider.labor : labores()[0]);

    const cp = $('l-proyectos');
    cp.innerHTML = '';
    proyectos().forEach((p) => {
      const b = el('button', { type: 'button', 'data-p': p, 'aria-pressed': 'false', text: proyectoCorto(p) });
      cp.appendChild(b);
    });
    if (!fl.proyecto && ultimo.proyecto && proyectos().includes(ultimo.proyecto)) fl.proyecto = ultimo.proyecto;
    marcarProyecto();

    const ce = $('l-estados');
    ce.innerHTML = '';
    estados().forEach((e) => ce.appendChild(el('button', { type: 'button', 'data-e': e, 'aria-pressed': String(fl.estado === e), text: e })));
  }

  function marcarProyecto() {
    [...$('l-proyectos').children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.p === fl.proyecto)));
    pintarLotes();
  }

  function pintarLotes() {
    const c = $('l-lotes');
    c.innerHTML = '';
    if (!fl.proyecto) return;
    lotesDe(fl.proyecto).forEach((l) => {
      const b = el('button', { type: 'button', class: 'lote', 'data-id': l.id, 'aria-pressed': String(fl.lotes.includes(l.id)),
        'aria-label': l.lote + ', ' + has(l.has) + ' hectáreas, ' + l.material });
      const nf = faltanDe($('l-labor').value, l.id);
      b.innerHTML = '<b>' + loteCorto(l.lote) + '</b><small>' + has(l.has) + ' ha</small>' +
        (/guin/i.test(l.material) ? '<span class="marca-g" aria-hidden="true">G</span>' : '') +
        (nf ? '<span class="casos-n" title="palmas que faltan">' + nf + '</span>' : '');
      c.appendChild(b);
    });
  }

  function pintarDetalle() {
    botonMapa();
    const d = $('l-detalle');
    const etiqueta = CANTIDAD[$('l-labor').value];
    // conservar lo que ya se escribió
    const previo = {};
    d.querySelectorAll('.detalle-fila').forEach((f) => {
      previo[f.dataset.id] = { tramo: (f.querySelector('[name=tramo]') || {}).value, cantidad: (f.querySelector('[name=cantidad]') || {}).value };
    });
    d.innerHTML = '';
    d.hidden = fl.lotes.length === 0;
    fl.lotes.forEach((id) => {
      const l = lotePorId(id); if (!l) return;
      const soloVer = soloMarca();
      const f = el('div', { class: 'detalle-fila' + (etiqueta && !soloVer ? '' : ' sin-cantidad'), 'data-id': id });
      const p = previo[id] || {};
      f.innerHTML =
        '<div class="detalle-lote" title="' + l.id + '">' + loteCorto(l.lote) + '</div>' +
        (soloVer ? '' : '<label class="campo"><span>Líneas</span><input name="tramo" type="text" autocomplete="off" placeholder="Ej: 1 a 56"></label>' +
        (etiqueta ? '<label class="campo"><span>' + etiqueta + '</span><input name="cantidad" type="number" inputmode="numeric" min="0" step="1" placeholder="0"></label>' : ''));
      if (!soloVer) {
        f.querySelector('[name=tramo]').value = p.tramo || '';
        if (etiqueta && p.cantidad) f.querySelector('[name=cantidad]').value = p.cantidad;
      }
      const labor = $('l-labor').value;
      if (LISTA[labor]) {
        const lista = listaDe(labor, id);
        const b = el('button', { type: 'button', class: 'detalle-casos', 'data-id': id });
        if (!lista) { b.classList.add('vacio'); b.textContent = casos ? 'Sin listado para este lote' : 'Sin listado: actualice los casos con señal'; }
        else if (!lista.length && !eqDe(labor, id).length) { b.classList.add('vacio'); b.textContent = (LISTA[labor] === 'st' ? 'Sin palmas en el listado' : 'Sin palmas con PC en el sistema') + ' · toque para anotar una'; }
        else {
          const k = pendientesM(marcasDe(labor, id)).length;
          const tl = LISTA[labor];
          const sinCir = tl === 'pc' ? lista.filter((x) => x[2] > 0).length : tl === 'st' ? lista.filter((x) => x[3] !== 0).length : -1;
          const ne = eqNoMias(labor, id).length;
          b.textContent = '📋 Ver listado: ' + lista.length + ' palmas' + (sinCir >= 0 ? ' · ' + sinCir + (tl === 'st' ? ' sin control' : ' sin cirugía') : '') + (k ? ' · ✓ ' + k + ' ' + (esConsulta() ? 'marcadas' : marcaTxt(labor)) : '') + (ne ? ' · 👥 ' + ne + ' del equipo' : '');
        }
        f.appendChild(b);
      }
      d.appendChild(f);
    });
  }

  $('l-proyectos').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (fl.proyecto !== b.dataset.p) { fl.proyecto = b.dataset.p; fl.lotes = []; pintarDetalle(); }
    marcarProyecto();
  });
  $('l-lotes').addEventListener('click', (ev) => {
    const b = ev.target.closest('.lote'); if (!b) return;
    const id = b.dataset.id;
    fl.lotes = fl.lotes.includes(id) ? fl.lotes.filter((x) => x !== id) : fl.lotes.concat(id);
    b.setAttribute('aria-pressed', String(fl.lotes.includes(id)));
    pintarDetalle();
  });
  $('l-estados').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    fl.estado = b.dataset.e;
    [...$('l-estados').children].forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.e === fl.estado)));
  });
  $('l-labor').addEventListener('change', () => { pintarLotes(); pintarDetalle(); pintarStrat(); });
  $('l-detalle').addEventListener('click', (ev) => {
    const b = ev.target.closest('.detalle-casos'); if (!b) return;
    abrirCasos($('l-labor').value, b.dataset.id);
  });

  $('f-labor').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (soloMarca()) return;
    const err = $('l-error');
    const fecha = $('l-fecha').value;
    const labor = $('l-labor').value;
    const etiqueta = CANTIDAD[labor];
    err.textContent = '';
    if (!fecha) return (err.textContent = 'Falta la fecha.');
    if (fecha > hoy()) return (err.textContent = 'La fecha no puede ser después de hoy.');
    if (!fl.lotes.length) return (err.textContent = 'Toca al menos un lote.');
    if (!fl.estado) return (err.textContent = 'Elige el estado: ' + estados().join(', ') + '.');

    const filas = [...$('l-detalle').querySelectorAll('.detalle-fila')];
    if (etiqueta) {
      const vacia = filas.find((f) => f.querySelector('[name=cantidad]').value === '');
      if (vacia) {
        vacia.querySelector('[name=cantidad]').focus();
        return (err.textContent = 'Escribe las ' + etiqueta.toLowerCase() + ' del lote ' + vacia.querySelector('.detalle-lote').textContent + ' (0 si no hubo).');
      }
    }
    const obs = $('l-obs').value.trim();
    const marcadas = {};
    const nuevos = filas.map((f) => {
      const l = lotePorId(f.dataset.id);
      const cant = etiqueta ? Math.max(0, Math.round(Number(f.querySelector('[name=cantidad]').value))) : '';
      // palmas marcadas en el listado (las agregadas a mano van en observaciones)
      let palmas = '', obsLote = obs;
      if (LISTA[labor] && marcas[claveM(labor, l.id)]) {
        const mm = marcas[claveM(labor, l.id)];
        const pend = pendientesM(mm);
        marcadas[l.id] = pend;
        palmas = pend.join(',');
        const extra = pend.filter((k) => mm.m[k].x).map((k) => 'L' + k.replace('-', '-P'));
        if (extra.length) obsLote = (obs ? obs + ' · ' : '') + (labor === 'Monitoreo Plagas' ? 'Palmas con plaga fuera de la lista: ' : ({ pc: 'Cirugías fuera de la lista: ', sis: 'Palmas nuevas con PC: ', st: 'Strategus fuera de la lista: ' })[LISTA[labor]]) + extra.join(', ');
        const deEq = pend.filter((k) => mm.m[k].eq).map((k) => mm.m[k].eq);
        if (deEq.length) {
          const quien = {};
          deEq.forEach((n) => { quien[n] = (quien[n] || 0) + 1; });
          obsLote = (obsLote ? obsLote + ' · ' : '') + 'Marcas del equipo: ' + Object.keys(quien).map((n) => n + ' ' + quien[n]).join(', ');
        }
      }
      return {
        uid: uid(), tipo: 'registro', fecha: fecha, labor: labor, lote: l.id, estado: fl.estado,
        tramo: f.querySelector('[name=tramo]').value.trim(), cantidad: cant, observaciones: obsLote, palmas: palmas,
        _txt: labor + ', ' + proyectoCorto(l.proyecto) + ' lote ' + loteCorto(l.lote),
        _sub: fechaCorta(fecha) + ', ' + fl.estado + (etiqueta ? ', ' + cant + ' ' + etiqueta.toLowerCase() : ''),
        _creado: Date.now()
      };
    });
    // resumen y avisos antes de guardar
    const avisos = [];
    const dAtras = diasAtras(fecha);
    if (dAtras > 3) avisos.push('La fecha es de hace ' + dAtras + ' días. ¿Es correcta?');
    const lineasConf = nuevos.map((it) => {
      const l = lotePorId(it.lote);
      const nom = 'Lote ' + loteCorto(l.lote) + ' (' + proyectoCorto(l.proyecto) + ')';
      const tl = revisarTramo(it.lote, it.tramo); if (tl) avisos.push(nom + ': ' + tl);
      if (etiqueta && it.cantidad > LIMITE_CANTIDAD) avisos.push(nom + ': ' + it.cantidad + ' ' + etiqueta.toLowerCase() + ' es mucho para un día. Revisa el número.');
      const nm = (marcadas[it.lote] || []).length;
      if (labor === 'Control PC' && nm && nm !== it.cantidad) avisos.push(nom + ': marcaste ' + nm + ' palmas con cirugía en el listado y escribiste ' + it.cantidad + ' cirugías.');
      if (labor === 'Control PC' && !/guin/i.test(l.material)) avisos.push(nom + ' es Híbrido. El control de PC se hace en Guineensis.');
      else if (labor === 'Control PC' && sesion.pcSiembraDesde && Number(l.siembra) >= sesion.pcSiembraDesde) avisos.push(nom + ' es siembra ' + l.siembra + '. Esos lotes aún no entran en control de PC.');
      if (it.estado === 'Terminado' && labor !== 'Control PC') {
        const prev = yaTerminado(labor, it.lote, fecha);
        if (prev) avisos.push(nom + ' ya lo enviaste como Terminado el ' + fechaCorta(prev.fecha) + '.');
      }
      return '<b>' + esc(nom) + '</b><br>' + esc(it.estado) + (etiqueta ? ', ' + it.cantidad + ' ' + etiqueta.toLowerCase() : '') +
        (it.tramo ? ', líneas ' + esc(it.tramo) : '') +
        (nm ? '<br>' + nm + ' palmas ' + marcaTxt(labor) + ' en el listado' : '');
    });
    const okConf = await confirmar(labor + ', ' + fechaCorta(fecha), lineasConf, avisos);
    if (!okConf) return;

    cola = cola.concat(nuevos);
    if (!guardar(K.cola, cola)) return;
    // las palmas enviadas quedan en gris en el listado
    Object.keys(marcadas).forEach((id) => {
      const mm = marcas[claveM(labor, id)];
      marcadas[id].forEach((k) => { if (mm && mm.m[k]) mm.m[k].s = 1; });
    });
    guardar(K.marcas, marcas);
    ultimo = { labor: labor, proyecto: fl.proyecto };
    guardar(K.ultimo, ultimo);

    // listo para el siguiente lote: se quedan fecha, labor, proyecto y estado
    fl.lotes = [];
    $('l-obs').value = '';
    pintarLotes(); pintarDetalle();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    avisar(nuevos.length === 1 ? 'Labor guardada.' : nuevos.length + ' lotes guardados.');
    pintarEstado();
    enviar();
  });

  // ---------- Listado de casos por lote (línea - palma) ----------
  // Control PC: palmas con PC del último censo sin cirugía en esta ronda. Censo: todas las palmas con PC en el sistema.
  const LISTA = { 'Control PC': 'pc', 'Censo Enfermedades': 'sis', 'Control Strategus': 'st', 'Monitoreo Plagas': 'st' };
  const MARCA_LAB = { 'Control PC': 'con cirugía', 'Censo Enfermedades': 'revisadas', 'Control Strategus': 'controladas', 'Monitoreo Plagas': 'verificadas' };
  function marcaTxt(labor) { return MARCA_LAB[labor] || 'marcadas'; }
  // Marcas de los operarios que llegaron al libro (MARCAS EQUIPO): [línea, palma, persona, 'dd/mm', nueva]
  function eqDe(labor, id) { const e = casos && casos.datos && casos.datos.eq; return (e && e[labor] && e[labor][id]) || []; }
  // v1.22: ya reportadas por un líder (PALMAS APP en la ronda): [línea, palma, líder, 'dd/mm']
  function repDe(labor, id) { const e = casos && casos.datos && casos.datos.eqRep; return (e && e[labor] && e[labor][id]) || []; }
  function yo() { return sesion && sesion.lider ? sesion.lider.nombre : ''; }
  // v1.15: palmas que FALTAN en el lote (misma cuenta que "Faltan X de Y" del listado): sin control/cirugía en la ronda (gris),
  // sin marcar por mí y sin marcar por el equipo. Es el número rojo del lote.
  function faltanDe(labor, id) {
    const t = LISTA[labor]; if (!t || !casos) return 0;
    const d = datosLote(id); if (!d) return 0;
    const esPC = t === 'pc', esST = t === 'st';
    const mm = marcasDe(labor, id);
    const eq = {};
    eqDe(labor, id).forEach((x) => { eq[x[0] + '-' + x[1]] = 1; });
    repDe(labor, id).forEach((x) => { eq[x[0] + '-' + x[1]] = 1; });
    return filasDe(d, t).filter((x) => {
      const k = x[0] + '-' + x[1];
      return !mm.m[k] && !eq[k] && !((esPC && x[2] === 0) || (esST && x[3] === 0));
    }).length;
  }
  function eqNoMias(labor, id) {
    const mm = marcasDe(labor, id);
    return eqDe(labor, id).filter((x) => x[2] !== yo() && !mm.m[x[0] + '-' + x[1]]);
  }
  function hoyMarcadas(labor) {
    const ini = new Date(hoy() + 'T00:00:00').getTime();
    let n = 0;
    Object.keys(marcas).forEach((k) => {
      if (k.split('|')[0] !== labor) return;
      const mm = marcas[k];
      Object.keys(mm.m).forEach((p) => { if ((mm.m[p].t || 0) >= ini) n++; });
    });
    return n;
  }
  const DIAS_MARCAS = 15;
  let casos = leer(K.casos, null);      // { hora, datos }
  let marcas = leer(K.marcas, {});      // 'labor|lote' -> { censo, t0, m: { 'línea-palma': { s: 0 marcada | 1 enviada, x: 1 si se agregó a mano } } }
  let abierto = null;                   // { labor, id }

  // ---------- Avance de la semana (igual que el DASHBOARD) ----------
  function num(n, d) { return Number(n || 0).toLocaleString('es-CO', { maximumFractionDigits: d === undefined ? 1 : d }); }
  function pintarSemana() {
    const box = $('semana');
    const S = casos && casos.datos && casos.datos.semana;
    if (!S || !S.labores || !S.labores.length) { box.hidden = true; return; }
    const libre = veTodo() || esOperario();
    const lab = libre ? ($('l-labor').value || S.labores[0].labor) : sesion.lider.labor;
    const o = S.labores.find((x) => x.labor === lab) || (libre ? null : S.labores[0]);
    if (!o) { box.hidden = true; return; }
    box.hidden = false;
    const pc = o.labor === 'Control PC';
    let h = '<div class="sem-cab"><b>' + esc(o.labor) + (o.mes ? ' · ' + esc(o.mes) : '') + '</b></div>';
    if (esOperario()) {
      const n = hoyMarcadas(o.labor);
      h += '<div class="sem-fila grande sem-mio"><span>Hoy usted marcó</span><b>' + n + (n === 1 ? ' palma' : ' palmas') +
        (o.labor === 'Control PC' ? ' <small>(meta: ' + num(o.meta || 40, 0) + ' cirugías)</small>' : '') + '</b></div>';
      h += '<hr class="sem-sep">';
    }
    let clase = '';
    if (o.programadoMes !== undefined) {
      h += '<div class="sem-fila"><span>Meta al cierre de esta semana (sáb ' + esc(S.sabado || S.hasta) + ')</span><b>' + Math.round((o.esperadoCierre || 0) * 100) + ' % = ' + num(o.metaCierreHa, 0) + ' ha</b></div>';
      h += '<div class="sem-fila grande"><span>Mes</span><b>' + num(o.hechoMes, 0) + ' de ' + num(o.programadoMes, 0) + ' ha · ' + Math.round((o.pctMes || 0) * 100) + ' %</b></div>';
      h += '<div class="sem-barra"><i style="width:' + Math.min(100, Math.round((o.pctMes || 0) * 100)) + '%"></i><em style="left:' + Math.min(100, Math.round((o.esperadoCierre || 0) * 100)) + '%"></em></div>';
      if (o.falta > 0) {
        h += '<div class="sem-fila grande"><span>Le faltan</span><b>' + num(o.falta, 0) + ' ha para cumplir meta</b></div>';
        if (o.necesitaPorPersonaDia) {
          h += '<div class="sem-fila"><span>Necesita</span><b>' + num(o.necesitaPorPersonaDia) + ' ha por persona/día <small>(meta normal: ' + num(o.metaHaPersonaDia, 0) + ')</small></b></div>';
          h += '<p class="sem-nota">' + o.personas + ' personas · ' + o.quedanDias + (o.quedanDias === 1 ? ' día hábil que queda' : ' días hábiles que quedan') + ' en la semana</p>';
        }
        clase = o.necesitaPorPersonaDia && o.necesitaPorPersonaDia <= o.metaHaPersonaDia * 1.2 ? 'sem-medio' : 'sem-bajo';
        if (o.necesitaPorPersonaDia && o.necesitaPorPersonaDia <= o.metaHaPersonaDia) clase = 'sem-medio';
      } else {
        h += '<div class="sem-fila grande"><span>Va adelantado</span><b>' + num(-o.falta, 0) + ' ha sobre la meta</b></div>';
        clase = 'sem-ok';
      }
    }
    h += '<hr class="sem-sep">';
    if (pc) {
      const cumpl = o.diasCumplidos || 0, dias = (o.dias || []).length;
      h += '<div class="sem-fila"><span>Esta semana: ha de lotes cerrados</span><b>' + num(o.ha) + ' ha</b></div>';
      if (dias) h += '<div class="sem-fila"><span>Días cumplidos (≥ ' + num(o.meta, 0) + ' cirugías por persona o lote cerrado)</span><b>' + cumpl + ' de ' + dias + '</b></div>';
      h += '<div class="sem-fila"><span>Cirugías en la semana</span><b>' + num(o.cirugias, 0) + '</b></div>';
      if (o.dias && o.dias.length) h += '<div class="sem-dias">' + o.dias.map((d) => '<span class="' + (d.cumplido ? 'ok' : (d.personas ? 'no' : 'sin')) + '">' + esc(d.dia.slice(0, 2)) + '<small>' + (d.personas ? num(d.promedio, 0) : '—') + '</small></span>').join('') + '</div>';
      if (o.cirugiasPend) h += '<p class="sem-nota">+ ' + num(o.cirugiasPend, 0) + ' cirugías enviadas por aprobar</p>';
    } else {
      h += '<div class="sem-fila"><span>Esta semana (' + esc(S.desde) + ' al ' + esc(S.hasta) + '): lleva</span><b>' + num(o.ha, 0) + ' de ' + num(o.metaSemana, 0) + ' ha</b></div>';
      if (o.pendientes) h += '<p class="sem-nota">+ ' + o.pendientes + ' reporte(s) enviado(s) por aprobar</p>';
    }
    box.className = 'semana' + (clase ? ' ' + clase : '');
    h += '<p class="sem-estado">' + (S.diasTranscurridos ? 'Cuenta lo aprobado por el coordinador' : 'La semana empieza el lunes ' + esc(S.desde) + '. ¡Buena semana!') + '</p>';
    box.innerHTML = h;
  }
  $('l-labor').addEventListener('change', () => { if (veTodo() || esOperario()) pintarSemana(); });

  async function cargarCasos() {
    if (!navigator.onLine || !sesion || !urlPuente()) return false;
    try {
      const r = await pedir(urlPuente() + (urlPuente().includes('?') ? '&' : '?') + 'action=casos&pin=' + encodeURIComponent(sesion.pin), null, 90000);
      if (!r || !r.ok) return false;
      casos = { hora: Date.now(), datos: r };
      guardar(K.casos, casos);
      pintarLotes(); pintarDetalle(); pintarStrat(); pintarSemana();
      if (abierto) pintarCasos();
      return true;
    } catch (e) { return false; }
  }
  function datosLote(id) { return casos && casos.datos && casos.datos.lotes ? casos.datos.lotes[id] || null : null; }
  function listaDe(labor, id) {
    const t = LISTA[labor]; if (!t || !casos) return null;
    const d = datosLote(id);
    return d ? filasDe(d, t) : [];
  }
  // Control PC: todas las palmas del sistema (pcs). Si el servidor es viejo, solo las pendientes (pc)
  function filasDe(d, t) {
    if (!d) return [];
    if (t === 'pc') return d.pcs || (d.pc || []).map((x) => [x[0], x[1], x[2] ? 2 : 1]);
    if (t === 'st') return d.sts || (d.st || []).map((x) => [x[0], x[1], x[2], 1]);
    return d[t] || [];
  }
  function claveM(labor, id) { return labor + '|' + id; }
  function marcasDe(labor, id) {
    const k = claveM(labor, id), d = datosLote(id), censo = d ? d.censo : '';
    let m = marcas[k];
    // las marcas valen para una ronda: se borran si llega un censo nuevo o pasan 15 días
    if (m && (m.censo !== censo || Date.now() - m.t0 > DIAS_MARCAS * 86400000)) { delete marcas[k]; m = null; guardar(K.marcas, marcas); }
    return m || { censo: censo, t0: Date.now(), m: {} };
  }
  function pendientesM(mm) { return Object.keys(mm.m).filter((k) => mm.m[k].s === 0); }

  function abrirCasos(labor, id) {
    abierto = { labor: labor, id: id };
    $('casos-ocultar').checked = false;
    $('casos-nl').value = ''; $('casos-np').value = '';
    $('casos-aviso').hidden = true;
    pintarCasos();
    $('casos-plano').hidden = !planoDeLote(id);
    $('casos').showModal();
    $('casos-cuerpo').scrollTop = 0;
    traerMarcasLote(id);
  }
  // Marcas del equipo de este lote, al día (liviano). Así lo que marcó un compañero sale del listado.
  async function traerMarcasLote(id) {
    if (!navigator.onLine || !casos || !casos.datos || !urlPuente()) return;
    try {
      const r = await pedir(urlPuente() + '?action=marcas&pin=' + encodeURIComponent(sesion.pin) + '&lote=' + encodeURIComponent(id), null, 20000);
      if (!r || !r.ok || !r.eq) return;
      const E = casos.datos.eq = casos.datos.eq || {};
      const ER = casos.datos.eqRep = casos.datos.eqRep || {};
      Object.keys(MARCA_LAB).forEach((lab) => {
        if (r.eq[lab] && r.eq[lab].length) (E[lab] = E[lab] || {})[id] = r.eq[lab];
        else if (E[lab]) delete E[lab][id];
        if (!r.eqRep) return;                      // puente sin v1.8: se queda lo de ?action=casos
        if (r.eqRep[lab] && r.eqRep[lab].length) (ER[lab] = ER[lab] || {})[id] = r.eqRep[lab];
        else if (ER[lab]) delete ER[lab][id];
      });
      guardar(K.casos, casos);
      if (abierto && abierto.id === id) pintarCasos();
    } catch (e) { /* sin señal: se queda con lo último descargado */ }
  }
  // Avisos dentro del listado (con Deshacer cuando aplica)
  let tAvisoC, deshacerFn = null;
  const recien = {};   // palmas recién marcadas: se ven en verde un momento antes de salir del listado
  function avisarCasos(msg, deshacer) {
    $('casos-aviso-txt').textContent = msg;
    deshacerFn = deshacer || null;
    $('casos-deshacer').hidden = !deshacer;
    $('casos-aviso').hidden = false;
    clearTimeout(tAvisoC);
    tAvisoC = setTimeout(() => { $('casos-aviso').hidden = true; deshacerFn = null; }, deshacer ? 6000 : 3500);
  }
  $('casos-deshacer').addEventListener('click', () => { const f = deshacerFn; deshacerFn = null; $('casos-aviso').hidden = true; if (f) f(); });
  function salirDelListado(k) {
    clearTimeout(recien[k]);
    recien[k] = setTimeout(() => {
      delete recien[k];
      if (!abierto || $('casos-ocultar').checked) return;
      const b = $('casos-cuerpo').querySelector('.palma[data-k="' + k + '"]');
      if (!b || !(b.classList.contains('hecha') || b.classList.contains('enviada'))) return;
      const cont = b.parentNode, fila = cont.parentNode;
      b.remove();
      if (!cont.children.length) fila.remove();
      if (!$('casos-cuerpo').querySelector('.palma')) pintarCasos();
    }, 1500);
  }

  function pintarCasos() {
    const labor = abierto.labor, id = abierto.id, tipo = LISTA[labor], esPC = tipo === 'pc', esST = tipo === 'st';
    const l = lotePorId(id), d = datosLote(id) || { censo: '', pc: [], sis: [], st: [] };
    const mm = marcasDe(labor, id);
    const lista = filasDe(d, tipo);
    const ya = {};
    lista.forEach((x) => { ya[x[0] + '-' + x[1]] = 1; });
    const extras = Object.keys(mm.m).filter((k) => mm.m[k].x && !ya[k]).map((k) => { ya[k] = 1; return k.split('-').map(Number).concat([-1]); });
    // marcas del equipo: quién marcó cada palma (las nuevas fuera de lista también se muestran)
    const eq = {};
    eqDe(labor, id).forEach((x) => {
      const k = x[0] + '-' + x[1];
      (eq[k] = eq[k] || []).push(x[2] + ' ' + x[3]);
      if (!ya[k]) { ya[k] = 1; extras.push([x[0], x[1], -1]); }
    });
    const rp = {};                                  // v1.22: ya reportadas por un líder
    repDe(labor, id).forEach((x) => {
      const k = x[0] + '-' + x[1];
      rp[k] = x[2] + ' ' + x[3];
      if (!ya[k]) { ya[k] = 1; extras.push([x[0], x[1], -1]); }
    });
    const eqOtros = eqNoMias(labor, id);
    const todas = lista.concat(extras);
    const porLinea = {};
    todas.forEach((x) => { (porLinea[x[0]] = porLinea[x[0]] || []).push(x); });
    const hechas = todas.filter((x) => mm.m[x[0] + '-' + x[1]]).length;
    const deEquipo = todas.filter((x) => { const k = x[0] + '-' + x[1]; return !mm.m[k] && eq[k] && !rp[k]; }).length;
    const reportadas = todas.filter((x) => { const k = x[0] + '-' + x[1]; return !mm.m[k] && rp[k]; }).length;
    const yaRonda = (x) => (esPC && x[2] === 0) || (esST && x[3] === 0);      // ya con cirugía / control en esta ronda
    const faltan = todas.filter((x) => { const k = x[0] + '-' + x[1]; return !mm.m[k] && !eq[k] && !rp[k] && !yaRonda(x); }).length;

    $('casos-titulo').textContent = proyectoCorto(l.proyecto) + ' · Lote ' + loteCorto(l.lote) + ' — ' + labor;
    $('casos-sub').textContent = esPC ? (casos && casos.datos.pcFuente === 'PC LIDERES' ? 'Palmas con PC reportadas (listado oficial SIGAIND)' : 'Palmas con PC en el sistema (censo y control) · último censo ' + (d.censo || '—'))
                               : esST ? (labor === 'Monitoreo Plagas' ? 'Censo de plagas · palmas con Strategus del lote para verificar' : 'Censo de plagas · todas las palmas con Strategus del lote')
                                      : 'Palmas con PC en el sistema · último censo ' + (d.censo || '—');
    $('casos-cuenta').textContent = 'Faltan ' + faltan + ' de ' + todas.length + ' palmas · ' + (esOperario() ? 'usted marcó ' + hechas : hechas + ' ' + (esConsulta() ? 'marcadas en mi lista' : 'marcadas para su reporte')) +
      (deEquipo ? ' · 👥 ' + deEquipo + ' del equipo' : '') + (reportadas ? ' · ✓ ' + reportadas + ' ya reportadas' : '');
    const bEq = $('casos-equipo');
    bEq.hidden = soloMarca() || !eqOtros.length;
    bEq.textContent = 'Incluir en mi reporte las ' + eqOtros.length + ' marcadas por el equipo';
    $('casos-ley').textContent = esPC ? '★ reincidente o grave: atender primero · al marcar una palma sale del listado' : esST ? '★ 3 o más adultos: atender primero · al marcar una palma sale del listado'
                                      : '★ grave · ✂ ya tiene control: solo falta darla de alta · ✎ posible error de escritura: dar de alta';
    $('casos-nueva-txt').textContent = esConsulta() ? 'Palma que no está en la lista: escriba línea y palma para anotarla en su lista. Avísele al líder.'
                                     : esOperario() ? 'Palma que no está en la lista: escriba línea y palma. Le llega al líder como palma nueva.'
                                     : labor === 'Monitoreo Plagas' ? 'Palma con plaga que no está en la lista: escriba línea y palma. Se reporta en observaciones.' : esPC ? 'Palma con PC que no está en la lista: escriba línea y palma. Cuenta como palma con cirugía.'
                                     : esST ? 'Palma con Strategus que no está en la lista: escriba línea y palma. Se reporta en observaciones.'
                                            : 'Palma nueva con PC: escriba línea y palma. Se reporta en observaciones.';
    const verTodas = $('casos-ocultar').checked;      // "Ver también las marcadas"
    const soloMarcaP = soloMarca();
    const oculta = (x) => {
      const k = x[0] + '-' + x[1];
      if (verTodas || recien[k]) return false;
      if (mm.m[k] || yaRonda(x) || rp[k]) return true;
      if (!eq[k]) return false;
      // marcada por el equipo: el operario ya no la ve; el líder la ve en azul hasta incluirla en su reporte
      return soloMarcaP || eq[k].some((q) => q.indexOf(yo() + ' ') === 0);
    };
    const tope = $('casos-cuerpo').scrollTop;
    const c = $('casos-cuerpo');
    c.innerHTML = '';
    const lineas = Object.keys(porLinea).map(Number).sort((a, b) => a - b);
    let pintadas = 0;
    lineas.forEach((ln) => {
      const ps = porLinea[ln].sort((a, b) => a[1] - b[1]);
      const visibles = ps.filter((x) => !oculta(x));
      if (!visibles.length) return;
      const fila = el('div', { class: 'casos-linea' });
      fila.appendChild(el('b', {}, 'Línea ' + ln + '<small>' + (verTodas ? ps.length + (ps.length === 1 ? ' palma' : ' palmas') : (visibles.length === 1 ? 'falta 1' : 'faltan ' + visibles.length)) + '</small>'));
      const cont = el('div', { class: 'casos-palmas' });
      visibles.forEach((x) => {
        const k = x[0] + '-' + x[1], st = mm.m[k];
        let cls = 'palma';
        if ((esPC && x[2] === 2) || (tipo === 'sis' && x[2] === 2) || (esST && x[2] >= 3 && x[3] !== 0)) cls += ' grave';
        if ((esPC && x[2] === 0) || (esST && x[3] === 0)) cls += ' en-control';
        if (tipo === 'sis' && x[2] === 0) cls += ' sin-censo';
        if (tipo === 'sis' && x[2] === 3) cls += ' error';
        if (x[2] === -1) cls += ' extra';
        if (st) cls += st.s === 1 ? ' enviada' : ' hecha';
        else if (rp[k]) cls += ' enviada';
        else if (eq[k]) cls += eq[k].some((q) => q.indexOf(yo() + ' ') === 0) ? ' enviada' : ' equipo';
        const b = el('button', { type: 'button', class: cls, 'data-k': k, 'aria-label': 'Línea ' + x[0] + ' palma ' + x[1], text: String(x[1]) });
        if (rp[k]) b.title = 'Reportada por ' + rp[k] + (eq[k] ? ' · marcada por ' + eq[k].join(', ') : '');
        else if (eq[k]) b.title = 'Marcada por ' + eq[k].join(', ');
        cont.appendChild(b);
        pintadas++;
      });
      fila.appendChild(cont);
      c.appendChild(fila);
    });
    if (!pintadas) c.appendChild(el('p', { class: 'casos-vacio', text: todas.length ? 'No falta ninguna palma en este lote. 👏 Para revisar o corregir, active "Ver también las marcadas".' : 'No hay palmas en el listado de este lote.' }));
    c.scrollTop = tope;
  }

  function guardarMarca(mm) {
    marcas[claveM(abierto.labor, abierto.id)] = mm;
    guardar(K.marcas, marcas);
  }
  $('casos-cuerpo').addEventListener('click', (ev) => {
    const b = ev.target.closest('.palma'); if (!b) return;
    const mm = marcasDe(abierto.labor, abierto.id), k = b.dataset.k;
    const eqK = eqDe(abierto.labor, abierto.id).filter((x) => x[0] + '-' + x[1] === k);
    const mia = eqK.some((x) => x[2] === yo());
    const repK = repDe(abierto.labor, abierto.id).filter((x) => x[0] + '-' + x[1] === k && x[2] !== yo());
    if (!mm.m[k] && repK.length) return avisarCasos('Ya la reportó ' + repK.map((x) => x[2] + ' el ' + x[3]).join(', ') + '.');   // v1.22
    if (esOperario()) {
      if ((mm.m[k] && mm.m[k].s === 1) || (!mm.m[k] && mia)) {
        if (!confirm('¿Quitar su marca de la línea ' + k.replace('-', ', palma ') + '? Se le avisa al libro.')) return;
        anularMarca(abierto.labor, abierto.id, k);
        delete mm.m[k]; guardarMarca(mm); pintarCasos(); pintarSemana(); return;
      }
      const otros = eqK.filter((x) => x[2] !== yo());
      if (!mm.m[k] && otros.length) return avisarCasos('Ya la marcó ' + otros.map((x) => x[2] + ' el ' + x[3]).join(', ') + '.');
    } else if (mm.m[k] && mm.m[k].s === 1) return avisarCasos('Esa palma ya se envió en un reporte.');
    const labor = abierto.labor, id = abierto.id;
    const quitar = () => {
      const m2 = marcasDe(labor, id);
      delete m2.m[k]; clearTimeout(recien[k]); delete recien[k];
      marcas[claveM(labor, id)] = m2; guardar(K.marcas, marcas);
      if (abierto) pintarCasos();
      if (esOperario()) pintarSemana();
    };
    if (mm.m[k]) { quitar(); $('casos-aviso').hidden = true; return; }
    mm.m[k] = { s: 0, t: Date.now() };
    const otro = eqK.find((x) => x[2] !== yo());
    if (otro && !soloMarca()) { mm.m[k].eq = otro[2]; if (otro[4]) mm.m[k].x = 1; }
    guardarMarca(mm);
    salirDelListado(k);
    pintarCasos();
    avisarCasos('✓ Línea ' + k.replace('-', ', palma ') + ' marcada', quitar);
    if (esOperario()) pintarSemana();
  });
  $('casos-ocultar').addEventListener('change', pintarCasos);
  $('casos-agregar').addEventListener('click', () => {
    const ln = Math.round(Number($('casos-nl').value)), pm = Math.round(Number($('casos-np').value));
    if (!(ln >= 1 && ln <= 400) || !(pm >= 1 && pm <= 80)) return avisarCasos('Revisa la línea (1 a 400) y la palma (1 a 80).');
    const rv = revisarLP(abierto.id, ln, pm);
    if (rv && !confirm(rv + '\n\n¿La anota de todas formas?')) return avisarCasos('No se anotó. Revise la línea y la palma.');
    const mm = marcasDe(abierto.labor, abierto.id), k = ln + '-' + pm;
    if (mm.m[k] && mm.m[k].s === 1) return avisarCasos('Esa palma ya se envió en un reporte.');
    const d = datosLote(abierto.id) || {};
    const lista = filasDe(d, LISTA[abierto.labor]);
    const enLista = lista.some((x) => x[0] === ln && x[1] === pm);
    mm.m[k] = enLista ? { s: 0, t: Date.now() } : { s: 0, x: 1, t: Date.now() };
    guardarMarca(mm);
    $('casos-nl').value = ''; $('casos-np').value = '';
    salirDelListado(k);
    avisarCasos(enLista ? 'Esa palma ya estaba en la lista: quedó marcada.' : '✓ Palma agregada y marcada: línea ' + ln + ', palma ' + pm + '.');
    pintarCasos();
    if (esOperario()) pintarSemana();
  });
  // Líder: pasa a su reporte las palmas que marcó el equipo
  $('casos-equipo').addEventListener('click', () => {
    const mm = marcasDe(abierto.labor, abierto.id);
    const otros = eqNoMias(abierto.labor, abierto.id);
    otros.forEach((x) => { const o = { s: 0, t: Date.now(), eq: x[2] }; if (x[4]) o.x = 1; mm.m[x[0] + '-' + x[1]] = o; });
    guardarMarca(mm);
    avisarCasos(otros.length + ' palmas del equipo quedaron marcadas para su reporte.');
    pintarCasos();
  });
  // Operario: lo marcado se envía al libro (MARCAS EQUIPO) al cerrar el listado
  function enviarMarcasOperario(labor, id) {
    const mm = marcasDe(labor, id);
    const pend = pendientesM(mm);
    if (!pend.length) return 0;
    const l = lotePorId(id);
    const lista = pend.filter((k) => !mm.m[k].x), nuevas = pend.filter((k) => mm.m[k].x);
    cola.push({ uid: uid(), tipo: 'marca', accion: 'marcar', fecha: hoy(), labor: labor, lote: id, palmas: lista.join(','), nuevas: nuevas.join(','),
      _txt: 'Marcas ' + labor + ', ' + proyectoCorto(l.proyecto) + ' lote ' + loteCorto(l.lote), _sub: fechaCorta(hoy()) + ', ' + pend.length + (pend.length === 1 ? ' palma' : ' palmas'), _creado: Date.now() });
    pend.forEach((k) => { mm.m[k].s = 1; });
    marcas[claveM(labor, id)] = mm;
    guardar(K.marcas, marcas); guardar(K.cola, cola);
    pintarEstado(); enviar();
    return pend.length;
  }
  function anularMarca(labor, id, k) {
    const l = lotePorId(id);
    cola.push({ uid: uid(), tipo: 'marca', accion: 'anular', fecha: hoy(), labor: labor, lote: id, palmas: k, nuevas: '',
      _txt: 'Quitar marca ' + labor + ', ' + proyectoCorto(l.proyecto) + ' lote ' + loteCorto(l.lote), _sub: 'Línea ' + k.replace('-', ', palma '), _creado: Date.now() });
    guardar(K.cola, cola); pintarEstado(); enviar();
  }
  $('casos-listo').addEventListener('click', () => {
    const labor = abierto.labor, id = abierto.id;
    const pend = pendientesM(marcasDe(labor, id));
    if (esOperario()) { const n = enviarMarcasOperario(labor, id); if (n) avisar(n + (n === 1 ? ' palma marcada' : ' palmas marcadas') + '. Se envían al libro.'); pintarSemana(); }
    $('casos').close();
    abierto = null;
    pintarDetalle(); pintarLotes();
    // llena cirugías y líneas con lo marcado (se puede corregir a mano)
    const f = $('l-detalle').querySelector('.detalle-fila[data-id="' + CSS.escape(id) + '"]');
    if (f && pend.length && !soloMarca()) {
      const ls = pend.map((k) => Number(k.split('-')[0]));
      const tr = f.querySelector('[name=tramo]');
      if (!tr.value) tr.value = Math.min.apply(null, ls) + ' a ' + Math.max.apply(null, ls);
      const ca = f.querySelector('[name=cantidad]');
      if (ca && LISTA[labor] === 'pc') ca.value = pend.length;
    }
  });
  $('casos').addEventListener('cancel', () => { if (abierto && esOperario()) enviarMarcasOperario(abierto.labor, abierto.id); abierto = null; pintarDetalle(); pintarLotes(); });

  // Strategus: lotes con presencia por controlar, por prioridad (toque para elegir el lote)
  function pintarStrat() {
    const box = $('l-strat');
    const dd = casos && casos.datos ? casos.datos : {};
    const lista = dd.stLotes || (dd.strategus || []).map((x) => ({ id: x.id, total: x.palmas, pend: x.palmas, individuos: x.individuos, fecha: x.fecha, dias: x.dias, avance: x.avance }));
    box.hidden = !sesion || $('l-labor').value !== 'Control Strategus' || !lista.length;
    if (box.hidden) return;
    $('l-strat-sub').textContent = 'Primero los que tienen palmas sin control. Toque uno para elegirlo.';
    const c = $('l-strat-lista');
    c.innerHTML = '';
    lista.forEach((x, i) => {
      const l = lotePorId(x.id); if (!l) return;
      const b = el('button', { type: 'button', 'data-id': x.id });
      b.innerHTML = '<span class="n">' + (i + 1) + '</span><span><b>' + esc(proyectoCorto(l.proyecto)) + ' · Lote ' + esc(loteCorto(l.lote)) + '</b>' +
        '<small>' + (x.pend ? x.pend + ' sin control de ' + x.total + (x.total === 1 ? ' palma' : ' palmas') + (x.individuos ? ' · ' + x.individuos + ' adultos' : '') + ' · desde ' + esc(x.fecha) + ' (' + x.dias + ' días)' + (x.avance ? ' · en avance' : '')
                         : 'Ya controlado · ' + x.total + (x.total === 1 ? ' palma' : ' palmas') + ' para revisar') + '</small></span>';
      if (!x.pend) b.classList.add('st-hecho');
      c.appendChild(b);
    });
  }
  $('l-strat-lista').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    const l = lotePorId(b.dataset.id); if (!l) return;
    fl.proyecto = l.proyecto;
    if (!fl.lotes.includes(l.id)) fl.lotes = (fl.lotes.length && lotePorId(fl.lotes[0]).proyecto === l.proyecto ? fl.lotes : []).concat(l.id);
    marcarProyecto(); pintarDetalle();
    $('l-detalle').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // ---------- Formulario de novedad ----------
  const fn = { tipo: '' };
  function pintarNovedad() {
    $('n-fecha').value = $('n-fecha').value || hoy();
    $('n-fecha').max = hoy();
    const ct = $('n-tipos');
    ct.innerHTML = '';
    tipos().forEach((t) => ct.appendChild(el('button', { type: 'button', 'data-t': t, 'aria-pressed': String(fn.tipo === t), text: t })));
    const sp = $('n-proyecto');
    sp.innerHTML = '<option value="">Ninguno</option>';
    proyectos().forEach((p) => sp.appendChild(el('option', { value: p, text: proyectoCorto(p) })));
    pintarLotesNovedad();
  }
  function pintarLotesNovedad() {
    const p = $('n-proyecto').value;
    const sl = $('n-lote');
    sl.innerHTML = '<option value="">Ninguno</option>';
    sl.disabled = !p;
    if (p) lotesDe(p).forEach((l) => sl.appendChild(el('option', { value: l.id, text: 'Lote ' + loteCorto(l.lote) })));
  }
  $('n-proyecto').addEventListener('change', pintarLotesNovedad);
  $('n-tipos').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    fn.tipo = b.dataset.t;
    [...$('n-tipos').children].forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.t === fn.tipo)));
  });
  $('f-novedad').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('n-error');
    err.textContent = '';
    const fecha = $('n-fecha').value;
    const desc = $('n-desc').value.trim();
    if (!fecha) return (err.textContent = 'Falta la fecha.');
    if (fecha > hoy()) return (err.textContent = 'La fecha no puede ser después de hoy.');
    if (!fn.tipo) return (err.textContent = 'Elige el tipo de novedad.');
    if (!desc) { $('n-desc').focus(); return (err.textContent = 'Cuenta qué pasó.'); }
    const loteId = $('n-lote').value;
    const l = loteId ? lotePorId(loteId) : null;
    const avisosN = diasAtras(fecha) > 3 ? ['La fecha es de hace ' + diasAtras(fecha) + ' días. ¿Es correcta?'] : [];
    const okN = await confirmar('Novedad, ' + fechaCorta(fecha), ['<b>' + esc(fn.tipo) + '</b>' +
      (l ? ' en ' + esc(proyectoCorto(l.proyecto) + ' lote ' + loteCorto(l.lote)) : '') + '<br>' + esc(desc)], avisosN);
    if (!okN) return;
    cola.push({
      uid: uid(), tipo: 'novedad', fecha: fecha, tipoNovedad: fn.tipo, lote: loteId,
      descripcion: desc, accion: $('n-accion').value.trim(),
      _txt: 'Novedad: ' + fn.tipo + (l ? ', ' + proyectoCorto(l.proyecto) + ' lote ' + loteCorto(l.lote) : ''),
      _sub: fechaCorta(fecha) + ', ' + desc.slice(0, 60), _creado: Date.now()
    });
    if (!guardar(K.cola, cola)) return;
    fn.tipo = '';
    $('n-desc').value = ''; $('n-accion').value = '';
    $('n-proyecto').value = ''; pintarNovedad();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    avisar('Novedad guardada.');
    pintarEstado();
    enviar();
  });

  // ---------- Envío a la hoja ----------
  function limpio(it) {
    const o = {};
    Object.keys(it).forEach((k) => { if (k[0] !== '_') o[k] = it[k]; });
    return o;
  }

  async function enviar(forzar) {
    enviarH(forzar);   // v1.20: los hallazgos (con fotos) van aparte, uno por uno
    if (enviando || !sesion || !urlPuente() || esConsulta()) return;
    if (forzar) cola.forEach((it) => { if (!esH(it)) delete it._error; });
    const lote = cola.filter((it) => !it._error && !esH(it)).slice(0, 40);
    if (!lote.length) { pintarEstado(); return; }
    if (!navigator.onLine) { ultimoFallo = 'sin-senal'; pintarEstado(); return; }
    enviando = true; pintarEstado();
    try {
      const r = await pedir(urlPuente(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ pin: sesion.pin, items: lote.map(limpio) })
      }, 45000);
      if (!r.ok) {
        ultimoFallo = /pin/i.test(r.error || '') ? 'pin' : 'hoja';
        if (ultimoFallo === 'pin') avisar('Tu PIN ya no sirve. Toca la franja roja para escribir el nuevo.');
        return;
      }
      ultimoFallo = '';
      const ok = new Set(r.procesados || []);
      const errores = {};
      (r.errores || []).forEach((e) => { errores[e.uid] = e.error; });
      const ahora = Date.now();
      const salen = cola.filter((it) => ok.has(it.uid));
      cola = cola.filter((it) => !ok.has(it.uid));
      cola.forEach((it) => { if (errores[it.uid]) it._error = errores[it.uid]; });
      enviados = salen.map((it) => ({ uid: it.uid, tipo: it.tipo, fecha: it.fecha, labor: it.labor, lote: it.lote, estado: it.estado,
        _txt: it._txt, _sub: it._sub, _enviado: ahora })).concat(enviados).slice(0, MAX_ENVIADOS);
      guardar(K.cola, cola); guardar(K.enviados, enviados);
      if (salen.some((it) => it.tipo !== 'marca')) setTimeout(cargarCasos, 1500);   // avance de la semana al día (las marcas de operario no lo cambian)
      if (salen.length && forzar) avisar(salen.length === 1 ? '1 envío llegó a la hoja.' : salen.length + ' envíos llegaron a la hoja.');
      if (cola.some((it) => !it._error && !esH(it))) setTimeout(() => enviar(), 500);
    } catch (e) {
      ultimoFallo = 'sin-senal';
    } finally {
      enviando = false;
      pintarEstado();
      pintarEnvios();
    }
  }

  function pintarEstado() {
    const b = $('estado-envio');
    const n = cola.length;
    const conError = cola.filter((it) => it._error).length;
    let estado = 'ok', txt = 'Todo enviado';
    if (enviando || enviandoH) { estado = 'enviando'; txt = 'Enviando…'; }
    else if (ultimoFallo === 'pin') { estado = 'error'; txt = 'Tu PIN cambió. Toca aquí para escribir el nuevo'; }
    else if (conError) { estado = 'error'; txt = conError === 1 ? '1 envío tiene un problema. Toca para ver' : conError + ' envíos tienen un problema. Toca para ver'; }
    else if (n && ultimoFallo === 'sin-senal') { estado = 'pendiente'; txt = 'Sin señal. Se envía solo cuando haya'; }
    else if (n && ultimoFallo === 'hoja') { estado = 'pendiente'; txt = 'La hoja no respondió. Se reintenta solo'; }
    else if (n) { estado = 'pendiente'; txt = 'Por enviar'; }
    b.dataset.estado = estado;
    $('estado-num').textContent = n;
    $('estado-txt').textContent = txt;
    const pn = $('pestana-num');
    pn.hidden = n === 0; pn.textContent = n;
  }

  function pintarEnvios() {
    const lc = $('lista-cola');
    lc.innerHTML = '';
    cola.slice().reverse().forEach((it) => {
      const li = el('li', { class: it._error ? 'con-error' : '' });
      li.appendChild(el('span', { class: 'item-titulo', text: it._txt || it.tipo }));
      const bb = el('button', { type: 'button', class: 'item-borrar', 'data-uid': it.uid, text: 'Borrar' });
      li.appendChild(bb);
      li.appendChild(el('span', { class: 'item-sub', text: it._sub || '' }));
      if (it._error) li.appendChild(el('span', { class: 'item-error', text: it._error }));
      lc.appendChild(li);
    });
    const le = $('lista-enviados');
    le.innerHTML = '';
    enviados.slice(0, 40).forEach((it) => {
      const li = el('li', { class: 'enviado' });
      li.appendChild(el('span', { class: 'item-titulo', text: it._txt }));
      li.appendChild(el('span', { class: 'item-sub', text: (it._sub || '') }));
      le.appendChild(li);
    });
  }

  $('lista-cola').addEventListener('click', (ev) => {
    const b = ev.target.closest('.item-borrar'); if (!b) return;
    const it = cola.find((x) => x.uid === b.dataset.uid); if (!it) return;
    // v1.20: si es un hallazgo, también se borran sus seguimientos sin enviar y las fotos guardadas en el teléfono
    const segs = it.tipo === 'hallazgo' ? cola.filter((x) => x.tipo === 'seguimiento' && x.hallazgo === it.id) : [];
    if (!confirm('¿Borrar "' + it._txt + '"?' + (segs.length ? ' También ' + segs.length + ' seguimiento(s) suyos.' : '') + ' No se enviará.')) return;
    const fuera = [it].concat(segs);
    fuera.forEach((x) => (x._fotos || []).forEach(idbBorrar));
    cola = cola.filter((x) => !fuera.includes(x));
    guardar(K.cola, cola);
    if (esCoord()) pintarHallazgos();
    pintarEnvios(); pintarEstado();
  });
  $('btn-enviar').addEventListener('click', () => {
    if (!cola.length) return avisar('No hay nada por enviar.');
    if (!navigator.onLine) return avisar('Sin señal. Se envía solo cuando haya.');
    enviar(true);
  });
  $('estado-envio').addEventListener('click', () => {
    if (ultimoFallo === 'pin') return pedirPinNuevo();
    if (esOperario()) {
      const err = cola.filter((it) => it._error);
      if (err.length) return alert(err.map((it) => it._txt + ': ' + it._error).join('\n'));
      if (cola.length) { avisar('Enviando ' + cola.length + '…'); enviar(true); } else avisar('Todas sus marcas llegaron al libro.');
      return;
    }
    irA('envios');
    if (cola.length) enviar(true);
  });

  // ---------- Pestañas y menú ----------
  function irA(nombre) {
    document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.dataset.panel !== nombre; });
    document.querySelectorAll('.pestanas button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.ir === nombre)));
    if (nombre === 'envios') pintarEnvios();
    if (nombre === 'equipo') abrirEquipo();
    if (nombre === 'hallazgos') abrirHallazgos();
    window.scrollTo(0, 0);
  }
  document.querySelector('.pestanas').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (b) irA(b.dataset.ir);
  });

  $('btn-menu').addEventListener('click', () => {
    const f = new Date(sesion.actualizado);
    $('menu-info').textContent = sesion.lotes.length + ' lotes, actualizados el ' + f.toLocaleDateString('es-CO') + ' a las ' + f.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }) + '.' +
      (casos ? ' Listado de casos: censo hasta ' + (casos.datos.censoHasta || '—') + ', descargado ' + new Date(casos.hora).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + '.' : ' Sin listado de casos todavía.');
    $('menu').showModal();
  });
  $('btn-actualizar').addEventListener('click', async () => {
    $('menu').close();
    const r = await actualizarLotes();
    avisar(r === true ? 'Lotes y casos actualizados.' : r);
  });
  $('btn-salir').addEventListener('click', () => {
    if (cola.length) {
      $('menu').close();
      if (ultimoFallo === 'pin') return pedirPinNuevo();
      avisar('Hay ' + cola.length + ' sin enviar. Envíalos antes de salir.'); irA('envios'); return;
    }
    if (!confirm('¿Salir? Para volver a entrar necesitas tu PIN y señal.')) return;
    $('menu').close();
    sesion = null;
    localStorage.removeItem(K.sesion);
    localStorage.removeItem(K.hz);   // v1.20: la copia de mis hallazgos no queda en el teléfono si otro entra
    hz = null;
    mostrarIngreso();
  });

  async function actualizarLotes() {
    if (!navigator.onLine) return 'Sin señal. Intenta en el campamento.';
    try {
      const r = await pedir(urlPuente() + '?action=captura&pin=' + encodeURIComponent(sesion.pin));
      if (!r.ok) { ultimoFallo = 'pin'; pintarEstado(); return 'Tu PIN ya no sirve. Toca la franja roja para escribir el nuevo.'; }
      Object.assign(sesion, { lider: r.lider, lotes: r.lotes || sesion.lotes, labores: r.labores || sesion.labores, pcSiembraDesde: r.pcSiembraDesde || sesion.pcSiembraDesde || 0,
        estados: r.estados || sesion.estados, tipos: r.tipos || sesion.tipos, actualizado: Date.now() });
      guardar(K.sesion, sesion);
      pintarCabecera();
      fl.lotes = fl.lotes.filter((id) => lotePorId(id));
      if (fl.proyecto && !proyectos().includes(fl.proyecto)) fl.proyecto = '';
      pintarLabor(); pintarDetalle(); pintarNovedad();
      await cargarCasos();
      return true;
    } catch (e) {
      return 'No hubo respuesta. Intenta de nuevo.';
    }
  }

  // =====================================================================
  // ---------- v1.20: MIS HALLAZGOS (solo coordinador) ----------
  // Se guardan en un libro APARTE (puente v2.30 + hallazgos.gs); nada va a RENDIMIENTO_SEMANAL.
  // Las fotos esperan en IndexedDB (no caben en localStorage) y se mandan con su hallazgo, uno por uno.
  const HZ_TIPOS = ['PC', 'Strategus', 'Plaga', 'Calidad de la labor', 'Personal', 'Seguridad', 'Otro'];
  const HZ_ESTADOS = ['Abierto', 'En proceso', 'Cerrado'];
  const HZ_ICONO = { 'Abierto': '🔴', 'En proceso': '🟡', 'Cerrado': '🟢' };
  const HZ_MAX_FOTOS = 3;
  let hz = leer(K.hz, null);          // {hora, datos:[...], libro}
  let enviandoH = false;
  let hzFiltro = 'abiertos';
  const nh = { tipo: '', fotos: [], gps: null };              // formulario nuevo
  const sg = { id: '', estado: '', fotos: [] };               // ventana de seguimiento

  function esH(it) { return !!it && ['hallazgo', 'seguimiento', 'verificacion', 'corregido'].includes(it.tipo); }   // v1.21: van por accion=hallazgo

  // --- fotos en el teléfono (IndexedDB) ---
  let idbP = null;
  function idb() {
    if (!idbP) idbP = new Promise((ok, mal) => {
      const r = indexedDB.open('sanidad_fotos', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('f');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { idbP = null; mal(r.error); };
    });
    return idbP;
  }
  async function idbOp(modo, fn) {
    const db = await idb();
    return new Promise((ok, mal) => {
      const tx = db.transaction('f', modo);
      const req = fn(tx.objectStore('f'));
      tx.oncomplete = () => ok(req ? req.result : undefined);
      tx.onerror = () => mal(tx.error);
      tx.onabort = () => mal(tx.error);
    });
  }
  function idbGuardar(k, v) { return idbOp('readwrite', (st) => st.put(v, k)); }
  function idbLeer(k) { return idbOp('readonly', (st) => st.get(k)).catch(() => null); }
  function idbBorrar(k) { return idbOp('readwrite', (st) => st.delete(k)).catch(() => {}); }

  // foto liviana: lado mayor 1280 px, JPEG 60 % (unos 150-250 KB)
  async function comprimir(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.6);
    } finally { URL.revokeObjectURL(url); }
  }
  async function agregarFotos(input, lista, cont) {
    const files = [...(input.files || [])];
    input.value = '';
    for (const f of files) {
      if (lista.length >= HZ_MAX_FOTOS) { avisar('Máximo ' + HZ_MAX_FOTOS + ' fotos.'); break; }
      try { lista.push(await comprimir(f)); } catch (e) { avisar('No se pudo leer esa foto.'); }
    }
    pintarMinis(lista, cont);
  }
  function pintarMinis(lista, cont) {
    cont.innerHTML = '';
    lista.forEach((src, i) => {
      const d = el('div', { class: 'hz-mini' });
      d.appendChild(el('img', { src: src, alt: 'Foto ' + (i + 1) }));
      d.appendChild(el('button', { type: 'button', 'data-i': String(i), 'aria-label': 'Quitar foto ' + (i + 1), text: '×' }));
      cont.appendChild(d);
    });
  }
  async function guardarFotos(uidItem, lista) {
    const llaves = [];
    for (let i = 0; i < lista.length; i++) { const k = uidItem + '_' + i; await idbGuardar(k, lista[i]); llaves.push(k); }
    return llaves;
  }

  // --- utilidades ---
  function ahoraIso(fecha) {
    const d = new Date();
    const hhmm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    return (fecha || hoy()) + 'T' + (fecha && fecha !== hoy() ? '12:00' : hhmm);
  }
  function idHallazgo() {
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    return 'H-' + String(d.getFullYear()).slice(2) + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) +
      '-' + Math.random().toString(36).slice(2, 4).toUpperCase();
  }
  function fechaHora(iso) {
    if (!iso) return '';
    const [f, h] = String(iso).split('T');
    return fechaCorta(f) + (h ? ' ' + h.slice(0, 5) : '');
  }
  function diasVencido(o) { return o.limite && o.estado !== 'Cerrado' ? diasAtras(o.limite) : null; }   // >0 vencido, 0 hoy
  function lugar(o) {
    const l = o.lote ? lotePorId(o.lote) : null;
    const t = l ? proyectoCorto(l.proyecto) + ' · lote ' + loteCorto(l.lote) : (o.lote ? String(o.lote) : (o.proyecto ? proyectoCorto(o.proyecto) : 'Sin lote'));
    return t + (o.linea ? ' · L' + o.linea : '') + (o.palma ? ' P' + o.palma : '');
  }

  // une lo del libro con lo que está en el teléfono sin enviar
  function aplicar(datos, it, pend) {
    if (it.tipo === 'hallazgo') {
      if (datos.some((o) => o.id === it.id)) return;
      datos.unshift({ id: it.id, fecha: it.fecha, proyecto: it.proyecto || '', lote: it.lote || '', linea: it.linea || '', palma: it.palma || '',
        tipo: it.tipoHallazgo, descripcion: it.descripcion, responsable: it.responsable || '', limite: it.limite || '', estado: 'Abierto',
        ultFecha: '', ultNota: '', fotos: [], nLocal: (it._fotos || []).length,
        gps: it.gps ? it.gps.lat.toFixed(6) + ',' + it.gps.lon.toFixed(6) : '', seg: [], pend: pend });
    } else {
      const o = datos.find((x) => x.id === it.hallazgo); if (!o) return;
      if (o.seg.some((s) => s.uid === it.uid)) return;
      o.seg.push({ uid: it.uid, fecha: it.fecha, estado: it.estado, nota: it.nota, limite: it.limite || '', fotos: [], nLocal: (it._fotos || []).length, pend: pend });
      if (!o.ultFecha || it.fecha >= o.ultFecha) { if (it.estado) o.estado = it.estado; o.ultFecha = it.fecha; o.ultNota = it.nota; }
      if (it.limite) o.limite = it.limite;
      if (pend) o.pendSeg = true;
    }
  }
  function vista() {
    const datos = (hz && hz.datos ? hz.datos : []).map((o) => Object.assign({}, o, { seg: (o.seg || []).slice() }));
    cola.filter((it) => it.tipo === 'hallazgo' || it.tipo === 'seguimiento').forEach((it) => aplicar(datos, it, true));
    return datos;
  }

  // --- leer del libro ---
  async function cargarHallazgos() {
    if (!esCoord()) return;
    if (!navigator.onLine) { $('hz-estado').textContent = 'Sin señal: se muestra lo guardado en el teléfono.'; pintarHallazgos(); return; }
    $('hz-estado').textContent = 'Actualizando…';
    try {
      const r = await pedir(urlPuente() + '?action=hallazgos&pin=' + encodeURIComponent(sesion.pin), null, 40000);
      if (!r.ok) { $('hz-estado').textContent = r.error || 'No se pudo leer el libro de hallazgos.'; return; }
      hz = { hora: Date.now(), datos: r.hallazgos || [], libro: r.libro || '', recorrido: r.recorrido || null, verificadas: r.verificadas || [], destinatarios: r.destinatarios || [] };
      guardar(K.hz, hz);
      $('hz-estado').textContent = '';
    } catch (e) {
      $('hz-estado').textContent = 'El libro no respondió. Se muestra lo guardado en el teléfono.';
    }
    pintarHallazgos();
  }
  function abrirHallazgos() {
    pintarHallazgos();
    if (!hz || Date.now() - hz.hora > 5 * 60 * 1000) cargarHallazgos();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // que Chrome no borre las fotos pendientes
  }
  $('hz-cargar').addEventListener('click', () => cargarHallazgos());

  // --- lista ---
  function pintarHallazgos() {
    if (!esCoord()) return;
    pintarRecorrido();
    const todos = vista();
    const abiertos = todos.filter((o) => o.estado !== 'Cerrado');
    const venc = abiertos.filter((o) => diasVencido(o) > 0);
    $('hz-resumen').textContent = '🔴 ' + abiertos.filter((o) => o.estado === 'Abierto').length + ' abiertos · 🟡 ' +
      abiertos.filter((o) => o.estado === 'En proceso').length + ' en proceso · ⏰ ' + venc.length + ' vencidos';
    const q = $('hz-buscar').value.trim().toLowerCase();
    let lista = hzFiltro === 'abiertos' ? abiertos : hzFiltro === 'vencidos' ? venc : hzFiltro === 'cerrados' ? todos.filter((o) => o.estado === 'Cerrado') : todos;
    if (q) lista = lista.filter((o) => (o.id + ' ' + lugar(o) + ' ' + o.tipo + ' ' + o.descripcion + ' ' + o.responsable + ' ' + o.ultNota).toLowerCase().includes(q));
    lista = lista.slice().sort((a, b) => {
      if (hzFiltro === 'cerrados') return String(b.ultFecha || b.fecha).localeCompare(String(a.ultFecha || a.fecha));
      const va = diasVencido(a), vb = diasVencido(b);
      if ((va > 0) !== (vb > 0)) return va > 0 ? -1 : 1;
      if (va > 0 && vb > 0 && va !== vb) return vb - va;
      return String(b.fecha).localeCompare(String(a.fecha));
    });
    const c = $('hz-lista');
    c.innerHTML = '';
    if (!lista.length) c.appendChild(el('p', { class: 'nota', text: todos.length ? 'No hay hallazgos con ese filtro.' : 'Todavía no hay hallazgos. Toque "＋ Nuevo hallazgo".' }));
    lista.forEach((o) => c.appendChild(tarjeta(o)));
    const dl = $('hz-resp-lista');
    dl.innerHTML = '';
    [...new Set(todos.map((o) => o.responsable).filter(Boolean))].sort().forEach((r) => dl.appendChild(el('option', { value: r })));
    const a = $('hz-libro');
    a.hidden = !(hz && hz.libro); if (hz && hz.libro) a.href = hz.libro;
  }
  function tarjeta(o) {
    const dv = diasVencido(o);
    const cls = 'hz-card' + (o.estado === 'En proceso' ? ' hz-proceso' : o.estado === 'Cerrado' ? ' hz-cerrado' : '') + (dv > 0 ? ' hz-vencido' : '');
    const card = el('article', { class: cls });
    const dias = diasAtras(String(o.fecha).slice(0, 10));
    let h = '<div class="hz-cab"><b>' + esc(o.tipo || 'Otro') + '</b><span class="hz-tag">' + esc(o.id) + '</span>' +
      (o.pend || o.pendSeg ? '<span class="hz-tag pend">⏳ por enviar</span>' : '') +
      '<span class="hz-est">' + (HZ_ICONO[o.estado] || '') + ' ' + esc(o.estado) + '</span></div>' +
      '<p class="hz-lugar">' + esc(lugar(o)) + ' · ' + esc(fechaHora(o.fecha)) + (o.estado !== 'Cerrado' && dias > 0 ? ' · hace ' + dias + ' d' : '') + '</p>' +
      '<p class="hz-desc">' + esc(o.descripcion) + '</p>';
    const meta = [];
    if (o.responsable) meta.push('👤 ' + esc(o.responsable));
    if (o.limite) meta.push('📅 para ' + esc(fechaCorta(o.limite)) + (dv > 0 ? ' <span class="hz-tag venc">vencido hace ' + dv + ' d</span>' : dv === 0 ? ' <span class="hz-tag venc">vence hoy</span>' : ''));
    if (o.estado === 'Cerrado' && o.cerrado) meta.push('cerrado el ' + esc(fechaCorta(o.cerrado)));
    if (meta.length) h += '<p class="hz-meta">' + meta.join(' · ') + '</p>';
    if (o.ultNota) h += '<p class="hz-ult">Último seguimiento ' + esc(fechaHora(o.ultFecha)) + ': ' + esc(o.ultNota) + '</p>';
    if (o.seg.length) {
      h += '<details class="hz-hist"><summary>Historial (' + o.seg.length + ')</summary><ol>' + o.seg.map((s) =>
        '<li><b>' + esc(fechaHora(s.fecha)) + '</b>' + (s.estado ? ' · ' + (HZ_ICONO[s.estado] || '') + ' ' + esc(s.estado) : '') +
        (s.limite ? ' · nueva fecha ' + esc(fechaCorta(s.limite)) : '') + (s.pend ? ' · ⏳' : '') + '<br>' + esc(s.nota || '') +
        fotosHtml(s) + '</li>').join('') + '</ol></details>';
    }
    h += '<div class="hz-acc">' + (o.pend ? '' : '<button type="button" class="btn-sec" data-seg="' + esc(o.id) + '">Seguimiento</button>') + fotosHtml(o);
    const g = /^(-?\d+\.\d+),(-?\d+\.\d+)/.exec(o.gps || '');
    if (g) h += '<a href="https://www.google.com/maps?q=' + g[1] + ',' + g[2] + '" target="_blank" rel="noopener">📍 Ver en el mapa</a>';
    h += '</div>';
    card.innerHTML = h;
    return card;
  }
  function fotosHtml(o) {
    const f = (o.fotos || []).map((u, i) => '<a href="' + esc(u) + '" target="_blank" rel="noopener">📷 ' + (i + 1) + '</a>').join(' ');
    return f ? ' ' + f : (o.nLocal ? ' <span class="hz-tag">📷 ' + o.nLocal + ' en el teléfono</span>' : '');
  }
  $('hz-filtros').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    hzFiltro = b.dataset.f;
    [...$('hz-filtros').children].forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    pintarHallazgos();
  });
  $('hz-buscar').addEventListener('input', pintarHallazgos);
  $('hz-lista').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-seg]'); if (b) abrirSeguimiento(b.dataset.seg);
  });

  // --- nuevo hallazgo ---
  function abrirFormHz() {
    $('hz-form').hidden = false; $('hz-nuevo-btn').hidden = true;
    $('hz-fecha').value = hoy(); $('hz-fecha').max = hoy();
    $('hz-limite').min = hoy();
    const ct = $('hz-tipos'); ct.innerHTML = '';
    HZ_TIPOS.forEach((t) => ct.appendChild(el('button', { type: 'button', 'data-t': t, 'aria-pressed': String(nh.tipo === t), text: t })));
    const sp = $('hz-proyecto');
    if (sp.options.length <= 1) proyectos().forEach((p) => sp.appendChild(el('option', { value: p, text: proyectoCorto(p) })));
    lotesHz();
    const sd = $('hz-dest'); sd.innerHTML = '<option value="">Elija la persona</option>';
    ((hz && hz.destinatarios) || []).forEach((n) => sd.appendChild(el('option', { value: n, text: n })));
    if (nh.ctx) {                                    // v1.21: viene del recorrido, ya lleno
      $('hz-proyecto').value = nh.ctx.proyecto; lotesHz(); $('hz-lote').value = nh.ctx.lote;
      $('hz-linea').value = nh.ctx.l || ''; $('hz-palma').value = nh.ctx.p || '';
      $('hz-resp').value = nh.ctx.dest || nh.ctx.op || '';
      if (nh.ctx.dest) { if (![...sd.options].some((o) => o.value === nh.ctx.dest)) sd.appendChild(el('option', { value: nh.ctx.dest, text: nh.ctx.dest })); sd.value = nh.ctx.dest; }
      if (!nh.tipo) nh.tipo = 'Calidad de la labor';
      [...$('hz-tipos').children].forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.t === nh.tipo)));
      $('hz-form').querySelector('.hz-form-tit').textContent = 'Hallazgo · ' + lugar({ lote: nh.ctx.lote, linea: nh.ctx.l, palma: nh.ctx.p });
    } else $('hz-form').querySelector('.hz-form-tit').textContent = 'Nuevo hallazgo';
    $('hz-compartir').checked = false; $('hz-dest-campo').hidden = true;
    $('hz-error').textContent = '';
    // si ya tiene permiso de ubicación, la toma sola
    if (!nh.gps && navigator.permissions) navigator.permissions.query({ name: 'geolocation' }).then((p) => { if (p.state === 'granted') tomarGps(); }).catch(() => {});
    $('hz-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function cerrarFormHz() {
    $('hz-form').hidden = true; $('hz-nuevo-btn').hidden = false;
    nh.tipo = ''; nh.fotos = []; nh.gps = null; nh.ctx = null;
    ['hz-desc', 'hz-resp', 'hz-linea', 'hz-palma', 'hz-limite'].forEach((id) => { $(id).value = ''; });
    $('hz-compartir').checked = false; $('hz-dest-campo').hidden = true;
    $('hz-proyecto').value = ''; lotesHz();
    pintarMinis(nh.fotos, $('hz-miniaturas'));
    $('hz-gps-txt').textContent = 'Sin ubicación'; $('hz-gps-txt').classList.remove('ok');
  }
  function lotesHz() {
    const p = $('hz-proyecto').value, sl = $('hz-lote');
    sl.innerHTML = '<option value="">Ninguno</option>';
    sl.disabled = !p;
    if (p) lotesDe(p).forEach((l) => sl.appendChild(el('option', { value: l.id, text: 'Lote ' + loteCorto(l.lote) })));
  }
  function tomarGps() {
    if (!('geolocation' in navigator)) { $('hz-gps-txt').textContent = 'Este teléfono no tiene GPS para la app.'; return; }
    $('hz-gps-txt').textContent = 'Buscando… (al aire libre tarda menos)'; $('hz-gps-txt').classList.remove('ok');
    navigator.geolocation.getCurrentPosition((p) => {
      nh.gps = { lat: p.coords.latitude, lon: p.coords.longitude, prec: p.coords.accuracy };
      $('hz-gps-txt').textContent = '📍 Ubicación tomada (±' + Math.round(p.coords.accuracy) + ' m)'; $('hz-gps-txt').classList.add('ok');
    }, (e) => {
      $('hz-gps-txt').textContent = e.code === 1 ? 'Sin permiso de ubicación. Actívelo en Chrome y toque otra vez.' : 'No se pudo leer el GPS. Toque otra vez.';
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  }
  $('hz-nuevo-btn').addEventListener('click', abrirFormHz);
  $('hz-cancelar').addEventListener('click', () => {
    if (($('hz-desc').value.trim() || nh.fotos.length) && !confirm('¿Descartar este hallazgo?')) return;
    cerrarFormHz();
  });
  $('hz-proyecto').addEventListener('change', lotesHz);
  $('hz-compartir').addEventListener('change', () => {
    $('hz-dest-campo').hidden = !$('hz-compartir').checked;
    if ($('hz-compartir').checked && !$('hz-dest').value) {
      const r = $('hz-resp').value.trim().toLowerCase();
      const o = [...$('hz-dest').options].find((x) => x.value && x.value.toLowerCase() === r);
      if (o) $('hz-dest').value = o.value;
    }
  });
  $('hz-gps-btn').addEventListener('click', tomarGps);
  $('hz-tipos').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    nh.tipo = b.dataset.t;
    [...$('hz-tipos').children].forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.t === nh.tipo)));
  });
  $('hz-foto').addEventListener('change', (ev) => agregarFotos(ev.target, nh.fotos, $('hz-miniaturas')));
  $('hz-miniaturas').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-i]'); if (!b) return;
    nh.fotos.splice(Number(b.dataset.i), 1); pintarMinis(nh.fotos, $('hz-miniaturas'));
  });
  $('hz-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('hz-error'); err.textContent = '';
    const fecha = $('hz-fecha').value, desc = $('hz-desc').value.trim(), limite = $('hz-limite').value;
    if (!fecha) return (err.textContent = 'Falta la fecha.');
    if (fecha > hoy()) return (err.textContent = 'La fecha no puede ser después de hoy.');
    if (!nh.tipo) return (err.textContent = 'Elija el tipo.');
    if (!desc) { $('hz-desc').focus(); return (err.textContent = 'Escriba qué encontró.'); }
    if (limite && limite < fecha) return (err.textContent = 'La fecha límite no puede ser antes del hallazgo.');
    const loteId = $('hz-lote').value, l = loteId ? lotePorId(loteId) : null;
    const it = { uid: uid(), tipo: 'hallazgo', id: idHallazgo(), fecha: ahoraIso(fecha), proyecto: $('hz-proyecto').value, lote: loteId,
      linea: $('hz-linea').value.trim(), palma: $('hz-palma').value.trim(), tipoHallazgo: nh.tipo, descripcion: desc,
      responsable: $('hz-resp').value.trim(), limite: limite, gps: nh.gps,
      compartir: $('hz-compartir').checked, destinatario: $('hz-compartir').checked ? $('hz-dest').value : '' };
    if (it.compartir && !it.destinatario) return (err.textContent = 'Elija a quién le envía el hallazgo, o quite "Enviar al operario".');
    const ok = await confirmar('Hallazgo, ' + fechaCorta(fecha), ['<b>' + esc(nh.tipo) + '</b> · ' + esc(lugar(it)) + '<br>' + esc(desc) +
      (it.responsable ? '<br>👤 ' + esc(it.responsable) : '') + (limite ? '<br>📅 para ' + esc(fechaCorta(limite)) : '') +
      '<br>' + (nh.gps ? '📍 con ubicación' : 'sin ubicación') + ' · 📷 ' + nh.fotos.length +
      (it.compartir ? '<br>📲 Se le envía a <b>' + esc(it.destinatario) + '</b>' : '<br>🔒 Solo usted lo ve')], []);
    if (!ok) return;
    try { it._fotos = await guardarFotos(it.uid, nh.fotos); } catch (e) { return (err.textContent = 'El teléfono no pudo guardar las fotos. Quite alguna e intente otra vez.'); }
    it._txt = 'Hallazgo: ' + nh.tipo + ' · ' + lugar(it);
    it._sub = fechaCorta(fecha) + ', ' + desc.slice(0, 60) + (it._fotos.length ? ' · 📷 ' + it._fotos.length : '');
    it._creado = Date.now();
    cola.push(it);
    if (!guardar(K.cola, cola)) { cola.pop(); it._fotos.forEach(idbBorrar); return; }
    if (nh.ctx) marcarPalmas(nh.ctx.parada, [{ l: nh.ctx.l, p: nh.ctx.p, op: nh.ctx.op, lab: nh.ctx.lab, res: 'Hallazgo', id: it.id }]);   // v1.21
    const vuelve = nh.ctx && nh.ctx.parada;
    cerrarFormHz();
    pintarHallazgos(); pintarEstado();
    avisar('Hallazgo guardado' + (it.compartir ? ' y se enviará a ' + it.destinatario : '') + '.');
    if (vuelve) { const c = document.querySelector('[data-parada="' + vuelve + '"]'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    enviar();
  });

  // --- seguimiento ---
  function abrirSeguimiento(id) {
    const o = vista().find((x) => x.id === id); if (!o) return;
    sg.id = id; sg.estado = o.estado === 'Abierto' ? 'En proceso' : o.estado; sg.fotos = [];
    $('hz-seg-tit').textContent = 'Seguimiento · ' + (o.tipo || '');
    $('hz-seg-sub').textContent = lugar(o) + ' — ' + String(o.descripcion).slice(0, 120);
    const ce = $('hz-seg-estados'); ce.innerHTML = '';
    HZ_ESTADOS.forEach((e) => ce.appendChild(el('button', { type: 'button', 'data-e': e, 'aria-pressed': String(sg.estado === e), text: HZ_ICONO[e] + ' ' + e })));
    $('hz-seg-nota').value = ''; $('hz-seg-limite').value = ''; $('hz-seg-limite').min = hoy();
    $('hz-seg-error').textContent = '';
    pintarMinis(sg.fotos, $('hz-seg-miniaturas'));
    $('hz-seg').showModal();
  }
  $('hz-seg-estados').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    sg.estado = b.dataset.e;
    [...$('hz-seg-estados').children].forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.e === sg.estado)));
  });
  $('hz-seg-foto').addEventListener('change', (ev) => agregarFotos(ev.target, sg.fotos, $('hz-seg-miniaturas')));
  $('hz-seg-miniaturas').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-i]'); if (!b) return;
    sg.fotos.splice(Number(b.dataset.i), 1); pintarMinis(sg.fotos, $('hz-seg-miniaturas'));
  });
  $('hz-seg-cancelar').addEventListener('click', () => $('hz-seg').close());
  $('hz-seg-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('hz-seg-error'); err.textContent = '';
    const nota = $('hz-seg-nota').value.trim();
    if (!sg.estado) return (err.textContent = 'Elija el estado.');
    if (!nota) { $('hz-seg-nota').focus(); return (err.textContent = 'Escriba qué encontró hoy.'); }
    const it = { uid: uid(), tipo: 'seguimiento', hallazgo: sg.id, fecha: ahoraIso(), estado: sg.estado, nota: nota, limite: $('hz-seg-limite').value };
    try { it._fotos = await guardarFotos(it.uid, sg.fotos); } catch (e) { return (err.textContent = 'El teléfono no pudo guardar las fotos.'); }
    it._txt = 'Seguimiento ' + sg.id + ': ' + sg.estado;
    it._sub = fechaCorta(hoy()) + ', ' + nota.slice(0, 60) + (it._fotos.length ? ' · 📷 ' + it._fotos.length : '');
    it._creado = Date.now();
    cola.push(it);
    if (!guardar(K.cola, cola)) { cola.pop(); it._fotos.forEach(idbBorrar); return; }
    $('hz-seg').close();
    pintarHallazgos(); pintarEstado();
    avisar(sg.estado === 'Cerrado' ? 'Hallazgo cerrado.' : 'Seguimiento guardado.');
    enviar();
  });

  // --- envío: uno por uno, con sus fotos ---
  async function enviarH(forzar) {
    if (enviandoH || !sesion || !urlPuente() || !navigator.onLine) return;
    if (forzar) cola.forEach((it) => { if (esH(it)) delete it._error; });
    const pend = cola.filter((it) => esH(it) && !it._error && (esCoord() || it.tipo === 'corregido'));
    if (!pend.length) return;
    enviandoH = true; pintarEstado();
    let llegaron = 0;
    try {
      for (const it of pend) {
        if (!cola.includes(it)) continue;   // lo borraron mientras tanto
        const fotos = [];
        for (const k of (it._fotos || [])) { const f = await idbLeer(k); if (f) fotos.push(f); }
        let r;
        try {
          r = await pedir(urlPuente(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ pin: sesion.pin, accion: 'hallazgo', item: Object.assign(limpio(it), { fotos: fotos }) }) }, 120000);
        } catch (e) { ultimoFallo = 'sin-senal'; break; }
        if (!r.ok) {
          if (/pin/i.test(r.error || '')) { ultimoFallo = 'pin'; break; }
          if (r.reintentar) continue;        // seguimiento cuyo hallazgo aún no llegó: va en la próxima vuelta
          it._error = r.error || 'El libro no aceptó este envío';
          guardar(K.cola, cola);
          continue;
        }
        cola = cola.filter((x) => x !== it);
        if (hz && hz.datos && (it.tipo === 'hallazgo' || it.tipo === 'seguimiento')) { aplicar(hz.datos, it, false); guardar(K.hz, hz); }   // se ve enseguida aunque no haya recargado
        if (hz && it.tipo === 'verificacion') { (it.palmas || []).forEach((x) => (hz.verificadas = hz.verificadas || []).push({ parada: it.parada, l: String(x.l), p: String(x.p), op: x.op, res: x.res, id: x.id || '' })); guardar(K.hz, hz); }
        if (it.tipo === 'corregido' && misHz) { const o = misHz.datos.find((x) => x.id === it.hallazgo); if (o) { o.respuesta = 'Enviada'; o.estado = o.estado === 'Cerrado' ? o.estado : 'En proceso'; } guardar(K.hzMio, misHz); }
        enviados = [{ uid: it.uid, tipo: it.tipo, fecha: it.fecha, _txt: it._txt, _sub: it._sub, _enviado: Date.now() }].concat(enviados).slice(0, MAX_ENVIADOS);
        guardar(K.cola, cola); guardar(K.enviados, enviados);
        for (const k of (it._fotos || [])) await idbBorrar(k);
        llegaron++;
      }
    } finally {
      enviandoH = false;
      pintarEstado(); pintarEnvios();
      if (llegaron) {
        if (forzar) avisar(llegaron === 1 ? '1 envío llegó al libro de hallazgos.' : llegaron + ' envíos llegaron al libro de hallazgos.');
        if (esCoord()) { if (!$('hz-lista').closest('.panel').hidden) cargarHallazgos(); else pintarHallazgos(); } else pintarMisHz();
        // si quedó un seguimiento esperando a su hallazgo, otra vuelta
        if (cola.some((it) => it.tipo === 'seguimiento' && !it._error)) setTimeout(() => enviarH(), 1500);
      }
    }
  }

  // =====================================================================
  // ---------- v1.21: RECORRIDO DE VERIFICACIÓN (coordinador) ----------
  // hz.recorrido = {fecha, generado, paradas:[{orden, proyecto, lote, lineas:'L75-L78', min, acum, alertas, labores:[{motivo, operario, dest}],
  //                palmas:[{l, p, op, dest, lab, que, alerta}]}]}; hz.verificadas = [{parada, l, p, op, res, id}] (ya en el libro).
  const RC_HORAS = 4;
  const RC_ICONO = { 'Conforme': '✓', 'Hallazgo': '✗', 'No encontrada': '?' };
  function claveV(parada, l, p, op) { return parada + '|' + l + '|' + p + '|' + String(op || '').toLowerCase(); }
  function marcasRecorrido() {
    const m = {};
    ((hz && hz.verificadas) || []).forEach((v) => { m[claveV(v.parada, v.l, v.p, v.op)] = v.res; });
    cola.filter((it) => it.tipo === 'verificacion').forEach((it) => (it.palmas || []).forEach((x) => { m[claveV(it.parada, x.l, x.p, x.op)] = x.res; }));
    return m;
  }
  function idParada(rc, p) { return rc.fecha + '#' + p.orden; }
  function marcarPalmas(parada, palmas) {
    const rc = hz && hz.recorrido; if (!rc || !palmas.length) return;
    const p = rc.paradas.find((x) => idParada(rc, x) === parada); if (!p) return;
    const it = { uid: uid(), tipo: 'verificacion', fecha: rc.fecha, parada: parada, lote: p.lote, palmas: palmas.map((x) => ({ l: x.l, p: x.p, op: x.op, lab: x.lab, res: x.res, id: x.id || '' })),
      _creado: Date.now() };
    const n = palmas.length, r = palmas[0].res;
    it._txt = 'Verificación ' + lugar({ lote: p.lote }) + ' ' + p.lineas;
    it._sub = n === 1 ? 'L' + palmas[0].l + '-P' + palmas[0].p + ': ' + r : n + ' palmas ' + r.toLowerCase();
    cola.push(it);
    if (!guardar(K.cola, cola)) { cola.pop(); return; }
    pintarRecorrido(); pintarEstado();
    enviar();
  }
  function pintarRecorrido() {
    const caja = $('rc'), rc = hz && hz.recorrido;
    if (!rc || !rc.paradas || !rc.paradas.length) {
      $('rc-tit').textContent = 'Recorrido de verificación';
      $('rc-resumen').textContent = 'Todavía no hay recorrido. El computador lo arma después de la descarga de las 3 p. m. para el día siguiente; toque Actualizar en la tarde.';
      $('rc-lista').innerHTML = ''; $('rc-guardar').hidden = true;
      return;
    }
    $('rc-guardar').hidden = false;
    const m = marcasRecorrido();
    const dia = new Date(rc.fecha + 'T12:00').toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
    $('rc-tit').textContent = 'Recorrido del ' + dia;
    let tot = 0, hechas = 0, hzN = 0;
    rc.paradas.forEach((p) => p.palmas.forEach((x) => { tot++; const r = m[claveV(idParada(rc, p), x.l, x.p, x.op)]; if (r) hechas++; if (r === 'Hallazgo') hzN++; }));
    const dentro = rc.paradas.filter((p) => p.acum <= RC_HORAS * 60).length;
    $('rc-resumen').textContent = rc.paradas.length + ' paradas (' + dentro + ' caben en ' + RC_HORAS + ' h) · ' + hechas + ' de ' + tot + ' palmas revisadas · ✗ ' + hzN +
      ' hallazgos. Usted decide en campo cuáles hace.';
    const c = $('rc-lista'); c.innerHTML = '';
    rc.paradas.forEach((p) => {
      const pid = idParada(rc, p);
      const marc = p.palmas.filter((x) => m[claveV(pid, x.l, x.p, x.op)]).length;
      const card = el('article', { class: 'rc-card' + (marc === p.palmas.length && p.palmas.length ? ' rc-hecha' : '') + (p.acum > RC_HORAS * 60 ? ' rc-extra' : ''), 'data-parada': pid });
      let h = '<div class="rc-cab"><span class="rc-num">' + p.orden + '</span><b>' + esc(lugar({ lote: p.lote })) + ' · ' + esc(p.lineas.replace('-', ' a ')) + '</b>' +
        '<span class="rc-min">' + p.min + ' min · ' + Math.floor(p.acum / 60) + ' h ' + String(p.acum % 60).padStart(2, '0') + '</span></div>' +
        '<p class="rc-calles">Entre por la calle de las 2 primeras líneas y salga por la de las 2 últimas.</p>' +
        p.labores.map((l) => '<p class="rc-mot">' + esc(l.motivo) + (l.dest ? ' <span class="hz-tag">📲 ' + esc(l.dest) + '</span>' : '') + '</p>').join('') +
        (p.alertas ? '<p class="rc-alerta">⚠ ' + p.alertas + ' cirugías sin respaldo en censo: revíselas primero</p>' : '') +
        '<details class="rc-det"' + (marc && marc < p.palmas.length ? ' open' : '') + '><summary>Palmas (' + marc + ' de ' + p.palmas.length + ' revisadas)</summary><ol class="rc-palmas">' +
        p.palmas.map((x, i) => {
          const r = m[claveV(pid, x.l, x.p, x.op)] || '';
          return '<li class="rc-palma' + (r ? ' r-' + (r === 'Conforme' ? 'ok' : r === 'Hallazgo' ? 'hz' : 'nf') : '') + (x.alerta ? ' rc-sosp' : '') + '">' +
            '<div class="rc-pt"><b>L' + x.l + '-P' + x.p + '</b> ' + esc(x.que) + '<br><small>' + esc(x.op) + (x.alerta ? ' · ⚠ ' + esc(x.alerta) : '') + '</small></div>' +
            '<div class="rc-bt">' + ['Conforme', 'Hallazgo', 'No encontrada'].map((res) =>
              '<button type="button" data-i="' + i + '" data-r="' + res + '" aria-pressed="' + String(r === res) + '" title="' + res + '">' + RC_ICONO[res] + '</button>').join('') + '</div></li>';
        }).join('') + '</ol>' +
        '<div class="rc-acc"><button type="button" class="btn-sec" data-todo="1">✓ Lo que falta, conforme</button>' +
        '<button type="button" class="btn-sec" data-nuevo="1">＋ Otro hallazgo en el bloque</button></div></details>' +
        '<div class="rc-acc"><button type="button" class="btn-sec" data-plano="1">🗺 Plano y 📍</button></div>';
      card.innerHTML = h;
      c.appendChild(card);
    });
  }
  $('rc-lista').addEventListener('click', (ev) => {
    const card = ev.target.closest('[data-parada]'); if (!card) return;
    const rc = hz && hz.recorrido; const pid = card.dataset.parada;
    const p = rc && rc.paradas.find((x) => idParada(rc, x) === pid); if (!p) return;
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.plano) { abrirMapa(p.proyecto, p.lote); return; }
    const base = { parada: pid, proyecto: p.proyecto, lote: p.lote };
    if (b.dataset.nuevo) {
      const l0 = p.labores[0] || {};
      nh.ctx = Object.assign(base, { l: '', p: '', op: l0.operario || '', dest: l0.dest || '', lab: '' });
      abrirFormHz(); return;
    }
    if (b.dataset.todo) {
      const m = marcasRecorrido();
      const faltan = p.palmas.filter((x) => !m[claveV(pid, x.l, x.p, x.op)]);
      if (!faltan.length) { avisar('Ya están todas revisadas.'); return; }
      if (!confirm('¿Marcar como conformes las ' + faltan.length + ' palmas que faltan de esta parada?')) return;
      marcarPalmas(pid, faltan.map((x) => Object.assign({}, x, { res: 'Conforme' })));
      avisar(faltan.length + ' palmas conformes.');
      return;
    }
    if (b.dataset.r) {
      const x = p.palmas[Number(b.dataset.i)]; if (!x) return;
      if (b.dataset.r === 'Hallazgo') { nh.ctx = Object.assign(base, { l: x.l, p: x.p, op: x.op, dest: x.dest || '', lab: x.lab }); abrirFormHz(); return; }
      marcarPalmas(pid, [Object.assign({}, x, { res: b.dataset.r })]);
    }
  });
  $('rc-guardar').addEventListener('click', async () => {
    const rc = hz && hz.recorrido; if (!rc) return;
    if (!navigator.onLine) { avisar('Sin señal: guarde los planos cuando tenga wifi.'); return; }
    const btn = $('rc-guardar');
    await indicePlanos();
    try { await cargarLeaflet(); } catch (e) { /* lo reintenta al abrir el plano */ }
    const claves = [...new Set(rc.paradas.map((p) => planoDeLote(p.lote)).filter(Boolean))];
    const sin = [...new Set(rc.paradas.filter((p) => !planoDeLote(p.lote)).map((p) => lugar({ lote: p.lote })))];
    if (!claves.length) { avisar('Los lotes de este recorrido todavía no tienen plano en la app.'); return; }
    for (let i = 0; i < claves.length; i++) {
      btn.disabled = true; btn.textContent = '⬇ ' + (i + 1) + ' de ' + claves.length + '…';
      await guardarPlano(claves[i], btn);
    }
    btn.disabled = false; btn.textContent = '✓ Planos guardados';
    avisar(claves.length + ' planos listos sin señal' + (sin.length ? '. Sin plano todavía: ' + sin.join(', ') : '') + '.');
  });

  // ---------- v1.21: HALLAZGOS PARA USTED (líderes y operarios) ----------
  let misHz = leer(K.hzMio, null);          // {hora, datos:[{id, fecha, lote, linea, palma, tipo, descripcion, limite, estado, respuesta, foto, notas}]}
  const cr = { id: '', fotos: [] };
  async function cargarMisHz() {
    if (!sesion || esCoord() || !navigator.onLine || !urlPuente()) { pintarMisHz(); return; }
    try {
      const r = await pedir(urlPuente() + '?action=hallazgos&pin=' + encodeURIComponent(sesion.pin), null, 40000);
      if (r && r.ok) { misHz = { hora: Date.now(), datos: r.paraMi || [] }; guardar(K.hzMio, misHz); }
    } catch (e) { /* queda lo guardado */ }
    pintarMisHz();
  }
  function pintarMisHz() {
    const caja = $('mis-hz');
    if (!sesion || esCoord()) { caja.hidden = true; return; }
    const datos = (misHz && misHz.datos) || [];
    const pend = new Set(cola.filter((it) => it.tipo === 'corregido').map((it) => it.hallazgo));
    const abiertos = datos.filter((o) => o.estado !== 'Cerrado');
    caja.hidden = !datos.length;
    if (!datos.length) return;
    $('mis-hz-tit').textContent = abiertos.length ? '🔎 ' + abiertos.length + (abiertos.length === 1 ? ' hallazgo para corregir' : ' hallazgos para corregir') : '🔎 Hallazgos cerrados';
    const c = $('mis-hz-lista'); c.innerHTML = '';
    datos.slice().sort((a, b) => (a.estado === 'Cerrado') - (b.estado === 'Cerrado') || String(b.fecha).localeCompare(String(a.fecha))).forEach((o) => {
      const card = el('article', { class: 'hz-card mio' + (o.estado === 'Cerrado' ? ' hz-cerrado' : o.estado === 'En proceso' ? ' hz-proceso' : '') });
      const dv = o.limite && o.estado !== 'Cerrado' ? diasAtras(o.limite) : null;
      let h = (o.foto ? '<img class="mio-foto" src="' + o.foto + '" alt="Foto del hallazgo">' : '') +
        '<div class="hz-cab"><b>' + esc(o.tipo || 'Hallazgo') + '</b><span class="hz-est">' + (HZ_ICONO[o.estado] || '') + ' ' + esc(o.estado) + '</span></div>' +
        '<p class="hz-lugar">' + esc(lugar(o)) + ' · ' + esc(fechaHora(o.fecha)) + '</p>' +
        '<p class="hz-desc">' + esc(o.descripcion) + '</p>' +
        (o.limite ? '<p class="hz-meta">📅 Para ' + esc(fechaCorta(o.limite)) + (dv > 0 ? ' <span class="hz-tag venc">vencido hace ' + dv + ' d</span>' : dv === 0 ? ' <span class="hz-tag venc">vence hoy</span>' : '') + '</p>' : '') +
        (o.notas || []).slice(-2).map((n) => '<p class="hz-ult">' + esc(fechaHora(n.fecha)) + ': ' + esc(n.nota) + '</p>').join('');
      if (o.estado === 'Cerrado') h += '<p class="mio-ok">🟢 El coordinador lo cerró.</p>';
      else if (pend.has(o.id)) h += '<p class="mio-ok">⏳ Respuesta guardada; se envía cuando haya señal.</p>';
      else if (o.respuesta) h += '<p class="mio-ok">✅ Usted respondió que lo corrigió. El coordinador lo revisa y lo cierra.</p>' +
        '<div class="hz-acc"><button type="button" class="btn-sec" data-corr="' + esc(o.id) + '">Responder otra vez</button></div>';
      else h += '<div class="hz-acc"><button type="button" class="btn-principal" data-corr="' + esc(o.id) + '">✓ Ya lo corregí</button></div>';
      card.innerHTML = h;
      c.appendChild(card);
    });
  }
  $('mis-hz-lista').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-corr]'); if (!b) return;
    const o = ((misHz && misHz.datos) || []).find((x) => x.id === b.dataset.corr); if (!o) return;
    cr.id = o.id; cr.fotos = [];
    $('hz-corr-sub').textContent = lugar(o) + ' — ' + String(o.descripcion).slice(0, 120);
    $('hz-corr-nota').value = ''; $('hz-corr-error').textContent = '';
    pintarMinis(cr.fotos, $('hz-corr-miniaturas'));
    $('hz-corr').showModal();
  });
  $('hz-corr-foto').addEventListener('change', async (ev) => { cr.fotos = []; await agregarFotos(ev.target, cr.fotos, $('hz-corr-miniaturas')); });
  $('hz-corr-miniaturas').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-i]'); if (!b) return;
    cr.fotos.splice(Number(b.dataset.i), 1); pintarMinis(cr.fotos, $('hz-corr-miniaturas'));
  });
  $('hz-corr-cancelar').addEventListener('click', () => $('hz-corr').close());
  $('hz-corr-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const it = { uid: uid(), tipo: 'corregido', hallazgo: cr.id, fecha: ahoraIso(), nota: $('hz-corr-nota').value.trim() };
    try { it._fotos = await guardarFotos(it.uid, cr.fotos.slice(0, 1)); } catch (e) { $('hz-corr-error').textContent = 'El teléfono no pudo guardar la foto.'; return; }
    it._txt = 'Hallazgo ' + cr.id + ': ya lo corregí';
    it._sub = fechaCorta(hoy()) + (it.nota ? ', ' + it.nota.slice(0, 60) : '') + (it._fotos.length ? ' · 📷' : '');
    it._creado = Date.now();
    cola.push(it);
    if (!guardar(K.cola, cola)) { cola.pop(); it._fotos.forEach(idbBorrar); return; }
    $('hz-corr').close();
    pintarMisHz(); pintarEstado();
    avisar('Respuesta guardada. Le llega al coordinador.');
    enviar();
  });

  // ---------- Arranque ----------
  function pintarCabecera() {
    $('lider-nombre').textContent = sesion.lider.nombre;
    $('lider-labor').textContent = esOperario() ? 'Operario · ' + sesion.lider.labor : sesion.lider.labor + (esConsulta() ? ' · solo consulta' : '');
    document.body.classList.toggle('consulta', soloMarca());
    document.body.classList.toggle('operario', esOperario());
    const co = esCoord();
    $('tab-equipo').hidden = !co;
    $('tab-hallazgos').hidden = !co;   // v1.20: solo el coordinador
    document.querySelector('.pestanas').classList.toggle('cuatro', false);
    document.querySelector('.pestanas').classList.toggle('cinco', co);
  }

  // ---------- Vista del coordinador (pestaña Equipo) ----------
  function esCoord() { return !!(sesion && sesion.lider && /coordinador/i.test(sesion.lider.labor + ' ' + sesion.lider.nombre)); }
  let eqCargado = '';
  function nombreLote(id) { const l = lotePorId(id); return l ? proyectoCorto(l.proyecto) + ' · ' + loteCorto(l.lote) : String(id || 'Sin lote'); }
  function abrirEquipo() {
    // v1.16: Proyectos (se guarda en el teléfono; se vuelve a pedir si tiene más de 30 minutos)
    const pg = leer(K.proyectos, null);
    if (pg && pg.datos) pintarProyectos(pg);
    if (!pg || Date.now() - pg.hora > 30 * 60 * 1000) cargarProyectos();
    if (!$('eq-fecha').value) $('eq-fecha').value = hoy();
    if (!$('eq-proy').options.length) {
      $('eq-proy').innerHTML = proyectos().map((p) => '<option value="' + esc(p) + '">' + esc(proyectoCorto(p)) + '</option>').join('');
      llenarEqLotes();
    }
    if (eqCargado !== $('eq-fecha').value) cargarEquipo();
  }
  function llenarEqLotes() {
    $('eq-lote').innerHTML = lotesDe($('eq-proy').value).map((l) => '<option value="' + esc(l.id) + '">' + esc(loteCorto(l.lote)) + '</option>').join('');
  }
  $('eq-proy').addEventListener('change', llenarEqLotes);
  $('eq-fecha').addEventListener('change', cargarEquipo);
  $('eq-cargar').addEventListener('click', cargarEquipo);
  async function cargarEquipo() {
    const box = $('eq-lista'), f = $('eq-fecha').value;
    eqCargado = f;
    if (!navigator.onLine) { box.innerHTML = '<p class="nota">Sin señal. La vista del equipo necesita conexión.</p>'; $('eq-resumen').textContent = ''; eqCargado = ''; return; }
    box.innerHTML = '<p class="nota">Cargando lo que reportó el equipo…</p>';
    try {
      const r = await pedir(urlPuente() + '?action=coord&pin=' + encodeURIComponent(sesion.pin) + '&fecha=' + encodeURIComponent(f.split('-').reverse().join('/')), null, 90000);
      if (!r || !r.ok) { box.innerHTML = '<p class="form-error">' + esc((r && r.error) || 'No se pudo cargar.') + '</p>'; eqCargado = ''; return; }
      const con = r.lideres.filter((l) => l.items.length).length;
      $('eq-resumen').textContent = r.fecha + ' · ' + con + ' con reporte · ' + r.sinReporte + ' sin reporte' + (r.porRevisar ? ' · ' + r.porRevisar + ' por revisar' : '');
      box.innerHTML = '';
      r.lideres.forEach((l) => {
        const c = el('div', { class: 'eq-card' + (l.items.length ? '' : ' eq-vacio') });
        let h = '<div class="eq-cab"><b>' + esc(l.nombre) + '</b><span>' + esc(l.labor || '') + '</span>' +
          '<span class="eq-n">' + (l.items.length ? l.items.length + (l.items.length === 1 ? ' reporte' : ' reportes') : 'Sin reporte') + '</span></div>';
        if (l.palmas) h += '<p class="eq-palmas">✓ ' + l.palmas + (l.palmas === 1 ? ' palma marcada' : ' palmas marcadas') + ' en la app</p>';
        l.items.forEach((it) => {
          h += '<div class="eq-item"><div><b>' + esc(nombreLote(it.lote)) + '</b>' + (it.revisar ? ' <span class="eq-tag">por revisar</span>' : '') +
            (l.labor !== it.labor ? ' <span class="eq-lab">' + esc(it.labor) + '</span>' : '') + '</div>' +
            '<small>' + [it.estado, it.tramo, it.cantidad !== null && it.cantidad !== undefined ? it.cantidad + ' ' + (CANTIDAD[it.labor] || '').toLowerCase() : '', it.palmas ? '✓ ' + it.palmas + (it.palmas === 1 ? ' palma' : ' palmas') : '']
              .filter((x) => x !== '' && x !== undefined).map(esc).join(' · ') + '</small>' +
            (it.obs ? '<small class="eq-obs">' + esc(it.obs) + '</small>' : '') + '</div>';
        });
        c.innerHTML = h;
        box.appendChild(c);
      });
      if (r.operarios && r.operarios.length) {
        const conM = r.operarios.filter((o) => o.total).length;
        box.appendChild(el('h2', { class: 'envios-titulo' }, 'Operarios: palmas marcadas en la app <small>' + conM + ' de ' + r.operarios.length + ' con marcas</small>'));
        r.operarios.forEach((o) => {
          const c = el('div', { class: 'eq-card eq-op' + (o.total ? '' : ' eq-vacio') });
          const pc = o.lotes.filter((L) => L.labor === 'Control PC').reduce((t, L) => t + L.n, 0);
          let h = '<div class="eq-cab"><b>' + esc(o.nombre) + '</b><span>' + esc(o.labor || '') + '</span><span class="eq-n">' +
            (o.total ? o.total + (o.total === 1 ? ' palma' : ' palmas') : 'Sin marcas') + '</span></div>';
          if (pc) h += '<p class="eq-palmas' + (pc >= (r.metaCirugias || 40) ? '' : ' eq-bajo') + '">Control PC: ' + pc + ' de ' + (r.metaCirugias || 40) + ' cirugías (meta)</p>';
          o.lotes.forEach((L) => {
            h += '<div class="eq-item"><div><b>' + esc(nombreLote(L.lote)) + '</b> <span class="eq-lab">' + esc(L.labor) + '</span>' +
              (L.dobles ? ' <span class="eq-tag">' + L.dobles + ' también marcadas por otro</span>' : '') + '</div><small>' +
              [L.n + (L.n === 1 ? ' palma' : ' palmas'), L.tramo ? 'líneas ' + L.tramo : '', L.nuevas ? L.nuevas + ' fuera de lista' : ''].filter(String).map(esc).join(' · ') + '</small></div>';
          });
          c.innerHTML = h;
          box.appendChild(c);
        });
      }
    } catch (e) { box.innerHTML = '<p class="form-error">No hubo respuesta. Intente de nuevo.</p>'; eqCargado = ''; }
  }
  // ---------- v1.16: Proyectos (solo coordinador) ----------
  const pct = (n, d) => d ? (n * 100 / d).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %' : '—';
  async function cargarProyectos() {
    const nota = $('pr-resumen');
    if (!navigator.onLine) { if (!leer(K.proyectos, null)) nota.textContent = 'Sin señal. Proyectos necesita conexión la primera vez.'; return; }
    nota.textContent = 'Actualizando proyectos…';
    try {
      const r = await pedir(urlPuente() + '?action=coord&solo=proyectos&pin=' + encodeURIComponent(sesion.pin), null, 120000);
      if (!r || !r.ok || !r.proyectos) { nota.textContent = (r && r.error) || 'No se pudo cargar Proyectos (¿coordinador.gs v1.7 publicado?).'; return; }
      const pg = { hora: Date.now(), datos: r };
      guardar(K.proyectos, pg);
      pintarProyectos(pg);
    } catch (e) { nota.textContent = 'No hubo respuesta al cargar Proyectos. Toque Actualizar.'; }
  }
  // v1.17: dos tablas (Lotes | Casos activos) con filtro por proyecto, y las tarjetas por proyecto debajo.
  // Strategus activo = detectada en el último censo de plagas y sin control en el SIGAIND. PC activo = último censo enfermo (aunque tenga cirugía).
  let prVista = 'lotes', prFiltro = '', prUlt = null;
  const stAct = (st) => st.palmas - st.sig;
  function pintarProyectos(pg) {
    prUlt = pg;
    const r = pg.datos;
    $('pr-resumen').textContent = 'Censo hasta ' + (r.censoHasta || '—') + ' · controles hasta ' + (r.controlHasta || '—') + ' · actualizado ' +
      new Date(pg.hora).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const grupos = r.proyectos.filter((g) => !prFiltro || g.proyecto === prFiltro);
    // botones: vista y proyecto
    let h = '<div class="pr-vistas" role="tablist">' +
      [['lotes', 'Lotes'], ['casos', 'Casos activos']].map((v) => '<button type="button" class="pr-v' + (prVista === v[0] ? ' on' : '') + '" data-v="' + v[0] + '">' + v[1] + '</button>').join('') +
      '</div><div class="pr-chips">' +
      [''].concat(r.proyectos.map((g) => g.proyecto)).map((p) => '<button type="button" class="pr-chip' + (prFiltro === p ? ' on' : '') + '" data-p="' + esc(p) + '">' +
        (p ? esc(proyectoCorto(p)) : 'Todos') + '</button>').join('') + '</div>';
    const tot = { lotes: 0, has: 0, palmas: 0, pc: 0, st: 0 };
    if (prVista === 'lotes') {
      h += '<div class="pr-scroll"><table class="pr-tabla pr-hoja"><thead><tr><th>Lote</th><th>Has</th><th>Palmas</th><th>Material</th><th>Siembra</th></tr></thead><tbody>';
      grupos.forEach((g) => {
        h += '<tr class="pr-grupo"><td colspan="5">' + esc(proyectoCorto(g.proyecto)) + '</td></tr>';
        g.detalle.forEach((o) => {
          const l = lotePorId(o.id) || {};
          h += '<tr><td>' + esc(loteCorto(o.lote)) + '</td><td>' + num(o.has, 2) + '</td><td>' + num(o.palmas, 0) + '</td>' +
            '<td>' + esc(l.material || '') + '</td><td>' + esc(l.siembra || '') + '</td></tr>';
        });
        h += '<tr class="pr-sub"><td>' + g.lotes + ' lotes</td><td>' + num(g.has, 2) + '</td><td>' + num(g.palmas, 0) + '</td><td colspan="2">Subtotal ' + esc(proyectoCorto(g.proyecto)) + '</td></tr>';
        tot.lotes += g.lotes; tot.has += g.has; tot.palmas += g.palmas;
      });
      if (grupos.length > 1) h += '<tr class="pr-tot"><td>' + tot.lotes + ' lotes</td><td>' + num(tot.has, 2) + '</td><td>' + num(tot.palmas, 0) + '</td><td colspan="2">TOTAL</td></tr>';
      h += '</tbody></table></div>';
    } else {
      h += '<div class="pr-scroll"><table class="pr-tabla pr-hoja"><thead><tr><th>Lote</th><th>Palmas</th><th>PC</th><th>% PC</th><th>Strat.</th><th>% Strat.</th></tr></thead><tbody>';
      grupos.forEach((g) => {
        let gpc = 0, gst = 0;
        h += '<tr class="pr-grupo"><td colspan="6">' + esc(proyectoCorto(g.proyecto)) + '</td></tr>';
        g.detalle.forEach((o) => {
          const sa = stAct(o.st);
          gpc += o.pc.activas; gst += sa;
          if (o.sinCenso) {
            h += '<tr class="pr-sin"><td>' + esc(loteCorto(o.lote)) + '</td><td>' + num(o.palmas, 0) + '</td><td colspan="4">Sin censo reciente (últ. ' + esc(o.ultTxt || '—') + ')</td></tr>';
            return;
          }
          if (!o.pc.activas && !sa) return;   // solo los lotes con casos
          h += '<tr><td>' + esc(loteCorto(o.lote)) + '</td><td>' + num(o.palmas, 0) + '</td>' +
            '<td>' + (o.pc.activas ? '<b>' + num(o.pc.activas, 0) + '</b>' : '—') + '</td><td>' + (o.pc.activas ? pct(o.pc.activas, o.palmas) : '—') + '</td>' +
            '<td>' + (sa ? '<b>' + num(sa, 0) + '</b>' : '—') + '</td><td>' + (sa ? pct(sa, o.palmas) : '—') + '</td></tr>';
        });
        h += '<tr class="pr-sub"><td>Subtotal</td><td>' + num(g.palmas, 0) + '</td><td>' + num(gpc, 0) + '</td><td>' + pct(gpc, g.palmas) +
          '</td><td>' + num(gst, 0) + '</td><td>' + pct(gst, g.palmas) + '</td></tr>';
        tot.palmas += g.palmas; tot.pc += gpc; tot.st += gst;
      });
      if (grupos.length > 1) h += '<tr class="pr-tot"><td>TOTAL</td><td>' + num(tot.palmas, 0) + '</td><td>' + num(tot.pc, 0) + '</td><td>' + pct(tot.pc, tot.palmas) +
        '</td><td>' + num(tot.st, 0) + '</td><td>' + pct(tot.st, tot.palmas) + '</td></tr>';
      h += '</tbody></table></div><p class="nota">PC activos: último censo enfermo (aunque ya tenga cirugía). Strategus: detectada en el último censo de plagas y sin control en el SIGAIND. % sobre las palmas del lote. Solo se listan lotes con casos; los subtotales usan todas las palmas del proyecto.</p>';
    }
    // tarjetas por proyecto (debajo)
    h += '<div class="pr-tarjetas">';
    grupos.forEach((g) => {
      const pc = g.pc, st = g.st, sa = stAct(st);
      h += '<div class="pr-card"><div class="pr-cab"><b>' + esc(proyectoCorto(g.proyecto)) + '</b><span>' + g.lotes + ' lotes · ' + num(g.has, 1) + ' ha · ' +
        num(g.palmas, 0) + ' palmas</span></div>' +
        '<div class="pr-fila"><span class="pr-et">PC</span><b>' + num(pc.activas, 0) + '</b> casos activos · ' + pct(pc.activas, g.palmas) +
        (pc.graves ? ' · ★ ' + pc.graves : '') + '<small>Cirugía SIGAIND ' + num(pc.sig, 0) + ' · <b>sin cirugía ' + num(pc.activas - pc.sig, 0) + '</b> · ' +
        pc.lotes + (pc.lotes === 1 ? ' lote' : ' lotes') + ' con PC</small></div>' +
        '<div class="pr-fila"><span class="pr-et st">Strategus</span><b>' + num(sa, 0) + '</b> palmas activas · ' + pct(sa, g.palmas) +
        '<small>Detectadas en el censo ' + num(st.palmas, 0) + ' (' + num(st.adultos, 0) + ' adultos) · control SIGAIND ' + num(st.sig, 0) + '</small></div>' +
        (g.sinCenso ? '<p class="pr-aviso">' + g.sinCenso + (g.sinCenso === 1 ? ' lote' : ' lotes') + ' sin censo reciente (más de ' + r.diasCenso + ' días)</p>' : '') + '</div>';
    });
    h += '</div>';
    $('pr-lista').innerHTML = h;
  }
  $('pr-lista').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !prUlt) return;
    if (b.dataset.v) prVista = b.dataset.v;
    else if (b.dataset.p !== undefined) prFiltro = b.dataset.p;
    else return;
    pintarProyectos(prUlt);
  });
  $('pr-cargar').addEventListener('click', cargarProyectos);

  // ---------- v1.19: plan de siembra (líneas por lote y palmas por línea) ----------
  // planos/lineas.json: { idLote: { n: líneas, max: palmas de la línea más larga, l: [palmas por línea] (solo con KMZ de Hidratec), f } }
  // Solo avisa (el líder decide): el número de palma puede pasar el conteo de vivas por los vacíos.
  const K_LINEAS = 'captura_lineas';
  let LINEAS = leer(K_LINEAS, null);
  async function cargarLineas() {
    try {
      const r = await fetch('planos/lineas.json', { cache: 'no-cache' });
      if (r.ok) { LINEAS = await r.json(); guardar(K_LINEAS, LINEAS); }
    } catch (e) { /* sin señal: queda lo guardado */ }
  }
  function revisarLP(id, ln, pm) {
    const d = LINEAS && LINEAS[id]; if (!d) return '';
    const nom = 'El lote ' + loteCorto((lotePorId(id) || {}).lote || id);
    if (ln > d.n) return nom + ' tiene ' + d.n + ' líneas según el plan de siembra. La línea ' + ln + ' no existe.';
    if (d.l) {
      const mx = d.l[ln - 1] || 0;
      if (!mx) return 'La línea ' + ln + ' no tiene palmas en el plano de Hidratec.';
      if (pm > mx) return 'La línea ' + ln + ' llega hasta la palma ' + mx + ' en el plano de Hidratec. La palma ' + pm + ' no existe.';
      return '';
    }
    if (pm > d.max + 5) return nom + ': la línea más larga tiene ' + d.max + ' palmas según el plan de siembra. Revise la palma ' + pm + '.';
    return '';
  }
  function revisarTramo(id, tramo) {
    const d = LINEAS && LINEAS[id]; if (!d || !tramo) return '';
    const malos = (String(tramo).match(/\d+/g) || []).map(Number).filter((n) => n > d.n);
    return malos.length ? 'en Líneas escribiste ' + malos.join(', ') + ' y el lote tiene ' + d.n + ' líneas.' : '';
  }

  // ---------- v1.18: Mapas y planos (ortofotos de Hidratec) ----------
  // planos/indice.json: lotes { idLote: clave }, proyectos { proyecto: clave }, info { clave: {w, h, zmax, titulo, meta} }
  // Cada plano está en teselas WebP de 512 px: planos/<clave>/<z>/<x>_<y>.webp (z = zmax es la resolución completa, 200 dpi).
  let PLANOS = null, mapaL = null, mapaCapa = null, mapaClave = '';
  const K_PLANOS = 'captura_planos_guardados';
  async function indicePlanos() {
    if (PLANOS) return PLANOS;
    try { const r = await fetch('planos/indice.json', { cache: 'no-cache' }); if (r.ok) PLANOS = await r.json(); } catch (e) { PLANOS = null; }
    return PLANOS;
  }
  function planoDeLote(id) { return (PLANOS && PLANOS.lotes && PLANOS.lotes[id]) || ''; }
  function planosDe(proyecto) {
    if (!PLANOS || !proyecto) return [];
    const o = [];
    if (PLANOS.proyectos[proyecto]) o.push([PLANOS.proyectos[proyecto], 'Mapa general del proyecto']);
    lotesDe(proyecto).forEach((l) => { const c = PLANOS.lotes[l.id]; if (c) o.push([c, 'Plano lote ' + loteCorto(l.lote)]); });
    return o;
  }
  function botonMapa() { const b = $('l-mapa'); if (b) b.hidden = !planosDe(fl.proyecto).length; }
  function guardadosPlanos() { return leer(K_PLANOS, {}); }
  function cargarLeaflet() {
    if (window.L) return Promise.resolve();
    return new Promise((ok, mal) => {
      const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'css/leaflet.css?v=1.9.4'; document.head.appendChild(c);
      const s = document.createElement('script'); s.src = 'js/leaflet.js?v=1.9.4'; s.onload = ok; s.onerror = mal; document.head.appendChild(s);
    });
  }
  async function abrirMapa(proyecto, loteId) {
    await indicePlanos();
    const o = planosDe(proyecto);
    if (!o.length) { alert('Este proyecto todavía no tiene mapas en la app.'); return; }
    $('mapa-sel').innerHTML = o.map((x) => '<option value="' + x[0] + '">' + esc(x[1]) + '</option>').join('');
    const ini = planoDeLote(loteId) || o[0][0];
    $('mapa-sel').value = ini;
    $('mapa').showModal();
    try { await cargarLeaflet(); } catch (e) { $('mapa-info').textContent = 'Sin señal: el visor de mapas se descarga la primera vez que se abre con conexión.'; return; }
    verPlano(ini);
  }
  function infoPlano(clave) {
    const i = PLANOS.info[clave], m = i.meta;
    return i.titulo + (m ? ' · ' + num(m.vivas, 0) + ' palmas · ' + num(m.vacios, 0) + ' vacíos' + (m.lineas ? ' · ' + m.lineas + ' líneas' : '') + (m.area ? ' · ' + num(m.area, 1) + ' ha' : '') : '') +
      (guardadosPlanos()[clave] ? ' · ✓ guardado sin señal' : '') + '. Acerque con dos dedos para leer línea (rojo) y palma.';
  }
  function verPlano(clave) {
    const i = PLANOS.info[clave]; if (!i || !window.L) return;
    mapaClave = clave;
    if (!mapaL) mapaL = L.map('mapa-vista', { crs: L.CRS.Simple, minZoom: 0, maxZoom: i.zmax + 1, zoomSnap: 0.25, attributionControl: false });
    if (mapaCapa) mapaL.removeLayer(mapaCapa);
    const b = L.latLngBounds(mapaL.unproject([0, i.h], i.zmax), mapaL.unproject([i.w, 0], i.zmax));
    mapaL.setMaxZoom(i.zmax + 1);
    mapaCapa = L.tileLayer('planos/' + clave + '/{z}/{x}_{y}.webp', { tileSize: 512, minZoom: 0, maxZoom: i.zmax + 1, maxNativeZoom: i.zmax, bounds: b, noWrap: true }).addTo(mapaL);
    mapaL.setMaxBounds(b.pad(0.25));
    mapaL.invalidateSize();
    mapaL.fitBounds(b);
    $('mapa-info').textContent = infoPlano(clave);
    const g = !!guardadosPlanos()[clave];
    $('mapa-guardar').disabled = g; $('mapa-guardar').textContent = g ? '✓ Sin señal' : '⬇ Guardar sin señal';
    $('mapa-gps').hidden = !i.geo;
    gpsCapas(); gpsCentrado = false;
    if (gpsUlt) gpsPintar(gpsUlt);
  }
  async function guardarPlano(clave, boton) {
    const i = PLANOS.info[clave], urls = [], btn = boton || $('mapa-guardar');
    for (let z = 0; z <= i.zmax; z++) {
      const s = 2 ** (i.zmax - z), w = Math.ceil(i.w / s), h = Math.ceil(i.h / s);
      for (let x = 0; x < Math.ceil(w / 512); x++) for (let y = 0; y < Math.ceil(h / 512); y++) urls.push('planos/' + clave + '/' + z + '/' + x + '_' + y + '.webp');
    }
    if (i.palmas) urls.push('planos/palmas/' + clave + '.json');
    if (!('caches' in window)) { alert('Este teléfono no permite guardar el plano.'); return; }
    const c = await caches.open('planos-v1');
    let err = 0;
    btn.disabled = true;
    const ya = guardadosPlanos()[clave];
    for (let k = 0; k < urls.length && !(ya && boton); k += 6) {
      await Promise.all(urls.slice(k, k + 6).map((u) => c.match(u).then((r) => r || fetch(u).then((res) => { if (res.ok) return c.put(u, res); err++; })).catch(() => { err++; })));
      btn.textContent = '⬇ ' + Math.round(Math.min(urls.length, k + 6) * 100 / urls.length) + ' %';
    }
    if (err) { btn.disabled = false; btn.textContent = '⬇ Reintentar (' + err + ' sin bajar)'; return; }
    const g = guardadosPlanos(); g[clave] = Date.now(); guardar(K_PLANOS, g);
    if (boton) return;
    btn.textContent = '✓ Sin señal';
    if (mapaClave === clave) $('mapa-info').textContent = infoPlano(clave);
  }
  $('l-mapa').addEventListener('click', () => abrirMapa(fl.proyecto, ''));
  $('casos-plano').addEventListener('click', () => { const l = abierto && lotePorId(abierto.id); if (l) abrirMapa(l.proyecto, l.id); });
  $('mapa-sel').addEventListener('change', (e) => verPlano(e.target.value));
  $('mapa-guardar').addEventListener('click', () => { if (mapaClave) guardarPlano(mapaClave); });
  $('mapa-cerrar').addEventListener('click', () => $('mapa').close());
  $('mapa').addEventListener('close', gpsParar);
  $('mapa-gps').addEventListener('click', () => (gpsId === null ? gpsIniciar() : gpsParar()));

  // ---------- v1.19: 📍 Dónde estoy (GPS sobre el plano) ----------
  // info[clave].geo = [a, b, c, d, e, f]: píxel x = a·lon + b·lat + c, y = d·lon + e·lat + f (resolución completa, zmax).
  // Sale de la georreferencia de los PDF de Hidratec (MAGNA Colombia Este). En Y01–Y03 (planos/palmas/<clave>.json, del KMZ)
  // también dice la línea y palma más cercana.
  let gpsId = null, gpsUlt = null, gpsPunto = null, gpsCirculo = null, gpsCentrado = false;
  const PALMAS_LOTE = {};
  function gpsTxt(t) { const e = $('mapa-gps-info'); e.hidden = !t; e.textContent = t || ''; }
  function gpsCapas() {
    if (gpsPunto && mapaL) { mapaL.removeLayer(gpsPunto); mapaL.removeLayer(gpsCirculo); }
    gpsPunto = gpsCirculo = null;
  }
  function gpsIniciar() {
    if (!('geolocation' in navigator)) { gpsTxt('Este teléfono no tiene GPS disponible para la app.'); return; }
    gpsTxt('📍 Buscando su ubicación… (al aire libre tarda menos)');
    $('mapa-gps').classList.add('activo'); $('mapa-gps').textContent = '📍 Parar';
    gpsCentrado = false;
    gpsId = navigator.geolocation.watchPosition(gpsPintar, (e) => {
      gpsTxt(e.code === 1 ? 'La app no tiene permiso de ubicación. Actívelo en el navegador (candado de la dirección) y vuelva a tocar 📍.'
        : 'No se pudo leer el GPS. Revise que la ubicación del teléfono esté encendida.');
      if (e.code === 1) gpsParar(true);
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  }
  function gpsParar(dejarTxt) {
    if (gpsId !== null) navigator.geolocation.clearWatch(gpsId);
    gpsId = null; gpsUlt = null; gpsCapas();
    const b = $('mapa-gps'); if (b) { b.classList.remove('activo'); b.textContent = '📍 Dónde estoy'; }
    if (dejarTxt !== true) gpsTxt('');
  }
  function aPixel(g, lon, lat) { return [g[0] * lon + g[1] * lat + g[2], g[3] * lon + g[4] * lat + g[5]]; }
  function dentro(i, xy) { return xy[0] >= 0 && xy[1] >= 0 && xy[0] <= i.w && xy[1] <= i.h; }
  // otro plano (de lote) donde sí cae el punto: el de centro más cercano
  function planoConPunto(lon, lat) {
    let mejor = '', dm = Infinity;
    Object.keys(PLANOS.info).forEach((c) => {
      const i = PLANOS.info[c]; if (!i.geo || /^mapa/.test(c)) return;
      const xy = aPixel(i.geo, lon, lat); if (!dentro(i, xy)) return;
      const d = Math.hypot(xy[0] / i.w - 0.5, xy[1] / i.h - 0.5); if (d < dm) { dm = d; mejor = c; }
    });
    return mejor;
  }
  async function palmasDe(clave) {
    if (PALMAS_LOTE[clave]) return PALMAS_LOTE[clave];
    try { const r = await fetch('planos/palmas/' + clave + '.json'); if (r.ok) PALMAS_LOTE[clave] = await r.json(); } catch (e) { /* sin señal y sin guardar */ }
    return PALMAS_LOTE[clave] || null;
  }
  async function gpsPintar(pos) {
    gpsUlt = pos;
    const i = PLANOS && PLANOS.info[mapaClave]; if (!i || !mapaL) return;
    const lon = pos.coords.longitude, lat = pos.coords.latitude, acc = Math.round(pos.coords.accuracy || 0);
    if (!i.geo) { gpsTxt('Este plano no tiene coordenadas. Elija el plano de un lote.'); return; }
    const xy = aPixel(i.geo, lon, lat);
    const prec = acc ? ' · precisión ±' + acc + ' m' : '';
    if (!dentro(i, xy)) {
      gpsCapas();
      const otro = planoConPunto(lon, lat);
      const nom = otro && Object.keys(PLANOS.lotes).find((id) => PLANOS.lotes[id] === otro);
      gpsTxt('📍 Usted está fuera de este plano' + (nom ? '. Está en el plano del lote ' + loteCorto(nom.split(' · ')[1] || nom) + ' (' + proyectoCorto(nom.split(' · ')[0]) + '): elíjalo arriba.' : '.') + prec);
      return;
    }
    const ll = mapaL.unproject(xy, i.zmax);
    const ppm = Math.hypot(i.geo[1], i.geo[4]) / 110574;             // píxeles por metro (resolución completa)
    const r = Math.max(acc, 3) * ppm / Math.pow(2, i.zmax);           // radio en unidades del visor
    if (!gpsPunto) {
      gpsCirculo = L.circle(ll, { radius: r, color: '#1E6FD9', weight: 1, fillColor: '#1E6FD9', fillOpacity: 0.15, interactive: false }).addTo(mapaL);
      gpsPunto = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1E6FD9', fillOpacity: 1, interactive: false }).addTo(mapaL);
    } else { gpsPunto.setLatLng(ll); gpsCirculo.setLatLng(ll); gpsCirculo.setRadius(r); }
    if (!gpsCentrado) { gpsCentrado = true; mapaL.setView(ll, Math.max(mapaL.getZoom(), i.zmax - 1)); }
    let t = '📍 Usted está aquí (punto azul)' + prec;
    if (i.palmas) {
      const P = await palmasDe(mapaClave);
      if (P) {
        const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110574, d = P.d;
        const dx0 = (lon - P.lon0) * 1e6, dy0 = (lat - P.lat0) * 1e6;
        let best = -1, bd = Infinity;
        for (let k = 0; k < d.length; k += 5) {
          const ex = (d[k + 3] - dx0) * kx / 1e6, ey = (d[k + 4] - dy0) * ky / 1e6, dd = ex * ex + ey * ey;
          if (dd < bd) { bd = dd; best = k; }
        }
        const m = Math.round(Math.sqrt(bd));
        if (best >= 0 && m <= 25) t = '📍 Más cerca: línea ' + d[best] + ', palma ' + d[best + 1] + (d[best + 2] ? '' : ' (vacío)') + ' · a ' + m + ' m' + prec;
        else t += ' · fuera de las palmas del lote';
      }
    }
    gpsTxt(t);
  }

  $('eq-buscar').addEventListener('click', async () => {
    const out = $('eq-palma'), id = $('eq-lote').value, l = $('eq-l').value, p = $('eq-p').value;
    out.hidden = false;
    if (!id || !l || !p) { out.innerHTML = '<p class="form-error">Escriba lote, línea y palma.</p>'; return; }
    const rvb = revisarLP(id, Number(l), Number(p));
    if (rvb && !confirm(rvb + '\n\n¿Buscar de todas formas?')) { out.innerHTML = '<p class="form-error">' + esc(rvb) + '</p>'; return; }
    if (!navigator.onLine) { out.innerHTML = '<p class="nota">Sin señal.</p>'; return; }
    out.innerHTML = '<p class="nota">Buscando…</p>';
    try {
      const r = await pedir(urlPuente() + '?action=palma&pin=' + encodeURIComponent(sesion.pin) + '&lote=' + encodeURIComponent(id) + '&l=' + l + '&p=' + p, null, 90000);
      if (!r || !r.ok) { out.innerHTML = '<p class="form-error">' + esc((r && r.error) || 'No se pudo buscar.') + '</p>'; return; }
      let h = '<h3>' + esc(nombreLote(id)) + ' · L' + r.linea + ' P' + r.palma + '</h3><p class="eq-estado">' + esc(r.estado) + '</p>';
      h += '<p><b>Censos de PC:</b> ' + (r.censos.length ? r.censos.map((c) => esc(c.fecha) + ' ' + esc(c.estado.toLowerCase())).join(' · ') : 'ninguno') + '</p>';
      h += '<p><b>Cirugías:</b> ' + (r.cirugias.length ? r.cirugias.map(esc).join(' · ') : 'ninguna') + '</p>';
      h += '<p><b>Strategus:</b> ' + (r.strategus ? r.strategus.adultos + ' adultos · ' + (r.strategus.controlada ? 'ya controlada' : 'sin control') : 'no está en el censo de plagas') + '</p>';
      if (r.app.length) h += '<p><b>Marcada en la app:</b> ' + r.app.map((a) => esc(a.fecha) + ' ' + esc(a.labor) + ' (' + esc(a.lider) + ')').join(' · ') + '</p>';
      out.innerHTML = h;
    } catch (e) { out.innerHTML = '<p class="form-error">No hubo respuesta. Intente de nuevo.</p>'; }
  });
  function mostrarIngreso() {
    $('v-app').hidden = true;
    $('v-ingreso').hidden = false;
    pin = ''; pintarPin();
    $('ingreso-volver').hidden = !modoCambioPin;
    $('ingreso-sub').textContent = modoCambioPin
      ? 'Escribe tu PIN nuevo. ' + (cola.length === 1 ? 'Tu registro sin enviar se conserva.' : cola.length ? 'Tus ' + cola.length + ' registros sin enviar se conservan.' : '')
      : 'Escribe tu PIN de 6 números';
    $('ingreso-error').textContent = '';
    $('cfg-url').value = window.PUENTE_URL ? '' : (cfg.url || '');
    $('ingreso-config').hidden = !!window.PUENTE_URL;
  }
  function pedirPinNuevo() {
    modoCambioPin = true;
    mostrarIngreso();
  }
  $('ingreso-volver').addEventListener('click', () => {
    modoCambioPin = false;
    $('v-ingreso').hidden = true;
    $('v-app').hidden = false;
  });

  function iniciarApp() {
    $('v-ingreso').hidden = true;
    $('v-app').hidden = false;
    pintarCabecera();
    pintarLabor();
    pintarNovedad();
    pintarEstado();
    pintarStrat();
    irA('labor');
    enviar();
    pintarSemana();
    if (!casos || Date.now() - casos.hora > 30 * 60 * 1000) cargarCasos();
    indicePlanos().then(botonMapa);
    cargarLineas();
    pintarMisHz(); if (!esCoord() && (!misHz || Date.now() - misHz.hora > 20 * 60 * 1000)) cargarMisHz();   // v1.21
    // lotes al día una vez por día
    if (Date.now() - (sesion.actualizado || 0) > 12 * 3600 * 1000) actualizarLotes();
  }

  window.addEventListener('online', () => { ultimoFallo = ''; enviar(); if (sesion && (!casos || Date.now() - casos.hora > 3 * 3600 * 1000)) cargarCasos(); if (sesion && !esCoord()) cargarMisHz(); });
  window.addEventListener('offline', () => { if (cola.length) { ultimoFallo = 'sin-senal'; pintarEstado(); } });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !sesion) return;
    enviar();
    if (!esCoord() && (!misHz || Date.now() - misHz.hora > 20 * 60 * 1000)) cargarMisHz();   // v1.21
  });
  setInterval(() => { if (sesion && cola.length) enviar(); }, 60000);

  if (sesion && sesion.pin && sesion.lider) iniciarApp(); else mostrarIngreso();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();

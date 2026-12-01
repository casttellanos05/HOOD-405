/* Pestaña INVENTARIO (dueño): existencias, alta de productos nuevos y compras (reinversión) */
(function () {
  const { h, money } = UI;
  const Views = (window.Views = window.Views || {});
  const est = { sub: 'existencias', q: '', filtro: 'todos', mes: '', max: 40 };


  const AVISO_COSTO0 = ['El costo por pieza es $0', 'Con costo $0 la reinversión de esta compra queda en $0 y la utilidad de las ventas saldría inflada. ¿Seguro que no tuvo costo (regalo, muestra)?', 'Sí, sin costo', true];

  /** Si el costo por pieza es $0, avisa y pide confirmar antes de guardar (la reinversión quedaría en $0). */
  async function hacerConAviso(tipo, args) {
    let r = await Store.hacer(tipo, args);
    if (!r.ok && r.costoCero) {
      if (!await UI.confirmar(...AVISO_COSTO0)) return { ok: false, cancelado: true, msg: '' };
      r = await Store.hacer(tipo, Object.assign({}, args, { costoCero: true }));
    }
    return r;
  }

  /** Corregir o eliminar una compra ya registrada. */
  function editarCompra(e) {
    const p = db => db.productos.find(r => String(r[0]) === String(e[HOOD.CE.CODIGO]));
    const db = Store.view(), prod = p(db);
    const f = { cant: UI.dinero({ step: '1', value: e[HOOD.CE.CANT] }), costo: UI.dinero({ value: e[HOOD.CE.COSTO] }), fecha: h('input', { type: 'date', value: e[HOOD.CE.FECHA], max: Store.hoy() }),
      notas: UI.entrada({ value: String(e[HOOD.CE.NOTAS] || '') }), efectivo: h('input', { type: 'checkbox', checked: e[HOOD.CE.EFECTIVO] === 'SI' }), act: h('input', { type: 'checkbox' }) };
    const resumen = h('div', { class: 'aviso info' }), msg = h('div', { class: 'aviso mal', style: { display: 'none' } });
    const calc = () => { const c = UI.leerNum(f.costo.value), n = Math.floor(UI.leerNum(f.cant.value)); resumen.textContent = 'Reinversión de esta compra: ' + money(c * n); resumen.className = 'aviso ' + (c * n > 0 ? 'info' : 'ambar'); };
    [f.costo, f.cant].forEach(x => x.addEventListener('input', calc)); calc();
    const cuerpo = h('div', null, h('div', { class: 'muted', style: { marginBottom: '8px' } }, prod ? HOOD.textoProd(prod) + ' · ' + e[HOOD.CE.CODIGO] : String(e[HOOD.CE.CODIGO])),
      h('div', { class: 'grid2' }, UI.campo('Piezas compradas', f.cant), UI.campo('Costo por pieza', f.costo)),
      h('div', { class: 'grid2' }, UI.campo('Fecha de la compra', f.fecha), UI.campo('Notas', f.notas)),
      h('label', { class: 'check' }, f.efectivo, 'Pagado en efectivo (resta de la caja del corte)'), h('label', { class: 'check' }, f.act, 'Usar este costo como costo actual del producto'), resumen, msg);
    UI.modal({ titulo: 'Editar compra', cuerpo, ancho: '560px', acciones: [{ texto: 'Cerrar', tipo: 'ghost' },
      { texto: 'Eliminar compra', tipo: 'danger', cerrar: false, onclick: async (cerrar, btn) => {
        if (!await UI.confirmar('Eliminar compra', 'Se borra este registro: salen ' + UI.num(e[HOOD.CE.CANT]) + ' piezas de la existencia y desaparece su reinversión de ' + money(e[HOOD.CE.TOTAL]) + ' de todos los reportes. ¿Continuar?', 'Eliminar', true)) return;
        btn.disabled = true; const r = await Store.hacer('cancelar', { que: 'compra', id: e[HOOD.CE.ID] }); btn.disabled = false;
        if (!r.ok) { msg.textContent = r.msg; msg.style.display = ''; return; }
        cerrar(); UI.toast('Compra eliminada', 'ok'); App.refresh();
      } },
      { texto: 'Guardar cambios', tipo: 'primary', cerrar: false, onclick: async (cerrar, btn) => {
        btn.disabled = true;
        const r = await hacerConAviso('entrada_editar', { id: e[HOOD.CE.ID], cant: Math.floor(UI.leerNum(f.cant.value)), costo: UI.leerNum(f.costo.value), fecha: f.fecha.value, notas: f.notas.value, efectivo: f.efectivo.checked, actualizarCosto: f.act.checked });
        btn.disabled = false;
        if (r.cancelado) return;
        if (!r.ok) { msg.textContent = r.msg; msg.style.display = ''; return; }
        cerrar(); UI.toast('Compra actualizada · reinversión ' + money(r.reinversion), 'ok'); App.refresh();
      } }] });
  }

  const limpio = s => String(s == null ? '' : s).trim().replace(/\s+/g, ' ');
  const partir = s => String(s || '').split(/[,;]+/).map(limpio).filter(Boolean);
  const ORDEN_TALLAS = ['xxs', 'xs', 'ch', 's', 'm', 'g', 'l', 'xl', 'eg', '2xl', 'xxl', '3xl', 'xxxl', '4xl', '5xl', 'ut'];
  const pesoTalla = t => { const k = UI.norm(t), i = ORDEN_TALLAS.indexOf(k); return i >= 0 ? i : /^\d/.test(k) ? 100 + parseFloat(k) : 1000; };
  /** Valores ya usados en la tienda para una columna (talla o color); primero los de la misma categoría. */
  function usados(db, col, cat, base, max) {
    const g = {}, kc = UI.norm(limpio(cat));
    db.productos.forEach(r => { const v = limpio(r[col]); if (!v || r[0] === '') return; const k = UI.norm(v), x = g[k] || (g[k] = { v, n: 0 }); x.n += kc && UI.norm(limpio(r[HOOD.CPR.CAT])) === kc ? 1000 : 1; });
    const l = Object.keys(g).sort((a, b) => g[b].n - g[a].n).map(k => g[k].v);
    base.forEach(b => { if (!g[UI.norm(b)]) l.push(b); });
    return l.slice(0, max);
  }

  /** Varias tallas y/o colores: se marcan (o se escriben) y pregunta cuántas piezas hay de cada combinación. */
  function variantes(o) {
    const sel = { talla: [], color: [] }, cant = {};
    const k2 = (t, c) => UI.norm(t) + '|' + UI.norm(c);
    const esta = (l, v) => l.some(x => UI.norm(x) === UI.norm(v));
    const cajas = { talla: h('div', { class: 'chips-cat' }), color: h('div', { class: 'chips-cat' }) };
    const tabla = h('div', { class: 'var-tabla' });
    const el = h('div', { class: 'var', style: { display: 'none' } });
    const combos = () => {
      if (!sel.talla.length && !sel.color.length) return [];
      const r = [];
      (sel.color.length ? sel.color : ['']).forEach(c => (sel.talla.length ? sel.talla : ['']).forEach(t => r.push({ talla: t, color: c, k: k2(t, c), cant: Math.max(0, Math.floor(UI.leerNum(cant[k2(t, c)] || 0))) })));
      return r;
    };
    const ordenar = () => sel.talla.sort((a, b) => pesoTalla(a) - pesoTalla(b));
    function agregar(q, txt) { partir(txt).forEach(v => { const s = sug(q).find(x => UI.norm(x) === UI.norm(v)); if (!esta(sel[q], v)) sel[q].push(s || v); }); ordenar(); pintar(); }
    const sug = q => q === 'talla' ? usados(Store.view(), HOOD.CPR.TALLA, o.cat(), ['CH', 'M', 'L', 'XL', 'UT'], 12) : usados(Store.view(), HOOD.CPR.COLOR, o.cat(), ['NEGRO', 'BLANCO', 'AZUL'], 12);
    function pintarChips(q) {
      UI.vaciar(cajas[q]);
      const l = sug(q); sel[q].forEach(v => { if (!esta(l, v)) l.push(v); });
      if (q === 'talla') l.sort((a, b) => pesoTalla(a) - pesoTalla(b));
      l.forEach(v => { const on = esta(sel[q], v); cajas[q].appendChild(h('button', { type: 'button', class: 'var-chip' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', onclick: () => {
        if (on) sel[q] = sel[q].filter(x => UI.norm(x) !== UI.norm(v)); else sel[q].push(v);
        ordenar(); pintar();
      } }, (on ? '✓ ' : '') + v)); });
    }
    function pintarTabla() {
      UI.vaciar(tabla);
      const l = combos();
      if (!l.length) { tabla.appendChild(h('div', { class: 'muted' }, 'Marca las tallas, los colores o ambos, y aquí te pregunto cuántas hay de cada uno.')); return; }
      const colores = sel.color.length ? sel.color : [''];
      tabla.appendChild(h('div', { class: 'fila sp' }, h('b', null, '¿Cuántas piezas hay de cada una?'), h('button', { type: 'button', class: 'btn chico', onclick: () => { l.forEach(x => { if (!x.cant) cant[x.k] = '1'; }); pintarTabla(); o.cambio(); } }, 'Poner 1 en las vacías')));
      colores.forEach(c => tabla.appendChild(h('div', { class: 'var-grupo' }, c ? h('div', { class: 'var-color' }, c) : null,
        h('div', { class: 'var-celdas' }, l.filter(x => x.color === c).map(x => {
          const ya = o.existe(x);
          return h('label', { class: 'var-celda' }, h('span', null, x.talla || (sel.color.length ? 'Piezas' : '')),
            h('input', { type: 'number', inputmode: 'numeric', min: '0', step: '1', placeholder: '0', value: cant[x.k] || '', 'aria-label': 'Piezas ' + [x.talla, x.color].filter(Boolean).join(' '), onfocus: ev => ev.target.select(), oninput: ev => { cant[x.k] = ev.target.value; o.cambio(); } }),
            ya ? h('small', null, ya[0] + ' · hay ' + UI.num(HOOD.num(ya[HOOD.CPR.DISP]))) : null);
        })))));
    }
    function pintar() { pintarChips('talla'); pintarChips('color'); pintarTabla(); o.cambio(); }
    const otro = (q, ph) => {
      const i = UI.entrada({ placeholder: ph, 'aria-label': ph });
      const meter = () => { if (limpio(i.value)) { const t = i.value; i.value = ''; agregar(q, t); } };
      i.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); meter(); } });
      i.addEventListener('change', meter);
      return h('div', { class: 'fila cod-fila' }, i, h('button', { type: 'button', class: 'btn chico', onclick: meter }, 'Agregar'));
    };
    let hecho = false;
    return { el, agregar, combos, pintar, pintarTabla,
      mostrar(v) {
        el.style.display = v ? '' : 'none';
        if (v && !hecho) { hecho = true; [['Tallas', 'talla', 'Otra talla (ej. 34, 36)'], ['Colores', 'color', 'Otro color (ej. Vino, Gris)']].forEach(([t, q, ph]) => el.appendChild(h('div', { class: 'campo' }, h('span', { class: 'et' }, t), cajas[q], otro(q, ph)))); el.appendChild(tabla); }
        if (v) pintar();
      },
      limpiar(k) { delete cant[k]; } };
  }

  /** Formulario de producto nuevo = compra inicial = reinversión. base = producto del que se agrega otra talla o color. */
  function formNuevo(db, base) {
    let varios = false;
    const f = {
      codigo: UI.entrada({ class: 'cod-auto', readonly: true, placeholder: 'Se crea solo', 'aria-label': 'Código' }), nombre: UI.entrada({ placeholder: 'Ej. Playera oversize', value: base ? base.nombre : '' }),
      talla: UI.entrada({ placeholder: 'M, G, 32…' }), color: UI.entrada({ placeholder: 'Negro' }), cat: Cats.selector(Store.view(), base ? base.cat : ''),
      costo: UI.dinero({ placeholder: '0.00', value: base ? base.costo : '' }), precio: UI.dinero({ placeholder: '0.00', value: base ? base.precio : '' }), cant: UI.dinero({ step: '1', placeholder: '0' }), min: UI.dinero({ step: '1', value: base ? base.min : '2' }),
      efectivo: h('input', { type: 'checkbox' }), notas: UI.entrada({ placeholder: 'Proveedor, factura…' })
    };
    /* Código automático: se calcula con la descripción y la categoría. "Escribirlo a mano" es solo para casos especiales (p. ej. código de barras). */
    let auto = true;
    const ayuda = h('small', null), nom = t => t.charAt(0).toUpperCase() + t.slice(1);
    const codigoAuto = () => {
      if (varios) { codigosVarios(); return; }
      if (!auto) return;
      const cat = f.cat.valor(), nombre = f.nombre.value.trim();
      if (!cat || nombre.length < 2) { f.codigo.value = ''; ayuda.textContent = 'Se crea solo al escribir el nombre y elegir la categoría.'; return; }
      const r = HOOD.codigoNuevo(Store.view(), nombre, cat);
      f.codigo.value = r.codigo;
      ayuda.textContent = r.nuevo ? nom(r.tipo) + ': letras nuevas ' + r.letras + (r.ocupada ? ' (' + r.ocupada.letras + ' ya es de ' + (r.ocupada.tipo || 'otro producto') + ')' : '') : nom(r.tipo) + ' usa ' + r.letras + ' · es el siguiente número';
    };
    const btnMano = h('button', { class: 'btn chico', type: 'button', onclick: () => {
      auto = !auto; f.codigo.readOnly = auto; btnMano.textContent = auto ? 'Escribirlo a mano' : 'Que se cree solo';
      if (auto) codigoAuto(); else { ayuda.textContent = 'Escribe el código. No puede repetirse.'; f.codigo.focus(); }
    } }, 'Escribirlo a mano');
    const campoCodigo = h('div', { class: 'campo' }, h('span', { class: 'et' }, 'Código'), h('div', { class: 'fila cod-fila' }, f.codigo, btnMano), ayuda);
    f.nombre.addEventListener('input', codigoAuto); f.cat.el.addEventListener('input', codigoAuto); f.cat.el.addEventListener('change', codigoAuto); codigoAuto();
    const resumen = h('div', { class: 'aviso info' });
    const msg = h('div', { class: 'aviso mal', style: { display: 'none' } });
    /* ---- varias tallas o colores: un código por combinación ---- */
    const existe = x => Store.view().productos.find(r => r[0] !== '' && HOOD.activoProd(r) && UI.norm(limpio(r[HOOD.CPR.NOMBRE])) === UI.norm(limpio(f.nombre.value)) && UI.norm(limpio(r[HOOD.CPR.TALLA])) === UI.norm(x.talla) && UI.norm(limpio(r[HOOD.CPR.COLOR])) === UI.norm(x.color)) || null;
    const llenas = () => vars.combos().filter(x => x.cant > 0);
    const vars = variantes({ cat: () => f.cat.valor(), existe, cambio: () => { codigosVarios(); calc(); } });
    /** Muestra los códigos que se van a crear (los calcula igual que al guardar, sobre una copia). */
    function codigosVarios() {
      const l = llenas(), nuevas = l.filter(x => !existe(x)), cat = f.cat.valor(), nombre = limpio(f.nombre.value);
      if (!cat || nombre.length < 2) { f.codigo.value = ''; ayuda.textContent = 'Se crean solos al escribir el nombre y elegir la categoría.'; return; }
      const v = Store.view(), tmp = { productos: v.productos.slice(), entradas: v.entradas, ventas: v.ventas, apartados: v.apartados }, cods = [];
      nuevas.forEach(() => { const c = HOOD.codigoNuevo(tmp, nombre, cat).codigo; cods.push(c); tmp.productos.push([c, nombre, cat]); });
      f.codigo.value = !cods.length ? '' : cods.length === 1 ? cods[0] : cods[0] + ' … ' + cods[cods.length - 1];
      ayuda.textContent = !l.length ? 'Un código por cada talla y color con piezas.' : (cods.length ? (cods.length === 1 ? 'Se crea 1 código' : 'Se crean ' + cods.length + ' códigos, uno por cada talla y color') : 'No se crean códigos') + (l.length > nuevas.length ? ' · ' + (l.length - nuevas.length) + ' ya existe' + (l.length - nuevas.length > 1 ? 'n' : '') + ': sus piezas se suman' : '') + '.';
    }
    const calc = () => {
      const c = UI.leerNum(f.costo.value), p = UI.leerNum(f.precio.value), n = varios ? llenas().reduce((a, x) => a + x.cant, 0) : Math.floor(UI.leerNum(f.cant.value));
      resumen.textContent = (varios ? 'Total: ' + UI.num(n) + (n === 1 ? ' pieza · ' : ' piezas · ') : '') + 'Reinversión: ' + money(c * n) + (p > 0 && c > 0 ? ' · Utilidad por pieza: ' + money(p - c) + ' (' + UI.pct((p - c) / p) + ' del precio)' : '') + (n > 0 && c === 0 ? ' · Ojo: sin costo la reinversión queda en $0' : '');
      resumen.className = 'aviso ' + (n > 0 && c === 0 ? 'ambar' : 'info');
    };
    ['costo', 'precio', 'cant'].forEach(k => f[k].addEventListener('input', calc)); calc();
    const campoTC = h('div', { class: 'grid2' }, UI.campo('Talla', f.talla), UI.campo('Color', f.color));
    const campoCant = UI.campo('Piezas compradas', f.cant), cajaSeg = h('div', { class: 'var-seg' });
    function modo(v) {
      varios = v;
      UI.vaciar(cajaSeg); cajaSeg.appendChild(UI.segmentos([['una', 'Una talla y color'], ['varias', 'Varias tallas o colores']], v ? 'varias' : 'una', id => modo(id === 'varias')));
      if (v && !auto) btnMano.click();
      btnMano.style.display = v ? 'none' : ''; campoTC.style.display = v ? 'none' : ''; campoCant.style.display = v ? 'none' : '';
      if (v) { if (limpio(f.talla.value)) vars.agregar('talla', f.talla.value); if (limpio(f.color.value)) vars.agregar('color', f.color.value); f.talla.value = ''; f.color.value = ''; }
      vars.mostrar(v); codigoAuto(); calc();
    }
    // si escribe "M, L, XL" o "Negro, Azul" en el campo normal, pasa solo a varias
    [f.talla, f.color].forEach(i => i.addEventListener('change', () => { if (!varios && partir(i.value).length > 1) modo(true); }));
    f.nombre.addEventListener('change', () => { if (varios) vars.pintarTabla(); });
    f.cat.el.addEventListener('change', () => { if (varios) vars.pintar(); });

    /** Guarda cada combinación con piezas: las nuevas como producto (con su código) y las que ya existen como compra. */
    async function guardarVarias(cat, cerrar, btn) {
      const mal = t => { msg.textContent = t; msg.style.display = ''; };
      const l = llenas(), costo = UI.leerNum(f.costo.value), precio = UI.leerNum(f.precio.value);
      if (limpio(f.nombre.value).length < 2) return mal('Escribe el nombre del producto');
      if (!l.length) return mal('Marca las tallas o colores y escribe cuántas piezas hay de cada uno.');
      if (l.some(x => !existe(x)) && !(precio > 0)) return mal('El precio de venta debe ser mayor a $0');
      if (costo < 0) return mal('El costo no puede ser negativo');
      btn.disabled = true;
      try {
        if (costo === 0 && !await UI.confirmar(...AVISO_COSTO0)) return;
        const hechos = []; let total = 0, sumadas = 0;
        for (const x of l) {
          const ya = existe(x), comun = { cant: x.cant, costo, costoCero: costo === 0, efectivo: f.efectivo.checked, notas: f.notas.value };
          const r = ya ? await Store.hacer('entrada', Object.assign({ codigo: String(ya[0]) }, comun))
            : await Store.hacer('producto_alta', Object.assign({ codigo: HOOD.codigoNuevo(Store.view(), f.nombre.value, cat).codigo, auto: true, nombre: limpio(f.nombre.value), cat, talla: x.talla, color: x.color, precio, min: Math.floor(UI.leerNum(f.min.value)) }, comun));
          if (!r.ok) { vars.pintarTabla(); App.refresh(); return mal((hechos.length || sumadas ? 'Se guardaron ' + (hechos.length + sumadas) + ' de ' + l.length + '. ' : '') + [x.talla, x.color].filter(Boolean).join(' ') + ': ' + r.msg); }
          vars.limpiar(x.k); total = HOOD.r2(total + (r.reinversion || 0));
          if (ya) sumadas++; else hechos.push(r.codigo);
        }
        cerrar();
        UI.toast([hechos.length ? (hechos.length === 1 ? 'Guardado con el código ' : hechos.length + ' productos guardados: ') + hechos.join(', ') : '', sumadas ? sumadas + (sumadas === 1 ? ' que ya existía: se sumaron sus piezas' : ' que ya existían: se sumaron sus piezas') : '', total ? 'reinversión ' + money(total) : ''].filter(Boolean).join(' · '), 'ok', 7000);
        App.refresh();
      } finally { btn.disabled = false; }
    }
    const cuerpo = h('div', null,
      UI.campo('Nombre (descripción)', f.nombre, 'Empieza con lo que es: Mochila…, Monedero…, Playera…'),
      UI.campo('Categoría', f.cat.el, 'Elige una de la lista o crea una nueva.'),
      campoCodigo,
      cajaSeg, campoTC, vars.el,
      h('div', { class: 'grid2' }, UI.campo('Costo por pieza', f.costo), UI.campo('Precio de venta', f.precio)),
      h('div', { class: 'grid2' }, campoCant, UI.campo('Stock mínimo (aviso)', f.min)),
      UI.campo('Notas', f.notas), h('label', { class: 'check' }, f.efectivo, 'Se pagó en efectivo (resta de la caja del corte)'), resumen, msg);
    modo(!!base);
    UI.modal({ titulo: base ? 'Agregar tallas o colores' : 'Nuevo producto', cuerpo, ancho: '560px', acciones: [{ texto: 'Cancelar', tipo: 'ghost' }, { texto: 'Guardar', tipo: 'primary', cerrar: false, onclick: async (cerrar, btn) => {
      const cat = f.cat.valor();
      if (!cat) { msg.textContent = 'Elige la categoría del producto (o crea una nueva).'; msg.style.display = ''; return; }
      if (!varios && (partir(f.talla.value).length > 1 || partir(f.color.value).length > 1)) { modo(true); return; }
      msg.style.display = 'none';
      if (varios) { await guardarVarias(cat, cerrar, btn); return; }
      btn.disabled = true; codigoAuto(); // por si mientras tanto llegó un producto de otro aparato
      const r = await hacerConAviso('producto_alta', { codigo: auto ? f.codigo.value : f.codigo.value.trim().toUpperCase(), auto, nombre: f.nombre.value, cat, talla: f.talla.value, color: f.color.value,
        costo: UI.leerNum(f.costo.value), precio: UI.leerNum(f.precio.value), cant: Math.floor(UI.leerNum(f.cant.value)), min: Math.floor(UI.leerNum(f.min.value)),
        efectivo: f.efectivo.checked, notas: f.notas.value });
      btn.disabled = false;
      if (r.cancelado) return;
      if (!r.ok) { msg.textContent = r.msg; msg.style.display = ''; return; }
      cerrar(); UI.toast('Producto guardado con el código ' + r.codigo + (r.reinversion ? ' · reinversión ' + money(r.reinversion) : ''), 'ok'); App.refresh();
    } }] });
  }

  /** Detalle de un producto: editar, registrar compra y ver su historial de compras. */
  function detalle(p) {
    const db = Store.view(), C = HOOD.CPR;
    const compras = db.entradas.filter(e => String(e[HOOD.CE.CODIGO]) === String(p.codigo) && e[HOOD.CE.FECHA] !== '').slice().reverse();
    const f = {
      nombre: UI.entrada({ value: p.nombre }), talla: UI.entrada({ value: p.talla }), color: UI.entrada({ value: p.color }), cat: Cats.selector(Store.view(), p.cat),
      costo: UI.dinero({ value: p.costo }), precio: UI.dinero({ value: p.precio }), min: UI.dinero({ step: '1', value: p.min }), activo: h('input', { type: 'checkbox', checked: p.activo })
    };
    const msg = h('div', { class: 'aviso mal', style: { display: 'none' } });
    const comp = { cant: UI.dinero({ step: '1', placeholder: 'Piezas' }), costo: UI.dinero({ value: p.costo }), efectivo: h('input', { type: 'checkbox' }), notas: UI.entrada({ placeholder: 'Notas (opcional)' }), act: h('input', { type: 'checkbox' }) };
    const msg2 = h('div', { class: 'aviso mal', style: { display: 'none' } });
    const cuerpo = h('div', null,
      h('div', { class: 'kpis', style: { marginBottom: '8px' } }, UI.kpi('Existencia', UI.num(p.existencia), p.estado, p.estado === 'OK' ? 'ok' : 'mal'), UI.kpi('Vendido', UI.num(p.vendido), p.porPagar ? p.porPagar + ' por pagar (crédito)' : ''),
        UI.kpi('Apartado', UI.num(p.apartado)), UI.kpi('Valor a costo', money(p.valorCosto))),
      h('h3', null, 'Registrar compra (reinversión)'),
      h('div', { class: 'grid2' }, UI.campo('Piezas compradas', comp.cant), UI.campo('Costo por pieza', comp.costo)),
      UI.campo('Notas', comp.notas),
      h('label', { class: 'check' }, comp.efectivo, 'Pagado en efectivo'), h('label', { class: 'check' }, comp.act, 'Usar este costo como costo actual del producto'), msg2,
      h('button', { class: 'btn acento', type: 'button', onclick: async ev => {
        const btn = ev.currentTarget; btn.disabled = true;
        const r = await hacerConAviso('entrada', { codigo: p.codigo, cant: Math.floor(UI.leerNum(comp.cant.value)), costo: UI.leerNum(comp.costo.value), efectivo: comp.efectivo.checked, notas: comp.notas.value, actualizarCosto: comp.act.checked });
        btn.disabled = false;
        if (r.cancelado) return;
        if (!r.ok) { msg2.textContent = r.msg; msg2.style.display = ''; return; }
        m.cerrar(); UI.toast('Compra registrada · reinversión ' + money(r.reinversion), 'ok'); App.refresh();
      } }, 'Registrar compra'),
      h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: '16px 0' } }),
      h('button', { class: 'btn', type: 'button', style: { width: '100%', marginBottom: '14px' }, onclick: () => { m.cerrar(); formNuevo(Store.view(), p); } }, '＋ Agregar otra talla o color de este producto'),
      h('h3', null, 'Datos del producto'),
      UI.campo('Nombre', f.nombre),
      UI.campo('Categoría', f.cat.el),
      h('div', { class: 'grid2' }, UI.campo('Talla', f.talla), UI.campo('Color', f.color)),
      h('div', { class: 'grid3' }, UI.campo('Costo', f.costo), UI.campo('Precio', f.precio), UI.campo('Stock mínimo', f.min)),
      h('label', { class: 'check' }, f.activo, 'Activo (visible para vender)'), msg,
      compras.length ? h('div', null, h('h3', { style: { marginTop: '14px' } }, 'Compras de este producto'),
        h('div', { class: 'lista' }, compras.slice(0, 15).map(e => h('div', { class: 'item' },
          h('div', { class: 'grow' }, h('div', { class: 't1' }, UI.fecha(e[HOOD.CE.FECHA]) + ' · ' + UI.num(e[HOOD.CE.CANT]) + ' pzs'), h('div', { class: 't2' }, (HOOD.num(e[HOOD.CE.COSTO]) ? 'a ' + money(e[HOOD.CE.COSTO]) + ' c/u' : 'SIN COSTO') + (e[HOOD.CE.NOTAS] ? ' · ' + e[HOOD.CE.NOTAS] : ''))),
          h('div', { class: 'monto' }, money(e[HOOD.CE.TOTAL])),
          h('button', { class: 'btn chico', type: 'button', onclick: () => { m.cerrar(); editarCompra(e); } }, 'Editar'))))) : null);
    const m = UI.modal({ titulo: p.texto, cuerpo, ancho: '640px', acciones: [{ texto: 'Cerrar', tipo: 'ghost' }, { texto: 'Guardar datos', tipo: 'primary', cerrar: false, onclick: async (cerrar, btn) => {
      btn.disabled = true;
      const r = await Store.hacer('producto_edit', { codigo: p.codigo, nombre: f.nombre.value, cat: f.cat.valor() || p.cat, talla: f.talla.value, color: f.color.value, costo: UI.leerNum(f.costo.value), precio: UI.leerNum(f.precio.value), min: Math.floor(UI.leerNum(f.min.value)), activo: f.activo.checked });
      btn.disabled = false;
      if (!r.ok) { msg.textContent = r.msg; msg.style.display = ''; return; }
      cerrar(); UI.toast('Producto actualizado', 'ok'); App.refresh();
    } }] });
  }

  function existencias(root, db) {
    const inv = HOOD.inventario(db);
    const activos = inv.filter(p => p.activo);
    const piezas = activos.reduce((a, p) => a + Math.max(0, p.existencia), 0);
    const agot = activos.filter(p => p.estado === 'AGOTADO').length;
    root.appendChild(h('div', { class: 'kpis' }, UI.kpi('Piezas disponibles', UI.num(piezas), activos.length + ' productos activos'),
      UI.kpi('Valor a costo', money0(activos.reduce((a, p) => a + p.valorCosto, 0)), 'lo que tienes invertido'),
      UI.kpi('Valor a precio', money0(activos.reduce((a, p) => a + p.valorPrecio, 0)), 'si todo se vende'),
      UI.kpi('Agotados', agot, agot ? 'productos sin existencia' : 'nada agotado', agot ? 'ambar' : 'ok')));
    { const tc = Cats.tarjetaExistencia(inv); if (tc) root.appendChild(tc); }
    const lista = h('div', { class: 'resultados' });
    const chips = h('div', { class: 'fila', style: { marginBottom: '2px' } });
    const cmp = (a, b) => String(a.codigo).localeCompare(String(b.codigo), 'es', { numeric: true });
    function pintar() {
      UI.vaciar(chips);
      chips.appendChild(UI.segmentos([['todos', 'Todos'], ['agotado', 'Agotados (' + agot + ')'], ['inactivo', 'Inactivos']], est.filtro, id => { est.filtro = id; est.max = 40; pintar(); }));
      UI.vaciar(lista);
      const q = UI.norm(est.q).trim(), palabras = q ? q.split(/\s+/) : [];
      const datos = inv.filter(p => (est.filtro === 'inactivo' ? !p.activo : p.activo) && (est.filtro === 'agotado' ? p.estado === 'AGOTADO' : true) &&
        (!q || (c => c.indexOf(q) >= 0 || palabras.every(w => UI.norm(p.texto + ' ' + p.codigo).indexOf(w) >= 0))(UI.norm(String(p.codigo)))))
        .sort((a, b) => {
          if (!q) return cmp(a, b);
          const ra = UI.norm(String(a.codigo)) === q ? 0 : UI.norm(String(a.codigo)).indexOf(q) === 0 ? 1 : 2, rb = UI.norm(String(b.codigo)) === q ? 0 : UI.norm(String(b.codigo)).indexOf(q) === 0 ? 1 : 2;
          return ra - rb || cmp(a, b);
        });
      if (!datos.length) { lista.appendChild(UI.vacio(q ? 'Ningún producto con “' + est.q.trim() + '”' : 'No hay productos con este filtro.')); return; }
      lista.appendChild(h('div', { class: 'res-cab' }, datos.length + (datos.length === 1 ? ' producto' : ' productos') + (datos.length > est.max ? ' · mostrando ' + est.max + ' (busca por código para encontrar uno)' : '')));
      datos.slice(0, est.max).forEach(p => lista.appendChild(h('button', { type: 'button', class: 'res inv ' + (p.estado === 'AGOTADO' ? 'sin' : p.estado === 'BAJO' ? 'bajo' : ''), onclick: () => detalle(p) },
        h('span', { class: 'cod' }, String(p.codigo)),
        h('span', { class: 'desc' }, h('span', { class: 'n' }, p.nombre), h('small', null, [p.talla, p.color].filter(Boolean).join(' · '))),
        h('span', { class: 'ex' }, 'Costo ' + money(p.costo) + (p.apartado ? ' · ' + p.apartado + ' apartadas' : '')),
        h('span', { class: 'pr num' }, money(p.precio), h('small', { class: 'exi' }, p.existencia <= 0 ? 'Agotado' : UI.num(p.existencia) + ' en existencia')),
        h('span', { class: 'mas' }, '›'))));
      if (datos.length > est.max) lista.appendChild(h('button', { class: 'btn', type: 'button', onclick: () => { est.max += 40; pintar(); } }, 'Mostrar 40 más'));
    }
    root.appendChild(h('div', { class: 'buscar' }, UI.entrada({ type: 'search', class: 'busca-grande', placeholder: 'Buscar por código del producto…', value: est.q, autocomplete: 'off', oninput: ev => { est.q = ev.target.value; est.max = 40; pintar(); } })));
    root.appendChild(chips); root.appendChild(lista); pintar();
  }
  const money0 = UI.money0;

  function compras(root, db) {
    const hoy = Store.hoy();
    if (!est.mes) est.mes = HOOD.iniMes(hoy);
    const ini = est.mes, fin = HOOD.finMes(ini);
    const lista = db.entradas.filter(e => e[HOOD.CE.FECHA] !== '' && e[HOOD.CE.FECHA] >= ini && e[HOOD.CE.FECHA] <= fin).slice().reverse();
    const total = lista.reduce((a, e) => a + HOOD.num(e[HOOD.CE.TOTAL]), 0), pzs = lista.reduce((a, e) => a + HOOD.num(e[HOOD.CE.CANT]), 0);
    const anio = HOOD.r2(db.entradas.filter(e => e[HOOD.CE.FECHA] !== '' && String(e[HOOD.CE.FECHA]).slice(0, 4) === ini.slice(0, 4)).reduce((a, e) => a + HOOD.num(e[HOOD.CE.TOTAL]), 0));
    const nombre = c => { const p = db.productos.find(r => String(r[0]) === String(c)); return p ? HOOD.textoProd(p) : c; };
    root.appendChild(h('div', { class: 'fila sp', style: { marginBottom: '10px' } },
      h('div', { class: 'fecha-nav' }, h('button', { class: 'btn chico', type: 'button', onclick: () => { est.mes = HOOD.iniMes(HOOD.sumaDias(ini, -1)); App.refresh(); } }, '‹'),
        h('span', { class: 't' }, UI.mesLargo(ini)), h('button', { class: 'btn chico', type: 'button', disabled: fin >= hoy, onclick: () => { est.mes = HOOD.sumaDias(fin, 1); App.refresh(); } }, '›'))));
    root.appendChild(h('div', { class: 'kpis tres' }, UI.kpi('Reinversión del mes', money(total), 'compras de mercancía'), UI.kpi('Piezas compradas', UI.num(pzs)), UI.kpi('Reinversión del año', money(anio))));
    const sinCosto = lista.filter(e => HOOD.num(e[HOOD.CE.CANT]) > 0 && !(HOOD.num(e[HOOD.CE.TOTAL]) > 0));
    if (sinCosto.length) root.appendChild(h('div', { class: 'aviso ambar' }, h('b', null, sinCosto.length === 1 ? '1 compra sin costo: ' : sinCosto.length + ' compras sin costo: '), 'su reinversión está en $0. Toca la compra para corregirla.'));
    root.appendChild(h('div', { class: 'card' }, !lista.length ? UI.vacio('No hay compras registradas este mes.') : h('div', { class: 'lista' }, lista.map(e => h('button', { class: 'item', type: 'button', style: { width: '100%', textAlign: 'left' }, onclick: () => editarCompra(e) },
      h('div', { class: 'grow' }, h('div', { class: 't1' }, nombre(e[HOOD.CE.CODIGO]) + ' ×' + UI.num(e[HOOD.CE.CANT])),
        h('div', { class: 't2' }, UI.fecha(e[HOOD.CE.FECHA]) + (HOOD.num(e[HOOD.CE.COSTO]) ? ' · ' + money(e[HOOD.CE.COSTO]) + ' c/u' : ' · SIN COSTO') + (e[HOOD.CE.EFECTIVO] === 'SI' ? ' · efectivo' : '') + (e[HOOD.CE.NOTAS] ? ' · ' + e[HOOD.CE.NOTAS] : ''))),
      h('div', { class: 'monto' }, money(e[HOOD.CE.TOTAL])))))));
  }

  Views.inventario = {
    titulo: 'Inventario', icono: 'inventario',
    render(root) {
      const db = Store.view();
      root.appendChild(h('div', { class: 'titulo-vista' }, UI.segmentos([['existencias', 'Existencias'], ['compras', 'Compras (reinversión)']], est.sub, id => { est.sub = id; App.refresh(); }),
        h('button', { class: 'btn primary', type: 'button', onclick: () => formNuevo(db) }, UI.icono('mas'), 'Nuevo producto')));
      if (est.sub === 'compras') compras(root, db); else existencias(root, db);
    }
  };
})();

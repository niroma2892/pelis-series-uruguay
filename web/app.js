const PLATAFORMAS = ['Netflix', 'Disney+', 'Prime Video', 'HBO Max']; // mismo orden que en el script
const TANDA = 60;
const $ = (s) => document.querySelector(s);
const leer = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const normal = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const num = (n) => n.toLocaleString('es-UY');

const F = { plataformas: 15, vistas: 'no', tipo: 'todo', orden: 'imdb', genero: '', anio: '', nota: '0', votos: '1000', ...leer('filtros', {}) };
let vistas = new Set(leer('vistas', []));
let items = [], porId = new Map(), generos = [], filtrados = [], mostrados = 0, detalle;

function el(tag, props = {}, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in e ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...hijos.filter((h) => h != null));
  return e;
}

function poster(x, tam) {
  const caja = el('div', { className: 'poster' });
  if (!x.poster) { caja.textContent = 'Sin afiche'; return caja; }
  const img = el('img', { alt: '', loading: 'lazy', src: `https://images.justwatch.com/poster/${x.poster}/${tam}/p.webp` });
  img.onerror = () => { caja.textContent = 'Sin afiche'; };
  caja.append(img);
  return caja;
}

const nota = (x) => x.nota
  ? el('span', { className: 'nota' }, x.nota.toLocaleString('es-UY', { minimumFractionDigits: 1 }), el('small', {}, 'IMDb'))
  : el('span', { className: 'nota sin' }, 'Sin IMDb');

function botonVista(x) {
  const b = el('button', { className: 'marcar', type: 'button', 'aria-label': `Vista: ${x.titulo}` });
  b.dataset.id = x.id;
  pintarBoton(b);
  b.onclick = () => marcar(x);
  return b;
}
function pintarBoton(b) {
  const v = vistas.has(b.dataset.id);
  b.setAttribute('aria-pressed', v);
  b.textContent = v ? '✓ Vista' : 'Ya la vi';
}

const nombres = (x) => PLATAFORMAS.filter((_, i) => x.bits & (1 << i)).join(', ');

function tarjeta(x) {
  const abrir = el('button', { className: 'abrir', type: 'button', 'aria-label': `Ver ficha de ${x.titulo}` }, poster(x, 's332'));
  abrir.onclick = () => ficha(x);
  const li = el('li', { className: 'item' },
    abrir,
    el('div', { className: 'linea' }, nota(x), botonVista(x)),
    el('h2', {}, x.titulo),
    el('p', {}, [x.serie ? 'Serie' : 'Película', x.anio || null].filter(Boolean).join(', ')),
    el('p', {}, nombres(x)));
  li.dataset.id = x.id;
  li.classList.toggle('vista', vistas.has(x.id));
  return li;
}

function guardarVistas() {
  if (!guardar('vistas', [...vistas])) avisar('Este navegador no deja guardar. Se va a perder al cerrar.');
}

function marcar(x) {
  const ahora = !vistas.has(x.id);
  const aplicar = (v) => {
    v ? vistas.add(x.id) : vistas.delete(x.id);
    guardarVistas();
    document.querySelectorAll('.marcar').forEach((b) => b.dataset.id === x.id && pintarBoton(b));
  };
  aplicar(ahora);
  avisar(`${x.titulo}: ${ahora ? 'marcada como vista' : 'marcada como no vista'}`, () => { aplicar(!ahora); filtrar(true); });
  filtrar(true);
}

let reloj;
function avisar(texto, deshacer) {
  const a = $('#aviso');
  a.firstElementChild.textContent = texto;
  const b = a.querySelector('button');
  b.hidden = !deshacer;
  b.onclick = () => { a.hidden = true; deshacer(); };
  a.hidden = false;
  clearTimeout(reloj);
  reloj = setTimeout(() => { a.hidden = true; }, 7000);
}

const ORDEN = {
  imdb: (a, b) => b.nota - a.nota || b.votos - a.votos,
  imdbAsc: (a, b) => (a.nota || 99) - (b.nota || 99) || b.votos - a.votos,
  votos: (a, b) => b.votos - a.votos,
  nuevas: (a, b) => b.anio - a.anio || b.nota - a.nota,
  az: (a, b) => a.titulo.localeCompare(b.titulo, 'es'),
};

function filtrar(conservar = false) {
  const palabras = normal($('#q').value).split(' ').filter(Boolean);
  const [desde, hasta] = F.anio ? F.anio.split('-').map(Number) : [0, 9999];
  let ocultas = 0;
  filtrados = items.filter((x) => {
    if (!(x.bits & F.plataformas)) return false;
    if (F.tipo !== 'todo' && x.serie !== (F.tipo === 'serie')) return false;
    if (F.genero && !x.generos.includes(F.genero)) return false;
    if (x.anio < desde || x.anio > hasta) return false;
    if (x.nota < +F.nota) return false;
    if (!palabras.length && F.vistas !== 'si' && x.votos < +F.votos) return false;
    if (!palabras.every((p) => x.busca.includes(p))) return false;
    const v = vistas.has(x.id);
    if (F.vistas === 'no' && v) { ocultas++; return false; }
    return F.vistas !== 'si' || v;
  }).sort(ORDEN[F.orden]);

  const n = filtrados.length;
  let texto = n ? `${num(n)} ${n === 1 ? 'título' : 'títulos'}` : 'No hay títulos con estos filtros. Probá bajar los mínimos o sumar plataformas';
  if (ocultas) texto += `. ${num(ocultas)} ${ocultas === 1 ? 'oculto porque ya lo viste' : 'ocultos porque ya los viste'}`;
  $('#estado').textContent = `${texto}.`;

  const cuantos = conservar ? Math.max(TANDA, mostrados) : TANDA;
  mostrados = Math.min(cuantos, n);
  if (conservar) {
    // Reusa las tarjetas que siguen: así no parpadean los afiches ni se pierde el foco.
    const viejas = new Map([...$('#lista').children].map((li) => [li.dataset.id, li]));
    const quiero = filtrados.slice(0, mostrados);
    const ids = new Set(quiero.map((x) => x.id));
    for (const [id, li] of viejas) if (!ids.has(id)) li.remove();
    quiero.forEach((x, i) => {
      const li = viejas.get(x.id) ?? tarjeta(x);
      li.classList.toggle('vista', vistas.has(x.id));
      const actual = $('#lista').children[i];
      if (actual !== li) $('#lista').insertBefore(li, actual ?? null);
    });
  } else {
    $('#lista').replaceChildren(...filtrados.slice(0, mostrados).map(tarjeta));
  }
  observarFin();
}

const vigia = new IntersectionObserver(([e]) => {
  if (!e.isIntersecting || mostrados >= filtrados.length) return;
  $('#lista').append(...filtrados.slice(mostrados, mostrados + TANDA).map(tarjeta));
  mostrados = Math.min(mostrados + TANDA, filtrados.length);
  observarFin();
}, { rootMargin: '900px' });
// Volver a observar fuerza un aviso aunque el final siga a la vista.
function observarFin() { vigia.unobserve($('#fin')); vigia.observe($('#fin')); }

async function pedirJson(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
function cargarDetalle() {
  detalle ??= pedirJson('data/detalle.json').catch((e) => { detalle = undefined; throw e; });
  return detalle;
}

async function ficha(x) {
  const d = $('#ficha');
  const sinopsis = el('p', {}, 'Cargando…');
  const acciones = el('div', { className: 'acciones' });
  const cerrar = el('button', { type: 'button' }, 'Cerrar');
  cerrar.onclick = () => d.close();
  const resto = [botonVista(x)];
  if (x.imdb) resto.push(el('a', { href: `https://www.imdb.com/title/${x.imdb}/`, target: '_blank', rel: 'noopener' }, 'Ver en IMDb'));
  resto.push(cerrar);
  acciones.append(...resto);
  const duracion = x.min ? `${x.min} min${x.serie ? ' por capítulo' : ''}` : null;
  const titulo = el('h2', { id: 'ficha-titulo' }, x.titulo);
  d.replaceChildren(el('div', { className: 'dentro' }, poster(x, 's332'), el('div', {},
    titulo,
    el('p', { className: 'sub' }, [x.otros[0], x.serie ? 'Serie' : 'Película', x.anio || null, duracion, ...x.generos].filter(Boolean).join(', ')),
    nota(x), x.votos ? el('span', { className: 'sub' }, ` ${num(x.votos)} votos`) : null,
    sinopsis, acciones)));
  d.showModal();
  let links = [];
  try {
    const [texto, l] = (await cargarDetalle())[x.id] ?? ['', []];
    links = l;
    sinopsis.textContent = texto || 'Sin sinopsis en español.';
  } catch {
    sinopsis.textContent = 'No se pudo cargar la sinopsis. Revisá la conexión y volvé a abrir la ficha.';
  }
  acciones.prepend(...PLATAFORMAS.flatMap((p, i) => {
    if (!(x.bits & (1 << i))) return [];
    return /^https:/.test(links[i])
      ? [el('a', { className: 'ver', href: links[i], target: '_blank', rel: 'noopener' }, `Ver en ${p}`)]
      : [el('span', { className: 'sub' }, `Está en ${p}`)];
  }));
}
$('#ficha').onclick = (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); };

function cambiar(k, v) { F[k] = v; guardar('filtros', F); pintarFiltros(); filtrar(); }
function pintarFiltros() {
  [...$('#plataformas').children].forEach((b, i) => b.setAttribute('aria-pressed', !!(F.plataformas & (1 << i))));
  for (const k of ['vistas', 'tipo']) for (const b of $(`#${k}`).children) b.setAttribute('aria-pressed', b.dataset.v === F[k]);
  for (const k of ['orden', 'genero', 'anio', 'nota', 'votos']) {
    $(`#${k}`).value = F[k];
    if ($(`#${k}`).selectedIndex < 0) { $(`#${k}`).selectedIndex = 0; F[k] = $(`#${k}`).value; }
  }
}

function prepararFiltros() {
  $('#plataformas').append(...PLATAFORMAS.map((p, i) => {
    const b = el('button', { type: 'button' }, p);
    b.onclick = () => cambiar('plataformas', F.plataformas === 15 ? 1 << i : (F.plataformas ^ (1 << i)) || 15); // desde todas: solo esa; sin ninguna: todas
    return b;
  }));
  $('#genero').append(...[...generos].sort((a, b) => a.localeCompare(b, 'es')).map((g) => el('option', { value: g }, g)));
  const hoy = new Date().getFullYear();
  $('#anio').append(...[[hoy, hoy + 1, `${hoy} en adelante`], [hoy - 2, hoy + 1, 'Últimos 3 años'], [2020, 2029, '2020 a 2029'], [2010, 2019, '2010 a 2019'],
    [2000, 2009, '2000 a 2009'], [1990, 1999, '1990 a 1999'], [1980, 1989, '1980 a 1989'], [1, 1979, 'Antes de 1980']]
    .map(([a, b, t]) => el('option', { value: `${a}-${b}` }, t)));
  for (const k of ['vistas', 'tipo']) for (const b of $(`#${k}`).children) b.onclick = () => cambiar(k, b.dataset.v);
  for (const k of ['orden', 'genero', 'anio', 'nota', 'votos']) $(`#${k}`).onchange = (e) => cambiar(k, e.target.value);
  let espera;
  $('#q').oninput = () => { clearTimeout(espera); espera = setTimeout(filtrar, 140); };
}

$('#exportar').onclick = () => {
  const lista = [...vistas].map((id) => ({ id, titulo: porId.get(id)?.titulo, anio: porId.get(id)?.anio }));
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ vistas: lista }, null, 1)], { type: 'application/json' })), download: 'mis-vistas.json' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#importar').onclick = () => $('#archivo').click();
$('#archivo').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const ids = JSON.parse(await f.text()).vistas.map((v) => v.id).filter((id) => typeof id === 'string');
    const antes = vistas.size;
    ids.forEach((id) => vistas.add(id));
    guardarVistas();
    filtrar();
    avisar(`Se sumaron ${vistas.size - antes} vistas`);
  } catch { avisar('Ese archivo no sirve. Elegí el mis-vistas.json que exportaste desde esta web.'); }
};
// Mantiene al día otras pestañas abiertas.
addEventListener('storage', (e) => {
  if (e.key !== 'vistas') return;
  vistas = new Set(leer('vistas', []));
  document.querySelectorAll('.marcar').forEach(pintarBoton);
  filtrar(true);
});

try {
  const d = await pedirJson('data/catalogo.json');
  generos = d.generos;
  items = d.items.map(([id, t, titulo, otros, anio, n, votos, min, gs, p, bits, imdb]) => ({
    id, serie: t === 1, titulo, otros, anio, nota: n, votos, min, generos: gs.map((g) => generos[g]), poster: p, bits, imdb,
    busca: normal([titulo, ...otros].join(' ')),
  }));
  porId = new Map(items.map((x) => [x.id, x]));
  $('#fecha').textContent = `Catálogo actualizado el ${new Date(d.fecha).toLocaleDateString('es-UY', { day: 'numeric', month: 'long', year: 'numeric' })}.`;
  prepararFiltros();
  pintarFiltros();
  filtrar();
} catch (e) {
  console.error(e);
  $('#estado').textContent = 'No se pudo cargar el catálogo. Revisá la conexión y recargá la página.';
}

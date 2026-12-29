import * as nube from './nube.js';

const PLATAFORMAS = ['Netflix', 'Disney+', 'Prime Video', 'HBO Max', 'Apple TV']; // mismo orden que en el script
const LOGOS = ['nfx', 'dnp', 'prv', 'mxx', 'atp'];
const TODAS = 2 ** PLATAFORMAS.length - 1;
const TANDA = 60;
const $ = (s) => document.querySelector(s);
const leer = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const normal = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const num = (n) => n.toLocaleString('es-UY');

const F = { plats: TODAS, vistas: 'no', tipo: 'todo', orden: 'imdb', genero: '', anio: '', nota: '0', votos: '1000', ...leer('filtros', {}) };
let vistas = new Set(leer('vistas', []));
let notas = leer('notas', {});          // mi puntaje por título
let quiero = new Set(leer('quiero', []));
let yo = null;                          // id de usuario, si hay sesión
let miNombre = '', codigo = '';
let amigos = new Map();                 // id -> nombre
let deAmigos = new Map();               // título -> [{ nombre, nota }]
let recos = new Map();                  // título -> [{ nombre, mensaje }]
let enviadas = new Set();               // "amigo título"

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

const logo = (i, alt = '') => el('img', { src: `logos/${LOGOS[i]}.webp`, alt, title: alt });
const logos = (x) => el('span', { className: 'logos' }, ...PLATAFORMAS.flatMap((p, i) => (x.bits & (1 << i) ? [logo(i, p)] : [])));
const meta = (x) => [x.serie ? 'Serie' : 'Película', x.anio || null].filter(Boolean).join(', ');
const unir = (l) => new Intl.ListFormat('es', { type: 'conjunction' }).format(l);

function textoAmigos(x) {
  const partes = [];
  const r = recos.get(x.id), v = deAmigos.get(x.id);
  if (r) partes.push(`Te la recomendó ${unir(r.map((a) => a.nombre))}`);
  if (v) partes.push(v.slice(0, 3).map((a) => (a.nota ? `${a.nombre}: ${a.nota}/10` : `${a.nombre} la vio`)).join(', ') + (v.length > 3 ? ` y ${v.length - 3} más` : ''));
  return partes.join('. ');
}

function tarjeta(x) {
  const abrir = el('button', { className: 'abrir', type: 'button', 'aria-label': `Ver ficha de ${x.titulo}` }, poster(x, 's332'), logos(x));
  abrir.onclick = () => ficha(x);
  const li = el('li', { className: 'item' },
    abrir,
    el('div', { className: 'linea' }, nota(x), botonVista(x)),
    el('h2', {}, x.titulo),
    el('p', {}, meta(x)),
    textoAmigos(x) ? el('p', { className: 'amigos' }, textoAmigos(x)) : null);
  li.dataset.id = x.id;
  li.classList.toggle('vista', vistas.has(x.id));
  return li;
}

function guardarVistas() {
  const bien = [guardar('vistas', [...vistas]), guardar('notas', notas), guardar('quiero', [...quiero])].every(Boolean);
  if (!bien) avisar('Este navegador no deja guardar. Se va a perder al cerrar.');
}

// Los cambios van a la nube de a uno y en orden; si uno falla, se vuelve a lo que hay guardado allá.
let cola = Promise.resolve();
function sincronizar(tarea) {
  if (!yo) return;
  const quien = yo;
  cola = cola.then(() => (quien === yo ? tarea(quien) : null)).catch(async (e) => {
    console.error(e);
    avisar('No se pudo guardar en tu cuenta. Revisá la conexión y probá de nuevo.');
    await traer().catch(() => {});
  });
}

function ponerVista(id, vista, nota) {
  if (vista) vistas.add(id); else vistas.delete(id);
  if (vista && nota) notas[id] = nota; else delete notas[id];
  guardarVistas();
  sincronizar((u) => (vista ? nube.subirVistas(u, [[id, nota]]) : nube.quitar('vistas', u, id)));
  document.querySelectorAll('.marcar').forEach((b) => b.dataset.id === id && pintarBoton(b));
  document.dispatchEvent(new CustomEvent('cambio', { detail: id }));
}

function marcar(x) {
  const ahora = !vistas.has(x.id), nota = notas[x.id];
  ponerVista(x.id, ahora);
  avisar(`${x.titulo}: ${ahora ? 'marcada como vista' : 'marcada como no vista'}`, () => { ponerVista(x.id, !ahora, nota); filtrar(true); });
  filtrar(true);
}

function alternarQuiero(x) {
  const ahora = !quiero.has(x.id);
  if (ahora) quiero.add(x.id); else quiero.delete(x.id);
  guardarVistas();
  sincronizar((u) => (ahora ? nube.subirQuiero(u, [x.id]) : nube.quitar('quiero', u, x.id)));
  filtrar(true);
}

let reloj;
const cajaAviso = $('#aviso');
function avisar(texto, deshacer) {
  const a = cajaAviso;
  // Con una ficha abierta, lo de afuera no se puede tocar: el aviso va adentro.
  (document.querySelector('dialog[open]') ?? document.body).append(a);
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
  const lista = F.vistas === 'quiero' ? quiero : F.vistas === 'recos' ? recos : null;
  const propia = lista || F.vistas === 'si'; // en tus listas no se aplica el mínimo de votos
  filtrados = items.filter((x) => {
    if (!(x.bits & F.plats)) return false;
    if (F.tipo !== 'todo' && x.serie !== (F.tipo === 'serie')) return false;
    if (F.genero && !x.generos.includes(F.genero)) return false;
    if (x.anio < desde || x.anio > hasta) return false;
    if (x.nota < +F.nota) return false;
    if (!palabras.length && !propia && x.votos < +F.votos) return false;
    if (!palabras.every((p) => x.busca.includes(p))) return false;
    const v = vistas.has(x.id);
    if (F.vistas === 'no' && v) { ocultas++; return false; }
    if (lista) return lista.has(x.id) && !v;
    return F.vistas !== 'si' || v;
  }).sort(ORDEN[F.orden]);

  const n = filtrados.length;
  let texto = n ? `${num(n)} ${n === 1 ? 'título' : 'títulos'}` : {
    quiero: 'Tu lista está vacía con estos filtros. Abrí una ficha y tocá "Quiero ver"',
    recos: 'No tenés recomendaciones pendientes con estos filtros',
    si: 'No hay vistas con estos filtros. Marcá una con "Ya la vi"',
  }[F.vistas] ?? 'No hay títulos con estos filtros. Probá bajar los mínimos o sumar plataformas';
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
  if (!conservar || !sugerida || vistas.has(sugerida.id)) sugerir();
}

// Portada: una no vista al azar, bien puntuada, dentro de los filtros elegidos.
let sugerida = null;
function sugerir() {
  const p = $('#portada');
  const libres = filtrados.filter((x) => x.fondo && !vistas.has(x.id));
  const buenas = libres.filter((x) => x.nota >= 8);
  const opciones = (buenas.length > 4 ? buenas : libres).filter((x, _, l) => l.length < 2 || x !== sugerida);
  p.hidden = !opciones.length || !!$('#q').value.trim() || F.vistas === 'si';
  if (p.hidden) { sugerida = null; return; }
  const x = sugerida = opciones[Math.floor(Math.random() * opciones.length)];
  const ver = el('button', { type: 'button', className: 'fuerte' }, 'Ver ficha');
  ver.onclick = () => ficha(x);
  const otra = el('button', { type: 'button', id: 'otra' }, 'Elegime otra');
  otra.onclick = () => { sugerir(); $('#otra')?.focus(); };
  p.replaceChildren(
    el('img', { alt: '', src: `https://images.justwatch.com/backdrop/${x.fondo}/${innerWidth > 700 ? 's1440' : 's640'}/p.webp`, onerror: (e) => e.target.remove() }),
    el('div', { className: 'sugerida' }, nota(x), logos(x), el('h2', {}, x.titulo),
      el('p', {}, [meta(x), ...x.generos.slice(0, 3)].join(', ')),
      el('div', { className: 'acciones' }, ver, otra)));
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
  const lista = el('button', { type: 'button', className: 'marcar' });
  const pintarLista = () => { lista.setAttribute('aria-pressed', quiero.has(x.id)); lista.textContent = quiero.has(x.id) ? '✓ Quiero ver' : 'Quiero ver'; };
  lista.onclick = () => { alternarQuiero(x); pintarLista(); };
  pintarLista();
  const resto = [botonVista(x), lista];
  if (recos.has(x.id)) {
    const b = el('button', { type: 'button' }, 'Descartar recomendación');
    b.onclick = () => { recos.delete(x.id); b.remove(); sincronizar((u) => nube.descartar(u, x.id)); filtrar(true); pintarCuenta(); };
    resto.push(b);
  }
  if (x.imdb) resto.push(el('a', { href: `https://www.imdb.com/title/${x.imdb}/`, target: '_blank', rel: 'noopener' }, 'Ver en IMDb'));
  resto.push(cerrar);
  acciones.append(...resto);
  const duracion = x.min ? `${x.min} min${x.serie ? ' por capítulo' : ''}` : null;
  const titulo = el('h2', { id: 'ficha-titulo' }, x.titulo);
  d.replaceChildren(el('div', { className: 'dentro' }, poster(x, 's332'), el('div', {},
    titulo,
    el('p', { className: 'sub' }, [x.otros[0], x.serie ? 'Serie' : 'Película', x.anio || null, duracion, ...x.generos].filter(Boolean).join(', ')),
    nota(x), x.votos ? el('span', { className: 'sub' }, ` ${num(x.votos)} votos`) : null,
    sinopsis, fichaAmigos(x), acciones, puntos(x), formRecomendar(x))));
  if (!d.open) d.showModal();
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
      ? [el('a', { className: 'ver', href: links[i], target: '_blank', rel: 'noopener' }, logo(i), `Ver en ${p}`)]
      : [el('span', { className: 'sub' }, `Está en ${p}`)];
  }));
}
function puntos(x) {
  const caja = el('div', {});
  const pintar = () => caja.replaceChildren(...Array.from({ length: 10 }, (_, i) => {
    const n = i + 1, b = el('button', { type: 'button', 'aria-pressed': notas[x.id] === n }, String(n));
    b.onclick = () => {
      ponerVista(x.id, true, notas[x.id] === n ? undefined : n);
      filtrar(true);
      caja.children[i].focus();
    };
    return b;
  }));
  pintar();
  const f = el('fieldset', { className: 'puntos' }, el('legend', {}, 'Tu puntaje (la marca como vista)'), caja);
  const oir = (e) => { if (!f.isConnected) document.removeEventListener('cambio', oir); else if (e.detail === x.id) pintar(); };
  document.addEventListener('cambio', oir);
  return f;
}

function fichaAmigos(x) {
  const r = recos.get(x.id) ?? [], v = deAmigos.get(x.id) ?? [];
  if (!r.length && !v.length) return null;
  return el('div', { className: 'item' },
    ...r.map((a) => el('p', { className: 'amigos' }, `Te la recomendó ${a.nombre}${a.mensaje ? `: “${a.mensaje}”` : ''}`)),
    ...v.map((a) => el('p', { className: 'amigos' }, a.nota ? `${a.nombre} le puso ${a.nota}/10` : `${a.nombre} la vio`)));
}

function formRecomendar(x) {
  if (!yo || !amigos.size) return null;
  const quien = el('select', { 'aria-label': 'Amigo' }, ...[...amigos].map(([id, n]) => el('option', { value: id }, n)));
  const texto = el('input', { maxLength: 280, placeholder: 'Mensaje (opcional)', 'aria-label': 'Mensaje' });
  const b = el('button', { type: 'submit' }, 'Recomendar');
  const f = el('form', { className: 'enviar' }, quien, texto, b);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const id = quien.value, nombre = amigos.get(id);
    if (enviadas.has(`${id} ${x.id}`)) return avisar(`Ya se la recomendaste a ${nombre}`);
    b.disabled = true;
    try {
      await nube.recomendar(yo, id, x.id, texto.value.trim());
      enviadas.add(`${id} ${x.id}`);
      texto.value = '';
      avisar(`Se la recomendaste a ${nombre}`);
    } catch (err) { console.error(err); avisar('No se pudo enviar. Probá de nuevo.'); }
    b.disabled = false;
  };
  return f;
}

for (const d of document.querySelectorAll('dialog')) {
  d.onclick = (e) => { if (e.target === d) d.close(); };
  d.addEventListener('close', () => document.body.append(cajaAviso));
}

// ---- Cuenta y amigos ----

function limpiarCuenta() {
  yo = null; miNombre = codigo = '';
  amigos = new Map(); deAmigos = new Map(); recos = new Map(); enviadas = new Set();
}

async function traer() {
  const quien = yo;
  const d = await nube.cargar(quien);
  if (quien !== yo) return;
  miNombre = d.perfiles.find((p) => p.id === yo)?.nombre ?? '';
  codigo = d.codigo;
  amigos = new Map(d.perfiles.filter((p) => p.id !== yo).map((p) => [p.id, p.nombre]).sort((a, b) => a[1].localeCompare(b[1], 'es')));
  vistas = new Set(); notas = {}; deAmigos = new Map(); recos = new Map(); enviadas = new Set();
  const sumar = (m, k, v) => { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
  for (const v of d.vistas) {
    if (v.usuario === yo) { vistas.add(v.titulo); if (v.nota) notas[v.titulo] = v.nota; }
    else if (amigos.has(v.usuario)) sumar(deAmigos, v.titulo, { nombre: amigos.get(v.usuario), nota: v.nota });
  }
  for (const l of deAmigos.values()) l.sort((a, b) => (b.nota ?? 0) - (a.nota ?? 0));
  quiero = new Set(d.quiero);
  for (const r of d.recos) {
    if (r.de === yo) enviadas.add(`${r.para} ${r.titulo}`);
    else sumar(recos, r.titulo, { nombre: amigos.get(r.de) ?? 'Alguien', mensaje: r.mensaje });
  }
  guardarVistas();
  $('#lista').replaceChildren(); // las tarjetas viejas no tienen los datos de amigos
  filtrar(true);
  pintarCuenta();
}

function pintarCuenta() {
  const b = $('#cuenta');
  b.hidden = !nube.disponible;
  b.textContent = yo ? 'Amigos' : 'Entrar';
  const pendientes = [...recos.keys()].filter((id) => porId.has(id) && !vistas.has(id)).length;
  const r = $('#vistas [data-v=recos]');
  r.hidden = !yo;
  r.textContent = pendientes ? `Recomendadas (${pendientes})` : 'Recomendadas';
  if (!yo && F.vistas === 'recos') cambiar('vistas', 'no');
  $('#donde').textContent = yo ? 'Lo que marcás se guarda en tu cuenta. También podés bajar una copia:' : 'Lo que marcás se guarda solo en este navegador. Para llevarlo a otro dispositivo:';
}

const entrar = () => nube.entrar().catch((e) => { console.error(e); avisar('No se pudo abrir el login de Google. Probá de nuevo.'); });
$('#cuenta').onclick = () => (yo ? panelAmigos() : entrar());

function boton(texto, accion, className = '') {
  const b = el('button', { type: 'button', className }, texto);
  b.onclick = async () => {
    b.disabled = true;
    try { await accion(b); } catch (e) { console.error(e); avisar('No se pudo completar. Revisá la conexión y probá de nuevo.'); }
    b.disabled = false;
  };
  return b;
}
// Lo que no tiene vuelta atrás pide un segundo toque.
function botonSeguro(texto, confirmar, accion) {
  let listo = false;
  return boton(texto, async (b) => {
    if (listo) return accion();
    listo = true; b.textContent = confirmar;
    setTimeout(() => { listo = false; b.textContent = texto; }, 5000);
  });
}
function hoja(...hijos) {
  const d = $('#panel');
  d.replaceChildren(el('div', { className: 'hoja' }, ...hijos));
  if (!d.open) d.showModal();
}
const cerrarPanel = () => $('#panel').close();

function panelAmigos() {
  const nombre = el('input', { value: miNombre, maxLength: 40, 'aria-label': 'Tu nombre' });
  const link = el('input', { readOnly: true, value: `${location.origin}${location.pathname}#invitar=${codigo}`, 'aria-label': 'Link de invitación' });
  link.onfocus = () => link.select();
  hoja(
    el('h2', { id: 'panel-titulo' }, 'Amigos'),
    el('p', { className: 'suave' }, 'Tus amigos ven tu nombre, lo que viste y tus puntajes. No ven tu mail ni tu lista "Quiero ver".'),
    amigos.size ? el('ul', {}, ...[...amigos].map(([id, n]) => el('li', {}, n,
      botonSeguro('Quitar', '¿Seguro? Quitar', async () => { await nube.cortar(yo, id); await traer(); panelAmigos(); })))) : el('p', {}, 'Todavía no tenés amigos acá. Mandales tu link.'),
    el('h3', {}, 'Invitar'),
    el('p', { className: 'suave' }, 'Quien abra este link y acepte queda como tu amigo. Compartilo solo con gente que conozcas.'),
    el('div', { className: 'fila' }, link,
      boton('Copiar link', async () => { await navigator.clipboard.writeText(link.value); avisar('Link copiado'); }, 'fuerte'),
      botonSeguro('Cambiar link', '¿Anular el anterior?', async () => { codigo = await nube.renovarInvitacion(); panelAmigos(); avisar('Listo, el link anterior ya no sirve'); })),
    el('h3', {}, 'Tu nombre'),
    el('div', { className: 'fila' }, nombre, boton('Guardar', async () => {
      const n = nombre.value.trim();
      if (!n) return avisar('Escribí un nombre');
      await nube.renombrar(yo, n); miNombre = n; avisar('Nombre guardado');
    })),
    el('h3', {}, 'Cuenta'),
    el('div', { className: 'fila' },
      boton('Cerrar sesión', async () => { await cola; await nube.salir(); cerrarPanel(); }),
      botonSeguro('Borrar mi cuenta', '¿Borrar todo para siempre?', async () => { await nube.borrarCuenta(); await nube.salir(); cerrarPanel(); }),
      boton('Volver', cerrarPanel)));
}

async function atenderInvitacion() {
  const c = leer('invitacion', null);
  if (!c) return;
  const olvidar = () => localStorage.removeItem('invitacion');
  if (!yo) {
    hoja(el('h2', { id: 'panel-titulo' }, 'Te invitaron a ser amigos'),
      el('p', {}, 'Entrá con tu cuenta de Google para aceptar. Van a poder recomendarse películas y series y ver qué puntaje les puso cada uno.'),
      el('div', { className: 'fila' }, boton('Entrar con Google', entrar, 'fuerte'), boton('Ahora no', () => { olvidar(); cerrarPanel(); })));
    return;
  }
  const nombre = await nube.verInvitacion(c);
  if (!nombre) { olvidar(); avisar('Ese link de invitación ya no sirve, o es el tuyo'); return; }
  hoja(el('h2', { id: 'panel-titulo' }, `¿Ser amigo de ${nombre}?`),
    el('p', {}, 'Cada uno va a ver el nombre, lo que vio y los puntajes del otro. Podés quitarlo cuando quieras.'),
    el('div', { className: 'fila' }, boton('Aceptar', async () => {
      await nube.aceptarInvitacion(c); olvidar(); await traer(); cerrarPanel(); avisar(`Ahora vos y ${nombre} son amigos`);
    }, 'fuerte'), boton('No, gracias', () => { olvidar(); cerrarPanel(); })));
}

function iniciarCuenta() {
  if (!nube.disponible) return;
  const inv = location.hash.match(/^#invitar=([0-9a-f]{32})$/)?.[1];
  if (inv) { guardar('invitacion', inv); history.replaceState(null, '', location.pathname); }
  let ultima = 0;
  nube.alCambiarSesion(async (evento, usuario) => {
    if (usuario) {
      if (usuario.id === yo) return;
      yo = usuario.id;
      try {
        // Primera vez en este navegador: lo que ya habías marcado pasa a la cuenta.
        if (!leer('duenio', null)) {
          await nube.subirVistas(yo, [...vistas].map((id) => [id, notas[id]]), true);
          await nube.subirQuiero(yo, [...quiero]);
        }
        await traer();
        guardar('duenio', yo);
        ultima = Date.now();
        await atenderInvitacion();
      } catch (e) {
        console.error(e);
        limpiarCuenta(); pintarCuenta();
        avisar('No se pudo cargar tu cuenta. Recargá la página para reintentar.');
      }
      return;
    }
    if (evento !== 'SIGNED_OUT' && evento !== 'INITIAL_SESSION') return;
    limpiarCuenta();
    if (leer('duenio', null)) {
      // Los datos quedan en la cuenta; se sacan de este navegador.
      vistas = new Set(); notas = {}; quiero = new Set();
      guardarVistas(); localStorage.removeItem('duenio');
    }
    $('#lista').replaceChildren();
    filtrar(true); pintarCuenta();
    if (evento === 'INITIAL_SESSION') atenderInvitacion();
  });
  // Al volver a la pestaña, busca novedades de amigos.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !yo || Date.now() - ultima < 60000 || document.querySelector('dialog[open]')) return;
    ultima = Date.now();
    cola = cola.then(traer).catch(console.error);
  });
}

function cambiar(k, v) { F[k] = v; guardar('filtros', F); pintarFiltros(); filtrar(); }
function pintarFiltros() {
  [...$('#plataformas').children].forEach((b, i) => b.setAttribute('aria-pressed', !!(F.plats & (1 << i))));
  for (const k of ['vistas', 'tipo']) for (const b of $(`#${k}`).children) b.setAttribute('aria-pressed', b.dataset.v === F[k]);
  for (const k of ['orden', 'genero', 'anio', 'nota', 'votos']) {
    $(`#${k}`).value = F[k];
    if ($(`#${k}`).selectedIndex < 0) { $(`#${k}`).selectedIndex = 0; F[k] = $(`#${k}`).value; }
  }
}

function prepararFiltros() {
  $('#plataformas').append(...PLATAFORMAS.map((p, i) => {
    const b = el('button', { type: 'button' }, logo(i), el('span', {}, p));
    b.onclick = () => cambiar('plats', F.plats === TODAS ? 1 << i : (F.plats ^ (1 << i)) || TODAS); // desde todas: solo esa; sin ninguna: todas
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
  const lista = [...vistas].map((id) => ({ id, titulo: porId.get(id)?.titulo, anio: porId.get(id)?.anio, nota: notas[id] }));
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ vistas: lista, quiero: [...quiero] }, null, 1)], { type: 'application/json' })), download: 'mis-vistas.json' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#importar').onclick = () => $('#archivo').click();
$('#archivo').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    const sirve = (id) => /^t[ms]\d{1,12}$/.test(id);
    const nuevas = d.vistas.filter((v) => sirve(v.id) && !vistas.has(v.id))
      .map((v) => [v.id, Number.isInteger(v.nota) && v.nota >= 1 && v.nota <= 10 ? v.nota : undefined]);
    const pend = (d.quiero ?? []).filter(sirve);
    const antes = vistas.size;
    for (const [id, n] of nuevas) { vistas.add(id); if (n) notas[id] = n; }
    pend.forEach((id) => quiero.add(id));
    guardarVistas();
    sincronizar(async (u) => { await nube.subirVistas(u, nuevas, true); await nube.subirQuiero(u, pend); });
    filtrar();
    avisar(`Se sumaron ${vistas.size - antes} vistas`);
  } catch { avisar('Ese archivo no sirve. Elegí el mis-vistas.json que exportaste desde esta web.'); }
};
// Mantiene al día otras pestañas abiertas.
addEventListener('storage', (e) => {
  if (!['vistas', 'notas', 'quiero'].includes(e.key)) return;
  vistas = new Set(leer('vistas', [])); notas = leer('notas', {}); quiero = new Set(leer('quiero', []));
  document.querySelectorAll('.marcar').forEach(pintarBoton);
  filtrar(true);
});

try {
  const d = await pedirJson('data/catalogo.json');
  generos = d.generos;
  items = d.items.map(([id, t, titulo, otros, anio, n, votos, min, gs, p, bits, imdb, fondo]) => ({
    id, serie: t === 1, titulo, otros, anio, nota: n, votos, min, generos: gs.map((g) => generos[g]), poster: p, bits, imdb, fondo,
    busca: normal([titulo, ...otros].join(' ')),
  }));
  porId = new Map(items.map((x) => [x.id, x]));
  $('#fecha').textContent = `Catálogo actualizado el ${new Date(d.fecha).toLocaleDateString('es-UY', { day: 'numeric', month: 'long', year: 'numeric' })}.`;
  prepararFiltros();
  if (F.vistas === 'recos') F.vistas = 'no';
  pintarFiltros();
  filtrar();
  iniciarCuenta();
} catch (e) {
  console.error(e);
  $('#estado').textContent = 'No se pudo cargar el catálogo. Revisá la conexión y recargá la página.';
}

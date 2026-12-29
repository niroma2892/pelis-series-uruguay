// Baja el catálogo de Uruguay desde JustWatch y genera web/data/*.json.
// Uso: node scripts/actualizar-catalogo.mjs   (Node 20+, sin dependencias)
import { mkdir, writeFile } from 'node:fs/promises';

const API = 'https://apis.justwatch.com/graphql';
const PLATAFORMAS = ['nfx', 'dnp', 'prv', 'mxx']; // el orden define el bit de cada una
// Si una plataforma trae menos que esto, algo falló: mejor no publicar.
const MINIMO_POR_PLATAFORMA = 500;
const INCLUIDO = new Set(['FLATRATE', 'FREE', 'ADS']); // sin alquiler ni compra
const PAGINA = 100;
const TOPE = 1900; // JustWatch no pagina más allá de este desplazamiento

const QUERY = `query($f: TitleFilter, $n: Int!, $o: Int) {
  popularTitles(country: UY, first: $n, offset: $o, filter: $f, sortBy: POPULAR) {
    totalCount
    edges { node {
      id objectType
      uy: content(country: UY, language: "es-UY") {
        title originalTitle originalReleaseYear posterUrl runtime shortDescription
        genres { translation(language: "es") }
        externalIds { imdbId }
        scoring { imdbScore imdbVotes }
      }
      es: content(country: UY, language: "es") { title posterUrl shortDescription }
      offers(country: UY, platform: WEB) {
        monetizationType standardWebURL package { shortName }
      }
    } }
  }
}`;

const PAUSA = 1200; // ms entre pedidos: más rápido, JustWatch responde 429
let proximo = 0;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function pedir(filtro, desde, cantidad = PAGINA) {
  let ultimo;
  for (let intento = 0; intento < 6; intento++) {
    await esperar(Math.max(0, proximo - Date.now()));
    proximo = Date.now() + PAUSA;
    try {
      const r = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: QUERY, variables: { f: filtro, n: cantidad, o: desde } }),
        signal: AbortSignal.timeout(45000),
      });
      if (r.status === 429) {
        const pedida = Number(r.headers.get('retry-after')) || 0;
        proximo = Date.now() + Math.max(pedida, 60 * (intento + 1)) * 1000;
        console.log(`Límite de pedidos; espero ${Math.round((proximo - Date.now()) / 1000)} s`);
      }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (j.errors) throw new Error(JSON.stringify(j.errors).slice(0, 400));
      return j.data.popularTitles;
    } catch (e) {
      ultimo = e;
      proximo = Math.max(proximo, Date.now() + 2000 * 2 ** intento);
    }
  }
  throw new Error(`JustWatch no respondió: ${ultimo.message}`);
}

const titulos = new Map();

// Recorre un rango de años; si no entra en el tope de paginación, lo parte en dos.
async function recorrer(plataforma, tipo, min, max) {
  const filtro = { packages: [plataforma], objectTypes: [tipo], releaseYear: { min, max } };
  const primera = await pedir(filtro, 0);
  if (primera.totalCount > TOPE && min < max) {
    const medio = Math.floor((min + max) / 2);
    await recorrer(plataforma, tipo, min, medio);
    await recorrer(plataforma, tipo, medio + 1, max);
    return;
  }
  for (const { node } of primera.edges) titulos.set(node.id, node);
  for (let o = PAGINA; o < Math.min(primera.totalCount, TOPE); o += PAGINA) {
    for (const { node } of (await pedir(filtro, o)).edges) titulos.set(node.id, node);
  }
}

const hasta = new Date().getFullYear() + 1;
for (const p of PLATAFORMAS) {
  for (const tipo of ['MOVIE', 'SHOW']) {
    await recorrer(p, tipo, 1900, hasta);
    console.log(`${p} ${tipo}: acumulado ${titulos.size}`);
  }
}

const generos = [];
const items = [];
const detalle = {};
const porPlataforma = PLATAFORMAS.map(() => 0);

for (const n of titulos.values()) {
  const c = n.uy;
  const links = PLATAFORMAS.map(() => 0);
  for (const o of n.offers ?? []) {
    const i = PLATAFORMAS.indexOf(o.package.shortName);
    if (i >= 0 && !links[i] && INCLUIDO.has(o.monetizationType)) links[i] = o.standardWebURL || 1;
  }
  const bits = links.reduce((b, l, i) => (l ? b | (1 << i) : b), 0);
  if (!bits || !c) continue;
  links.forEach((l, i) => { if (l) porPlataforma[i]++; });

  const original = c.originalTitle || c.title;
  // Sin título propio para Uruguay, JustWatch devuelve el original: usamos el español si existe.
  const titulo = c.title === original && n.es?.title ? n.es.title : c.title;
  const otros = [...new Set([original, n.es?.title])].filter((t) => t && t !== titulo);
  const gs = (c.genres ?? []).map((g) => {
    if (!generos.includes(g.translation)) generos.push(g.translation);
    return generos.indexOf(g.translation);
  });
  const poster = (c.posterUrl || n.es?.posterUrl || '').match(/\/poster\/(\d+)\//)?.[1];

  items.push([
    n.id, n.objectType === 'SHOW' ? 1 : 0, titulo, otros, c.originalReleaseYear ?? 0,
    c.scoring?.imdbScore ?? 0, Math.round(c.scoring?.imdbVotes ?? 0),
    c.runtime ?? 0, gs, poster ? +poster : 0, bits, c.externalIds?.imdbId ?? '',
  ]);
  detalle[n.id] = [c.shortDescription || n.es?.shortDescription || '', links];
}

PLATAFORMAS.forEach((p, i) => {
  if (porPlataforma[i] < MINIMO_POR_PLATAFORMA) {
    throw new Error(`${p} trajo solo ${porPlataforma[i]} títulos; no se publica.`);
  }
});
const conNota = items.filter((x) => x[5]).length;
if (conNota < items.length / 2) throw new Error(`Solo ${conNota}/${items.length} con IMDb; no se publica.`);

const dir = new URL('../web/data/', import.meta.url);
await mkdir(dir, { recursive: true });
await writeFile(new URL('catalogo.json', dir), JSON.stringify({ fecha: new Date().toISOString(), generos, items }));
await writeFile(new URL('detalle.json', dir), JSON.stringify(detalle));
console.log({ total: items.length, conNota, porPlataforma });

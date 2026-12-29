// Cuentas, amigos y sincronización con Supabase. La clave es pública: protegen las reglas de supabase/esquema.sql.
const URL_NUBE = 'https://zvrbjldhainopsvqhrin.supabase.co';
const CLAVE = 'sb_publishable_6UsiqrCu-9U7EdqLYx_IFg_0K9-xueU';
export const CUENTAS_ACTIVAS = false; // pasar a true cuando la base y el login con Google estén listos

const sb = CUENTAS_ACTIVAS ? window.supabase?.createClient(URL_NUBE, CLAVE, { auth: { flowType: 'pkce' } }) : null;
export const disponible = !!sb;

async function ok(pedido) {
  const { data, error } = await pedido;
  if (error) throw error;
  return data;
}
async function todo(tabla, columnas, orden) {
  const filas = [];
  for (let i = 0; ; i += 1000) {
    let p = sb.from(tabla).select(columnas);
    for (const o of orden) p = p.order(o);
    const tanda = await ok(p.range(i, i + 999));
    filas.push(...tanda);
    if (tanda.length < 1000) return filas;
  }
}

export const alCambiarSesion = (f) => sb.auth.onAuthStateChange((evento, sesion) => {
  // Supabase pide no usar el cliente dentro de este aviso.
  setTimeout(() => f(evento, sesion?.user ?? null), 0);
});
export const entrar = () => ok(sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }));
export const salir = () => sb.auth.signOut({ scope: 'local' });

export async function cargar(yo) {
  const [perfiles, vistas, quiero, recos, inv] = await Promise.all([
    todo('perfiles', 'id,nombre', ['id']),
    todo('vistas', 'usuario,titulo,nota', ['usuario', 'titulo']),
    todo('quiero', 'titulo', ['titulo']),
    todo('recomendaciones', 'de,para,titulo,mensaje', ['creada', 'de', 'para', 'titulo']),
    ok(sb.from('invitaciones').select('codigo').eq('usuario', yo).single()),
  ]);
  return { perfiles, vistas, quiero: quiero.map((q) => q.titulo), recos, codigo: inv.codigo };
}

async function subir(tabla, filas, ignoreDuplicates) {
  for (let i = 0; i < filas.length; i += 500) {
    await ok(sb.from(tabla).upsert(filas.slice(i, i + 500), { onConflict: 'usuario,titulo', ignoreDuplicates }));
  }
}
export const subirVistas = (yo, filas, ignorar = false) => subir('vistas', filas.map(([titulo, nota]) => ({ usuario: yo, titulo, nota: nota || null })), ignorar);
export const subirQuiero = (yo, ids) => subir('quiero', ids.map((titulo) => ({ usuario: yo, titulo })), true);
export const quitar = (tabla, yo, titulo) => ok(sb.from(tabla).delete().eq('usuario', yo).eq('titulo', titulo));

export const recomendar = (de, para, titulo, mensaje) => ok(sb.from('recomendaciones').insert({ de, para, titulo, mensaje }));
export const descartar = (yo, titulo) => ok(sb.from('recomendaciones').delete().eq('para', yo).eq('titulo', titulo));
export const renombrar = (yo, nombre) => ok(sb.from('perfiles').update({ nombre }).eq('id', yo));
export const cortar = (yo, otro) => { const [a, b] = [yo, otro].sort(); return ok(sb.from('amistades').delete().eq('a', a).eq('b', b)); };
export const verInvitacion = (c) => ok(sb.rpc('ver_invitacion', { c }));
export const aceptarInvitacion = (c) => ok(sb.rpc('aceptar_invitacion', { c }));
export const renovarInvitacion = () => ok(sb.rpc('renovar_invitacion'));
export const borrarCuenta = () => ok(sb.rpc('borrar_mi_cuenta'));

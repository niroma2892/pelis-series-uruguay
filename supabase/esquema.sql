-- Cuentas, amigos, puntajes y recomendaciones.
-- Se pega una sola vez en Supabase: SQL Editor > New query > Run.
-- Si algo falla no queda nada a medias: todo va en una transacción.
begin;

create table public.perfiles (
  id uuid primary key references auth.users on delete cascade,
  nombre text not null check (char_length(trim(nombre)) between 1 and 40)
);

-- Aparte de perfiles para que los amigos no vean el código de invitación.
create table public.invitaciones (
  usuario uuid primary key references public.perfiles on delete cascade,
  codigo text not null unique default replace(gen_random_uuid()::text, '-', '')
);

create table public.amistades (
  a uuid not null references public.perfiles on delete cascade,
  b uuid not null references public.perfiles on delete cascade,
  primary key (a, b),
  check (a < b)
);
create index on public.amistades (b);

create table public.vistas (
  usuario uuid not null default auth.uid() references public.perfiles on delete cascade,
  titulo text not null check (titulo ~ '^t[ms][0-9]{1,12}$'),
  nota smallint check (nota between 1 and 10),
  primary key (usuario, titulo)
);

create table public.quiero (
  usuario uuid not null default auth.uid() references public.perfiles on delete cascade,
  titulo text not null check (titulo ~ '^t[ms][0-9]{1,12}$'),
  primary key (usuario, titulo)
);

create table public.recomendaciones (
  de uuid not null default auth.uid() references public.perfiles on delete cascade,
  para uuid not null references public.perfiles on delete cascade,
  titulo text not null check (titulo ~ '^t[ms][0-9]{1,12}$'),
  mensaje text not null default '' check (char_length(mensaje) <= 280),
  creada timestamptz not null default now(),
  primary key (de, para, titulo),
  check (de <> para)
);
create index on public.recomendaciones (para);

-- Funciones internas, en un esquema que la API no expone.
create schema privado;
grant usage on schema privado to authenticated;

create function privado.son_amigos(otro uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.amistades
    where a = least(otro, auth.uid()) and b = greatest(otro, auth.uid())
  );
$$;

create function privado.crear_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.perfiles (id, nombre)
  values (new.id, coalesce(nullif(trim(left(trim(new.raw_user_meta_data ->> 'full_name'), 40)), ''), 'Sin nombre'));
  insert into public.invitaciones (usuario) values (new.id);
  return new;
end $$;
create trigger al_crear_usuario after insert on auth.users
  for each row execute function privado.crear_perfil();

-- Al dejar de ser amigos se borran las recomendaciones entre ambos.
create function privado.limpiar_amistad() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.recomendaciones
  where (de = old.a and para = old.b) or (de = old.b and para = old.a);
  return old;
end $$;
create trigger al_borrar_amistad after delete on public.amistades
  for each row execute function privado.limpiar_amistad();

-- Funciones que usa la web.
create function public.ver_invitacion(c text) returns text
language sql stable security definer set search_path = '' as $$
  select p.nombre from public.invitaciones i join public.perfiles p on p.id = i.usuario
  where i.codigo = c and i.usuario <> auth.uid();
$$;

create function public.aceptar_invitacion(c text) returns void
language plpgsql security definer set search_path = '' as $$
declare otro uuid; yo uuid := auth.uid();
begin
  select usuario into otro from public.invitaciones where codigo = c;
  if yo is null or otro is null or otro = yo then raise exception 'Invitación inválida'; end if;
  insert into public.amistades (a, b) values (least(yo, otro), greatest(yo, otro)) on conflict do nothing;
end $$;

create function public.renovar_invitacion() returns text
language sql security definer set search_path = '' as $$
  update public.invitaciones set codigo = replace(gen_random_uuid()::text, '-', '')
  where usuario = auth.uid() returning codigo;
$$;

create function public.borrar_mi_cuenta() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;

-- Reglas de acceso: lo propio, y de los amigos solo nombre y vistas con su nota.
alter table public.perfiles enable row level security;
alter table public.invitaciones enable row level security;
alter table public.amistades enable row level security;
alter table public.vistas enable row level security;
alter table public.quiero enable row level security;
alter table public.recomendaciones enable row level security;

create policy leer on public.perfiles for select to authenticated
  using (id = (select auth.uid()) or privado.son_amigos(id));
create policy editar on public.perfiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy leer on public.invitaciones for select to authenticated
  using (usuario = (select auth.uid()));

create policy leer on public.amistades for select to authenticated
  using ((select auth.uid()) in (a, b));
create policy borrar on public.amistades for delete to authenticated
  using ((select auth.uid()) in (a, b));

create policy leer_amigos on public.vistas for select to authenticated
  using (privado.son_amigos(usuario));
create policy propias on public.vistas for all to authenticated
  using (usuario = (select auth.uid())) with check (usuario = (select auth.uid()));

create policy propias on public.quiero for all to authenticated
  using (usuario = (select auth.uid())) with check (usuario = (select auth.uid()));

create policy leer on public.recomendaciones for select to authenticated
  using ((select auth.uid()) in (de, para));
create policy enviar on public.recomendaciones for insert to authenticated
  with check (de = (select auth.uid()) and privado.son_amigos(para));
create policy borrar on public.recomendaciones for delete to authenticated
  using ((select auth.uid()) in (de, para));

-- Sin sesión no se accede a nada.
revoke all on public.perfiles, public.invitaciones, public.amistades,
  public.vistas, public.quiero, public.recomendaciones from anon, authenticated;
grant select on public.perfiles, public.invitaciones to authenticated;
grant update (nombre) on public.perfiles to authenticated;
grant select, delete on public.amistades to authenticated;
grant select, insert, update, delete on public.vistas, public.quiero to authenticated;
grant select, delete on public.recomendaciones to authenticated;
grant insert (de, para, titulo, mensaje) on public.recomendaciones to authenticated;

revoke execute on all functions in schema privado from public, anon;
grant execute on function privado.son_amigos(uuid) to authenticated;
revoke execute on function public.ver_invitacion(text), public.aceptar_invitacion(text),
  public.renovar_invitacion(), public.borrar_mi_cuenta() from public, anon;
grant execute on function public.ver_invitacion(text), public.aceptar_invitacion(text),
  public.renovar_invitacion(), public.borrar_mi_cuenta() to authenticated;

commit;

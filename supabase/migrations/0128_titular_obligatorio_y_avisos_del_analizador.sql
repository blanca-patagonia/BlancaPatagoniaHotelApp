-- ─────────────────────────────────────────────────────────────────────────────
-- Migración 0128 — Titular obligatorio en la reserva y avisos del analizador
-- de Supabase
--
-- ── 1. `reservas.huesped_id` pasa a ser obligatorio ─────────────────────────
--
-- Lo marcó el docente al revisar el diccionario de datos: la columna figuraba
-- como no obligatoria y ninguna regla del negocio admite una reserva sin titular.
-- De hecho ya no podía pasar por ningún camino: `crear_reserva` siempre recibe
-- el huésped, la clave foránea es `on delete restrict` (no se borra un huésped
-- con reservas) y la supresión de datos personales anonimiza la ficha en vez de
-- borrarla. Faltaba que la base lo dijera: con `not null` deja de ser una
-- convención de la aplicación y pasa a ser una garantía, como el resto de las
-- reglas críticas del sistema.
--
-- ── 2. `search_path` fijo en las funciones que no lo tenían ─────────────────
--
-- El analizador (lint 0011, `function_search_path_mutable`) marca 16 funciones
-- sin `search_path` propio. Todas son `security invoker` —corren con los
-- permisos de quien las llama—, así que no había escalada posible; las
-- `security definer` ya lo tenían fijado. Se fija igual, con el mismo valor que
-- usan las demás (`public`), para que el resultado no dependa del `search_path`
-- de la sesión que las invoca. Ninguna usa funciones de extensiones sin
-- calificar (verificado sobre `pg_proc.prosrc` antes de escribir esto).
--
-- ── 3. `btree_gist` sale del esquema `public` ───────────────────────────────
--
-- Lint 0014 (`extension_in_public`). La extensión es la que permite combinar
-- `unidad_id WITH =` con `periodo WITH &&` en la restricción que impide vender
-- dos veces la misma unidad (ADR 0002). Moverla no toca esa restricción: el
-- índice guarda la clase de operadores por su identificador interno, no por su
-- nombre.
--
-- ── 4. `auth.uid()` evaluado una sola vez por consulta ──────────────────────
--
-- Lint 0003 (`auth_rls_initplan`). Escrito suelto en una política, `auth.uid()`
-- se vuelve a evaluar en cada fila; envuelto en `(select auth.uid())`, Postgres
-- lo calcula una vez por consulta. Es el mismo filtro, más barato. Se cambian
-- solo las expresiones: los nombres y los permisos de las políticas quedan igual.
--
-- ── 5. Índices duplicados ────────────────────────────────────────────────────
--
-- Lint 0009 (`duplicate_index`). La 0026 creó dos índices que la 0071 volvió a
-- crear con el nombre convencional (`<tabla>_<columna>_idx`). Se borran los de
-- la 0026: cada escritura mantenía dos índices iguales.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1 ─────────────────────────────────────────────────────────────────────────
alter table reservas alter column huesped_id set not null;

comment on column reservas.huesped_id is
  'Huésped titular. Obligatorio: toda reserva tiene un titular (los acompañantes van en reserva_huespedes).';

-- 2 ─────────────────────────────────────────────────────────────────────────
alter function temporada_en(date) set search_path = public;
alter function sincronizar_estado_estadias() set search_path = public;
alter function unidades_disponibles(date, date, categoria_unidad) set search_path = public;
alter function cotizar_estadia(uuid, date, date, text) set search_path = public;
alter function expirar_reservas_pendientes(integer) set search_path = public;
alter function validar_entidad_contrato() set search_path = public;
alter function vencer_comprobantes_proveedor() set search_path = public;
alter function generar_mantenimiento_preventivo() set search_path = public;
alter function cotizar_estadia_publica(uuid, date, date) set search_path = public;
alter function siguiente_comanda() set search_path = public;
alter function departamentos_dos_niveles() set search_path = public;
alter function nota_credito_hereda_letra() set search_path = public;
alter function crear_reserva(
  uuid, uuid, uuid, date, date, integer, numeric, numeric, text, text, estado_reserva, uuid, uuid,
  text, integer, integer, integer, integer, integer, boolean, text, text, text, text, uuid,
  numeric, numeric, numeric, numeric, uuid
) set search_path = public;
alter function marcar_cancelacion_de_reserva() set search_path = public;
alter function fusionar_huespedes(uuid, uuid) set search_path = public;
alter function editar_ficha_reserva(uuid, uuid, text, text, text, text, integer, integer, integer, integer, boolean)
  set search_path = public;

-- 3 ─────────────────────────────────────────────────────────────────────────
create schema if not exists extensions;
alter extension btree_gist set schema extensions;

-- 4 ─────────────────────────────────────────────────────────────────────────
alter policy "perfiles: cada uno ve el suyo" on perfiles
  using (id = (select auth.uid()));

alter policy "perfiles: cada uno edita el suyo" on perfiles
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

alter policy "avisos: autor o admin borra" on avisos
  using (autor_id = (select auth.uid()) or rol_actual() = 'admin');

alter policy "mensajes: participantes escriben" on mensajes
  with check (puede_ver_canal(canal_id) and autor_id = (select auth.uid()));

alter policy "mensajes: autor o admin borra" on mensajes
  using (autor_id = (select auth.uid()) or rol_actual() = 'admin');

alter policy "crm_mensajes: atencion escribe" on crm_mensajes
  with check (
    rol_actual() in ('admin', 'gerencia', 'recepcion')
    and tipo in ('saliente', 'nota', 'actividad')
    and autor_id = (select auth.uid())
  );

-- 5 ─────────────────────────────────────────────────────────────────────────
drop index if exists movimientos_cuenta_agencia_idx;
drop index if exists movimientos_proveedor_proveedor_idx;

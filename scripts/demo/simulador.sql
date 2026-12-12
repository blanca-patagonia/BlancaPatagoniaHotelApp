-- ─────────────────────────────────────────────────────────────────────────────
-- Simulador de la demo · SOLO PARA LA BASE DE DEMOSTRACIÓN
--
-- Nunca contra la base del hotel ni contra la de tests: crea reservas, pagos,
-- consumos, facturas y encuestas inventadas. No es una migración y no va en
-- supabase/migrations: vive en su propio esquema (`demo`), que PostgREST no
-- expone y que no forma parte del modelo de datos del sistema.
--
-- Para qué existe. La demo traía un historial de enero a mediados de noviembre
-- de 2026, que es el que muestran las capturas de la tesis. Esto:
--   1. completa el año (de mediados de noviembre a hoy) y carga las reservas
--      que un hotel real ya tendría vendidas para la temporada alta;
--   2. y deja un reloj que, cada hora, hace lo que haría la recepción: cobra
--      las señas, hace los check-in y los check-out (con su saldo y su factura),
--      carga consumos, manda y responde encuestas y vende reservas nuevas. Así la
--      demo se ve viva el día que se abra, y no congelada en la fecha en que se
--      armó.
--
-- Sigue los patrones del historial existente, para que lo nuevo no se distinga:
-- precio por noche del tipo de unidad y la temporada (±5 %) más el 21 % de IVA,
-- seña del 30 % al día siguiente de reservar, saldo y factura el día de salida
-- (factura a las 11, numeración correlativa del punto de venta 1), encuesta al
-- día siguiente a dos de cada tres huéspedes, consumos (excursiones y traslado)
-- en la mitad de las estadías, el mismo reparto de canales y medios de pago, y
-- la nota «Historial de demostración».
--
-- Las reservas nacen por `crear_reserva`, así que la restricción de exclusión
-- (ADR 0002) sigue impidiendo superponer estadías también acá.
--
-- Los disparadores se apagan mientras corre (`session_replication_role`), igual
-- que con el historial original: así no deja miles de filas en la auditoría ni
-- descuenta stock. Por eso cada función sincroniza a mano el estado de la
-- estadía y la fecha de cancelación, que en el sistema ponen los disparadores.
--
-- Lo que se corrió el 2026-12-11, con el rol `postgres`:
--   1. Este archivo.
--   2. select demo.llenar('2026-11-12', '2027-04-01');  select demo.avanzar();
--   3. Se borraron las estadías del relleno que salían antes del 19/11: la
--      recorrida de las capturas emitió las facturas 1718 a 1720 la noche del
--      18/11, y una factura del 14/11 con un número posterior rompía la
--      correlatividad. Ese tramo quedó tal cual está en las capturas, y las
--      facturas nuevas se renumeraron desde la 1721 en orden de emisión.
--   4. Dos tareas programadas:
--        select cron.schedule('demo_reloj', '7 * * * *', 'select demo.avanzar()');
--        select cron.schedule('demo_mantener_activa', '41 */6 * * *', $$
--          select net.http_get(
--            url := 'https://<proyecto>.supabase.co/rest/v1/tipos_unidad?select=id&limit=1',
--            headers := jsonb_build_object('apikey', '<clave publicable>')) $$);
--      La segunda es una consulta a la API REST del propio proyecto cada seis
--      horas: el plan gratuito pausa un proyecto sin actividad, y lo que corre
--      adentro de la base (pg_cron) no cuenta como actividad.
--   5. Un respaldo del mantenimiento diario de la app, con la misma credencial
--      que ya usaban `demo_notificaciones` y `demo_salud` (se copia de esa
--      tarea, no se escribe en ningún archivo):
--        select cron.schedule('demo_mantenimiento', '23 9 * * *', format(
--          $f$ select net.http_get(
--                url := 'https://<demo>.vercel.app/api/cron/mantenimiento',
--                headers := jsonb_build_object('Authorization', %L),
--                timeout_milliseconds := 60000); $f$,
--          (select (regexp_match(command, '''(Bearer [^'']+)'''))[1]
--             from cron.job where jobname = 'demo_notificaciones')));
--      El cron de Vercel sigue siendo el principal; éste existe porque del 8 al
--      11/12, con la base pausada, el de Vercel no pudo anotar ninguna corrida y
--      el tablero avisó «Una tarea automática no corre hace demasiado». Correr
--      dos veces es seguro: expirar y purgar son idempotentes (lo dice la ruta
--      `api/cron/mantenimiento`).
--
-- Lo que se corrió el 2026-12-12, después de recorrer la demo entera:
--   1. Este archivo otra vez (suma los puntos al cerrar y la limpieza de la tarde).
--   2. Los puntos que el reloj no había sumado, de las salidas que cerró él
--      (facturas suyas desde el 19/11):
--        update huespedes h set puntos = coalesce(h.puntos, 0) + x.puntos
--          from (select r.huesped_id, sum(floor(greatest(r.total, 0) / 10))::int puntos
--                  from facturas f join reservas r on r.id = f.reserva_id
--                 where f.emitida_en >= '2026-11-19' and f.emitida_por = demo.admin()
--                   and r.estado = 'checkout' group by r.huesped_id) x
--         where h.id = x.huesped_id;
--   3. Las 15 habitaciones de la hostería, asignadas a «Housekeeping (demo)»
--      para que su pantalla «Mi trabajo» tenga qué mostrar. Las cabañas quedan
--      sin asignar, que es el otro caso que el tablero tiene que mostrar.
-- ─────────────────────────────────────────────────────────────────────────────

create schema if not exists demo;
revoke all on schema demo from public;

-- Precio base por noche, sacado del propio historial: alta (octubre a abril) y
-- baja (mayo a septiembre). Así también tienen precio los tipos que no figuran
-- en el tarifario cargado.
create table if not exists demo.precio_base (
  tipo_unidad_id uuid primary key,
  alta numeric not null,
  baja numeric not null
);

insert into demo.precio_base (tipo_unidad_id, alta, baja)
select e.tipo_unidad_id,
       round(avg(e.precio_noche) filter (where extract(month from lower(e.periodo)) not between 5 and 9)),
       round(avg(e.precio_noche) filter (where extract(month from lower(e.periodo)) between 5 and 9))
  from estadias e join reservas r on r.id = e.reserva_id
 where r.notas = 'Historial de demostración'
 group by e.tipo_unidad_id
on conflict (tipo_unidad_id) do nothing;

-- Qué tareas diarias ya se hicieron hoy (ventas, housekeeping).
create table if not exists demo.estado (
  clave text primary key,
  valor text not null
);

-- ── Utilidades ──────────────────────────────────────────────────────────────

-- Número «al azar» pero estable para una reserva: el reloj corre cada hora y
-- una decisión (¿se cancela?, ¿responde la encuesta?) no puede cambiar entre
-- una corrida y la siguiente.
create or replace function demo.azar(p_id uuid, p_sal text) returns double precision
language sql immutable as $$
  select ('x' || substr(md5(p_id::text || p_sal), 1, 8))::bit(32)::bigint / 4294967296.0
$$;

-- Instante de un día y una hora del hotel.
create or replace function demo.instante(p_dia date, p_hora time) returns timestamptz
language sql immutable as $$
  select (p_dia + p_hora) at time zone 'America/Argentina/Rio_Gallegos'
$$;

create or replace function demo.dia_hotel(p_ahora timestamptz) returns date
language sql immutable as $$
  select (p_ahora at time zone 'America/Argentina/Rio_Gallegos')::date
$$;

-- Ocupación a la que apunta la simulación, por mes (calibrada contra el historial).
create or replace function demo.ocupacion(p_dia date) returns numeric
language sql immutable as $$
  select case
    when extract(month from p_dia) = 12 and extract(day from p_dia) >= 20 then 0.90
    when extract(month from p_dia) = 1 and extract(day from p_dia) <= 6 then 0.90
    else (array[0.84, 0.85, 0.75, 0.61, 0.46, 0.29, 0.50, 0.36, 0.52, 0.72, 0.76, 0.80])[extract(month from p_dia)::int]
  end
$$;

-- Anticipación con que se reserva: 70 % entre 5 y 59 días (como el historial)
-- y 30 % entre 60 y 120 (la temporada alta se vende antes).
create or replace function demo.anticipacion() returns int
language sql volatile as $$
  select case when random() < 0.7 then 5 + floor(random() * 55)::int
              else 60 + floor(random() * 61)::int end
$$;

-- Qué parte de una fecha ya está vendida cuando faltan `p_dias` para llegar.
create or replace function demo.vendido(p_dias int) returns numeric
language sql immutable as $$
  select case when p_dias <= 5 then 1.0
              when p_dias <= 59 then 0.3 + 0.7 * (60 - p_dias) / 55.0
              when p_dias <= 120 then 0.3 * (121 - p_dias) / 61.0
              else 0 end
$$;

-- Código libre con el formato del sistema (BP-AAMMDD-XXXX, FAC-AAAAMMDD-XXXX).
create or replace function demo.codigo_libre(p_prefijo text, p_id uuid, p_tabla text) returns text
language plpgsql as $$
declare
  i int := 0;
  c text;
begin
  loop
    c := p_prefijo || upper(substr(md5(p_id::text || i), 1, 4));
    if p_tabla = 'reservas' then
      exit when not exists (select 1 from reservas where codigo = c);
    else
      exit when not exists (select 1 from facturas where numero = c);
    end if;
    i := i + 1;
  end loop;
  return c;
end
$$;

create or replace function demo.admin() returns uuid
language sql stable as $$
  select id from perfiles where rol = 'admin' and activo order by creado_en limit 1
$$;

-- Las reservas que el reloj puede mover: las simuladas y las de la recorrida de
-- las capturas (anteriores al 20/11/2026). Las que alguien cargue a mano en la
-- demo quedan como las dejó.
create or replace function demo.es_simulada(p_notas text, p_creada timestamptz) returns boolean
language sql immutable as $$
  select p_notas = 'Historial de demostración' or p_creada < '2026-11-20'
$$;

-- Si la reserva se cancela, cuándo (null si no). Una de cada dieciséis, entre
-- uno y cinco días después de reservarla y sin seña, como en el historial.
create or replace function demo.cancelacion(p_id uuid, p_creada timestamptz) returns timestamptz
language sql immutable as $$
  select case when demo.azar(p_id, 'cancela') < 0.063
              then p_creada + interval '1 day' + demo.azar(p_id, 'cancela-cuando') * interval '4 days' end
$$;

create or replace function demo.unidad_libre(p_unidad uuid, p_desde date, p_hasta date) returns boolean
language sql stable as $$
  select not exists (
    select 1 from estadias
     where unidad_id = p_unidad
       and estado in ('pendiente', 'confirmada', 'pagada', 'in_house', 'checkout')
       and periodo && daterange(p_desde, p_hasta))
$$;

-- ── Alta de una reserva simulada ────────────────────────────────────────────
create or replace function demo.crear_estadia(
  p_unidad uuid, p_entrada date, p_noches int, p_creada timestamptz, p_ahora timestamptz
) returns uuid
language plpgsql as $$
declare
  v_tipo uuid;
  v_base numeric;
  v_precio numeric;
  v_canal text;
  v_tarifa text;
  v_segmento text;
  v_subtotal numeric;
  v_iva numeric;
  v_estado estado_reserva;
  v_huesped uuid;
  v_reserva reservas;
  v_cancela timestamptz;
  v_intentos int := 0;
  x double precision;
begin
  select tipo_unidad_id into v_tipo from unidades where id = p_unidad;
  select case when extract(month from p_entrada) between 5 and 9 then baja else alta end
    into v_base from demo.precio_base where tipo_unidad_id = v_tipo;
  if v_base is null then
    return null;
  end if;

  v_precio := round(v_base * (0.95 + random() * 0.10));
  x := random();
  v_canal := case when x < 0.337 then 'booking' when x < 0.662 then 'directo'
                  when x < 0.899 then 'web' else 'expedia' end;
  v_tarifa := case when v_canal in ('booking', 'expedia') then 'neto' else 'rack' end;
  v_segmento := case when v_canal in ('booking', 'expedia') then 'ota' else 'particular' end;
  v_subtotal := v_precio * p_noches;
  v_iva := round(v_subtotal * 0.21, 2);
  -- La reserva web nace pendiente hasta que se paga la seña (al día siguiente).
  v_estado := case when v_canal = 'web' and p_creada + interval '1 day' > p_ahora
                   then 'pendiente' else 'confirmada' end;
  select id into v_huesped from huespedes where not anonimizado order by random() limit 1;

  loop
    begin
      v_reserva := crear_reserva(
        p_huesped_id => v_huesped, p_unidad_id => p_unidad, p_tipo_unidad_id => v_tipo,
        p_check_in => p_entrada, p_check_out => p_entrada + p_noches, p_huespedes => 2,
        p_precio_noche => v_precio, p_total => v_subtotal + v_iva, p_canal => v_canal,
        p_tarifa_tipo => v_tarifa, p_estado => v_estado, p_notas => 'Historial de demostración',
        p_adultos => 2, p_segmento => v_segmento, p_subtotal => v_subtotal,
        p_total_neto => v_subtotal, p_iva => v_iva);
      exit;
    exception when unique_violation then
      -- El código provisorio que pone la base (al azar) chocó con otro: se reintenta.
      v_intentos := v_intentos + 1;
      if v_intentos > 5 then raise; end if;
    end;
  end loop;

  update reservas
     set creada_en = p_creada,
         creada_por = case when v_canal = 'directo' then demo.admin() end,
         codigo = demo.codigo_libre(
           'BP-' || to_char(p_creada at time zone 'America/Argentina/Rio_Gallegos', 'YYMMDD') || '-',
           v_reserva.id, 'reservas')
   where id = v_reserva.id;

  -- Si ya le tocaba cancelarse, se cancela ahora (deja la unidad libre).
  v_cancela := demo.cancelacion(v_reserva.id, p_creada);
  if v_cancela is not null and v_cancela <= p_ahora
     and v_cancela < demo.instante(p_entrada, time '14:00') then
    update reservas set estado = 'cancelada', cancelada_en = v_cancela where id = v_reserva.id;
    update estadias set estado = 'cancelada' where reserva_id = v_reserva.id;
  end if;

  return v_reserva.id;
end
$$;

-- ── Relleno de un período (se usa una vez, para completar el año) ───────────
create or replace function demo.llenar(p_desde date, p_hasta date, p_ahora timestamptz default now())
returns text
language plpgsql as $$
declare
  v_hoy date := demo.dia_hotel(p_ahora);
  u record;
  d date;
  n int;
  v_fin date;
  v_sig date;
  v_ocup numeric;
  v_dist int;
  v_ant int;
  v_intentos int;
  v_creada timestamptz;
  v_id uuid;
  v_creadas int := 0;
begin
  -- Sin disparadores: el historial no deja filas de auditoría ni descuenta stock.
  set local session_replication_role = replica;

  for u in
    select un.id from unidades un
     where un.activo and exists (select 1 from demo.precio_base pb where pb.tipo_unidad_id = un.tipo_unidad_id)
     order by un.orden, un.nombre
  loop
    d := p_desde;
    while d < p_hasta loop
      select max(upper(periodo)) into v_fin from estadias
       where unidad_id = u.id and periodo @> d
         and estado in ('pendiente', 'confirmada', 'pagada', 'in_house', 'checkout');
      if v_fin is not null then d := v_fin; continue; end if;

      -- Probabilidad de que empiece una estadía en un día libre, de modo que la
      -- ocupación media sea la buscada (estadías de cuatro noches de media). A
      -- futuro, sólo la parte que ya estaría vendida a esta altura.
      v_dist := d - v_hoy;
      v_ocup := demo.ocupacion(d) * demo.vendido(v_dist);
      if random() >= v_ocup / (4 * (1 - v_ocup) + v_ocup) then
        d := d + 1; continue;
      end if;

      n := 2 + floor(random() * 5)::int;
      select min(lower(periodo)) into v_sig from estadias
       where unidad_id = u.id and lower(periodo) > d and lower(periodo) < d + n
         and estado in ('pendiente', 'confirmada', 'pagada', 'in_house', 'checkout');
      if v_sig is not null then n := v_sig - d; end if;
      if n < 2 then d := d + 1; continue; end if;

      -- Cuándo se reservó: nunca después de hoy.
      v_ant := demo.anticipacion();
      v_intentos := 0;
      while v_ant < v_dist and v_intentos < 30 loop
        v_ant := demo.anticipacion();
        v_intentos := v_intentos + 1;
      end loop;
      v_ant := greatest(v_ant, v_dist);
      v_creada := demo.instante(d - v_ant, time '10:00') + random() * interval '10 hours';
      if v_creada > p_ahora then
        v_creada := p_ahora - random() * interval '8 hours';
      end if;

      v_id := demo.crear_estadia(u.id, d, n, v_creada, p_ahora);
      if v_id is null then d := d + 1; continue; end if;
      v_creadas := v_creadas + 1;
      -- Si se canceló, la unidad sigue libre y el mismo día puede venderse de nuevo.
      if (select estado from reservas where id = v_id) = 'cancelada' then continue; end if;
      d := d + n;
    end loop;
  end loop;

  return format('reservas creadas: %s', v_creadas);
end
$$;

-- ── Ventas: lo que entra para fechas futuras ────────────────────────────────
-- `p_fraccion` es la parte del día que se vende en esta corrida: el reloj corre
-- cada hora y reparte las ventas, más de día que de noche, para que «nuevas hoy»
-- vaya creciendo a lo largo del día como en un hotel de verdad.
drop function if exists demo.vender(timestamptz);
create or replace function demo.vender(p_ahora timestamptz default now(), p_fraccion numeric default 1)
returns int
language plpgsql as $$
declare
  v_hoy date := demo.dia_hotel(p_ahora);
  v_unidades int;
  d date;
  v_dist int;
  v_lambda numeric;
  k int;
  i int;
  j int;
  n int;
  u uuid;
  v_creadas int := 0;
begin
  select count(*) into v_unidades from unidades un
   where un.activo and exists (select 1 from demo.precio_base pb where pb.tipo_unidad_id = un.tipo_unidad_id);

  for v_dist in 5..120 loop
    d := v_hoy + v_dist;
    -- Llegadas esperadas ese día × la parte que se vende con esta anticipación.
    v_lambda := v_unidades * demo.ocupacion(d) / 4.0
              * case when v_dist <= 59 then 0.7 / 55 else 0.3 / 61 end
              * p_fraccion;
    k := floor(v_lambda + random())::int;
    for i in 1..k loop
      n := 2 + floor(random() * 5)::int;
      for j in 1..8 loop
        select un.id into u from unidades un
         where un.activo and exists (select 1 from demo.precio_base pb where pb.tipo_unidad_id = un.tipo_unidad_id)
         order by random() limit 1;
        if demo.unidad_libre(u, d, d + n) then
          perform demo.crear_estadia(u, d, n, p_ahora - random() * interval '1 hour', p_ahora);
          v_creadas := v_creadas + 1;
          exit;
        end if;
      end loop;
    end loop;
  end loop;
  return v_creadas;
end
$$;

-- ── Salida: saldo, factura y estado ─────────────────────────────────────────
create or replace function demo.cerrar(p_reserva uuid, p_emitida timestamptz) returns void
language plpgsql as $$
declare
  v_total numeric;
  v_salida date;
  v_consumos numeric;
  v_pagado numeric;
  v_cuenta numeric;
  v_neto numeric;
  v_nro int;
  x double precision;
begin
  select r.total, upper(e.periodo) into v_total, v_salida
    from reservas r join estadias e on e.reserva_id = r.id where r.id = p_reserva;
  select coalesce(sum(cantidad * precio_unitario), 0) into v_consumos from consumos where reserva_id = p_reserva;
  select coalesce(sum(monto), 0) into v_pagado from pagos
   where reserva_id = p_reserva and estado = 'aprobado' and tipo <> 'reembolso';
  v_cuenta := v_total + v_consumos;

  if v_cuenta - v_pagado > 0.009 then
    x := demo.azar(p_reserva, 'medio-saldo');
    insert into pagos (reserva_id, medio, tipo, monto, moneda, estado, nota, creado_por, creado_en)
    values (p_reserva,
            case when x < 0.35 then 'tarjeta' when x < 0.51 then 'payway' when x < 0.67 then 'stripe'
                 when x < 0.84 then 'transferencia' else 'efectivo' end::medio_pago,
            'saldo', v_cuenta - v_pagado, 'USD', 'aprobado', '', demo.admin(),
            least(p_emitida - interval '5 minutes',
                  demo.instante(v_salida, time '10:00') + demo.azar(p_reserva, 'hora-saldo') * interval '50 minutes'));
  end if;

  if not exists (select 1 from facturas where reserva_id = p_reserva) then
    update puntos_venta set ultimo_numero = ultimo_numero + 1 where numero = 1 returning ultimo_numero into v_nro;
    v_neto := round(v_cuenta / 1.21, 2);
    insert into facturas (reserva_id, numero, total, moneda, cae, cae_vto, punto_venta, tipo_comprobante,
                          emitida_por, emitida_en, neto, iva, alicuota_iva, condicion_iva_receptor,
                          numero_fiscal, cae_solicitado_en)
    values (p_reserva,
            demo.codigo_libre('FAC-' || to_char(v_salida, 'YYYYMMDD') || '-', p_reserva, 'facturas'),
            v_cuenta, 'USD', '7' || lpad(floor(random() * 1e13)::bigint::text, 13, '0'),
            demo.dia_hotel(p_emitida) + 10, 1, 'B', demo.admin(), p_emitida, v_neto, v_cuenta - v_neto, 21,
            'consumidor_final', '0001-' || lpad(v_nro::text, 8, '0'), p_emitida - interval '80 milliseconds');
  end if;

  update reservas set estado = 'checkout' where id = p_reserva;
  update estadias set estado = 'checkout' where reserva_id = p_reserva;

  -- Puntos de fidelidad, como el check-out de la app: uno cada USD 10 del total
  -- de la reserva (`puntosPorEstadia`, src/lib/domain/fidelidad.ts). Hasta el
  -- 12/12 el reloj no los sumaba y los huéspedes de las salidas simuladas
  -- quedaban sin los puntos de esa estadía.
  update huespedes h set puntos = coalesce(h.puntos, 0) + floor(greatest(v_total, 0) / 10)::int
    from reservas r
   where r.id = p_reserva and h.id = r.huesped_id;
end
$$;

-- ── El reloj: lo que pasó en el hotel hasta `p_ahora` ───────────────────────
create or replace function demo.avanzar(p_ahora timestamptz default now()) returns text
language plpgsql as $$
declare
  v_hoy date := demo.dia_hotel(p_ahora);
  v_admin uuid := demo.admin();
  v_marca constant text := 'Historial de demostración';
  r record;
  x double precision;
  v_dia date;
  v_orden int := 0;
  v_emitida timestamptz;
  v_productos text[] := array['EXC-PMCLAS', 'EXC-MINITRK', 'EXC-TODOGLA', 'TRA-AERO'];
  v_prod record;
  i int;
  v_puntaje int;
  v_positivos text[] := array[
    'Todo muy bien, el traslado puntual.',
    'Excelente atención y la vista al lago es increíble.',
    'El desayuno, de lo mejor. Volveríamos.',
    'Personal muy amable, nos ayudaron con las excursiones.',
    'Buena relación precio-calidad.',
    'Muy cómodo y limpio. La calefacción, perfecta.',
    'Volveremos el año que viene.'];
  v_comentario text;
  v_hora text;
  c_senias int := 0; c_llegadas int := 0; c_noshow int := 0; c_cancel int := 0;
  c_consumos int := 0; c_salidas int := 0; c_encuestas int := 0; c_respuestas int := 0; c_ventas int := 0;
begin
  -- Sin disparadores: el historial no deja filas de auditoría ni descuenta stock.
  set local session_replication_role = replica;

  -- 1 · Cancelaciones que ya ocurrieron (sin seña, antes de llegar).
  for r in
    select re.id, demo.cancelacion(re.id, re.creada_en) cuando
      from reservas re join estadias e on e.reserva_id = re.id
     where re.notas = v_marca and re.estado in ('pendiente', 'confirmada')
       and demo.cancelacion(re.id, re.creada_en) <= p_ahora
       and demo.cancelacion(re.id, re.creada_en) < demo.instante(lower(e.periodo), time '14:00')
       and not exists (select 1 from pagos p where p.reserva_id = re.id)
  loop
    update reservas set estado = 'cancelada', cancelada_en = r.cuando where id = r.id;
    update estadias set estado = 'cancelada' where reserva_id = r.id;
    c_cancel := c_cancel + 1;
  end loop;

  -- 2 · Señas: el 30 % al día siguiente de reservar.
  for r in
    select re.id, re.total, re.estado, re.creada_en from reservas re
     where re.estado in ('pendiente', 'confirmada', 'pagada', 'in_house')
       and demo.es_simulada(re.notas, re.creada_en)
       and re.creada_en + interval '1 day' <= p_ahora
       and demo.cancelacion(re.id, re.creada_en) is null
       and not exists (select 1 from pagos p where p.reserva_id = re.id)
  loop
    x := demo.azar(r.id, 'medio-senia');
    insert into pagos (reserva_id, medio, tipo, monto, moneda, estado, nota, creado_por, creado_en)
    values (r.id, (array['transferencia', 'stripe', 'tarjeta', 'mercadopago'])[1 + floor(x * 4)::int]::medio_pago,
            'senia', round(r.total * 0.3, 2), 'USD', 'aprobado', '', v_admin, r.creada_en + interval '1 day');
    if r.estado = 'pendiente' then
      update reservas set estado = 'confirmada' where id = r.id;
      update estadias set estado = 'confirmada' where reserva_id = r.id;
    end if;
    c_senias := c_senias + 1;
  end loop;

  -- 3 · Llegadas (desde las 14): check-in, o no-show para uno de cada cuarenta.
  for r in
    select re.id, re.notas from reservas re join estadias e on e.reserva_id = re.id
     where re.estado in ('confirmada', 'pagada')
       and demo.es_simulada(re.notas, re.creada_en)
       and demo.instante(lower(e.periodo), time '14:00') <= p_ahora
     order by lower(e.periodo), re.id
  loop
    if r.notas = v_marca and demo.azar(r.id, 'no-show') < 0.024 then
      update reservas set estado = 'no_show' where id = r.id;
      update estadias set estado = 'no_show' where reserva_id = r.id;
      c_noshow := c_noshow + 1;
    else
      update reservas set estado = 'in_house' where id = r.id;
      update estadias set estado = 'in_house' where reserva_id = r.id;
      c_llegadas := c_llegadas + 1;
    end if;
  end loop;

  -- 4 · Consumos: la mitad de los alojados contrata una o dos excursiones al día
  --     siguiente de llegar.
  for r in
    select re.id, lower(e.periodo) entrada from reservas re join estadias e on e.reserva_id = re.id
     where re.estado = 'in_house' and re.notas = v_marca
       and demo.instante(lower(e.periodo) + 1, time '19:00') <= p_ahora
       and demo.azar(re.id, 'consumo') < 0.5
       and not exists (select 1 from consumos c where c.reserva_id = re.id)
  loop
    for i in 1..case when demo.azar(r.id, 'consumo-2') < 0.49 then 2 else 1 end loop
      select id, precio into v_prod from productos_servicios
       where codigo = v_productos[1 + floor(demo.azar(r.id, 'producto-' || i) * 4)::int];
      insert into consumos (reserva_id, producto_id, cantidad, precio_unitario, fecha, cargado_por, creado_en)
      values (r.id, v_prod.id, 2, v_prod.precio, r.entrada + 1, v_admin,
              least(p_ahora, demo.instante(r.entrada + 1, time '19:00')
                             + demo.azar(r.id, 'hora-consumo-' || i) * interval '2 hours'));
      c_consumos := c_consumos + 1;
    end loop;
  end loop;

  -- 5 · Salidas (desde las 11): saldo, factura correlativa y check-out, en orden.
  for r in
    select re.id, upper(e.periodo) salida from reservas re join estadias e on e.reserva_id = re.id
     where re.estado = 'in_house'
       and demo.es_simulada(re.notas, re.creada_en)
       and demo.instante(upper(e.periodo), time '11:00') <= p_ahora
     order by upper(e.periodo), re.id
  loop
    if r.salida is distinct from v_dia then
      v_dia := r.salida;
      v_orden := 0;
    end if;
    v_emitida := least(p_ahora, demo.instante(r.salida, time '11:00') + v_orden * interval '3 minutes');
    perform demo.cerrar(r.id, v_emitida);
    v_orden := v_orden + 1;
    c_salidas := c_salidas + 1;
  end loop;

  -- 6 · Encuestas: se envían al día siguiente a dos de cada tres, y responde el 70 %.
  for r in
    select f.reserva_id, f.emitida_en from facturas f join reservas re on re.id = f.reserva_id
     where re.estado = 'checkout' and demo.es_simulada(re.notas, re.creada_en)
       and f.emitida_en >= '2026-11-20'
       and f.emitida_en + interval '25 hours' <= p_ahora
       and demo.azar(f.reserva_id, 'encuesta') < 0.67
       and not exists (select 1 from encuestas_satisfaccion s where s.reserva_id = f.reserva_id)
  loop
    insert into encuestas_satisfaccion (reserva_id, enviada_en)
    values (r.reserva_id, r.emitida_en + interval '25 hours');
    c_encuestas := c_encuestas + 1;
  end loop;

  for r in
    select s.id, s.reserva_id, s.enviada_en, tu.categoria::text categoria
      from encuestas_satisfaccion s
      join estadias e on e.reserva_id = s.reserva_id
      join tipos_unidad tu on tu.id = e.tipo_unidad_id
     where s.respondida_en is null and s.enviada_en >= '2026-11-20'
       and s.enviada_en + interval '30 hours' <= p_ahora
       and demo.azar(s.reserva_id, 'responde') < 0.69
  loop
    x := demo.azar(r.reserva_id, 'puntaje');
    v_puntaje := case when x < 0.297 then 10 when x < 0.609 then 9 when x < 0.753 then 8
                      when x < 0.914 then 7 when x < 0.933 then 6 when x < 0.952 then 5
                      when x < 0.972 then 4 else 3 end;
    v_comentario := null;
    if demo.azar(r.reserva_id, 'comenta') < 0.6 then
      if v_puntaje <= 6 then
        v_comentario := case when r.categoria = 'hosteria' and demo.azar(r.reserva_id, 'queja') < 0.5
                             then 'La habitación era más chica de lo que esperaba.'
                             else 'Hubo demora en el check-in.' end;
      elsif r.categoria = 'cabana' and demo.azar(r.reserva_id, 'familia') < 0.15 then
        v_comentario := 'La cabaña, impecable. Ideal para ir en familia.';
      else
        v_comentario := v_positivos[1 + floor(demo.azar(r.reserva_id, 'frase') * 7)::int];
      end if;
    end if;
    update encuestas_satisfaccion
       set respondida_en = r.enviada_en + interval '30 hours', puntaje = v_puntaje, comentario = v_comentario
     where id = r.id;
    c_respuestas := c_respuestas + 1;
  end loop;

  -- 7 · Housekeeping, una vez por día después de las 11: lo que se desocupó hoy
  --     queda para limpiar; el resto, limpio.
  if (p_ahora at time zone 'America/Argentina/Rio_Gallegos')::time >= time '11:00'
     and coalesce((select valor from demo.estado where clave = 'housekeeping'), '') <> v_hoy::text then
    update unidades set estado = 'limpia' where activo and estado in ('sucia', 'inspeccionada');
    update unidades un set estado = 'sucia'
     where un.activo and un.estado <> 'bloqueada'
       and exists (select 1 from estadias e where e.unidad_id = un.id and upper(e.periodo) = v_hoy
                     and e.estado = 'checkout');
    insert into demo.estado values ('housekeeping', v_hoy::text)
    on conflict (clave) do update set valor = excluded.valor;
  end if;

  --     Y a la tarde se limpia lo que se desocupó hoy: de a poco desde las 12 y
  --     todo listo a las 16, antes de las llegadas de la tarde. Sin esto las
  --     habitaciones de las salidas quedaban sucias hasta las 11 del día
  --     siguiente, y a la noche el tablero de housekeeping mostraba un hotel sin
  --     limpiar. Sólo toca las que se desocuparon hoy: lo que alguien marque a
  --     mano en la demo queda como lo dejó.
  if extract(hour from p_ahora at time zone 'America/Argentina/Rio_Gallegos') >= 12 then
    update unidades un set estado = 'limpia'
     where un.activo and un.estado = 'sucia'
       and exists (select 1 from estadias e where e.unidad_id = un.id and upper(e.periodo) = v_hoy
                     and e.estado = 'checkout')
       and demo.azar(un.id, 'limpieza-' || v_hoy::text)
           < (extract(hour from p_ahora at time zone 'America/Argentina/Rio_Gallegos') - 11) / 5.0;
  end if;

  -- 8 · Ventas nuevas, una vez por hora: de 9 a 22 se vende cinco veces más
  --     que de noche (14 horas × 1,5 + 10 × 0,3 = las 24 partes del día).
  v_hora := to_char(p_ahora at time zone 'America/Argentina/Rio_Gallegos', 'YYYY-MM-DD HH24');
  if coalesce((select valor from demo.estado where clave = 'ventas'), '') < v_hora then
    c_ventas := demo.vender(p_ahora,
      case when extract(hour from p_ahora at time zone 'America/Argentina/Rio_Gallegos') between 9 and 22
           then 1.5 else 0.3 end / 24);
    insert into demo.estado values ('ventas', v_hora)
    on conflict (clave) do update set valor = excluded.valor;
  end if;

  return format('cancelaciones %s · señas %s · llegadas %s · no-show %s · consumos %s · salidas %s · '
                'encuestas %s · respuestas %s · ventas %s',
                c_cancel, c_senias, c_llegadas, c_noshow, c_consumos, c_salidas, c_encuestas, c_respuestas, c_ventas);
end
$$;

revoke all on all functions in schema demo from public, anon, authenticated;
revoke all on all tables in schema demo from public, anon, authenticated;

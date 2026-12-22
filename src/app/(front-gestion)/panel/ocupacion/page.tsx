import Link from 'next/link'
import { requerirAcceso } from '@/lib/auth/session'
import { crearClienteServidor } from '@/lib/supabase/server'
import { ETIQUETAS_ESTADO_RESERVA, type EstadoReserva } from '@/lib/domain/reservas'
import {
  ESTADOS_HK,
  ETIQUETAS_ESTADO_HK,
  type EstadoHousekeeping,
} from '@/lib/domain/unidades'
import {
  bloquesRepitenCategorias,
  claveEstado,
  ESTADOS_EN_GRILLA,
  periodoEnGrilla,
  prevaleceEnCelda,
  resumenPorDia,
  tonoOcupacion,
  totalesDeVentana,
  type EstadiaGrilla,
  type ResumenDia,
} from '@/lib/domain/grilla'
import {
  hoyISO,
  sumarDias,
  listaDias,
  parsearPeriodo,
  contieneDia,
  rangoISO,
  formatoFechaCorta,
  diasEntre,
} from '@/lib/fechas'
import { formatearUSD, porNoche } from '@/lib/domain/moneda'
import { construirQuery, mensajeDe } from '@/lib/listados'
import { registrarFalla } from '@/lib/acciones'
import { MENSAJES_RECHAZO_ARRASTRE } from '@/lib/domain/arrastre-grilla'
import { ArrastreDeReservas, type TramoDeUnidad } from './arrastre'
import { Icono } from '../_components/iconos'
import {
  BarraHerramientas,
  Chip,
  Encabezado,
  EstadoUnidad,
  EstadoVacio,
  Kpi,
  Mensaje,
  Pagina,
  Tarjeta,
  botonClases,
} from '../_components/ui'

export const metadata = { title: 'Ocupación — Blanca Patagonia' }

const LETRA_DIA = ['D', 'L', 'M', 'M', 'J', 'V', 'S']
/** Ventanas de días que se pueden mostrar en la grilla. */
const VENTANAS = [14, 30] as const
const VENTANA_DEFECTO = 14

interface TipoRef {
  codigo: string
  nombre: string
  categoria: 'hosteria' | 'cabana'
}
interface UnidadRow {
  id: string
  nombre: string
  estado: EstadoHousekeeping
  /** Piso y bloque (migración 0042). Vacío = no cargado. */
  piso: string
  bloque: string
  orden: number
  tipo: TipoRef | null
}
interface EstadiaRow {
  unidad_id: string
  periodo: string
  estado: EstadoReserva
  /** Hace falta para el pax de la fila resumen. */
  huespedes: number
  reserva: {
    id: string
    codigo: string
    /** Total de la reserva completa; con las noches del período se saca el precio por noche. */
    total: number | null
    huesped: { apellido: string; nombre: string } | null
  } | null
}

/** Color del bloque de estadía dentro de la grilla. */
const COLOR_ESTADIA: Record<string, string> = {
  pendiente: 'bg-stone-300 text-stone-800',
  confirmada: 'bg-lago-500 text-white',
  pagada: 'bg-emerald-500 text-white',
  in_house: 'bg-lenga-500 text-white',
  // Apagado a propósito: es historia, no algo que haya que atender.
  checkout: 'bg-stone-200 text-stone-600',
}

/**
 * Filas del resumen, en el orden en que se muestran.
 *
 * Se declara como tabla y no como seis bloques de JSX repetidos: son la misma
 * celda con distinto número, y así agregar una fila —pax de menores, por
 * ejemplo— es sumar una entrada acá.
 *
 * El orden sigue el de la planilla que ya usaba recepción en WinPAX (Ocupadas /
 * Libres / Pax / Llegadas / Salidas): arriba lo que se vende, después quién está
 * alojado, y al final el movimiento del día. El % de ocupación se agrega al pie
 * —esa planilla no lo tenía— porque es el dato que resume los otros cinco.
 */
const FILAS_RESUMEN: readonly {
  clave: string
  titulo: string
  valor: (r: ResumenDia) => number
}[] = [
  { clave: 'ocupadas', titulo: 'Ocupadas', valor: (r) => r.ocupadas },
  { clave: 'libres', titulo: 'Libres', valor: (r) => r.libres },
  { clave: 'pax', titulo: 'Pax', valor: (r) => r.pax },
  { clave: 'llegadas', titulo: 'Llegadas', valor: (r) => r.llegadas },
  { clave: 'salidas', titulo: 'Salidas', valor: (r) => r.salidas },
  { clave: 'ocupacion', titulo: '% ocupación', valor: (r) => r.ocupacionPct },
]

/**
 * Lo que la grilla puede recibir en `?error=` después de una mudanza.
 *
 * Los rechazos se reusan del dominio en lugar de reescribirlos: son los mismos
 * que muestra el arrastre antes de soltar, y con dos copias del texto es
 * cuestión de tiempo que digan cosas distintas de lo mismo. Acá sólo se suman
 * los que el dominio no conoce, que son fallas de escritura.
 *
 * Hay fallback en el render, así que un motivo nuevo sin mapear igual muestra
 * algo (Fase 20).
 */
const MENSAJES_ERROR: Record<string, string> = {
  ...MENSAJES_RECHAZO_ARRASTRE,
  sin_destino: 'No se indicó a qué habitación mudar la reserva.',
  sin_estadia: 'Esa reserva no tiene una estadía para mudar.',
  lectura_estadia: 'No se pudo leer la estadía para mudarla. No se cambió nada — probá de nuevo.',
  destino_inexistente: 'La habitación de destino ya no existe.',
  mudanza: 'No se pudo cambiar la habitación. Probá de nuevo.',
  recotizar_facturada:
    'El huésped quedó mudado, pero el precio no se recotizó: la reserva ya está facturada y el total no puede cambiar contra el comprobante emitido.',
  tarifa_destino:
    'La habitación cambió, pero no hay tarifa cargada para el tipo nuevo: revisá el total en la ficha.',
  tarifa_tipo_verificar:
    'La habitación cambió, pero no se pudo verificar si la reserva es neta o rack: revisá el total en la ficha antes de facturar.',
  total:
    'La habitación cambió, pero no se pudo actualizar el total. Revisalo en la ficha de la reserva.',
}

function esFinDeSemana(iso: string): boolean {
  const d = new Date(iso + 'T00:00:00Z').getUTCDay()
  return d === 0 || d === 6
}

export default async function OcupacionPage({
  searchParams,
}: {
  searchParams: Promise<{
    desde?: string
    dias?: string
    cat?: string
    bloque?: string
    piso?: string
    hk?: string
    error?: string
    ok?: string
  }>
}) {
  await requerirAcceso('ocupacion')
  const sp = await searchParams

  const hoy = hoyISO()
  // Una fecha con forma válida pero imposible (2026-13-45) hacía lanzar a `sumarDias`.
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(sp.desde ?? '') && !Number.isNaN(Date.parse(`${sp.desde}T00:00:00Z`)) ? sp.desde! : hoy
  const ventana = VENTANAS.includes(Number(sp.dias) as (typeof VENTANAS)[number])
    ? Number(sp.dias)
    : VENTANA_DEFECTO
  const categoria = sp.cat === 'hosteria' || sp.cat === 'cabana' ? sp.cat : undefined
  const bloque = sp.bloque?.trim() || undefined
  const piso = sp.piso?.trim() || undefined
  const estadoHk = ESTADOS_HK.includes(sp.hk as EstadoHousekeeping)
    ? (sp.hk as EstadoHousekeeping)
    : undefined

  const hasta = sumarDias(desde, ventana)
  const dias = listaDias(desde, ventana)

  const supabase = await crearClienteServidor()
  const [
    { data: unidadesData, error: eUnidades },
    { data: estadiasData, error: eEstadias },
  ] = await Promise.all([
    supabase
      .from('unidades')
      .select('id, nombre, estado, piso, bloque, orden, tipo:tipos_unidad(codigo, nombre, categoria)')
      .eq('activo', true),
    supabase
      .from('estadias')
      .select(
        'unidad_id, periodo, estado, huespedes, reserva:reservas(id, codigo, total, huesped:huespedes!reservas_huesped_id_fkey(apellido, nombre))',
      )
      // Con `checkout`: sin él, la grilla borraba la historia apenas recepción
      // hacía el check-out (ver `ESTADOS_EN_GRILLA`).
      .in('estado', [...ESTADOS_EN_GRILLA])
      // Un día antes de la ventana: una estadía que TERMINA el primer día
      // visible no ocupa ninguna noche de la ventana (el fin es excluido), así
      // que con el rango exacto no venía, y la fila «Salidas» del primer día
      // —que por omisión es HOY— marcaba siempre cero.
      .overlaps('periodo', rangoISO(sumarDias(desde, -1), hasta)),
  ])
  registrarFalla(eUnidades, 'ocupacion:unidades')
  registrarFalla(eEstadias, 'ocupacion:estadias')
  // Si `estadias` falla y `unidades` no, la grilla se vería LIBRE por completo:
  // el peor fallo posible acá es mostrar como vacío lo que en realidad está
  // ocupado. El aviso de abajo evita leer eso como disponibilidad real.
  const fallaLectura = Boolean(eUnidades || eEstadias)

  const todasUnidades = (unidadesData ?? []) as unknown as UnidadRow[]
  const estadias = (estadiasData ?? []) as unknown as EstadiaRow[]

  // ── Filtros ────────────────────────────────────────────────────────────────
  // Bloque y piso llegan de la migración 0042. Los valores disponibles se derivan
  // de los datos y no de una lista fija: el hotel puede nombrar sus sectores como
  // quiera, y una lista codificada mostraría opciones que no existen.
  const bloques = [...new Set(todasUnidades.map((u) => u.bloque).filter(Boolean))].sort()
  const pisos = [...new Set(todasUnidades.map((u) => u.piso).filter(Boolean))].sort()
  // Si cada bloque es exactamente una categoría (en este hotel: «Hostería» y
  // «Cabañas»), la fila de bloques repite la de Hostería / Cabañas y no se muestra.
  const filtroBloqueRepetido = bloquesRepitenCategorias(
    todasUnidades.map((u) => ({ bloque: u.bloque, categoria: u.tipo?.categoria })),
  )

  let unidades = categoria
    ? todasUnidades.filter((u) => u.tipo?.categoria === categoria)
    : todasUnidades
  if (bloque) unidades = unidades.filter((u) => u.bloque === bloque)
  if (piso) unidades = unidades.filter((u) => u.piso === piso)
  if (estadoHk) unidades = unidades.filter((u) => u.estado === estadoHk)

  // Se ordena por el recorrido físico: bloque, piso, orden dentro del piso. Es el
  // camino que hace la mucama, y `orden` existe justamente porque el alfabético
  // pone «10» antes que «9».
  unidades = [...unidades].sort((a, b) => {
    if (a.bloque !== b.bloque) return a.bloque.localeCompare(b.bloque)
    if (a.piso !== b.piso) return a.piso.localeCompare(b.piso, 'es', { numeric: true })
    if (a.orden !== b.orden) return a.orden - b.orden
    const ta = a.tipo?.nombre ?? ''
    const tb = b.tipo?.nombre ?? ''
    if (ta !== tb) return ta < tb ? -1 : 1
    return a.nombre.localeCompare(b.nombre, 'es', { numeric: true })
  })

  // unidad_id -> (día -> estadía)
  const porUnidad = new Map<string, Map<string, EstadiaRow>>()
  /*
    Dos estructuras más que salen del MISMO recorrido, para el arrastre.

    `rangoDeEstadia` guarda el período ya parseado: una estadía de diez noches
    ocupa diez celdas, y cada una necesita las fechas del bloque ENTERO para
    poder anunciarlas al arrastrarlo. Sin esto se volvería a parsear el mismo
    `daterange` una vez por celda.

    `ocupacionPorUnidad` es lo que le permite al navegador contestar «esa
    habitación ya está ocupada» sin ir al servidor. Son los mismos datos que ya
    se trajeron para dibujar la grilla: no hay una consulta más.
  */
  const rangoDeEstadia = new Map<EstadiaRow, { desde: string; hasta: string }>()
  const ocupacionPorUnidad: Record<string, TramoDeUnidad[]> = {}
  // El tramo que se dibuja y se cuenta: igual al período, salvo en un check-out
  // anticipado, que se corta en hoy (`periodoEnGrilla`). `rangoDeEstadia` sigue
  // guardando el período ENTERO, que es el que da el precio por noche.
  const tramoVisible = new Map<EstadiaRow, { desde: string; hasta: string }>()
  for (const e of estadias) {
    const p = parsearPeriodo(e.periodo)
    rangoDeEstadia.set(e, p)
    const tramo = periodoEnGrilla(e.estado, p, hoy)
    if (!tramo) continue
    tramoVisible.set(e, tramo)
    // Un check-out ya no ocupa la habitación: no puede chocar con un arrastre.
    if (e.estado !== 'checkout') {
      ;(ocupacionPorUnidad[e.unidad_id] ??= []).push({
        reservaId: e.reserva?.id ?? '',
        desde: p.desde,
        hasta: p.hasta,
      })
    }
    const mapa = porUnidad.get(e.unidad_id) ?? new Map<string, EstadiaRow>()
    for (const dia of dias) {
      if (contieneDia(tramo, dia) && prevaleceEnCelda(mapa.get(dia)?.estado, e.estado)) {
        mapa.set(dia, e)
      }
    }
    porUnidad.set(e.unidad_id, mapa)
  }

  // ── Resumen por día ────────────────────────────────────────────────────────
  // La fila de abajo de la grilla y los indicadores de arriba salen de la MISMA
  // cuenta (`resumenPorDia` → `totalesDeVentana`). Antes los indicadores se
  // calculaban acá a mano; con dos cuentas separadas era cuestión de tiempo que
  // mostraran números que no cerraran entre sí.
  //
  // Solo entran las estadías de las unidades visibles: si está filtrado por
  // cabañas, la ocupación tiene que ser la de las cabañas.
  const idsVisibles = new Set(unidades.map((u) => u.id))
  const paraResumen: EstadiaGrilla[] = estadias
    .filter((e) => idsVisibles.has(e.unidad_id) && tramoVisible.has(e))
    .map((e) => ({
      unidadId: e.unidad_id,
      periodo: tramoVisible.get(e)!,
      estado: e.estado,
      huespedes: e.huespedes ?? 1,
      // La salida va en la fecha prevista aunque el tramo dibujado esté recortado.
      salida: rangoDeEstadia.get(e)!.hasta,
    }))

  const resumen = resumenPorDia(dias, unidades.length, paraResumen)
  const totales = totalesDeVentana(resumen)

  // Día de referencia del indicador de «libres»: hoy si está a la vista, y si no
  // el primero de la ventana. Sin esto, al navegar al mes que viene el indicador
  // decía «libres hoy» calculado sobre un día que no está en pantalla.
  const diaReferencia = resumen.find((r) => r.dia === hoy) ?? resumen[0]
  const esHoyReferencia = diaReferencia?.dia === hoy

  // Los filtros que pueden dejar la grilla sin ninguna unidad. La fecha y la
  // ventana no cuentan: mueven los días, no achican el listado.
  const hayFiltrosDeUnidad = Boolean(categoria || bloque || piso || estadoHk)

  // Lo mínimo que el diálogo de mudanza necesita saber de cada unidad.
  // `activa` es siempre `true` porque la consulta ya filtra por `activo`; se manda
  // igual para que quien decida siga siendo la regla de dominio y no esta consulta.
  const unidadesArrastre = unidades.map((u) => ({
    id: u.id,
    nombre: u.nombre,
    tipoCodigo: u.tipo?.codigo ?? '',
    tipoNombre: u.tipo?.nombre ?? '',
    activa: true,
  }))

  const vigentes = {
    desde: sp.desde,
    dias: sp.dias,
    cat: sp.cat,
    bloque,
    piso,
    hk: estadoHk,
  }

  return (
    <Pagina ancho="ancho">
      <Encabezado
        titulo="Ocupación"
        descripcion={`${formatoFechaCorta(desde)} — ${formatoFechaCorta(sumarDias(hasta, -1))} · ${unidades.length} unidades`}
        icono="ocupacion"
        acciones={
          <>
            <Link
              href={`/panel/ocupacion${construirQuery(vigentes, { desde: sumarDias(desde, -ventana) })}`}
              className={botonClases('secundario', 'px-2')}
              aria-label="Período anterior"
            >
              <Icono nombre="anterior" tam={16} />
            </Link>
            <Link
              href={`/panel/ocupacion${construirQuery(vigentes, { desde: undefined })}`}
              className={botonClases('secundario')}
            >
              Hoy
            </Link>
            <Link
              href={`/panel/ocupacion${construirQuery(vigentes, { desde: sumarDias(desde, ventana) })}`}
              className={botonClases('secundario', 'px-2')}
              aria-label="Período siguiente"
            >
              <Icono nombre="siguiente" tam={16} />
            </Link>
          </>
        }
      />

      {sp.error && (
        <Mensaje tono="error">
          {mensajeDe(MENSAJES_ERROR, sp.error, 'No se pudo completar la operación.')}
        </Mensaje>
      )}
      {sp.ok === 'mudanza' && <Mensaje tono="ok">La reserva cambió de habitación.</Mensaje>}
      {fallaLectura && (
        <Mensaje tono="error">
          No se pudo leer la ocupación completa — esta grilla puede mostrar unidades libres que en
          realidad están ocupadas. Revisá directamente en la reserva antes de vender.
        </Mensaje>
      )}

      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          titulo="Ocupación del período"
          valor={`${totales.ocupacionPct}%`}
          detalle={`${totales.nochesOcupadas} de ${totales.nochesDisponibles} noches`}
          icono="ocupacion"
        />
        <Kpi
          titulo={esHoyReferencia ? 'Libres hoy' : `Libres el ${formatoFechaCorta(diaReferencia?.dia ?? desde)}`}
          valor={String(diaReferencia?.libres ?? unidades.length)}
          detalle="unidades sin ocupar"
          icono="ok"
          tono="exito"
        />
        <Kpi
          titulo="Movimiento del período"
          valor={`${totales.llegadas} / ${totales.salidas}`}
          detalle="llegadas / salidas"
          icono="reservas"
        />
        <Kpi
          titulo="Día más cargado"
          valor={totales.diaMasCargado ? `${totales.diaMasCargado.ocupacionPct}%` : '—'}
          detalle={
            totales.diaMasCargado ? formatoFechaCorta(totales.diaMasCargado.dia) : 'sin datos'
          }
          icono="alerta"
          tono={totales.diaMasCargado && totales.diaMasCargado.ocupacionPct >= 100 ? 'peligro' : 'alerta'}
        />
      </div>

      <BarraHerramientas>
        <form method="get" action="/panel/ocupacion" className="flex flex-wrap items-center gap-2">
          {sp.dias && <input type="hidden" name="dias" value={sp.dias} />}
          {categoria && <input type="hidden" name="cat" value={categoria} />}
          <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-stone-500 sm:flex-none">
            Ir a la fecha
            <input
              type="date"
              name="desde"
              defaultValue={desde}
              aria-label="Ir a la fecha"
              className="w-full min-w-0 max-w-full rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto"
            />
          </label>
          <button className={botonClases('secundario', 'w-full justify-center sm:w-auto')}>
              Ver
            </button>
        </form>

        <div className="flex gap-1.5">
          <Chip href={`/panel/ocupacion${construirQuery(vigentes, { cat: undefined })}`} activo={!categoria}>
            Todo
          </Chip>
          <Chip
            href={`/panel/ocupacion${construirQuery(vigentes, { cat: 'hosteria' })}`}
            activo={categoria === 'hosteria'}
          >
            Hostería
          </Chip>
          <Chip
            href={`/panel/ocupacion${construirQuery(vigentes, { cat: 'cabana' })}`}
            activo={categoria === 'cabana'}
          >
            Cabañas
          </Chip>
        </div>

        <div className="flex gap-1.5">
          {VENTANAS.map((v) => (
            <Chip
              key={v}
              href={`/panel/ocupacion${construirQuery(vigentes, { dias: v === VENTANA_DEFECTO ? undefined : v })}`}
              activo={ventana === v}
            >
              {v} días
            </Chip>
          ))}
        </div>

        {/* ── Filtros por ubicación y estado de limpieza (paso 10) ────────────
            Los valores salen de los datos, no de una lista fija: el hotel nombra
            sus sectores como quiera, y una lista codificada ofrecería opciones
            inexistentes. Si no hay ningún bloque o piso cargado, el filtro no
            aparece — un desplegable vacío es peor que ninguno. Tampoco aparece
            si los bloques coinciden con las categorías: serían los mismos
            botones de arriba con otro nombre. */}
        {bloques.length > 1 && !filtroBloqueRepetido && (
          <div className="flex flex-wrap gap-1.5">
            <Chip href={`/panel/ocupacion${construirQuery(vigentes, { bloque: undefined })}`} activo={!bloque}>
              Todo el predio
            </Chip>
            {bloques.map((b) => (
              <Chip
                key={b}
                href={`/panel/ocupacion${construirQuery(vigentes, { bloque: b })}`}
                activo={bloque === b}
              >
                {b}
              </Chip>
            ))}
          </div>
        )}

        {pisos.length > 0 && (
          <form method="get" action="/panel/ocupacion" className="flex flex-wrap items-center gap-2">
            {sp.desde && <input type="hidden" name="desde" value={sp.desde} />}
            {sp.dias && <input type="hidden" name="dias" value={sp.dias} />}
            {categoria && <input type="hidden" name="cat" value={categoria} />}
            {bloque && <input type="hidden" name="bloque" value={bloque} />}
            <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-stone-500 sm:flex-none">
              Piso
              <select
                name="piso"
                defaultValue={piso ?? ''}
                aria-label="Filtrar por piso"
                className="w-full min-w-0 max-w-full rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto"
              >
                <option value="">Todos</option>
                {pisos.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <select
              name="hk"
              defaultValue={estadoHk ?? ''}
              aria-label="Filtrar por estado de limpieza"
              className="w-full min-w-0 max-w-full rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto"
            >
              <option value="">Toda limpieza</option>
              {ESTADOS_HK.map((e) => (
                <option key={e} value={e}>
                  {ETIQUETAS_ESTADO_HK[e]}
                </option>
              ))}
            </select>
            <button className={botonClases('secundario', 'w-full justify-center sm:w-auto')}>
              Filtrar
            </button>
          </form>
        )}

        {(bloque || piso || estadoHk) && (
          <Link
            href={`/panel/ocupacion${construirQuery({ desde: sp.desde, dias: sp.dias, cat: sp.cat })}`}
            className={botonClases('fantasma')}
          >
            Limpiar filtros
          </Link>
        )}
      </BarraHerramientas>

      {/*
        Calendario resumen, arriba de la grilla y no sólo al pie: es la misma
        cuenta que ya traía `resumenPorDia` (Fase 22, WinPAX) pero puesta como
        vista propia, para verla de entrada sin tener que llegar al final de
        la tabla de unidades. No es sticky —no hace falta: es chica y no
        compite por espacio con nada mientras se la lee—.
      */}
      {unidades.length > 0 && (
        <Tarjeta titulo="Calendario del período" className="mb-4 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse text-sm">
              <caption className="sr-only">
                Ocupadas, libres, pax, llegadas y salidas por día del período elegido.
              </caption>
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="sticky left-0 z-10 bg-white px-3 py-2 text-left text-xs font-medium text-stone-500">
                    &nbsp;
                  </th>
                  {dias.map((dia) => {
                    const esHoy = dia === hoy
                    return (
                      <th
                        key={dia}
                        aria-current={esHoy ? 'date' : undefined}
                        className={`min-w-10 px-1 py-2 text-center text-xs font-medium ${
                          esHoy
                            ? 'bg-lago-100 text-lago-900'
                            : esFinDeSemana(dia)
                              ? 'bg-stone-100 text-stone-500'
                              : 'text-stone-500'
                        }`}
                      >
                        <div>{LETRA_DIA[new Date(dia + 'T00:00:00Z').getUTCDay()]}</div>
                        <div className={esHoy ? 'font-semibold' : 'text-stone-600'}>
                          {formatoFechaCorta(dia)}
                        </div>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {FILAS_RESUMEN.map((fila) => (
                  <tr key={fila.clave} className="border-t border-stone-100">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-white px-3 py-1 text-left font-medium whitespace-nowrap text-stone-600"
                    >
                      {fila.titulo}
                    </th>
                    {resumen.map((r) => {
                      const valor = fila.valor(r)
                      const tono = fila.clave === 'ocupacion' ? tonoOcupacion(r.ocupacionPct) : null
                      return (
                        <td
                          key={r.dia}
                          className={`px-1 py-1 text-center tabular ${
                            tono === 'completo'
                              ? 'bg-red-100 font-semibold text-red-900'
                              : tono === 'alto'
                                ? 'bg-lenga-100 font-medium text-lenga-900'
                                : tono === 'medio'
                                  ? 'bg-calafate-100 text-calafate-900'
                                  : r.dia === hoy
                                    ? 'bg-lago-50 text-stone-700'
                                    : 'text-stone-600'
                          }`}
                        >
                          {valor === 0 && fila.clave !== 'ocupacion' ? (
                            <span className="text-stone-300">·</span>
                          ) : fila.clave === 'ocupacion' ? (
                            `${valor}%`
                          ) : (
                            valor
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>
      )}

      <Tarjeta className="overflow-hidden">
        {/*
          Sin unidades a la vista, la grilla quedaba con el encabezado de días, un
          cuerpo vacío y un pie con seis filas de ceros: se leía como «el hotel está
          vacío» cuando lo que pasa es que el filtro no dejó pasar nada. Era el único
          listado del módulo sin estado vacío.
        */}
        {unidades.length === 0 ? (
          hayFiltrosDeUnidad ? (
            <EstadoVacio
              titulo="Ninguna unidad coincide con los filtros"
              descripcion="No es que no haya disponibilidad: no hay unidades que cumplan con lo que está filtrado."
              accion={
                <Link
                  href={`/panel/ocupacion${construirQuery(vigentes, {
                    cat: undefined,
                    bloque: undefined,
                    piso: undefined,
                    hk: undefined,
                  })}`}
                  className={botonClases('secundario')}
                >
                  Limpiar filtros
                </Link>
              }
            />
          ) : (
            <EstadoVacio
              titulo="Todavía no hay unidades cargadas"
              descripcion="La grilla se arma con las habitaciones y cabañas activas."
              icono="ocupacion"
              accion={
                <Link href="/panel/config/ubicaciones" className={botonClases('primario')}>
                  Cargar unidades
                </Link>
              }
            />
          )
        ) : (
          <>
        <ArrastreDeReservas
          unidades={unidadesArrastre}
          ocupacion={ocupacionPorUnidad}
          ventana={{ desde, hasta }}
          filtros={vigentes}
        >
        {/*
          La grilla scrollea adentro suyo, con techo. No es un capricho: es lo que
          hace que las filas pegajosas funcionen.

          Antes era solo `overflow-x-auto`. Cuando `overflow-x` es `auto`, el
          `overflow-y` computa a `auto` también, así que este div ya era el
          scrollport vertical del `tfoot` — pero sin altura acotada nunca tenía nada
          que scrollear, su `scrollTop` era siempre 0 y el `sticky bottom-0` de la
          fila resumen no se pegaba a nada. El comentario del `tfoot` afirmaba que sí.

          Con techo, la grilla se lee como una planilla: los días arriba y el resumen
          abajo quedan a la vista mientras se recorren cuarenta unidades. Que es justo
          lo que recepción necesita, porque un número de ocupación sin saber de qué
          día es no sirve.
        */}
        {/*
          `contain-paint` está para un desborde muy concreto, y no es reemplazable
          por `overflow-hidden`.

          A 320 px la página se arrastraba 276 px de lado hacia espacio VACÍO: nada
          cortado, pero la pantalla se iba al costado sola. La causa son las celdas
          `sticky` de la columna congelada, que extienden la región de desbordamiento
          scrolleable de sus ancestros y se escapan del recorte normal del scrollport.
          Probado: `overflow-x: hidden` en el `main` NO lo frena, ni sacar el
          `whitespace-nowrap`, ni el `max-width`, ni pasar la tabla a `table-layout:
          fixed`. `contain: paint` sí, porque impone un recorte de pintado duro.

          No cambia nada visible: recorta en la caja de relleno, que es donde el
          contenedor de scroll ya recortaba.
        */}
        {/*
          Auditoría de calidad 2026-09-09: a 1024×768 (tablet) la grilla de 14
          días corta la última columna sin ningún indicio de que sigue para el
          costado — tiene scroll propio, no está rota, pero no se nota. Este
          aviso es visible hasta `xl` porque de ahí para abajo el ancho de la
          ventana no alcanza para mostrar los 14 días enteros.
        */}
        <p className="mb-2 text-xs text-stone-500 xl:hidden">
          Deslizá la grilla hacia el costado para ver el resto de los días.
        </p>
        <div className="max-h-[70vh] contain-paint overflow-auto overscroll-contain">
          <table className="min-w-full border-collapse text-sm">
            <caption className="sr-only">
              Grilla de ocupación por unidad y día. Las celdas libres abren una reserva nueva.
            </caption>
            {/*
              Capas de lo pegajoso, de atrás para adelante: la columna de unidades
              va en z-10, las dos barras (días arriba, resumen abajo) en z-20, y las
              dos esquinas donde una barra cruza la columna, en z-30. Sin esto la
              columna de unidades se dibuja ENCIMA de la fila resumen y le tapa el
              título justo cuando se la quiere leer.
            */}
            <thead>
              <tr className="border-b border-stone-200">
                <th className="sticky top-0 left-0 z-30 bg-stone-50 px-3 py-2 text-left font-medium text-stone-600">
                  Unidad
                </th>
                {dias.map((dia) => {
                  const esHoy = dia === hoy
                  return (
                    <th
                      key={dia}
                      aria-current={esHoy ? 'date' : undefined}
                      /*
                        El fondo del día común es explícito (`bg-white`) y no
                        heredado: una celda pegajosa sin fondo propio deja ver las
                        filas pasando por atrás.
                      */
                      className={`sticky top-0 z-20 min-w-10 px-1 py-2 text-center text-xs font-medium ${
                        esHoy
                          ? 'bg-lago-100 text-lago-900'
                          : esFinDeSemana(dia)
                            ? 'bg-stone-100 text-stone-500'
                            : 'bg-white text-stone-500'
                      }`}
                    >
                      <div>{LETRA_DIA[new Date(dia + 'T00:00:00Z').getUTCDay()]}</div>
                      <div className={esHoy ? 'font-semibold' : 'text-stone-600'}>
                        {formatoFechaCorta(dia)}
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {unidades.map((u) => {
                const mapa = porUnidad.get(u.id)
                return (
                  /* La zona donde se suelta es la FILA, no la celda: el
                     arrastre cambia de habitación y no de fechas, así que
                     apuntar a un día concreto sería pedir una puntería que
                     no cambia el resultado. */
                  <tr
                    key={u.id}
                    data-fila-unidad={u.id}
                    className="border-b border-stone-100 transition-colors last:border-0"
                  >
                    {/*
                      La columna congelada tiene techo en pantalla chica.

                      Con `whitespace-nowrap` y sin `max-w`, un tipo de unidad de
                      nombre largo («Cabaña Familiar Premium Vista al Lago») estiraba
                      la columna fija sin límite: en un teléfono se comía casi todo el
                      ancho y no quedaba lugar visible para las celdas de días, que
                      son el contenido de la pantalla. Se acota al ancho del pulgar y
                      se libera desde `sm`.
                    */}
                    <td className="sticky left-0 z-10 max-w-[13rem] bg-white px-3 py-1.5 whitespace-nowrap sm:max-w-none">
                      <div className="flex items-center gap-2">
                        <EstadoUnidad estado={u.estado} />
                        <span className="font-medium text-stone-800">{u.nombre}</span>
                        <span className="min-w-0 truncate text-xs text-stone-600" title={u.tipo?.nombre ?? undefined}>
                          {u.tipo?.nombre}
                          {/* Ubicación al lado del nombre: es lo que permite
                              reconocer dónde queda sin abrir otra pantalla. */}
                          {u.piso && <span className="ml-1.5">· piso {u.piso}</span>}
                        </span>

                        {/* ── Acciones rápidas (paso 10) ─────────────────────
                            WinPAX las tenía en la grilla y acá había que salir a
                            otra pantalla para cada una. Son enlaces y no botones
                            de acción directa a propósito: un clic accidental en
                            una grilla densa no puede cambiar el estado de una
                            habitación sin confirmación. Llevan a la pantalla que
                            corresponde, ya filtrada por esta unidad. */}
                        <span className="ml-1 flex items-center gap-1.5 text-xs">
                          <Link
                            href={`/panel/housekeeping?estado=${u.estado === 'sucia' ? 'sucia' : 'limpia'}`}
                            title={`Limpieza de ${u.nombre} — está ${ETIQUETAS_ESTADO_HK[u.estado].toLowerCase()}`}
                            className="text-stone-400 transition hover:text-lago-700"
                          >
                            <Icono nombre="housekeeping" tam={14} />
                            <span className="sr-only">
                              Limpieza de {u.nombre}: {ETIQUETAS_ESTADO_HK[u.estado]}
                            </span>
                          </Link>
                        </span>
                      </div>
                    </td>
                    {dias.map((dia) => {
                      const e = mapa?.get(dia)
                      const esHoy = dia === hoy

                      // Celda libre: atajo para crear una reserva de esa noche.
                      if (!e) {
                        return (
                          <td
                            key={dia}
                            className={`px-0.5 py-1.5 ${
                              esHoy ? 'bg-lago-50' : esFinDeSemana(dia) ? 'bg-stone-50' : ''
                            }`}
                          >
                            <Link
                              href={`/panel/reservas/nueva?check_in=${dia}&check_out=${sumarDias(dia, 1)}`}
                              title={`${u.nombre} libre el ${formatoFechaCorta(dia)} — crear reserva`}
                              className="group flex h-6 items-center justify-center rounded text-stone-400 transition hover:bg-lago-100 hover:text-lago-700"
                            >
                              {/* Con pantalla táctil, siempre visible: el «+» que sólo
                                  aparecía con el mouse encima no se descubría nunca en
                                  una tablet. Con mouse, al pasar o con el foco. */}
                              <span
                                aria-hidden="true"
                                className="text-xs opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100"
                              >
                                +
                              </span>
                              <span className="sr-only">
                                Reservar {u.nombre} el {formatoFechaCorta(dia)}
                              </span>
                            </Link>
                          </td>
                        )
                      }

                      const apellido = e.reserva?.huesped?.apellido ?? ''
                      const nombreEstado = ETIQUETAS_ESTADO_RESERVA[e.estado]

                      // Precio de la estadía: noches del PERÍODO (no de la
                      // ventana visible) por el total de la reserva. Sin
                      // noches o sin total no se divide ni se muestra nada —
                      // dividir por cero daría Infinity, y un total en null
                      // (reserva sin cotizar) no es un precio de USD 0.
                      const periodoEstadia = rangoDeEstadia.get(e)
                      const noches = periodoEstadia
                        ? diasEntre(periodoEstadia.desde, periodoEstadia.hasta)
                        : 0
                      const total = e.reserva?.total ?? null
                      const detallePrecio =
                        total != null && noches > 0
                          ? ` · ${formatearUSD(total)} total (${formatearUSD(porNoche(total, noches))}/noche)`
                          : ''
                      const etiqueta = `${e.reserva?.codigo ?? ''} · ${apellido} · ${nombreEstado}${detallePrecio}`

                      // El estado se comunica con LETRA + color, nunca sólo con
                      // color: cuatro bloques de colores distintos son cuatro
                      // bloques iguales para quien no los distingue, y acá el
                      // color era lo único que separaba «está paga» de «puede
                      // caerse». La celda mide ~40 px, así que no entra texto:
                      // entra una letra, y el nombre completo va en el title y
                      // en el texto para lector de pantalla. El precio sigue la
                      // misma regla: no entra como texto visible sin romper el
                      // `truncate` del apellido, así que va en el `title` del
                      // `<td>` (tooltip nativo) y en el texto para lector de
                      // pantalla, nunca solo en el color ni escondido del todo.
                      const bloque = (
                        <div
                          className={`flex items-center gap-0.5 rounded px-1 py-1 text-[10px] leading-tight ${
                            COLOR_ESTADIA[e.estado] ?? 'bg-stone-300 text-stone-800'
                          }`}
                        >
                          <span aria-hidden className="font-bold opacity-90">
                            {claveEstado(e.estado)}
                          </span>
                          <span className="truncate">
                            {apellido || e.reserva?.codigo?.slice(-4) || ''}
                          </span>
                          <span className="sr-only">
                            {`${u.nombre}, ${formatoFechaCorta(dia)}: ${nombreEstado}${apellido ? `, ${apellido}` : ''}${detallePrecio}`}
                          </span>
                        </div>
                      )
                      return (
                        <td key={dia} className="px-0.5 py-1.5" title={etiqueta}>
                          {e.reserva && e.estado !== 'checkout' ? (
                            /* Sigue siendo un enlace a la ficha: con el dedo
                               y con teclado no hay arrastre, y ése es el
                               camino que queda. Los data-* los lee el
                               envoltorio ArrastreDeReservas cuando el bloque
                               se agarra con el mouse; el período es el de la
                               ESTADÍA entera y no el de esta noche, porque lo
                               que se muda es la reserva completa. */
                            <Link
                              href={`/panel/reservas/${e.reserva.id}`}
                              draggable
                              data-bloque=""
                              data-reserva={e.reserva.id}
                              data-unidad={u.id}
                              data-estado={e.estado}
                              data-desde={rangoDeEstadia.get(e)?.desde}
                              data-hasta={rangoDeEstadia.get(e)?.hasta}
                              data-codigo={e.reserva.codigo}
                              data-huesped={apellido}
                              data-tipo={u.tipo?.codigo ?? ''}
                              className="block cursor-grab transition hover:opacity-80 active:cursor-grabbing"
                            >
                              {bloque}
                            </Link>
                          ) : e.reserva ? (
                            /* Una estadía terminada se abre igual, pero no
                               se arrastra: ya no ocupa la habitación, y
                               mudarla no tiene sentido (el dominio la
                               rechazaría como «finalizada»). */
                            <Link
                              href={`/panel/reservas/${e.reserva.id}`}
                              className="block transition hover:opacity-80"
                            >
                              {bloque}
                            </Link>
                          ) : (
                            bloque
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>

            {/* ── Fila resumen por día ────────────────────────────────────────
                Es lo que tenía WinPAX debajo de las habitaciones y lo que
                recepción mira para saber si la noche está vendida. Los
                indicadores de arriba son del período completo: un 60 % en la
                quincena no dice nada sobre si hoy quedan camas.

                Va en `tfoot` y no en `tbody` porque semánticamente es el
                resumen de la tabla, y así un lector de pantalla lo anuncia como
                tal, y queda pegada abajo del scrollport de la grilla. */}
            {/* Las líneas entre filas son sombras internas de cada celda y no
                bordes: con `border-collapse` el borde lo dibuja la tabla y NO
                acompaña al pegado, así que por esa franja de un píxel se veían
                las reservas que pasaban por debajo. */}
            <tfoot className="sticky bottom-0 z-20 bg-stone-50 text-xs">
              {FILAS_RESUMEN.map((fila, i) => (
                <tr
                  key={fila.clave}
                  className={
                    i === 0
                      ? '[&>*]:shadow-[inset_0_2px_0_var(--color-stone-300)]'
                      : '[&>*]:shadow-[inset_0_1px_0_var(--color-stone-200)]'
                  }
                >
                  <th
                    scope="row"
                    className="sticky left-0 z-30 bg-stone-50 px-3 py-1 text-left font-medium whitespace-nowrap text-stone-600"
                  >
                    {fila.titulo}
                  </th>
                  {resumen.map((r) => {
                    const valor = fila.valor(r)
                    const tono = fila.clave === 'ocupacion' ? tonoOcupacion(r.ocupacionPct) : null

                    return (
                      <td
                        key={r.dia}
                        className={`px-1 py-1 text-center tabular ${
                          tono === 'completo'
                            ? 'bg-red-100 font-semibold text-red-900'
                            : tono === 'alto'
                              ? 'bg-lenga-100 font-medium text-lenga-900'
                              : tono === 'medio'
                                ? 'bg-calafate-100 text-calafate-900'
                                : r.dia === hoy
                                  ? 'bg-lago-50 text-stone-700'
                                  : // Fondo propio en CADA celda: el del
                                    // `tfoot` no viaja con el pegado, y sin
                                    // éste se transparentaban las reservas
                                    // que pasaban por debajo.
                                    'bg-stone-50 text-stone-600'
                        }`}
                      >
                        {/* El valor exacto está escrito: el color sólo responde
                            «¿hay que preocuparse?». Y el 100 % lleva además un
                            texto para lector de pantalla, porque «15» y «15»
                            se leen igual estando completo o no. */}
                        {valor === 0 && fila.clave !== 'ocupacion' ? (
                          <span className="text-stone-300">·</span>
                        ) : (
                          <>
                            {fila.clave === 'ocupacion' ? `${valor}%` : valor}
                            {tono === 'completo' && <span className="sr-only"> — completo</span>}
                          </>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tfoot>
          </table>
        </div>
        </ArrastreDeReservas>
          </>
        )}
      </Tarjeta>

      {/* Referencia: cada estado con su LETRA además del color, para que la
          grilla se pueda leer sin distinguir colores. */}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-stone-500">
        <span className="font-medium text-stone-600">Referencia:</span>
        {(['pendiente', 'confirmada', 'pagada', 'in_house', 'checkout'] as const).map((e) => (
          <span key={e} className="flex items-center gap-1.5">
            <span
              className={`inline-flex size-4 items-center justify-center rounded text-[9px] font-bold ${
                COLOR_ESTADIA[e] ?? 'bg-stone-300 text-stone-800'
              }`}
              aria-hidden
            >
              {claveEstado(e)}
            </span>
            {ETIQUETAS_ESTADO_RESERVA[e]}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-4 rounded bg-calafate-100 ring-1 ring-calafate-200" aria-hidden />
          60 % o más
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-4 rounded bg-lenga-100 ring-1 ring-lenga-200" aria-hidden />
          85 % o más
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-4 rounded bg-red-100 ring-1 ring-red-200" aria-hidden />
          Completo
        </span>
        <span className="text-stone-600">· Clic en una celda libre para crear la reserva</span>
        {/* Se aclara que es con el mouse: en una tablet el gesto no existe, y
            una instrucción que no funciona es peor que no darla. El camino de
            siempre —abrir la reserva y cambiar la unidad— no se movió. */}
        <span className="text-stone-600">
          · Arrastrá una reserva con el mouse a otra fila para cambiarla de habitación
        </span>
      </div>
    </Pagina>
  )
}

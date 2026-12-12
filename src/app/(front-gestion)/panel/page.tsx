import { Suspense } from 'react'
import Link from 'next/link'
import { requerirAcceso } from '@/lib/auth/session'
import { crearClienteServidor } from '@/lib/supabase/server'
import {
  ESTADOS_ACTIVOS,
  ETIQUETAS_ESTADO_RESERVA,
  detalleReservasActivas,
  ocupaInventario,
  type EstadoReserva,
} from '@/lib/domain/reservas'
import { nombreCompleto } from '@/lib/domain/huespedes'
import { ETIQUETAS_ESTADO_HK, ESTADOS_HK, type EstadoHousekeeping } from '@/lib/domain/unidades'
import {
  hoyISO,
  sumarDias,
  parsearPeriodo,
  formatoFechaCorta,
  inicioDelDiaHotel,
  fechaHoraHotel,
  saludoDelHotel,
} from '@/lib/fechas'
import { figuraEnPlanillaDelDia } from '@/lib/domain/vistas-reservas'
import { faltantes as articulosFaltantes } from '@/lib/domain/inventario'
import { areasDe, esDireccion, type Area } from '@/lib/domain/permisos'
import { cronsAtrasados } from '@/lib/domain/crons'
import { registrarFalla } from '@/lib/acciones'
import { reservasConSaldoVencido } from '@/lib/reservas/atencion'
import { consultaReservas } from './reservas/consulta'
import { CajaDelHotel, CajaDelHotelCargando } from './_inicio/caja'
import { TONO_ESTADO } from './_components/estilos'
import { Icono, type NombreIcono } from './_components/iconos'
import { WidgetCotizacion, WidgetCotizacionCargando } from './_components/cotizacion'
import {
  Encabezado,
  EstadoUnidad,
  EstadoVacio,
  Etiqueta,
  Kpi,
  Mensaje,
  Tarjeta,
  botonClases,
  Pagina,
} from './_components/ui'

export const metadata = { title: 'Inicio — Blanca Patagonia' }

interface EstadiaDia {
  periodo: string
  estado: EstadoReserva
  unidad: { nombre: string } | null
  reserva: {
    id: string
    codigo: string
    estado: EstadoReserva
    huesped: { apellido: string; nombre: string } | null
  } | null
}

/** Fila de llegada o salida del día, con acceso directo a la reserva. */
function FilaMovimiento({ e }: { e: EstadiaDia }) {
  const r = e.reserva
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-stone-100 px-5 py-2.5 first:border-0">
      {/*
        El nombre va en su propia línea y ACOTADO, no fluyendo junto a la unidad.

        Antes los dos eran `span` en línea dentro del mismo `flex-1`: un apellido
        compuesto —«Fernández de la Vega Etchegoyen, María de los Ángeles
        Guadalupe», que es un nombre perfectamente normal— envolvía en cuatro
        renglones, empujaba la unidad al final del párrafo y descolocaba la
        etiqueta de estado y el código de reserva.

        Con `truncate` la fila mide siempre lo mismo y el listado se lee de un
        vistazo, que es para lo que existe. El nombre completo queda en el
        `title`, y de todos modos está a un clic en la ficha.
      */}
      <span className="min-w-0 flex-1">
        <span
          className="block truncate font-medium text-stone-800"
          title={r?.huesped ? nombreCompleto(r.huesped) : undefined}
        >
          {r?.huesped ? nombreCompleto(r.huesped) : 'Sin huésped'}
        </span>
        {e.unidad?.nombre && (
          <span className="block truncate text-xs text-stone-600">{e.unidad.nombre}</span>
        )}
      </span>
      {r && <Etiqueta tono={TONO_ESTADO[r.estado]}>{ETIQUETAS_ESTADO_RESERVA[r.estado]}</Etiqueta>}
      {r && (
        <Link
          href={`/panel/reservas/${r.id}`}
          className="text-sm font-medium text-lago-700 hover:underline"
        >
          {r.codigo}
        </Link>
      )}
    </li>
  )
}

type ClienteServidor = Awaited<ReturnType<typeof crearClienteServidor>>

/**
 * Reservas con consumos que todavía no tienen factura (la cuenta que se olvida
 * porque el huésped «ya se fue»: se cierra con la FACTURA, no con el check-out).
 *
 * Se cuenta con la MISMA consulta que muestra la vista «Consumos sin facturar»
 * del listado (`consultaReservas`): el aviso enlaza a esa vista, y antes, con una
 * cuenta propia y un enlace sin filtro, decía «6 cuentas» y abría todas las
 * reservas. `range(0, 0)` trae una sola fila: el número sale del `count` exacto.
 */
async function contarConsumosSinFacturar(
  supabase: ClienteServidor,
  hoy: string,
): Promise<{ cantidad: number; error: { message: string } | null }> {
  const { count, error } = await consultaReservas(supabase, { vista: 'sin_facturar', hoy }, null).range(0, 0)
  return { cantidad: count ?? 0, error }
}

export default async function DashboardPage() {
  const sesion = await requerirAcceso('dashboard')
  const supabase = await crearClienteServidor()
  const hoy = hoyISO()
  const mañana = sumarDias(hoy, 1)

  /*
    Tareas programadas atrasadas (0117). Un cron que dejó de correr no deja
    errores —simplemente no pasa nada—: las reservas pendientes dejan de
    expirar y los avisos dejan de salir. Sólo lo ve la dirección, que es quien
    puede resolverlo (y la única que lee esa tabla).
  */
  // Arranca ya y se espera después del `Promise.all` de abajo: era un viaje
  // a la base suelto, antes de todos los demás.
  const atrasadosPendientes = (async (): Promise<ReturnType<typeof cronsAtrasados>> => {
    // Sólo en producción: en desarrollo los crons no corren nunca y la alerta
    // estaría siempre encendida, que es la forma de enseñar a ignorarla.
    if (process.env.NODE_ENV !== 'production' || !esDireccion(sesion.rol)) return []
    const { data: corridas, error: eCorridas } = await supabase
      .from('cron_corridas')
      .select('nombre, ultima_ok')
    registrarFalla(eCorridas, 'dashboard:cron_corridas')
    // Si no se pudo leer, no se inventa una alarma: queda en el registro.
    return eCorridas ? [] : cronsAtrasados(corridas ?? [], new Date())
  })()

  const [
    { data: unidades, error: eUnidades },
    { data: estadias, error: eEstadias },
    { count: reservasActivas, error: eActivas },
    { count: reservasAlojadas, error: eAlojadas },
    { count: reservasNuevasHoy, error: eNuevasHoy },
    { count: canceladasHoy, error: eCanceladasHoy },
    { data: stockBajo, error: eStock },
    { cantidad: consumosSinFacturar, error: eConsumosSinFacturar },
    { ids: idsSaldoVencido, deudores: deudoresVencidos, error: eSaldosPendientes },
  ] = await Promise.all([
    supabase.from('unidades').select('estado').eq('activo', true),
    supabase
      .from('estadias')
      .select(
        'periodo, estado, unidad:unidades(nombre), reserva:reservas(id, codigo, estado, huesped:huespedes!reservas_huesped_id_fkey(apellido, nombre))',
      )
      // Con `checkout`: quien ya se fue hoy sigue en la planilla de salidas del
      // día, igual que en la vista «Salidas hoy» del listado. No suma a la
      // ocupación (eso lo decide `ocupaInventario` más abajo).
      .in('estado', [...ESTADOS_ACTIVOS, 'checkout'])
      /*
        Sólo las que tocan HOY (llegan, se van o están alojadas): es todo lo
        que el tablero usa. Sin este filtro viajaban todas las estadías
        activas del año, y pasadas las 1000 los KPI del día salían mal sin
        aviso. `check_in`/`check_out` son columnas generadas (0037) con índice.
      */
      .lte('check_in', hoy)
      .gte('check_out', hoy),
    supabase.from('reservas').select('*', { count: 'exact', head: true }).in('estado', [...ESTADOS_ACTIVOS]),
    // Cuántas de las activas ya hicieron el check-in: el resto está por llegar.
    supabase.from('reservas').select('*', { count: 'exact', head: true }).eq('estado', 'in_house'),
    // Altas del día: por cuándo se CARGÓ la reserva, no por cuándo empieza la
    // estadía (eso ya lo cuentan «Llegadas hoy»).
    supabase
      .from('reservas')
      .select('*', { count: 'exact', head: true })
      .gte('creada_en', inicioDelDiaHotel(hoy))
      .lt('creada_en', inicioDelDiaHotel(mañana)),
    // `cancelada_en` (migración 0090): sin esa fecha, «canceladas hoy» y
    // «canceladas el mes pasado» eran indistinguibles.
    supabase
      .from('reservas')
      .select('*', { count: 'exact', head: true })
      .gte('cancelada_en', inicioDelDiaHotel(hoy))
      .lt('cancelada_en', inicioDelDiaHotel(mañana)),
    supabase.from('productos_servicios').select('nombre, stock, stock_minimo').eq('activo', true),
    contarConsumosSinFacturar(supabase, hoy),
    reservasConSaldoVencido(supabase, hoy),
  ])
  const atrasados = await atrasadosPendientes
  const saldosPendientes = idsSaldoVencido.length

  /*
   * Ninguna de las lecturas de arriba revisaba su `error`: si una fallaba,
   * `data`/`count` llegaban en `null`, el `?? 0`/`?? []` de más abajo lo
   * convertía en «no hay nada», y la pantalla lo mostraba idéntico a que
   * estuviera todo en cero. Se loguean todas (accesorio: no corta el render,
   * degrada).
   */
  registrarFalla(eUnidades, 'dashboard:unidades')
  registrarFalla(eEstadias, 'dashboard:estadias')
  registrarFalla(eActivas, 'dashboard:reservas_activas')
  registrarFalla(eAlojadas, 'dashboard:reservas_alojadas')
  registrarFalla(eNuevasHoy, 'dashboard:reservas_nuevas_hoy')
  registrarFalla(eCanceladasHoy, 'dashboard:canceladas_hoy')
  registrarFalla(eStock, 'dashboard:stock_bajo')
  registrarFalla(eConsumosSinFacturar, 'dashboard:consumos_sin_facturar')
  registrarFalla(eSaldosPendientes, 'dashboard:saldos_pendientes')

  /** `null` cuando la lectura fallida no puede distinguirse de «no hay ninguno». */
  const kpi = (valor: number | null, huboError: unknown): string =>
    huboError ? '—' : String(valor ?? 0)

  const totalUnidades = unidades?.length ?? 0
  const porEstado = new Map<EstadoHousekeeping, number>()
  for (const u of unidades ?? []) {
    const e = u.estado as EstadoHousekeeping
    porEstado.set(e, (porEstado.get(e) ?? 0) + 1)
  }

  const filas = (estadias ?? []) as unknown as EstadiaDia[]
  const llegadas: EstadiaDia[] = []
  const salidas: EstadiaDia[] = []
  let ocupadasHoy = 0
  for (const e of filas) {
    const p = parsearPeriodo(e.periodo)
    if (ocupaInventario(e.estado) && hoy >= p.desde && hoy < p.hasta) ocupadasHoy++
    // La misma regla que las vistas del listado, a las que enlazan los KPI: el
    // número del tablero tiene que ser el largo de la lista que abre.
    if (figuraEnPlanillaDelDia('llegadas', e.estado, p, hoy)) llegadas.push(e)
    if (figuraEnPlanillaDelDia('salidas', e.estado, p, hoy)) salidas.push(e)
  }
  const yaLlegaron = llegadas.filter((e) => e.estado === 'in_house').length
  const yaSalieron = salidas.filter((e) => e.estado === 'checkout').length
  const ocupacionPct = totalUnidades ? Math.round((ocupadasHoy / totalUnidades) * 100) : 0

  // La condición vive en el dominio: acá estaba escrita a mano y contaba como
  // faltantes a los servicios (stock null), que no llevan inventario. Por eso
  // el tablero avisaba «4 productos con stock bajo» y Configuración mostraba 0.
  const faltantes = articulosFaltantes(
    (stockBajo ?? []) as { stock: number | null; stock_minimo: number | null; nombre: string }[],
  )

  const areas = areasDe(sesion.rol)
  const puede = (a: Area) => areas.includes(a)

  /*
    Lo que pide acción hoy. Cada línea se arma solo si el rol tiene el área
    **y** el número es mayor que cero: un tablero que dice «0 pendientes» en
    cinco filas entrena a no mirarlo.

    El orden es por urgencia real, no por módulo: lo vencido antes que lo que
    vence, y el dinero antes que un paraguas olvidado.
  */
  const pendientes: { href: string; icono: NombreIcono; cantidad: number; texto: string }[] = [
    {
      area: 'reservas' as Area,
      // Cada aviso abre el listado YA filtrado por lo que dice, y el número sale
      // de la misma consulta que esa vista: lo que se anuncia es lo que se ve.
      href: '/panel/reservas?vista=por_cobrar',
      icono: 'divisas' as NombreIcono,
      cantidad: saldosPendientes,
      texto:
        saldosPendientes === 1
          ? 'reserva con saldo pendiente de cobro'
          : 'reservas con saldo pendiente de cobro',
    },
    {
      area: 'reservas' as Area,
      href: '/panel/reservas?vista=sin_facturar',
      icono: 'reservas' as NombreIcono,
      cantidad: consumosSinFacturar,
      texto:
        consumosSinFacturar === 1
          ? 'cuenta con consumos sin facturar'
          : 'cuentas con consumos sin facturar',
    },
    {
      area: 'config' as Area,
      href: '/panel/config',
      icono: 'config' as NombreIcono,
      cantidad: faltantes.length,
      texto: faltantes.length === 1 ? 'artículo con stock bajo' : 'artículos con stock bajo',
    },
  ]
    .filter((p) => p.cantidad > 0 && puede(p.area))
    .map(({ href, icono, cantidad, texto }) => ({ href, icono, cantidad, texto }))

  const direccion = esDireccion(sesion.rol)
  const deudores = deudoresVencidos

  /* Movimientos del día: lo que recepción necesita a mano. */
  const bloqueMovimientos = puede('reservas') ? (
    <div className="mt-6 grid gap-4 lg:grid-cols-2">
      <Tarjeta titulo="Llegadas de hoy" descripcion="Check-in previstos">
        {llegadas.length === 0 ? (
          <EstadoVacio titulo="Sin llegadas para hoy" icono="reservas" />
        ) : (
          <ul>
            {llegadas.map((e, i) => (
              <FilaMovimiento key={`${e.reserva?.id}-${i}`} e={e} />
            ))}
          </ul>
        )}
      </Tarjeta>

      <Tarjeta titulo="Salidas de hoy" descripcion="Check-out previstos">
        {salidas.length === 0 ? (
          <EstadoVacio titulo="Sin salidas para hoy" icono="salir" />
        ) : (
          <ul>
            {salidas.map((e, i) => (
              <FilaMovimiento key={`${e.reserva?.id}-${i}`} e={e} />
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  ) : null

  /* El widget va en Suspense porque puede tardar hasta 3 s si la fuente
     externa está lenta, y el resto del tablero no tiene por qué esperarlo. */
  const bloqueCotizacion = (
    <Suspense fallback={<WidgetCotizacionCargando />}>
      <WidgetCotizacion />
    </Suspense>
  )

  const bloqueUnidades = (
    <Tarjeta titulo="Estado de las unidades">
      <ul className="px-5 py-3">
        {ESTADOS_HK.map((estado) => (
          <li key={estado} className="flex items-center gap-2.5 py-1.5">
            <EstadoUnidad estado={estado} />
            <span className="tabular w-8 text-lg font-semibold text-stone-900">
              {porEstado.get(estado) ?? 0}
            </span>
            <span className="text-sm text-stone-500">{ETIQUETAS_ESTADO_HK[estado]}</span>
          </li>
        ))}
      </ul>
    </Tarjeta>
  )

  /*
    Lo que pide acción: cada línea existe solo si hay algo que hacer, y abre el
    listado YA filtrado por lo que dice. Antes acá había una grilla «Módulos»
    que repetía los enlaces del menú lateral.
  */
  const bloqueAtencion = (
    <Tarjeta titulo="Requiere atención" descripcion="Solo lo que tiene algo pendiente">
      {pendientes.length === 0 ? (
        <EstadoVacio titulo="No hay nada pendiente" icono="ayuda" />
      ) : (
        <ul className="p-4">
          {pendientes.map((p) => (
            <li key={p.texto}>
              <Link
                href={p.href}
                className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm transition hover:bg-lago-50"
              >
                <span className="text-lago-600">
                  <Icono nombre={p.icono} tam={17} />
                </span>
                <span className="tabular w-8 shrink-0 text-lg font-semibold text-stone-900">
                  {p.cantidad}
                </span>
                <span className="min-w-0 flex-1 text-stone-700">{p.texto}</span>
                <span aria-hidden="true" className="text-stone-600">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  )

  return (
    <Pagina>
      <Encabezado
        titulo={`${saludoDelHotel()}, ${sesion.nombre.split(' ')[0]}`}
        descripcion={`Panorama del hotel · ${formatoFechaCorta(hoy)}`}
        icono="inicio"
        acciones={
          puede('reservas') ? (
            <>
              <Link href="/panel/ocupacion" className={botonClases('secundario')}>
                Ver ocupación
              </Link>
              <Link href="/panel/reservas/nueva" className={botonClases('primario')}>
                <Icono nombre="mas" tam={16} />
                Nueva reserva
              </Link>
            </>
          ) : null
        }
      />


      {atrasados.length > 0 && (
        <Mensaje tono="error">
          {atrasados.length === 1
            ? 'Una tarea automática no corre hace demasiado: '
            : `${atrasados.length} tareas automáticas no corren hace demasiado: `}
          {atrasados
            .map((c) => (c.ultimaOk ? `${c.etiqueta} (última: ${fechaHoraHotel(c.ultimaOk)})` : `${c.etiqueta} (nunca)`))
            .join(' · ')}
          . Revisá la configuración de los cron en Vercel (y la variable CRON_SECRET).
        </Mensaje>
      )}

      {(eUnidades || eEstadias) && (
        <Mensaje tono="error">
          No se pudo leer el estado de las unidades ni la ocupación en este momento. Los números de
          abajo pueden estar incompletos — actualizá la página, y si sigue así avisá al administrador.
        </Mensaje>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi
          titulo="Ocupación hoy"
          valor={`${ocupacionPct}%`}
          detalle={`${ocupadasHoy} de ${totalUnidades} unidades`}
          icono="ocupacion"
          href={puede('ocupacion') ? '/panel/ocupacion' : undefined}
        />
        <Kpi
          titulo="Llegadas hoy"
          valor={String(llegadas.length)}
          detalle={yaLlegaron > 0 ? `${yaLlegaron} ya ${yaLlegaron === 1 ? 'llegó' : 'llegaron'}` : 'check-in previstos'}
          icono="reservas"
          tono="exito"
          href={puede('reservas') ? '/panel/reservas?vista=llegadas' : undefined}
        />
        <Kpi
          titulo="Salidas hoy"
          valor={String(salidas.length)}
          detalle={yaSalieron > 0 ? `${yaSalieron} ya ${yaSalieron === 1 ? 'se fue' : 'se fueron'}` : 'check-out previstos'}
          icono="salir"
          tono="alerta"
          href={puede('reservas') ? '/panel/reservas?vista=salidas' : undefined}
        />
        <Kpi
          titulo="Reservas activas"
          valor={kpi(reservasActivas, eActivas)}
          // No es "en curso": cuenta ESTADOS_ACTIVOS (pendiente + confirmada +
          // pagada + in_house), el mismo criterio del motor anti-overbooking
          // (`ocupaInventario`) — reservas que TIENEN una unidad tomada, aunque
          // el huésped todavía no haya llegado. "En curso" hacía pensar que las
          // dos de hoy eran huéspedes alojados en este momento, y "ocupan una
          // unidad", con un año de reservas cargado, mostraba 411 en un hotel de
          // 37. El desglose dice qué parte está alojada y qué parte por llegar.
          detalle={
            eActivas || eAlojadas
              ? 'con unidad tomada, de hoy en adelante'
              : detalleReservasActivas(reservasActivas ?? 0, reservasAlojadas ?? 0)
          }
          icono="reservas"
          // Sin enlace: no hay una vista del listado que muestre exactamente
          // estas, y un número que abre «todas» es el error que se corrigió en
          // «Requiere atención». Lo mismo con «Nuevas» y «Canceladas» de hoy.
        />
        <Kpi
          titulo="Nuevas hoy"
          valor={kpi(reservasNuevasHoy, eNuevasHoy)}
          detalle="reservas cargadas hoy"
          icono="reservas"
          tono="exito"
        />
        <Kpi
          titulo="Canceladas hoy"
          valor={kpi(canceladasHoy, eCanceladasHoy)}
          detalle="bajas de hoy"
          icono="reservas"
          tono={(canceladasHoy ?? 0) > 0 ? 'alerta' : undefined}
        />
      </div>

      {/*
        Alertas: aparecen cuando hay algo que atender, O cuando una lectura
        falló y no se puede saber si hay algo que atender.
      */}
      {(faltantes.length > 0 || eStock) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {eStock && puede('config') && (
            <span className="inline-flex items-center gap-2 rounded-xl bg-stone-100 px-3 py-2 text-sm text-stone-700 ring-1 ring-stone-200">
              <Icono nombre="alerta" tam={16} />
              No se pudo revisar el stock en este momento
            </span>
          )}
          {faltantes.length > 0 && puede('config') && (
            <Link
              href="/panel/config"
              className="inline-flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200 transition hover:bg-red-100"
            >
              <Icono nombre="alerta" tam={16} />
              {faltantes.length} producto(s) con stock bajo
            </Link>
          )}
        </div>
      )}

      {/*
        Orden según quién mira. Recepción abre el sistema para atender el día:
        llegadas y salidas primero. La dirección (admin y gerencia) abre para
        decidir: primero la plata —qué entró, qué se facturó, quién debe— y lo
        que pide atención; las cotizaciones del dólar, que son consulta, al final
        (lo marcó el docente al probar la demo).
      */}
      {direccion && (
        <Suspense fallback={<CajaDelHotelCargando />}>
          <CajaDelHotel hoy={hoy} deudores={deudores} errorDeudores={Boolean(eSaldosPendientes)} />
        </Suspense>
      )}

      {direccion ? (
        <>
          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">{bloqueAtencion}</div>
            {bloqueUnidades}
          </div>
          {bloqueMovimientos}
          <div className="mt-6 lg:max-w-md">{bloqueCotizacion}</div>
        </>
      ) : (
        <>
          {bloqueMovimientos}
          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <div className="space-y-4">
              {bloqueCotizacion}
              {bloqueUnidades}
            </div>
            <div className="lg:col-span-2">{bloqueAtencion}</div>
          </div>
        </>
      )}
    </Pagina>
  )
}

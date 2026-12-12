import { deLista } from '@/lib/domain/listas'
import { Icono } from '../_components/iconos'
import Link from 'next/link'
import { BotonEnvio } from '../_components/boton-envio'
import { requerirAcceso } from '@/lib/auth/session'
import { crearClienteServidor } from '@/lib/supabase/server'
import { registrarFalla } from '@/lib/acciones'
import { nombreCompleto, iniciales } from '@/lib/domain/huespedes'
import {
  ETIQUETAS_ESTADO_RESERVA,
  ESTADOS_RESERVA,
  CANALES,
  ETIQUETAS_CANAL,
  ETIQUETAS_GARANTIA,
  ETIQUETAS_PLAN,
  ETIQUETAS_SEGMENTO,
  GARANTIAS,
  PLANES,
  SEGMENTOS,
  type EstadoReserva,
  type Canal,
} from '@/lib/domain/reservas'
import { resumenDeCuenta, type EstadoPago, type TipoPago } from '@/lib/domain/pagos'
import {
  ORDEN_CHIPS,
  VISTAS,
  definicionDe,
  esVista,
  estadosSinVistaPropia,
  type VistaReservas,
} from '@/lib/domain/vistas-reservas'
import { parsearPeriodo, formatoFechaCorta, diasEntre, hoyISO } from '@/lib/fechas'
import { construirQuery, paginaActual, rangoDePagina, TAMANIO_PAGINA, mensajeDe } from '@/lib/listados'
import { FRANJA_ESTADO, TONO_ESTADO } from '../_components/estilos'
import {
  BarraHerramientas,
  BotonExportar,
  Buscador,
  COL_SECUNDARIA,
  Chip,
  Encabezado,
  EstadoVacio,
  Etiqueta,
  FILA,
  Mensaje,
  Paginacion,
  TD,
  TH,
  Tabla,
  Tarjeta,
  botonClases,
} from '../_components/ui'
import { consultaReservas, filtroTermino } from './consulta'
import { reservasConSaldoVencido } from '@/lib/reservas/atencion'
import { enviarRecordatoriosLlegada } from './actions'
import { formatearUSD } from '@/lib/domain/moneda'

export const metadata = { title: 'Reservas — Blanca Patagonia' }

interface Row {
  id: string
  codigo: string
  estado: EstadoReserva
  total: number | string
  /** Neto sin IVA (paso 6): permite mostrar la tarifa con o sin impuestos. */
  total_neto: number | string
  iva: number | string
  canal: string
  plan: string
  garantia: string
  segmento: string
  creada_en: string
  grupo_id: string | null
  agencia_id: string | null
  huesped: { apellido: string; nombre: string; email: string | null; vip: boolean } | null
  estadias: {
    periodo: string
    check_in: string
    check_out: string
    huespedes: number
    adultos: number
    menores: number
    bebes: number
  }[]
  pagos: { tipo: TipoPago; monto: number | string; estado: EstadoPago }[]
  /** Para el saldo contra la cuenta consolidada (alojamiento + consumos). */
  consumos: { cantidad: number; precio_unitario: number | string }[] | null
}

interface Params {
  q?: string
  estado?: string
  canal?: string
  desde?: string
  hasta?: string
  grupo?: string
  vista?: string
  plan?: string
  garantia?: string
  segmento?: string
  unidad?: string
  tipo?: string
  /** `sin` muestra los importes sin IVA. Por omisión, con IVA (lo que se cobra). */
  impuestos?: string
  pagina?: string
  recordatorios?: string
  /** Motivo de un fallo, con la convención `?error=` del panel. */
  error?: string
}

/**
 * Fallos que pueden llegar a esta pantalla.
 *
 * La pantalla NO renderizaba `?error=` y `enviarRecordatoriosLlegada` redirigía
 * acá: el mensaje se perdía entero y quien apretaba el botón veía la lista
 * recargarse como si nada. Es la trampa que `AGENTS.md` documenta.
 */
const MENSAJES_ERROR: Record<string, string> = {
  recordatorios:
    'No se pudieron leer las llegadas de mañana, así que no se anotó ningún recordatorio. Probá de nuevo.',
}

/*
  En el teléfono quedan tres columnas (código, huésped y saldo) y no entraban en
  356 px: la tabla medía 392 y el saldo, justo el dato por el que se mira la lista,
  quedaba cortado a la derecha. Dos ajustes, sólo bajo `sm`: menos margen interno y
  un código que se parte en un único lugar.
*/
const TD_ANGOSTO = TD.replace('px-4', 'px-3 sm:px-4')

/**
 * Código de reserva que, si no entra, se parte antes del último tramo
 * («BP-261211-» / «251D») y en ningún otro lugar. Sin esto el navegador lo cortaba
 * en cada guion y quedaba en tres renglones.
 */
function CodigoPartible({ codigo }: { codigo: string }) {
  const corte = codigo.lastIndexOf('-') + 1
  return (
    <>
      <span className="whitespace-nowrap">{codigo.slice(0, corte)}</span>
      <wbr />
      <span className="whitespace-nowrap">{codigo.slice(corte)}</span>
    </>
  )
}

export default async function ReservasPage({
  searchParams,
}: {
  searchParams: Promise<Params>
}) {
  await requerirAcceso('reservas')
  const sp = await searchParams
  const supabase = await crearClienteServidor()

  const estado =
    deLista(ESTADOS_RESERVA, sp.estado)
  const canal = deLista(CANALES, sp.canal)
  const vista: VistaReservas | undefined = esVista(sp.vista) ? sp.vista : undefined

  // El día de referencia se resuelve una sola vez y se pasa a la consulta, para
  // que la pantalla y el export CSV no puedan quedar en días distintos si la
  // petición cruza la medianoche.
  const hoy = hoyISO()

  // Cortes comerciales (paso 6). Se validan contra las listas del dominio para
  // que un valor inventado en la URL no llegue a la consulta.
  const plan = deLista(PLANES, sp.plan)
  const garantia = deLista(GARANTIAS, sp.garantia)
  const segmento = deLista(SEGMENTOS, sp.segmento)

  /** Los importes se muestran sin IVA sólo si se pide. Por omisión, lo que se cobra. */
  const sinImpuestos = sp.impuestos === 'sin'

  // Habitación y tipo. Son UUID, así que no hay lista contra la que
  // validar: se pasan tal cual y si no existen la consulta devuelve vacío, que es
  // el comportamiento correcto para un id inventado en la URL.
  const unidad = sp.unidad?.trim() || undefined
  const tipoUnidad = sp.tipo?.trim() || undefined

  const filtros = {
    q: sp.q,
    estado,
    canal,
    desde: sp.desde,
    hasta: sp.hasta,
    grupo: sp.grupo,
    vista,
    plan,
    garantia,
    segmento,
    unidad,
    tipoUnidad,
    hoy,
  }

  const pagina = paginaActual(sp.pagina)
  const { desde, hasta } = rangoDePagina(pagina)
  // La vista «Saldo pendiente» se resuelve antes, con la MISMA función que usa
  // el aviso del tablero: así el número del aviso y las filas coinciden.
  const [orTermino, saldoVencido] = await Promise.all([
    filtroTermino(supabase, sp.q),
    vista && definicionDe(vista).calculada === 'saldo_vencido'
      ? reservasConSaldoVencido(supabase, hoy)
      : Promise.resolve(null),
  ])
  registrarFalla(saldoVencido?.error ?? null, 'reservas:saldo_vencido')
  const filtrosConsulta = { ...filtros, idsSaldoVencido: saldoVencido?.ids }

  // Opciones de los selectores nuevos. Van en paralelo con el listado: son
  // catálogos chicos y ninguno depende del resultado.
  const [
    { data, count, error: eReservas },
    { data: unidadesData, error: eUnidades },
    { data: tiposData, error: eTipos },
  ] = await Promise.all([
    consultaReservas(supabase, filtrosConsulta, orTermino).range(desde, hasta),
    supabase
      .from('unidades')
      .select('id, nombre')
      .eq('activo', true)
      .order('bloque')
      .order('piso')
      .order('orden'),
    supabase.from('tipos_unidad').select('id, nombre').eq('activo', true).order('nombre'),
  ])
  registrarFalla(eReservas, 'reservas:listado')
  registrarFalla(eUnidades, 'reservas:unidades_filtro')
  registrarFalla(eTipos, 'reservas:tipos_filtro')
  // El listado principal del módulo: sin esto, una lectura fallida se ve
  // exactamente igual que "todavía no hay reservas" (auditoría QA/UX
  // 2026-09-09, que había cerrado este patrón en ~53 pantallas — este
  // archivo, el más grande del módulo, había quedado afuera de esa pasada).
  const huboErrorDeLectura = Boolean(eReservas || eUnidades || eTipos || saldoVencido?.error)

  const unidades = (unidadesData ?? []) as { id: string; nombre: string }[]
  const tipos = (tiposData ?? []) as { id: string; nombre: string }[]

  const reservas = (data ?? []) as unknown as Row[]
  const total = count ?? 0

  // Filtros vigentes, para que los enlaces (chips, páginas, export) los conserven.
  const vigentes: Record<string, string | undefined> = {
    q: sp.q,
    estado,
    canal,
    desde: sp.desde,
    hasta: sp.hasta,
    grupo: sp.grupo,
    vista,
    plan,
    garantia,
    segmento,
    unidad,
    tipo: tipoUnidad,
    impuestos: sp.impuestos,
  }
  const hayFiltros = Object.values(vigentes).some(Boolean)

  /** Importe a mostrar según el interruptor de impuestos. */
  const importeDe = (r: Row) => (sinImpuestos ? Number(r.total_neto) : Number(r.total))

  // ── Totales del pie ────────────────────────────────────────────────────────
  // El listado de WinPAX cerraba con los totales de lo que estás viendo. Se
  // calculan sobre la PÁGINA, no sobre el resultado completo, y la pantalla lo
  // dice: sumar el total real exigiría traer todas las filas, que es justo lo que
  // la paginación evita (y `max_rows` cortaría en 1000 sin avisar).
  const saldos = reservas.map((r) =>
    resumenDeCuenta(
      Number(r.total),
      (r.consumos ?? []).map((c) => ({ cantidad: c.cantidad, precioUnitario: Number(c.precio_unitario) })),
      (r.pagos ?? []).map((p) => ({ tipo: p.tipo, monto: Number(p.monto), estado: p.estado })),
    ),
  )
  const totalPagina = reservas.reduce((acc, r) => acc + (sinImpuestos ? Number(r.total_neto) : Number(r.total)), 0)
  const saldoPagina = saldos.reduce((acc, s) => acc + s.saldo, 0)
  const totalGrupo = sp.grupo ? totalPagina : 0

  return (
    <div className="mx-auto max-w-6xl">
      <Encabezado
        titulo="Reservas"
        descripcion="Altas, seguimiento y ciclo de vida de cada reserva."
        icono="reservas"
        /*
          Tres niveles, y el orden va de menos a más importante para que el ojo
          termine en la acción principal.

          Antes los cuatro botones tenían casi el mismo peso —tres secundarios y un
          primario, todos del mismo tamaño y juntos— y la fila se leía como un
          menú, no como «esto es lo que vas a hacer». «Recordar llegadas de mañana»
          y «Exportar CSV» son tareas ocasionales: pasan a `fantasma`, que no tiene
          borde ni fondo y deja de competir. «+ Grupo» queda secundario porque es un
          alta de verdad, aunque menos frecuente. «+ Nueva reserva» es el único
          primario, que es lo que la gente viene a hacer diez veces por día.
        */
        acciones={
          <>
            <form action={enviarRecordatoriosLlegada}>
              <BotonEnvio variante="fantasma" cargando="Enviando recordatorios…">
                Recordar llegadas de mañana
              </BotonEnvio>
            </form>
            <BotonExportar href={`/panel/exportar/reservas${construirQuery(vigentes)}`} />
            <Link href="/panel/reservas/nueva-grupo" className={botonClases('secundario')}>
              <Icono nombre="mas" tam={16} />
              Grupo
            </Link>
            <Link href="/panel/reservas/nueva" className={botonClases('primario')}>
              <Icono nombre="mas" tam={16} />
              Nueva reserva
            </Link>
          </>
        }
      />

      {sp.error && (
        <Mensaje tono="error">
          {mensajeDe(MENSAJES_ERROR, sp.error, 'No se pudo completar la operación.')}
        </Mensaje>
      )}

      {huboErrorDeLectura && (
        <Mensaje tono="error">
          No se pudieron leer algunos datos de esta pantalla. El listado o los filtros pueden
          estar incompletos — no significa que no haya reservas.
        </Mensaje>
      )}

      {sp.recordatorios && (
        <Mensaje tono="ok">
          {/* «Se anotaron» y no «se enviaron»: el envío lo hace el cron desde la
              bandeja de salida, con reintentos. Decir «enviados» acá sería
              afirmar algo que todavía no pasó. */}
          Se anotaron {sp.recordatorios} recordatorio(s) para los huéspedes que llegan mañana.
          Salen en los próximos minutos.
        </Mensaje>
      )}

      {sp.grupo && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-calafate-50 px-4 py-3 text-sm ring-1 ring-calafate-200">
          <span className="text-calafate-900">
            Reserva grupal · {reservas.length} unidad(es)
          </span>
          <span className="tabular font-semibold text-calafate-900">
            Total consolidado {formatearUSD(totalGrupo)}
          </span>
        </div>
      )}

      <BarraHerramientas>
        <Buscador
          accion="/panel/reservas"
          valor={sp.q}
          etiqueta="Buscar reservas"
          placeholder="Código, huésped, email o habitación…"
          ocultos={{ estado, canal, desde: sp.desde, hasta: sp.hasta, grupo: sp.grupo }}
        />

        {/*
          Filtros finos, en su propio renglón y con encabezado.

          Son nueve controles y estaban al mismo nivel visual que el buscador, sin
          nada que dijera dónde empieza una cosa y termina la otra: la barra medía
          200 px de alto y se leía como un muro. El `basis-full` los baja a un
          renglón propio —el buscador se queda solo arriba, que es lo que se usa el
          90 % de las veces— y el rótulo dice qué son.

          Sigue siendo un solo formulario GET, sin JavaScript.
        */}
        <div className="flex basis-full items-center gap-2 border-t border-stone-100 pt-3">
          <span className="shrink-0 text-xs font-medium tracking-wide text-stone-500 uppercase">
            Afinar
          </span>
        </div>
        <form
          method="get"
          action="/panel/reservas"
          className="flex basis-full flex-wrap items-center gap-2"
        >
          {sp.q && <input type="hidden" name="q" value={sp.q} />}
          {estado && <input type="hidden" name="estado" value={estado} />}
          {/*
            El par de fechas se envuelve solo en pantalla chica.

            La etiqueta agrupa «Estadías entre» + fecha + «y» + fecha: unos 400 px
            que, como ítem flex con `min-width: auto`, no bajaban de ahí y se
            llevaban toda la barra fuera de la pantalla en un teléfono.
          */}
          <label className="flex w-full min-w-0 flex-wrap items-center gap-1.5 text-sm text-stone-600 sm:w-auto">
            <span className="text-xs text-stone-500">Estadías entre</span>
            <input
              type="date"
              name="desde"
              defaultValue={sp.desde ?? ''}
              aria-label="Fecha desde"
              className="min-w-0 flex-1 basis-32 rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto sm:flex-none sm:basis-auto"
            />
            <span className="text-stone-600">y</span>
            <input
              type="date"
              name="hasta"
              defaultValue={sp.hasta ?? ''}
              aria-label="Fecha hasta"
              className="min-w-0 flex-1 basis-32 rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto sm:flex-none sm:basis-auto"
            />
          </label>
          <select
            name="canal"
            defaultValue={canal ?? ''}
            aria-label="Canal de venta"
            className="w-full min-w-0 max-w-full truncate rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto sm:max-w-56"
          >
            <option value="">Todos los canales</option>
            {CANALES.map((c) => (
              <option key={c} value={c}>
                {ETIQUETAS_CANAL[c as Canal]}
              </option>
            ))}
          </select>
          {/* ── Cortes comerciales (paso 6) ─────────────────────────────────
              Los tres filtros que WinPAX tenía y que el paso 3 no pudo hacer:
              las columnas no existían. */}
          <select
            name="plan"
            defaultValue={plan ?? ''}
            aria-label="Plan o pensión"
            className="w-full min-w-0 max-w-full truncate rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto sm:max-w-56"
          >
            <option value="">Todos los planes</option>
            {PLANES.map((p) => (
              <option key={p} value={p}>
                {ETIQUETAS_PLAN[p]}
              </option>
            ))}
          </select>
          <select
            name="garantia"
            defaultValue={garantia ?? ''}
            aria-label="Garantía"
            className="w-full min-w-0 max-w-full truncate rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto sm:max-w-56"
          >
            <option value="">Toda garantía</option>
            {GARANTIAS.map((g) => (
              <option key={g} value={g}>
                {ETIQUETAS_GARANTIA[g]}
              </option>
            ))}
          </select>
          <select
            name="segmento"
            defaultValue={segmento ?? ''}
            aria-label="Segmento"
            className="w-full min-w-0 max-w-full truncate rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto sm:max-w-56"
          >
            <option value="">Todo segmento</option>
            {SEGMENTOS.map((s) => (
              <option key={s} value={s}>
                {ETIQUETAS_SEGMENTO[s]}
              </option>
            ))}
          </select>
          {/* ── Habitación y tipo ───────────────────────────────────────────
              Cierran lo que faltaba del listado de WinPAX. */}
          <select
            name="unidad"
            defaultValue={unidad ?? ''}
            aria-label="Habitación"
            className="w-full min-w-0 max-w-full truncate rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto sm:max-w-56"
          >
            <option value="">Toda habitación</option>
            {unidades.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombre}
              </option>
            ))}
          </select>
          <select
            name="tipo"
            defaultValue={tipoUnidad ?? ''}
            aria-label="Tipo de habitación"
            className="w-full min-w-0 max-w-full truncate rounded-lg border border-stone-300 px-2 py-1.5 text-sm focus:border-lago-500 focus:outline-none sm:w-auto sm:max-w-56"
          >
            <option value="">Todo tipo</option>
            {tipos.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className={botonClases('secundario', 'w-full justify-center sm:w-auto')}
          >
            Aplicar
          </button>
        </form>

        {/*
          Interruptor de impuestos, separado de los filtros.

          No filtra nada: cambia cómo se LEEN todos los importes de la tabla, y
          mezclado entre los nueve selects parecía un filtro más. Va en su propio
          renglón, junto a «Limpiar», que también es una acción sobre la vista y no
          un criterio de búsqueda.

          Es un enlace y no un `select` para que el estado quede en la URL: quien
          comparte el enlace comparte la misma vista. Dice qué está mostrando, no
          qué haría al apretarlo.
        */}
        <div className="flex basis-full flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
        <Chip
          href={`/panel/reservas${construirQuery(vigentes, { impuestos: sinImpuestos ? undefined : 'sin', pagina: undefined })}`}
          activo={sinImpuestos}
        >
          {sinImpuestos ? 'Mostrando sin IVA' : 'Mostrando con IVA'}
        </Chip>

        {hayFiltros && (
          <Link href="/panel/reservas" className={botonClases('fantasma')}>
            Limpiar
          </Link>
        )}
        </div>
      </BarraHerramientas>

      {/* ── Vistas operativas ───────────────────────────────────────────────
          Los filtros del día de recepción. Cuatro de ellos no son estados:
          «llegadas hoy» y «salidas hoy» son consultas por fecha, «grupos» y
          «particulares» por agrupación comercial. Por eso no podían ser chips de
          estado y hacía falta la migración 0037.

          Elegir una vista LIMPIA el chip de estado (y al revés): si se aplicaran
          las dos, el resultado podría quedar vacío sin que se entienda por qué. */}
      <div className="mb-2 flex flex-wrap gap-1.5">
        <Chip
          href={`/panel/reservas${construirQuery(vigentes, { vista: undefined, estado: undefined, pagina: undefined })}`}
          activo={!vista && !estado}
        >
          Todas
        </Chip>
        {ORDEN_CHIPS.map((v) => (
          <Chip
            key={v}
            href={`/panel/reservas${construirQuery(vigentes, { vista: v, estado: undefined, pagina: undefined })}`}
            activo={vista === v}
          >
            {VISTAS[v].etiqueta}
          </Chip>
        ))}
      </div>

      {/*
        Corte secundario por estado, con SOLO los estados que no tienen ya su
        propia vista arriba.

        Antes se listaban los siete, y cinco hacían exactamente lo mismo que un
        chip de la fila de arriba: «Pendiente» = la vista Pendientes, «In house» =
        En el hotel, y lo mismo con Check-out, Cancelada y No-show. Dos caminos
        idénticos al mismo resultado obligan a pararse a decidir cuál usar y hacen
        sospechar que dan cosas distintas; encima son excluyentes entre sí. Eran
        diecisiete chips para once cortes reales.

        Quedan «Confirmada» y «Pagada», que sí agregan: la vista «Confirmadas» las
        junta, y saber quién todavía debe la seña no es lo mismo que saber quién ya
        pagó. La lista se calcula (`estadosSinVistaPropia`), así que si mañana se
        agrega una vista para un estado, su chip duplicado desaparece solo.

        No se esconden detrás de un desplegable: el proyecto lo prohíbe (Fase 15).
      */}
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-stone-500">Además, por cobro:</span>
        {estadosSinVistaPropia().map((e) => (
          <Chip
            key={e}
            href={`/panel/reservas${construirQuery(vigentes, { estado: e, vista: undefined, pagina: undefined })}`}
            activo={estado === e}
          >
            {ETIQUETAS_ESTADO_RESERVA[e]}
          </Chip>
        ))}
      </div>

      <Tarjeta className="overflow-hidden">
        {reservas.length === 0 ? (
          <EstadoVacio
            titulo={
              vista
                ? VISTAS[vista].etiqueta
                : hayFiltros
                  ? 'Ninguna reserva coincide con la búsqueda'
                  : 'Todavía no hay reservas'
            }
            descripcion={
              /* Con una vista activa el mensaje dice el hecho operativo («no hay
                 llegadas previstas para hoy»), no «no hay resultados»: es una
                 respuesta útil, no un error. */
              vista
                ? definicionDe(vista).vacio
                : hayFiltros
                  ? 'Probá con otro término o quitá los filtros aplicados.'
                  : 'Cuando cargues la primera reserva vas a verla en esta lista.'
            }
            icono={hayFiltros ? 'buscar' : 'reservas'}
            accion={
              hayFiltros ? (
                <Link href="/panel/reservas" className={botonClases('secundario')}>
                  Limpiar filtros
                </Link>
              ) : (
                <Link href="/panel/reservas/nueva" className={botonClases('primario')}>
                  <Icono nombre="mas" tam={16} />
                  Nueva reserva
                </Link>
              )
            }
          />
        ) : (
          <>
            <Tabla resumen="Listado de reservas con huésped, estadía, canal, total y estado">
              <thead>
                <tr>
                  <th className={TH}>Código</th>
                  <th className={TH}>Huésped</th>
                  <th className={`${TH} ${COL_SECUNDARIA}`}>Estadía</th>
                  <th className={`${TH} ${COL_SECUNDARIA}`}>Canal</th>
                  <th className={`${TH} ${COL_SECUNDARIA} text-right`}>{sinImpuestos ? 'Total sin IVA' : 'Total'}</th>
                  <th className={`${TH} text-right`}>Saldo</th>
                  <th className={`${TH} ${COL_SECUNDARIA}`}>Estado</th>
                </tr>
              </thead>
              <tbody>
                {reservas.map((r, i) => {
                  const periodo = r.estadias?.[0] ? parsearPeriodo(r.estadias[0].periodo) : null
                  const noches = periodo ? diasEntre(periodo.desde, periodo.hasta) : 0
                  const pago = saldos[i]
                  return (
                    <tr key={r.id} className={FILA}>
                      <td className={`${TD_ANGOSTO} ${FRANJA_ESTADO[r.estado]}`}>
                        <Link
                          href={`/panel/reservas/${r.id}`}
                          className="font-medium text-lago-700 hover:underline"
                        >
                          <CodigoPartible codigo={r.codigo} />
                        </Link>
                        {/* En el teléfono la columna de estado no entraba (quedaba
                            cortada a la derecha): se pliega bajo el código. */}
                        <span className="mt-1 block sm:hidden">
                          <Etiqueta tono={TONO_ESTADO[r.estado]}>
                            {ETIQUETAS_ESTADO_RESERVA[r.estado]}
                          </Etiqueta>
                        </span>
                      </td>
                      <td className={`${TD_ANGOSTO} text-stone-700`}>
                        <span className="flex items-center gap-2.5">
                          {/* Iniciales: se reconoce a la persona antes de leer el nombre. */}
                          <span
                            aria-hidden="true"
                            className="hidden size-8 shrink-0 items-center justify-center rounded-full bg-lago-100 text-xs font-semibold text-lago-800 sm:inline-flex"
                          >
                            {r.huesped ? iniciales(r.huesped) : '—'}
                          </span>
                          <span className="min-w-0">
                        {r.huesped ? nombreCompleto(r.huesped) : '—'}
                        {/* VIP con estrella Y texto accesible: el símbolo solo se
                            pierde para quien usa lector de pantalla. */}
                        {r.huesped?.vip && (
                          <span className="ml-1.5 font-semibold text-calafate-700" title="Huésped VIP">
                            ★<span className="sr-only"> Huésped VIP</span>
                          </span>
                        )}
                        {/* En el teléfono las columnas de fechas y total se
                            ocultan, pero las fechas son justo lo que recepción
                            necesita ver de un vistazo: se pliegan acá abajo. */}
                        {periodo && (
                          <span className="tabular block text-xs text-stone-500 sm:hidden">
                            {formatoFechaCorta(periodo.desde)} → {formatoFechaCorta(periodo.hasta)}
                            {' · '}
                            {formatearUSD(importeDe(r))}
                          </span>
                        )}
                          </span>
                        </span>
                      </td>
                      <td className={`${TD} ${COL_SECUNDARIA} text-stone-600`}>
                        {periodo ? (
                          <>
                            <span className="whitespace-nowrap">
                              {formatoFechaCorta(periodo.desde)} → {formatoFechaCorta(periodo.hasta)}
                            </span>
                            {/* Una marca por noche: el largo de la estadía se ve sin
                                leer el número. Hasta siete; más, con «+». */}
                            <span className="mt-1 flex items-center gap-1 text-xs text-stone-600">
                              <span aria-hidden="true" className="flex gap-0.5">
                                {Array.from({ length: Math.min(noches, 7) }, (_, k) => (
                                  <span key={k} className="h-1.5 w-2.5 rounded-full bg-lago-300" />
                                ))}
                              </span>
                              {noches > 7 && <span aria-hidden="true">+</span>}
                              {noches} {noches === 1 ? 'noche' : 'noches'}
                            </span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className={`${TD} ${COL_SECUNDARIA} text-stone-600`}>
                        {ETIQUETAS_CANAL[r.canal as Canal] ?? r.canal}
                      </td>
                      <td
                        className={`${TD} ${COL_SECUNDARIA} tabular text-right font-medium whitespace-nowrap text-stone-800`}
                      >
                        {formatearUSD(importeDe(r))}
                      </td>
                      {/* Saldo: la columna que decide si hay que llamar al
                          huésped. «Saldada» va con texto y no sólo en verde, para
                          que se lea sin distinguir colores. */}
                      <td className={`${TD_ANGOSTO} tabular text-right whitespace-nowrap`}>
                        {pago.saldada ? (
                          <span className="text-xs font-medium text-emerald-700">Saldada</span>
                        ) : (
                          <span className="font-semibold text-stone-900">
                            {formatearUSD(pago.saldo)}
                          </span>
                        )}
                      </td>
                      <td className={`${TD} ${COL_SECUNDARIA}`}>
                        <Etiqueta tono={TONO_ESTADO[r.estado]}>
                          {ETIQUETAS_ESTADO_RESERVA[r.estado]}
                        </Etiqueta>
                      </td>
                    </tr>
                  )
                })}
              </tbody>

              {/* Totales de lo que se está viendo, como cerraba el listado de
                  WinPAX. Dice «en esta página» a propósito: sumar el resultado
                  completo exigiría traer todas las filas, que es justo lo que la
                  paginación evita — y `max_rows` cortaría en 1000 sin avisar. */}
              <tfoot className="border-t-2 border-stone-300 bg-stone-50 text-sm">
                <tr>
                  <th scope="row" colSpan={2} className="px-4 py-2.5 text-left font-medium text-stone-600">
                    Totales de esta página
                    <span className="ml-1 text-xs font-normal text-stone-500">
                      ({reservas.length} de {total})
                    </span>
                  </th>
                  <td className={COL_SECUNDARIA} />
                  <td className={COL_SECUNDARIA} />
                  <td className={`${COL_SECUNDARIA} tabular px-4 py-2.5 text-right font-semibold whitespace-nowrap text-stone-900`}>
                    {formatearUSD(totalPagina)}
                  </td>
                  <td className="tabular px-4 py-2.5 text-right font-semibold whitespace-nowrap text-stone-900">
                    {formatearUSD(saldoPagina)}
                  </td>
                  <td className={COL_SECUNDARIA} />
                </tr>
              </tfoot>
            </Tabla>
            <Paginacion
              base="/panel/reservas"
              params={vigentes}
              pagina={pagina}
              total={total}
              tamanio={TAMANIO_PAGINA}
            />
          </>
        )}
      </Tarjeta>
    </div>
  )
}

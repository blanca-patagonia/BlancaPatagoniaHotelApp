import Link from 'next/link'
import { requerirAcceso } from '@/lib/auth/session'
import { registrarErrorSync } from '@/lib/registro'
import { inicioFinDeMes, inicioFinDeSemana, mesActual, semanaActual } from '@/lib/fechas'
import {
  metricasDeMes,
  metricasDeSemana,
  mesRelativo,
  semanaRelativa,
  ultimosMeses,
  ultimasSemanas,
  variacionPct,
  etiquetaMes,
  etiquetaSemana,
  textoOcupacion,
  textoRevPAR,
  tituloIndicador,
  diasPico,
  etiquetaDia,
  INDICADORES,
  type DiasPico,
} from '@/lib/domain/metricas'
import { formatearUSD } from '@/lib/domain/moneda'
import { mesValido, semanaValida } from '@/lib/domain/informes'
import { traerUnidades, traerEstadias } from '../datos'
import {
  SelectorDeMes,
  SelectorDeSemana,
  SelectorDeVista,
  AvisoIncompleto,
  Variacion,
  ExplicacionIndicadores,
} from '../_componentes'
import { Encabezado, Pagina, Tarjeta } from '../../_components/ui'

export const metadata = { title: 'Ocupación, ADR y RevPAR — Blanca Patagonia' }

/** Cantidad de columnas del gráfico de evolución, en cada vista. */
const MESES_GRAFICO = 6
const SEMANAS_GRAFICO = 8

/**
 * Ocupación, ADR y RevPAR.
 *
 * Los tres indicadores con los que se mide un hotel, comparados contra el
 * período anterior y con la evolución reciente. Admite dos vistas —mensual
 * (por defecto) y semanal, pedida por el hotel para seguir la ocupación con
 * más frecuencia que una vez al mes— sin duplicar el cálculo: las dos usan
 * `metricasDePeriodo` por debajo (`lib/domain/metricas.ts`).
 */
export default async function InformeOcupacionPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string; semana?: string; vista?: string }>
}) {
  await requerirAcceso('reportes')
  const sp = await searchParams
  const vista = sp.vista === 'semanal' ? 'semanal' : 'mensual'

  const [unidades, estadias] = await Promise.all([traerUnidades(), traerEstadias()])
  if (unidades.error) registrarErrorSync('reportes_ocupacion_lectura', { fuente: 'unidades', motivo: unidades.error })
  if (estadias.error) registrarErrorSync('reportes_ocupacion_lectura', { fuente: 'estadias', motivo: estadias.error })
  const incompleto = unidades.truncado || estadias.truncado
  const cantidadUnidades = unidades.filas.length

  return (
    <Pagina>
      <Link
        href="/panel/reportes"
        className="mb-4 inline-flex items-center gap-1 text-sm text-stone-500 transition hover:text-stone-800"
      >
        ‹ Volver a reportes
      </Link>

      <Encabezado
        titulo="Ocupación, ADR y RevPAR"
        descripcion="Los tres indicadores con los que se mide un hotel, mes a mes o semana a semana."
        icono="ocupacion"
      />
      <AvisoIncompleto incompleto={incompleto} />

      <SelectorDeVista base="/panel/reportes/ocupacion" vista={vista} />

      <ExplicacionIndicadores />

      {vista === 'mensual' ? (
        <VistaMensual mes={mesValido(sp.mes, mesActual())} estadias={estadias.filas} cantidadUnidades={cantidadUnidades} />
      ) : (
        <VistaSemanal
          semana={semanaValida(sp.semana, semanaActual())}
          estadias={estadias.filas}
          cantidadUnidades={cantidadUnidades}
        />
      )}
    </Pagina>
  )
}

function VistaMensual({
  mes,
  estadias,
  cantidadUnidades,
}: {
  mes: string
  estadias: Parameters<typeof metricasDeMes>[0]
  cantidadUnidades: number
}) {
  const actual = metricasDeMes(estadias, mes, cantidadUnidades)
  const previo = metricasDeMes(estadias, mesRelativo(mes, -1), cantidadUnidades)
  const serie = ultimosMeses(mes, MESES_GRAFICO).map((m) => metricasDeMes(estadias, m, cantidadUnidades))
  const techoOcupacion = Math.max(10, ...serie.map((m) => m.ocupacionPct))

  return (
    <>
      <SelectorDeMes base="/panel/reportes/ocupacion" mes={mes} />

      <TarjetasKpi actual={actual} previo={previo} etiquetaActual={etiquetaMes(mes)} />

      <TarjetaDiasPico pico={diasPico(estadias, inicioFinDeMes(mes), cantidadUnidades)} periodo="del mes" />

      <Tarjeta titulo={`Evolución de la ocupación · últimos ${MESES_GRAFICO} meses`} className="mt-6">
        <div className="flex items-end gap-3 px-5 pt-6 pb-4" role="img" aria-label="Gráfico de ocupación mensual">
          {serie.map((m) => (
            <ColumnaEvolucion
              key={m.mes}
              activa={m.mes === mes}
              etiqueta={etiquetaMes(m.mes)}
              ocupacionPct={m.ocupacionPct}
              adr={m.adr}
              techoOcupacion={techoOcupacion}
            />
          ))}
        </div>
      </Tarjeta>
    </>
  )
}

function VistaSemanal({
  semana,
  estadias,
  cantidadUnidades,
}: {
  semana: string
  estadias: Parameters<typeof metricasDeSemana>[0]
  cantidadUnidades: number
}) {
  const actual = metricasDeSemana(estadias, semana, cantidadUnidades)
  const previo = metricasDeSemana(estadias, semanaRelativa(semana, -1), cantidadUnidades)
  const serie = ultimasSemanas(semana, SEMANAS_GRAFICO).map((s) => metricasDeSemana(estadias, s, cantidadUnidades))
  const techoOcupacion = Math.max(10, ...serie.map((s) => s.ocupacionPct))

  return (
    <>
      <SelectorDeSemana base="/panel/reportes/ocupacion" semana={semana} />

      <TarjetasKpi
        actual={actual}
        previo={previo}
        etiquetaActual={etiquetaSemana(semana)}
        etiquetaBase="la semana anterior"
      />

      <TarjetaDiasPico pico={diasPico(estadias, inicioFinDeSemana(semana), cantidadUnidades)} periodo="de la semana" />

      <Tarjeta titulo={`Evolución de la ocupación · últimas ${SEMANAS_GRAFICO} semanas`} className="mt-6">
        <div className="flex items-end gap-3 px-5 pt-6 pb-4" role="img" aria-label="Gráfico de ocupación semanal">
          {serie.map((s) => (
            <ColumnaEvolucion
              key={s.semana}
              activa={s.semana === semana}
              etiqueta={etiquetaSemana(s.semana)}
              ocupacionPct={s.ocupacionPct}
              adr={s.adr}
              techoOcupacion={techoOcupacion}
            />
          ))}
        </div>
      </Tarjeta>
    </>
  )
}

function TarjetasKpi({
  actual,
  previo,
  etiquetaActual,
  etiquetaBase,
}: {
  actual: {
    ocupacionPct: number
    nochesVendidas: number
    nochesDisponibles: number
    ingreso: number
    adr: number
    revpar: number
  }
  previo: { ocupacionPct: number; adr: number; revpar: number }
  etiquetaActual: string
  etiquetaBase?: string
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <p className="text-xs font-medium tracking-wide text-stone-500 uppercase">Ocupación {etiquetaActual}</p>
        <p className="tabular mt-2 font-display text-3xl leading-none font-semibold text-stone-900">
          {textoOcupacion(actual.nochesVendidas, actual.ocupacionPct)}
        </p>
        <p className="mt-1.5 text-xs text-stone-600">
          {actual.nochesVendidas} de {actual.nochesDisponibles} noches-unidad
        </p>
        <p className="mt-1">
          <Variacion valor={variacionPct(actual.ocupacionPct, previo.ocupacionPct)} etiquetaBase={etiquetaBase} />
        </p>
      </div>

      <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <p className="text-xs font-medium tracking-wide text-stone-500 uppercase">{tituloIndicador('adr')}</p>
        <p className="tabular mt-2 font-display text-3xl leading-none font-semibold text-stone-900">
          {formatearUSD(actual.adr)}
        </p>
        <p className="mt-1.5 text-xs text-stone-600">precio promedio de cada noche vendida, sin IVA</p>
        <p className="mt-1">
          <Variacion valor={variacionPct(actual.adr, previo.adr)} etiquetaBase={etiquetaBase} />
        </p>
      </div>

      <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <p className="text-xs font-medium tracking-wide text-stone-500 uppercase">{tituloIndicador('revpar')}</p>
        <p className="tabular mt-2 font-display text-3xl leading-none font-semibold text-stone-900">
          {textoRevPAR(actual.ingreso, actual.nochesDisponibles, actual.revpar)}
        </p>
        <p className="mt-1.5 text-xs text-stone-600">lo que rindió cada habitación, ocupada o vacía</p>
        <p className="mt-1">
          <Variacion valor={variacionPct(actual.revpar, previo.revpar)} etiquetaBase={etiquetaBase} />
        </p>
      </div>
    </div>
  )
}

/**
 * Qué día tuvo más ocupación y cuál más llegadas, con la ocupación día por día.
 *
 * Responde «¿cuál es el día con más reservas?» sin tener que recorrer la fila de
 * resumen de la grilla. Cada día pico lleva a la grilla de ocupación en esa fecha.
 */
function TarjetaDiasPico({ pico, periodo }: { pico: DiasPico; periodo: string }) {
  const techo = Math.max(1, ...pico.dias.map((d) => d.ocupadas))
  const resumen = pico.dias.map((d) => `${etiquetaDia(d.dia)}: ${d.ocupadas} ocupadas, ${d.llegadas} llegadas`).join('; ')

  return (
    <Tarjeta titulo={`Días pico ${periodo}`} className="mt-6">
      <div className="grid grid-cols-1 gap-3 px-5 pt-5 sm:grid-cols-2">
        <DatoPico
          titulo="Día de mayor ocupación"
          dia={pico.masOcupado?.dia}
          detalle={pico.masOcupado ? `${pico.masOcupado.ocupadas} unidades ocupadas (${pico.masOcupado.ocupacionPct}%)` : 'sin ocupación en el período'}
        />
        <DatoPico
          titulo="Día con más llegadas"
          dia={pico.masLlegadas?.dia}
          detalle={pico.masLlegadas ? `${pico.masLlegadas.llegadas} ${pico.masLlegadas.llegadas === 1 ? 'llegada' : 'llegadas'}` : 'sin llegadas en el período'}
        />
      </div>

      <figure className="px-5 pt-5 pb-4">
        <div className="flex h-20 items-end gap-[3px]" aria-hidden="true">
          {pico.dias.map((d) => (
            <div
              key={d.dia}
              title={`${etiquetaDia(d.dia)}: ${d.ocupadas} ocupadas, ${d.llegadas} llegadas`}
              className={`min-w-0 flex-1 rounded-t ${d.dia === pico.masOcupado?.dia ? 'bg-lenga-500' : d.ocupadas > 0 ? 'bg-lago-400' : 'bg-stone-200'}`}
              style={{ height: `${d.ocupadas > 0 ? Math.max(4, (d.ocupadas / techo) * 100) : 2}%` }}
            />
          ))}
        </div>
        <div className="mt-1 flex gap-[3px]" aria-hidden="true">
          {pico.dias.map((d, i) => {
            const numero = Number(d.dia.slice(8))
            // En la semana, el día de la semana; en el mes, el 1 y cada cinco días.
            const etiqueta =
              pico.dias.length <= 7 ? etiquetaDia(d.dia).split(' ')[0] : i === 0 || numero % 5 === 0 ? String(numero) : ''
            return (
              <span
                key={d.dia}
                className={`min-w-0 flex-1 text-center text-[10px] ${d.dia === pico.masOcupado?.dia ? 'font-semibold text-lenga-800' : 'text-stone-500'}`}
              >
                {etiqueta}
              </span>
            )
          })}
        </div>
        <figcaption className="mt-2 text-xs text-stone-600">
          Unidades ocupadas cada noche. En color, el día de mayor ocupación.
          <span className="sr-only"> {resumen}</span>
        </figcaption>
      </figure>
    </Tarjeta>
  )
}

function DatoPico({ titulo, dia, detalle }: { titulo: string; dia?: string; detalle: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-stone-50 p-4 ring-1 ring-stone-100">
      <p className="text-xs font-medium tracking-wide text-stone-500 uppercase">{titulo}</p>
      <p className="tabular mt-2 font-display text-2xl leading-none font-semibold text-stone-900">
        {dia ? etiquetaDia(dia) : '—'}
      </p>
      <p className="mt-1.5 text-xs text-stone-600">{detalle}</p>
      {dia && (
        <Link
          href={`/panel/ocupacion?desde=${dia}`}
          className="mt-2 inline-block text-xs font-medium text-lago-700 underline-offset-2 hover:underline"
        >
          Ver ese día en la grilla →
        </Link>
      )}
    </div>
  )
}

/** Una columna del gráfico de evolución (barra proporcional al % de ocupación). */
function ColumnaEvolucion({
  activa,
  etiqueta,
  ocupacionPct,
  adr,
  techoOcupacion,
}: {
  activa: boolean
  etiqueta: string
  ocupacionPct: number
  adr: number
  techoOcupacion: number
}) {
  return (
    <div className="flex flex-1 flex-col items-center gap-1.5">
      <span className="tabular text-xs font-medium text-stone-600">{ocupacionPct}%</span>
      <div className="flex h-32 w-full items-end">
        <div
          className={`w-full rounded-t-lg transition-all ${activa ? 'bg-lago-600' : 'bg-lago-200'}`}
          style={{ height: `${Math.max(2, (ocupacionPct / techoOcupacion) * 100)}%` }}
        />
      </div>
      <span className={`text-xs ${activa ? 'font-semibold text-lago-800' : 'text-stone-600'}`}>{etiqueta}</span>
      <span className="tabular text-[10px] text-stone-600" title={INDICADORES.adr.nombre}>ADR {adr ? formatearUSD(adr) : '—'}</span>
    </div>
  )
}

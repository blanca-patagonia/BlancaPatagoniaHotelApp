/**
 * Métricas hoteleras por mes (lógica pura).
 *
 * Concentra el cálculo de ocupación, ADR y RevPAR para que la pantalla de
 * reportes y la exportación a CSV usen exactamente la misma cuenta, y para
 * poder verificarla con tests sin depender de la base.
 *
 * Definiciones estándar de la industria:
 * · Ocupación = noches vendidas / noches disponibles
 * · ADR    (Average Daily Rate)          = ingreso de alojamiento / noches vendidas
 * · RevPAR (Revenue per Available Room)  = ingreso de alojamiento / noches disponibles
 */

import {
  inicioFinDeMes,
  inicioFinDeSemana,
  sumarDias,
  diasEntre,
  listaDias,
  nochesEnVentana,
  parsearPeriodo,
} from '@/lib/fechas'
import { formatearUSD } from './moneda'

/**
 * Los tres indicadores de la industria, explicados una sola vez.
 *
 * «ADR» y «RevPAR» son las siglas en inglés que usa toda la hotelería, y no se
 * traducen porque son las que el hotel va a encontrar en Booking o en cualquier
 * informe del sector. Pero solas no le dicen nada a quien no es del rubro: al
 * probar la demo, el docente leyó «ADR» y dijo «no sé qué es». Por eso cada
 * pantalla las muestra con su nombre en castellano y su explicación, y todas
 * toman el texto de acá (también el glosario de Ayuda).
 */
export const INDICADORES = {
  ocupacion: {
    sigla: 'Ocupación',
    nombre: 'Ocupación',
    explicacion: 'Qué parte de las habitaciones que se podían vender se vendió.',
    cuenta: 'noches vendidas ÷ noches disponibles',
  },
  adr: {
    sigla: 'ADR',
    nombre: 'Tarifa promedio',
    explicacion:
      'A qué precio promedio se vendió cada noche ocupada, sin IVA. Sube si se vende más caro, aunque se venda menos.',
    cuenta: 'ingreso de alojamiento ÷ noches vendidas',
  },
  revpar: {
    sigla: 'RevPAR',
    nombre: 'Ingreso por habitación disponible',
    explicacion:
      'Lo que rindió en promedio cada habitación del hotel, ocupada o vacía. Junta ocupación y precio en un solo número: es el que mejor resume el mes.',
    cuenta: 'ingreso de alojamiento ÷ noches disponibles',
  },
} as const

export type Indicador = keyof typeof INDICADORES

/** «Tarifa promedio (ADR)»: el nombre que se entiende, con la sigla del rubro. */
export function tituloIndicador(i: Indicador): string {
  const d = INDICADORES[i]
  return d.sigla === d.nombre ? d.nombre : `${d.nombre} (${d.sigla})`
}

/** Lo mínimo que se necesita de una estadía para calcular las métricas. */
export interface EstadiaMetrica {
  periodo: string
  precio_noche: number | string | null
}

export interface MetricasPeriodo {
  /** Primer día de la ventana, inclusive. */
  inicio: string
  /** Último día de la ventana, EXCLUSIVE (mismo criterio `[inicio, fin)` que el resto del sistema). */
  fin: string
  /** Noches efectivamente ocupadas dentro de la ventana. */
  nochesVendidas: number
  /** Noches que el hotel podía vender (unidades × días de la ventana). */
  nochesDisponibles: number
  /** Ingreso de alojamiento imputado a la ventana. */
  ingreso: number
  ocupacionPct: number
  adr: number
  revpar: number
}

export interface MetricasMes extends MetricasPeriodo {
  /** Mes en formato `YYYY-MM`. */
  mes: string
}

/**
 * Desplaza un mes `YYYY-MM` en `delta` meses (delta negativo va hacia atrás).
 */
export function mesRelativo(mes: string, delta: number): string {
  const [anio, m] = mes.split('-').map(Number)
  // `Date.UTC` normaliza solo: el mes 0 es diciembre del año anterior.
  const d = new Date(Date.UTC(anio, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Los últimos `cantidad` meses terminando en `mes` (del más viejo al más nuevo). */
export function ultimosMeses(mes: string, cantidad: number): string[] {
  const meses: string[] = []
  for (let i = cantidad - 1; i >= 0; i--) meses.push(mesRelativo(mes, -i))
  return meses
}

/**
 * Calcula las métricas de una ventana `[inicio, fin)` cualquiera — un mes, una
 * semana, cualquier rango. Es el cálculo real; `metricasDeMes` es el caso
 * particular «la ventana es un mes calendario».
 *
 * Las estadías se prorratean: una reserva a caballo del borde de la ventana
 * aporta solo las noches que le corresponden.
 */
export function metricasDePeriodo(
  estadias: readonly EstadiaMetrica[],
  ventana: { inicio: string; fin: string },
  cantidadUnidades: number,
): MetricasPeriodo {
  const { inicio, fin } = ventana
  const nochesDisponibles = cantidadUnidades * diasEntre(inicio, fin)

  let nochesVendidas = 0
  let ingreso = 0
  for (const e of estadias) {
    const noches = nochesEnVentana(parsearPeriodo(e.periodo), inicio, fin)
    if (noches <= 0) continue
    nochesVendidas += noches
    ingreso += noches * Number(e.precio_noche ?? 0)
  }

  return {
    inicio,
    fin,
    nochesVendidas,
    nochesDisponibles,
    ingreso,
    ocupacionPct: nochesDisponibles ? Math.round((nochesVendidas / nochesDisponibles) * 100) : 0,
    adr: nochesVendidas ? Math.round(ingreso / nochesVendidas) : 0,
    revpar: nochesDisponibles ? Math.round(ingreso / nochesDisponibles) : 0,
  }
}

/** Calcula las métricas de un mes calendario `YYYY-MM`. */
export function metricasDeMes(
  estadias: readonly EstadiaMetrica[],
  mes: string,
  cantidadUnidades: number,
): MetricasMes {
  return { mes, ...metricasDePeriodo(estadias, inicioFinDeMes(mes), cantidadUnidades) }
}

/**
 * Variación porcentual entre dos valores, redondeada.
 *
 * Devuelve `null` cuando no hay base de comparación (el mes anterior fue cero),
 * porque un «+100 %» sobre cero sería engañoso en un informe de gestión.
 */
export function variacionPct(actual: number, anterior: number): number | null {
  if (anterior === 0) return null
  return Math.round(((actual - anterior) / anterior) * 100)
}

/** Nombre corto del mes para los ejes de los gráficos (ej: `ene 26`). */
export function etiquetaMes(mes: string): string {
  const [anio, m] = mes.split('-')
  const nombres = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
  return `${nombres[Number(m) - 1]} ${anio.slice(2)}`
}

/* ─────────────────────────────────────────────── vista semanal (Fase de pedidos 2026-09-14) ── */

/**
 * Desplaza una semana en `delta` semanas. Una semana se identifica por el ISO
 * del lunes correspondiente (ver `inicioFinDeSemana` en `lib/fechas.ts`), así
 * que desplazarla es sumar `delta * 7` días — sin casos borde de año como
 * tendría la numeración de semana ISO.
 */
export function semanaRelativa(semana: string, delta: number): string {
  return sumarDias(semana, delta * 7)
}

/** Las últimas `cantidad` semanas terminando en `semana` (de la más vieja a la más nueva). */
export function ultimasSemanas(semana: string, cantidad: number): string[] {
  const semanas: string[] = []
  for (let i = cantidad - 1; i >= 0; i--) semanas.push(semanaRelativa(semana, -i))
  return semanas
}

/** Calcula las métricas de la semana (lunes a domingo) que empieza en `semana`. */
export function metricasDeSemana(
  estadias: readonly EstadiaMetrica[],
  semana: string,
  cantidadUnidades: number,
): MetricasPeriodo & { semana: string } {
  return { semana, ...metricasDePeriodo(estadias, inicioFinDeSemana(semana), cantidadUnidades) }
}

/** Rango corto para los ejes del gráfico semanal (ej: `8-14 sep`). */
export function etiquetaSemana(semana: string): string {
  const nombres = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
  const domingo = sumarDias(semana, 6)
  const [, mIni, dIni] = semana.split('-').map(Number)
  const [, mFin, dFin] = domingo.split('-').map(Number)
  if (mIni === mFin) return `${dIni}-${dFin} ${nombres[mFin - 1]}`
  return `${dIni} ${nombres[mIni - 1]} - ${dFin} ${nombres[mFin - 1]}`
}

/* ─────────────────────────────────────────────────────────── días pico ──── */

/** Un día de la ventana: cuántas unidades estuvieron ocupadas y cuántas llegadas hubo. */
export interface DiaDelPeriodo {
  /** `YYYY-MM-DD`. */
  dia: string
  /** Unidades ocupadas esa noche (el día de salida no cuenta, igual que en la grilla). */
  ocupadas: number
  /** Estadías que empiezan ese día. */
  llegadas: number
  ocupacionPct: number
}

export interface DiasPico {
  /** Cada día de la ventana, en orden. */
  dias: DiaDelPeriodo[]
  /** El día con más unidades ocupadas; `null` si no hubo ninguna. Ante un empate, el primero. */
  masOcupado: DiaDelPeriodo | null
  /** El día con más llegadas; `null` si no hubo ninguna. Ante un empate, el primero. */
  masLlegadas: DiaDelPeriodo | null
}

/**
 * Qué día de la ventana tuvo más ocupación y cuál más llegadas.
 *
 * Es la pregunta «¿cuál es el día con más reservas?», que la grilla respondía
 * solo mirando la fila de resumen día por día. Usa el mismo criterio que el
 * resto del sistema: el período `[entrada, salida)` ocupa las noches desde la
 * entrada y hasta el día anterior a la salida, y las estadías que llegan son las
 * que EMPIEZAN dentro de la ventana.
 */
export function diasPico(
  estadias: readonly Pick<EstadiaMetrica, 'periodo'>[],
  ventana: { inicio: string; fin: string },
  cantidadUnidades: number,
): DiasPico {
  const cantidad = Math.max(0, diasEntre(ventana.inicio, ventana.fin))
  const ocupadas = new Array<number>(cantidad).fill(0)
  const llegadas = new Array<number>(cantidad).fill(0)

  for (const e of estadias) {
    const p = parsearPeriodo(e.periodo)
    const desde = Math.max(0, diasEntre(ventana.inicio, p.desde))
    const hasta = Math.min(cantidad, diasEntre(ventana.inicio, p.hasta))
    for (let i = desde; i < hasta; i++) ocupadas[i]++
    const llegada = diasEntre(ventana.inicio, p.desde)
    if (llegada >= 0 && llegada < cantidad) llegadas[llegada]++
  }

  const dias = listaDias(ventana.inicio, cantidad).map((dia, i) => ({
    dia,
    ocupadas: ocupadas[i],
    llegadas: llegadas[i],
    ocupacionPct: cantidadUnidades ? Math.round((ocupadas[i] / cantidadUnidades) * 100) : 0,
  }))

  const maximo = (clave: 'ocupadas' | 'llegadas') =>
    dias.reduce<DiaDelPeriodo | null>((mejor, d) => (d[clave] > (mejor?.[clave] ?? 0) ? d : mejor), null)

  return { dias, masOcupado: maximo('ocupadas'), masLlegadas: maximo('llegadas') }
}

/** Día de la semana y fecha corta, para nombrar un día pico (ej: `sáb 14/03`). */
export function etiquetaDia(dia: string): string {
  const nombres = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
  const [, m, d] = dia.split('-')
  return `${nombres[new Date(dia + 'T00:00:00Z').getUTCDay()]} ${d}/${m}`
}

/* ───────────────────────────────────────── precisión con poco volumen ──── */

/**
 * Texto de la ocupación, distinguiendo «no vendí nada» de «vendí tan poco que
 * redondea a 0».
 *
 * `MetricasPeriodo.ocupacionPct` ya viene redondeado a entero (lo usan
 * gráficos y comparaciones que necesitan un número, no un string) y con poco
 * inventario eso esconde información real: 1 noche vendida sobre 1410
 * disponibles es 0,07 %, y `Math.round` lo deja en «0 %» — igual que si no se
 * hubiera vendido nada. Con un hotel chico y pocas reservas cargadas (como en
 * desarrollo, o un hotel recién arrancando) esto no es un caso raro.
 */
export function textoOcupacion(nochesVendidas: number, ocupacionPct: number): string {
  if (nochesVendidas > 0 && ocupacionPct === 0) return '<1%'
  return `${ocupacionPct}%`
}

/**
 * Texto del RevPAR, con la misma lógica que `textoOcupacion` — acá para
 * plata en vez de porcentaje.
 *
 * `MetricasPeriodo.revpar` viene redondeado al dólar entero. Con poco
 * inventario, un ingreso real de USD 240 repartido en 1410 noches disponibles
 * da USD 0,17: `Math.round` lo deja en «USD 0,00», indistinguible de no haber
 * facturado nada. Acá se recalcula sin el redondeo a entero —division simple,
 * la misma cuenta que `metricasDePeriodo`— y se deja que `formatearUSD` haga
 * su propio redondeo a centavos, que es el que corresponde para mostrar plata.
 */
export function textoRevPAR(ingreso: number, nochesDisponibles: number, revpar: number): string {
  if (ingreso > 0 && revpar === 0 && nochesDisponibles > 0) {
    return formatearUSD(ingreso / nochesDisponibles)
  }
  return formatearUSD(revpar)
}

/**
 * Reglas de la grilla de ocupación (lógica pura).
 *
 * ── Qué resuelve ────────────────────────────────────────────────────────────
 *
 * La grilla de WinPAX tenía, debajo de las habitaciones, una **fila resumen por
 * día**: ocupadas, libres, pax, llegadas, salidas y % de ocupación. Es el dato
 * que recepción mira para saber si la noche está vendida, y no estaba en este
 * sistema: la pantalla mostraba indicadores del período completo (un promedio de
 * 14 o 30 días), que sirve para otra cosa. Un 60 % de ocupación en la quincena no
 * dice nada sobre si hoy quedan camas.
 *
 * También resuelve las **claves de estado** para que la grilla no comunique con
 * color solamente (ver `CLAVE_ESTADO` más abajo).
 *
 * ── Por qué vive en el dominio y no en la página ─────────────────────────────
 *
 * Son seis cuentas con bordes que se pueden equivocar de forma silenciosa —el día
 * de salida es el caso interesante— y ninguna necesita base ni sesión para
 * probarse. La convención del proyecto es explícita: las páginas orquestan, el
 * dominio decide.
 */

import { contieneDia, type Periodo } from '../fechas'
import { ESTADOS_ACTIVOS, type EstadoReserva } from './reservas'

/* ───────────────────────────────────────────────── claves de estado ──── */

/**
 * Letra que identifica cada estado dentro de la celda.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────
 *
 * La grilla distinguía las estadías **sólo por color de fondo**: gris pendiente,
 * azul confirmada, verde pagada, naranja in-house. Para una de cada doce personas
 * con daltonismo —y el rojo-verde es el tipo más común— eso es un tablero de
 * bloques indistinguibles. Y no es un detalle estético: el color es lo único que
 * separaba «esta reserva está paga» de «esta reserva puede caerse».
 *
 * La celda mide unos 40 px, así que no entra una etiqueta de texto. Una letra sí,
 * y se lee sin depender del color. El nombre completo del estado va en el
 * `title`, en el `aria-label` y en la referencia al pie.
 *
 * Se eligieron letras que no se pisan entre sí: `P` pendiente, `C` confirmada,
 * `$` pagada (el símbolo dice «cobrada» sin ambigüedad y evita otra letra más),
 * `H` in-house.
 */
export const CLAVE_ESTADO: Record<string, string> = {
  pendiente: 'P',
  confirmada: 'C',
  pagada: '$',
  in_house: 'H',
  // Una estadía terminada: el tilde dice «ya se fue» sin sumar otra letra que
  // se confunda con las de arriba.
  checkout: '✓',
}

/* ──────────────────────────────────────────── qué estadías se dibujan ──── */

/**
 * Estados que la grilla dibuja: los que ocupan inventario **más** `checkout`.
 *
 * ── Por qué entra el check-out ───────────────────────────────────────────────
 *
 * La grilla leía sólo `ESTADOS_ACTIVOS`, y `checkout` no es activo: es terminal,
 * y la habitación ya no está tomada. El efecto era que la grilla **borraba la
 * historia**: apenas recepción hacía el check-out, la estadía desaparecía. La
 * fila de «Salidas» del día marcaba cero después de que se fueran siete
 * huéspedes, y al navegar a la semana pasada el hotel se veía casi vacío
 * mientras el informe de ocupación —que sí cuenta el check-out, porque esas
 * noches se durmieron y se cobraron— decía 95 %. El enlace «Ver ese día en la
 * grilla» de los días pico abría una grilla que contradecía al informe.
 *
 * `cancelada` y `no_show` siguen afuera: nadie durmió esas noches.
 */
export const ESTADOS_EN_GRILLA: readonly EstadoReserva[] = [
  ...ESTADOS_ACTIVOS,
  'checkout',
]

/**
 * El tramo de una estadía que la grilla dibuja y cuenta.
 *
 * Para todo estado menos `checkout` es el período entero. Un check-out, en
 * cambio, puede haber sido **anticipado**: el huésped tenía hasta el 15 y se fue
 * el 12. Esas noches que no durmió no están ocupadas —la habitación ya se puede
 * vender, porque la restricción de exclusión (ADR 0002) sólo mira los estados
 * activos— y dibujarlas haría ver tomada una habitación libre, o pisaría a la
 * reserva que la ocupó después.
 *
 * La base no guarda el día exacto en que se hizo el check-out, así que se corta
 * en **hoy**: lo que queda de hoy en adelante seguro no está ocupado. Un
 * check-out a término (el caso de casi todos) no se ve afectado, porque su fin
 * ya es anterior o igual a hoy.
 *
 * Devuelve `null` si no queda ninguna noche para dibujar: un check-out hecho el
 * mismo día de la llegada.
 */
export function periodoEnGrilla(
  estado: EstadoReserva,
  periodo: Periodo,
  hoy: string,
): Periodo | null {
  if (estado !== 'checkout' || periodo.hasta <= hoy) return periodo
  if (periodo.desde >= hoy) return null
  return { desde: periodo.desde, hasta: hoy }
}

/**
 * Si dos estadías caen en la misma celda, cuál se dibuja.
 *
 * Sólo pasa entre un check-out anticipado del pasado (que se corta en hoy, ver
 * arriba) y la reserva que ocupó la habitación después. Gana siempre la que
 * **ocupa** la unidad: es la que importa para vender y la única que se puede
 * arrastrar.
 */
export function prevaleceEnCelda(actual: EstadoReserva | undefined, nueva: EstadoReserva): boolean {
  if (actual === undefined) return true
  return actual === 'checkout' && nueva !== 'checkout'
}

/** Clave de un estado, con respaldo por si aparece uno nuevo sin mapear. */
export function claveEstado(estado: string): string {
  return CLAVE_ESTADO[estado] ?? '•'
}

/* ─────────────────────────────────────────────────────────── resumen ──── */

/** Lo mínimo que el resumen necesita saber de una estadía. */
export interface EstadiaGrilla {
  unidadId: string
  /** Las noches que se dibujan y se cuentan como ocupadas. */
  periodo: Periodo
  estado: EstadoReserva
  huespedes: number
  /**
   * Día en que la salida se cuenta, si no es el fin de `periodo`. Sólo cambia en
   * un check-out anticipado, que se dibuja recortado en hoy (`periodoEnGrilla`):
   * contarle la salida al fin recortado la haría «correrse» un día con cada día
   * que pasa. Se cuenta en la fecha prevista, la misma que usan el inicio y la
   * vista de salidas del listado de reservas.
   */
  salida?: string
}

export interface ResumenDia {
  dia: string
  /** Unidades con una estadía activa esa noche. */
  ocupadas: number
  /** Unidades activas sin ocupar esa noche. */
  libres: number
  /** Huéspedes alojados esa noche. */
  pax: number
  /** Estadías que empiezan ese día (check-in). */
  llegadas: number
  /** Estadías que terminan ese día (check-out). */
  salidas: number
  /** Ocupación del día, entero de 0 a 100. */
  ocupacionPct: number
}

/**
 * Resumen de cada día de la ventana visible.
 *
 * ── El borde que importa: el día de salida ──────────────────────────────────
 *
 * Los períodos son `[desde, hasta)` con el fin **excluido**, igual que el
 * `daterange` de Postgres. O sea: una estadía del 10 al 13 ocupa las noches del
 * 10, 11 y 12, y el 13 la unidad **está libre**. Por eso el día que figura como
 * salida no cuenta como ocupado ni suma pax: quien se va desocupó a las 10 de la
 * mañana y esa noche la cama se puede vender.
 *
 * Contarlo al revés —sumar la noche de salida— es el error clásico en este tipo
 * de grilla, e infla la ocupación tanto como el promedio de rotación del hotel.
 * El test lo fija explícitamente.
 *
 * `ocupadas` cuenta **unidades**, no estadías: si por un error de datos hubiera
 * dos estadías activas sobre la misma unidad la misma noche, la ocupación no
 * puede pasar del 100 %. La restricción de exclusión GiST (ADR 0002) lo impide en
 * la base, pero esta función no depende de esa garantía para dar un número
 * coherente.
 */
export function resumenPorDia(
  dias: readonly string[],
  totalUnidades: number,
  estadias: readonly EstadiaGrilla[],
): ResumenDia[] {
  return dias.map((dia) => {
    const ocupadasEnDia = new Set<string>()
    let pax = 0
    let llegadas = 0
    let salidas = 0

    for (const e of estadias) {
      if (contieneDia(e.periodo, dia)) {
        // Si dos estadías cayeran sobre la misma unidad, el Set las unifica; el
        // pax, en cambio, se suma, porque son personas distintas realmente
        // alojadas.
        ocupadasEnDia.add(e.unidadId)
        pax += e.huespedes
      }
      if (e.periodo.desde === dia) llegadas++
      // La salida se cuenta el día del check-out, que NO es una noche ocupada.
      if ((e.salida ?? e.periodo.hasta) === dia) salidas++
    }

    const ocupadas = Math.min(ocupadasEnDia.size, totalUnidades)

    return {
      dia,
      ocupadas,
      libres: Math.max(0, totalUnidades - ocupadas),
      pax,
      llegadas,
      salidas,
      ocupacionPct: totalUnidades > 0 ? Math.round((ocupadas / totalUnidades) * 100) : 0,
    }
  })
}

/**
 * Tono de la celda de ocupación del resumen.
 *
 * Cuatro tramos, no un degradado: el número exacto ya está escrito al lado, así
 * que el color sólo tiene que responder «¿hay que preocuparse?». Los cortes son
 * de negocio, no estéticos:
 *
 * · **100 %** — completo. No queda nada para vender y hay que mirar la lista de
 *   espera antes de prometer una habitación por teléfono.
 * · **≥ 85 %** — casi completo. Es el umbral en que conviene dejar de dar
 *   descuentos y revisar el overbooking permitido.
 * · **≥ 60 %** — media ocupación. No es una alerta —no hay que dejar de vender
 *   ni de dar descuentos— pero conviene tenerlo a la vista. Por eso va en
 *   `lago`/`calafate` (los azules de marca) y no en `lenga`, que ya significa
 *   «pendiente/aviso» en el tramo de arriba, ni en rojo o verde, reservados por
 *   Tailwind para error/éxito (ver ADR 0026 y el comentario de `globals.css`).
 * · **resto** — hay lugar de sobra.
 */
export type TonoOcupacion = 'completo' | 'alto' | 'medio' | 'normal'

export function tonoOcupacion(pct: number): TonoOcupacion {
  if (pct >= 100) return 'completo'
  if (pct >= 85) return 'alto'
  if (pct >= 60) return 'medio'
  return 'normal'
}

/** Total de la ventana, para los indicadores de arriba de la grilla. */
export interface TotalesVentana {
  nochesOcupadas: number
  nochesDisponibles: number
  ocupacionPct: number
  /** Llegadas de toda la ventana. */
  llegadas: number
  salidas: number
  /** Día con más ocupación, para señalar dónde aprieta. */
  diaMasCargado: ResumenDia | null
}

/**
 * Consolida el resumen diario en los totales de la ventana.
 *
 * Se calcula a partir de `resumenPorDia` y no en paralelo a propósito: si los
 * indicadores de arriba y la fila de abajo salieran de dos cuentas distintas,
 * tarde o temprano mostrarían números que no cierran entre sí, y el usuario no
 * tendría forma de saber cuál creer.
 */
export function totalesDeVentana(resumen: readonly ResumenDia[]): TotalesVentana {
  let nochesOcupadas = 0
  let nochesDisponibles = 0
  let llegadas = 0
  let salidas = 0
  let diaMasCargado: ResumenDia | null = null

  for (const r of resumen) {
    nochesOcupadas += r.ocupadas
    nochesDisponibles += r.ocupadas + r.libres
    llegadas += r.llegadas
    salidas += r.salidas
    if (!diaMasCargado || r.ocupacionPct > diaMasCargado.ocupacionPct) diaMasCargado = r
  }

  return {
    nochesOcupadas,
    nochesDisponibles,
    ocupacionPct: nochesDisponibles > 0 ? Math.round((nochesOcupadas / nochesDisponibles) * 100) : 0,
    llegadas,
    salidas,
    diaMasCargado,
  }
}

/* ─────────────────────────────────────────── filtro por bloque ──── */

/**
 * ¿El filtro por bloque repite el de categoría?
 *
 * La grilla filtra por categoría (Hostería / Cabañas) y por bloque, el sector
 * físico del predio que se carga en cada unidad (migración 0042). En este hotel
 * los dos coinciden: el bloque «Hostería» son las habitaciones y el bloque
 * «Cabañas» son las cabañas. La pantalla mostraba entonces dos filas de botones
 * que hacían lo mismo —«Todo / Hostería / Cabañas» y «Todo el predio / Cabañas /
 * Hostería»—, y quien la usa no tiene cómo saber que son iguales.
 *
 * Repite cuando cada bloque tiene una sola categoría y cada categoría está en un
 * solo bloque. Si hay una unidad sin bloque, no repite: filtrar por un bloque ya
 * deja afuera a una unidad que la categoría incluye. Y si un día el hotel parte
 * la hostería en dos alas, el filtro vuelve a aparecer solo, porque ahí sí dice
 * algo que la categoría no.
 */
export function bloquesRepitenCategorias(
  unidades: readonly { bloque: string; categoria: string | null | undefined }[],
): boolean {
  if (unidades.length === 0) return false
  const categoriasPorBloque = new Map<string, Set<string>>()
  const bloquesPorCategoria = new Map<string, Set<string>>()
  const sumar = (mapa: Map<string, Set<string>>, clave: string, valor: string) => {
    const conjunto = mapa.get(clave) ?? new Set<string>()
    conjunto.add(valor)
    mapa.set(clave, conjunto)
  }
  for (const { bloque, categoria } of unidades) {
    if (!bloque || !categoria) return false
    sumar(categoriasPorBloque, bloque, categoria)
    sumar(bloquesPorCategoria, categoria, bloque)
  }
  return (
    [...categoriasPorBloque.values()].every((c) => c.size === 1) &&
    [...bloquesPorCategoria.values()].every((b) => b.size === 1)
  )
}

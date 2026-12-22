/**
 * Máquina de estados de la reserva (lógica pura).
 *
 * Ciclo de vida:
 *   pendiente → confirmada → pagada → in_house → checkout
 *   (con salidas a cancelada / no_show según el momento)
 *
 * Debe mantenerse en sincronía con el enum `estado_reserva` de la base
 * (ver `supabase/migrations/0005_reservas_ocupacion.sql`).
 */

import { formatearUSD } from './moneda'

export const ESTADOS_RESERVA = [
  'pendiente',
  'confirmada',
  'pagada',
  'in_house',
  'checkout',
  'cancelada',
  'no_show',
] as const

export type EstadoReserva = (typeof ESTADOS_RESERVA)[number]

export const ETIQUETAS_ESTADO_RESERVA: Record<EstadoReserva, string> = {
  pendiente: 'Pendiente',
  confirmada: 'Confirmada',
  pagada: 'Pagada',
  in_house: 'In house',
  checkout: 'Check-out',
  cancelada: 'Cancelada',
  no_show: 'No-show',
}

/**
 * Canales de venta. Debe coincidir con el constraint `reservas_canal_valido`
 * de `reservas.canal` (migración 0062).
 *
 * `channel_manager` es el bucket genérico para reservas que entran por un
 * channel manager externo, sin importar CUÁL proveedor sea. Esta lista tiene que
 * quedar chica y curada a mano: sumar un canal nuevo es una migración chica.
 */
export const CANALES = ['directo', 'web', 'booking', 'expedia', 'channel_manager'] as const

export type Canal = (typeof CANALES)[number]

export const ETIQUETAS_CANAL: Record<Canal, string> = {
  directo: 'Directo',
  web: 'Web propia',
  booking: 'Booking',
  expedia: 'Expedia',
  channel_manager: 'Channel manager',
}

/** Estados que OCUPAN inventario (bloquean la unidad en el motor anti-overbooking). */
export const ESTADOS_ACTIVOS: readonly EstadoReserva[] = [
  'pendiente',
  'confirmada',
  'pagada',
  'in_house',
]

/** Transiciones válidas desde cada estado. */
export const TRANSICIONES: Record<EstadoReserva, readonly EstadoReserva[]> = {
  pendiente: ['confirmada', 'cancelada'],
  confirmada: ['pagada', 'in_house', 'cancelada', 'no_show'],
  pagada: ['in_house', 'cancelada', 'no_show'],
  in_house: ['checkout'],
  checkout: [],
  cancelada: [],
  no_show: [],
}

/** ¿El estado es terminal (no admite más transiciones)? */
export function esTerminal(estado: EstadoReserva): boolean {
  return TRANSICIONES[estado].length === 0
}

/** ¿El estado ocupa inventario? */
export function ocupaInventario(estado: EstadoReserva): boolean {
  return ESTADOS_ACTIVOS.includes(estado)
}

/**
 * Lo que se le pregunta a recepción antes del check-out.
 *
 * El check-out también es terminal y no tenía confirmación: un clic de más
 * cerraba la estadía. Y el caso caro es el saldo: el sistema dejaba hacer el
 * check-out con USD 545 sin cobrar sin decir nada, y el huésped se iba. No se
 * bloquea —hay saldos que se cobran después, por transferencia o a la agencia—
 * pero se dice el número antes de confirmar.
 */
export function confirmacionCheckout(codigo: string, saldo: number | null): string {
  const pendiente =
    saldo != null && saldo > 0.005
      ? ` Queda un saldo de ${formatearUSD(saldo)} sin cobrar: si el huésped se va, se le cobra después.`
      : ''
  return `¿Hacer el check-out de ${codigo}?${pendiente} No se puede deshacer.`
}

/**
 * Lo que va debajo de «Reservas activas» en el tablero: cuántas están alojadas
 * y cuántas por llegar.
 *
 * Las activas son todas las que tienen una unidad tomada de hoy en adelante, y
 * con meses de reservas cargadas el número pasa largo la cantidad de unidades.
 * La leyenda anterior, «ocupan una unidad», hacía leer «411» como gente alojada
 * en un hotel de 37 unidades. El desglose dice qué es cada parte.
 */
export function detalleReservasActivas(activas: number, alojadas: number): string {
  const porLlegar = Math.max(activas - alojadas, 0)
  return `${alojadas} ${alojadas === 1 ? 'alojada' : 'alojadas'} · ${porLlegar} por llegar`
}

/** Estados a los que se puede pasar desde el actual. */
export function transicionesPosibles(estado: EstadoReserva): readonly EstadoReserva[] {
  return TRANSICIONES[estado]
}

/** ¿Es válido pasar de `desde` a `hacia`? */
export function puedeTransicionar(desde: EstadoReserva, hacia: EstadoReserva): boolean {
  return TRANSICIONES[desde].includes(hacia)
}

/**
 * El camino de estados para llegar de `desde` a `hacia`, o `null` si no hay.
 *
 * Existe porque **la máquina de estados no tiene un atajo de `pendiente` a
 * `pagada`**, y ese salto es justo el que provoca un huésped que reserva por la
 * web y paga todo de una: su reserva nace `pendiente` y tiene que pasar por
 * `confirmada`.
 *
 * Sin esto, el pago se registraba y la transición se descartaba en silencio por
 * inválida. La reserva quedaba `pendiente`, la expiración la liberaba a los 5
 * días y el hotel revendía la unidad **con la plata del huésped ya cobrada**.
 *
 * El recorrido es a lo sumo de dos pasos, así que se resuelve con una búsqueda
 * en anchura corta en vez de un grafo general: si algún día hiciera falta un
 * camino de tres, este mismo código lo encuentra.
 */
export function caminoDeEstados(
  desde: EstadoReserva,
  hacia: EstadoReserva,
): EstadoReserva[] | null {
  if (desde === hacia) return []

  const visitados = new Set<EstadoReserva>([desde])
  const cola: { estado: EstadoReserva; camino: EstadoReserva[] }[] = [{ estado: desde, camino: [] }]

  while (cola.length > 0) {
    const { estado, camino } = cola.shift()!
    for (const siguiente of TRANSICIONES[estado]) {
      if (visitados.has(siguiente)) continue
      const nuevo = [...camino, siguiente]
      if (siguiente === hacia) return nuevo
      visitados.add(siguiente)
      cola.push({ estado: siguiente, camino: nuevo })
    }
  }
  return null
}

/* ───────────────────────────────────────────── datos comerciales (paso 6) ──── */

/**
 * Plan de comidas incluido en la tarifa.
 *
 * Es lo que WinPAX llamaba indistintamente «plan» y «pensión»: son el mismo dato.
 * El desayuno está SIEMPRE incluido en la tarifa del hotel (decisión del dueño,
 * 2026-09-14): no existe `solo_alojamiento`. El valor por omisión es `desayuno`
 * porque es el plan base del Tarifario; `media_pension` y `pension_completa` lo
 * incluyen y suman comidas adicionales.
 */
export const PLANES = ['desayuno', 'media_pension', 'pension_completa'] as const
export type Plan = (typeof PLANES)[number]

export const ETIQUETAS_PLAN: Record<Plan, string> = {
  desayuno: 'Habitación y desayuno',
  media_pension: 'Media pensión',
  pension_completa: 'Pensión completa',
}

/**
 * Cómo está garantizada la reserva.
 *
 * No es un dato administrativo: es **lo que decide si un no-show se puede
 * cobrar**. Sin garantía no hay nada de dónde cobrar, y la política de
 * cancelación del Tarifario (no-show 100 %) queda en letra muerta. El ADR 0019
 * dejó pendiente cómo se ejecuta ese cobro; esta columna es el dato que va a
 * necesitar cuando se decida.
 */
export const GARANTIAS = ['sin_garantia', 'tarjeta', 'deposito', 'agencia', 'contrato'] as const
export type Garantia = (typeof GARANTIAS)[number]

export const ETIQUETAS_GARANTIA: Record<Garantia, string> = {
  sin_garantia: 'Sin garantía',
  tarjeta: 'Tarjeta',
  deposito: 'Depósito',
  agencia: 'Cuenta de agencia',
  contrato: 'Contrato',
}

/** Garantías con las que un no-show tiene de dónde cobrarse. */
export const GARANTIAS_COBRABLES: readonly Garantia[] = ['tarjeta', 'deposito', 'agencia', 'contrato']

export function noShowEsCobrable(g: Garantia): boolean {
  return GARANTIAS_COBRABLES.includes(g)
}

/** Segmento de mercado, para los reportes de gerencia. */
export const SEGMENTOS = ['particular', 'corporativo', 'grupo', 'ota', 'agencia'] as const
export type Segmento = (typeof SEGMENTOS)[number]

export const ETIQUETAS_SEGMENTO: Record<Segmento, string> = {
  particular: 'Particular',
  corporativo: 'Corporativo',
  grupo: 'Grupo',
  ota: 'OTA / Booking',
  agencia: 'Agencia',
}

/**
 * Segmento que corresponde a cada canal de venta.
 *
 * Se deriva en lugar de pedirlo dos veces: si la reserva entra por Booking, el
 * segmento es OTA por definición, y hacer que recepción lo elija a mano sólo
 * habilita que los dos datos se contradigan. Cuando entra por un canal directo el
 * segmento sí es una decisión —puede ser un particular o una empresa— y ahí la
 * pantalla lo deja elegir.
 */
export function segmentoDeCanal(canal: string): Segmento {
  if (canal === 'booking' || canal === 'expedia' || canal === 'channel_manager') return 'ota'
  return 'particular'
}

const RE_FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/

export interface BusquedaFechas {
  /** Vacío si el parámetro no tenía forma de fecha AAAA-MM-DD. */
  checkIn: string
  checkOut: string
  /** Las dos fechas son válidas y el rango tiene al menos una noche. */
  buscado: boolean
  /**
   * Se mandaron los dos parámetros, pero el resultado no es una búsqueda
   * válida (formato raro, o check-out anterior o igual al check-in).
   *
   * Auditoría de calidad 2026-09-09: sin esto, `app/panel/reservas/nueva`
   * mostraba la pantalla en blanco —ni resultados ni error— ante fechas
   * invertidas. Un botón que "no hace nada" es indistinguible de uno roto.
   */
  invalida: boolean
}

/** Interpreta los `searchParams` de fecha del alta de mostrador. Lógica pura, sin JSX. */
export function parsearBusquedaFechas(
  checkInParam: string | undefined,
  checkOutParam: string | undefined,
): BusquedaFechas {
  const checkIn = RE_FECHA_ISO.test(checkInParam ?? '') ? checkInParam! : ''
  const checkOut = RE_FECHA_ISO.test(checkOutParam ?? '') ? checkOutParam! : ''
  const buscado = Boolean(checkIn && checkOut && checkOut > checkIn)
  const invalida = Boolean(checkInParam && checkOutParam) && !buscado
  return { checkIn, checkOut, buscado, invalida }
}

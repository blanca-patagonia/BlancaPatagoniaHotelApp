import { describe, it, expect } from 'vitest'
import {
  ESTADOS_RESERVA,
  ETIQUETAS_ESTADO_RESERVA,
  puedeTransicionar,
  transicionesPosibles,
  esTerminal,
  ocupaInventario,
  parsearBusquedaFechas,
  detalleReservasActivas,
  confirmacionCheckout,
} from '@/lib/domain/reservas'

describe('máquina de estados de la reserva', () => {
  it('define una etiqueta para cada estado', () => {
    for (const e of ESTADOS_RESERVA) {
      expect(ETIQUETAS_ESTADO_RESERVA[e]).toBeTruthy()
    }
  })

  it('permite el flujo feliz pendiente → confirmada → pagada → in_house → checkout', () => {
    expect(puedeTransicionar('pendiente', 'confirmada')).toBe(true)
    expect(puedeTransicionar('confirmada', 'pagada')).toBe(true)
    expect(puedeTransicionar('pagada', 'in_house')).toBe(true)
    expect(puedeTransicionar('in_house', 'checkout')).toBe(true)
  })

  it('rechaza transiciones inválidas', () => {
    expect(puedeTransicionar('pendiente', 'checkout')).toBe(false)
    expect(puedeTransicionar('checkout', 'in_house')).toBe(false)
    expect(puedeTransicionar('cancelada', 'confirmada')).toBe(false)
  })

  it('marca los estados terminales', () => {
    expect(esTerminal('checkout')).toBe(true)
    expect(esTerminal('cancelada')).toBe(true)
    expect(esTerminal('no_show')).toBe(true)
    expect(esTerminal('pendiente')).toBe(false)
  })

  it('identifica los estados que ocupan inventario', () => {
    expect(ocupaInventario('confirmada')).toBe(true)
    expect(ocupaInventario('in_house')).toBe(true)
    expect(ocupaInventario('cancelada')).toBe(false)
    expect(ocupaInventario('checkout')).toBe(false)
  })

  it('una reserva confirmada puede cancelarse o marcarse no-show', () => {
    expect(transicionesPosibles('confirmada')).toContain('cancelada')
    expect(transicionesPosibles('confirmada')).toContain('no_show')
  })
})

/*
 * El tablero decía «411 — ocupan una unidad» en un hotel de 37: el número
 * contaba todas las reservas con unidad tomada de hoy en adelante, no la gente
 * alojada. La leyenda ahora separa las dos cosas.
 */
describe('detalleReservasActivas (tablero)', () => {
  it('separa las alojadas de las que todavía no llegaron', () => {
    expect(detalleReservasActivas(411, 33)).toBe('33 alojadas · 378 por llegar')
  })

  it('usa el singular con una sola alojada', () => {
    expect(detalleReservasActivas(5, 1)).toBe('1 alojada · 4 por llegar')
  })

  it('con el hotel vacío, todas están por llegar', () => {
    expect(detalleReservasActivas(12, 0)).toBe('0 alojadas · 12 por llegar')
  })

  it('nunca muestra un «por llegar» negativo si las dos lecturas no coinciden', () => {
    expect(detalleReservasActivas(3, 4)).toBe('4 alojadas · 0 por llegar')
  })
})

/*
 * Bug de regresión (auditoría de calidad 2026-09-09): con el check-out
 * anterior o igual al check-in, `app/panel/reservas/nueva` no mostraba nada
 * — ni resultados ni error, un botón "Buscar disponibilidad" que parecía no
 * hacer nada. La pantalla ahora usa esta función pura para decidir qué
 * mostrar; este test cubre exactamente el caso que rompía.
 */
describe('parsearBusquedaFechas (alta de mostrador)', () => {
  it('un rango válido queda "buscado" y no "inválido"', () => {
    const r = parsearBusquedaFechas('2026-09-10', '2026-09-13')
    expect(r.buscado).toBe(true)
    expect(r.invalida).toBe(false)
  })

  it('check-out anterior al check-in: inválida, no buscada — y no en blanco', () => {
    const r = parsearBusquedaFechas('2026-09-15', '2026-09-10')
    expect(r.buscado).toBe(false)
    expect(r.invalida).toBe(true)
  })

  it('check-out igual al check-in (cero noches): también inválida', () => {
    const r = parsearBusquedaFechas('2026-09-10', '2026-09-10')
    expect(r.buscado).toBe(false)
    expect(r.invalida).toBe(true)
  })

  it('sin haber buscado todavía (primera carga de la pantalla): ni buscado ni inválida', () => {
    const r = parsearBusquedaFechas(undefined, undefined)
    expect(r.buscado).toBe(false)
    expect(r.invalida).toBe(false)
  })

  it('solo un parámetro presente: tampoco es un intento de búsqueda inválido', () => {
    expect(parsearBusquedaFechas('2026-09-10', undefined).invalida).toBe(false)
    expect(parsearBusquedaFechas(undefined, '2026-09-10').invalida).toBe(false)
  })

  it('un parámetro con formato raro cuenta como inválida si el otro sí llegó', () => {
    const r = parsearBusquedaFechas('10/09/2026', '2026-09-13')
    expect(r.checkIn).toBe('')
    expect(r.invalida).toBe(true)
  })
})

describe('confirmacionCheckout — el check-out no se hace de un clic', () => {
  it('siempre pide confirmar, porque no tiene vuelta atrás', () => {
    expect(confirmacionCheckout('BP-1', 0)).toBe('¿Hacer el check-out de BP-1? No se puede deshacer.')
  })

  it('con saldo pendiente dice cuánto falta cobrar', () => {
    // El sistema dejaba hacer el check-out con USD 545,30 sin cobrar sin decir nada.
    expect(confirmacionCheckout('BP-1', 545.3)).toContain('Queda un saldo de USD 545,30 sin cobrar')
  })

  it('un saldo a favor o un centavo de redondeo no se anuncian como deuda', () => {
    expect(confirmacionCheckout('BP-1', -20)).not.toContain('saldo')
    expect(confirmacionCheckout('BP-1', 0.001)).not.toContain('saldo')
  })

  it('si la cuenta no se pudo leer, no afirma ningún saldo', () => {
    expect(confirmacionCheckout('BP-1', null)).not.toContain('saldo')
  })
})

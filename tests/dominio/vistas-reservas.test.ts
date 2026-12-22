import { describe, it, expect } from 'vitest'
import {
  ORDEN_CHIPS,
  VISTAS,
  VISTAS_RESERVAS,
  definicionDe,
  esVista,
  figuraEnPlanillaDelDia,
  estadosDesconocidos,
  vistasSinChip,
  saldoVencido,
  VENTANA_SIN_FACTURAR_DIAS,
} from '@/lib/domain/vistas-reservas'
import { ESTADOS_FACTURABLES } from '@/lib/domain/facturacion'

/**
 * Las vistas operativas son los filtros del día de recepción. Lo que se prueba
 * acá son las decisiones discutibles de cada definición —qué estados entran en
 * «llegadas hoy», qué es un «particular»— porque son las que alguien va a querer
 * cambiar y las que, si se cambian sin pensar, dejan a recepción esperando a
 * alguien que canceló.
 */

describe('esVista', () => {
  it('acepta las vistas declaradas', () => {
    expect(esVista('llegadas')).toBe(true)
    expect(esVista('en_casa')).toBe(true)
  })

  it('rechaza lo que venga por la URL sin ser una vista', () => {
    // Es la guarda contra un parámetro inventado a mano en la barra de direcciones.
    expect(esVista('borrar_todo')).toBe(false)
    expect(esVista('')).toBe(false)
    expect(esVista(undefined)).toBe(false)
  })
})

describe('cobertura y coherencia de las definiciones', () => {
  it('toda vista declarada se muestra como chip', () => {
    // Una vista que se define y no se muestra es código muerto que nadie
    // descubre, porque no falla. Mismo criterio que `areasSinGrupo()`.
    expect(vistasSinChip()).toEqual([])
  })

  it('los chips no repiten ni inventan vistas', () => {
    expect(new Set(ORDEN_CHIPS).size).toBe(ORDEN_CHIPS.length)
    expect(ORDEN_CHIPS.length).toBe(VISTAS_RESERVAS.length)
  })

  it('todos los estados que nombran las vistas existen', () => {
    // Un estado mal escrito no rompe nada visible: el filtro devuelve cero filas
    // y la pantalla dice «no hay reservas», igual que si de verdad no hubiera.
    expect(estadosDesconocidos()).toEqual([])
  })

  it('cada vista tiene etiqueta y texto de vacío', () => {
    for (const v of VISTAS_RESERVAS) {
      expect(VISTAS[v].etiqueta.length).toBeGreaterThan(0)
      expect(VISTAS[v].vacio.length).toBeGreaterThan(0)
    }
  })

  it('cada vista filtra por algo: estado, fecha o agrupación', () => {
    // Una vista sin ningún filtro sería un «Todas» duplicado con otro nombre.
    for (const v of VISTAS_RESERVAS) {
      const d = VISTAS[v]
      expect(Boolean(d.estados || d.fecha || d.agrupacion)).toBe(true)
    }
  })
})

describe('«En el hotel» se define por estado, no por fecha', () => {
  it('es exactamente in_house', () => {
    // Que las fechas incluyan hoy no significa que la persona esté en el hotel:
    // significa que TENDRÍA que estar. La diferencia entre «está alojado» y «no
    // apareció» es justo lo que recepción necesita ver, y la marca el check-in.
    expect(definicionDe('en_casa').estados).toEqual(['in_house'])
    expect(definicionDe('en_casa').fecha).toBeUndefined()
  })
})

describe('«Llegadas hoy»', () => {
  const d = definicionDe('llegadas')

  it('filtra por fecha de entrada', () => {
    expect(d.fecha).toBe('llega')
  })

  it('incluye a quien ya se registró: es la planilla del día', () => {
    expect(d.estados).toContain('in_house')
  })

  it('incluye pendientes, confirmadas y pagadas', () => {
    expect(d.estados).toContain('pendiente')
    expect(d.estados).toContain('confirmada')
    expect(d.estados).toContain('pagada')
  })

  it('excluye canceladas y no-show: no van a llegar', () => {
    // Mostrarlas obligaría a leer la columna de estado para saber a quién esperar.
    expect(d.estados).not.toContain('cancelada')
    expect(d.estados).not.toContain('no_show')
  })
})

describe('«Salidas hoy»', () => {
  const d = definicionDe('salidas')

  it('filtra por fecha de salida', () => {
    expect(d.fecha).toBe('sale')
  })

  it('incluye check-out: quien ya se fue sigue en la planilla del día', () => {
    // Sin esto recepción no puede distinguir «ya salió» de «se fue sin avisar».
    expect(d.estados).toContain('checkout')
  })

  it('incluye a los que todavía están', () => {
    expect(d.estados).toContain('in_house')
  })

  it('excluye canceladas', () => {
    expect(d.estados).not.toContain('cancelada')
  })
})

describe('grupos y particulares', () => {
  it('grupos filtra por agrupación, no por estado', () => {
    expect(definicionDe('grupos').agrupacion).toBe('grupo')
    expect(definicionDe('grupos').estados).toBeUndefined()
  })

  it('particular significa sin grupo y sin agencia', () => {
    // Quien vino por agencia no es particular aunque haya venido solo. La
    // consulta traduce esto a `grupo_id is null AND agencia_id is null`.
    expect(definicionDe('particulares').agrupacion).toBe('particular')
  })

  it('grupos y particulares son excluyentes entre sí', () => {
    expect(definicionDe('grupos').agrupacion).not.toBe(definicionDe('particulares').agrupacion)
  })
})

describe('las vistas por fecha son solo dos', () => {
  it('llegadas y salidas, y ninguna otra', () => {
    // Si aparece una tercera hay que pasarle `hoy` desde la pantalla Y desde el
    // export CSV, o el CSV bajaría otra cosa que lo que se ve.
    const porFecha = VISTAS_RESERVAS.filter((v) => VISTAS[v].fecha)
    expect(porFecha).toEqual(['llegadas', 'salidas'])
  })
})

describe('«Saldo pendiente»: la regla del aviso del tablero', () => {
  const HOY = '2026-11-10'
  const base = {
    total: 100,
    pagos: [] as { tipo: 'senia' | 'saldo' | 'reembolso'; monto: number; estado: 'aprobado' }[],
    consumos: [] as { cantidad: number; precioUnitario: number }[],
  }

  it('una confirmada que debía llegar ayer y no pagó está vencida', () => {
    expect(
      saldoVencido({ ...base, estado: 'confirmada', estadias: [{ check_in: '2026-11-09', check_out: '2026-11-12' }] }, HOY),
    ).toBe(true)
  })

  it('una confirmada para el mes que viene NO es un aviso: es el curso normal', () => {
    expect(
      saldoVencido({ ...base, estado: 'confirmada', estadias: [{ check_in: '2026-12-09', check_out: '2026-12-12' }] }, HOY),
    ).toBe(false)
  })

  it('una alojada que se va hoy con saldo está vencida', () => {
    expect(
      saldoVencido({ ...base, estado: 'in_house', estadias: [{ check_in: '2026-11-07', check_out: HOY }] }, HOY),
    ).toBe(true)
  })

  it('el saldo se mide contra la cuenta consolidada: los consumos cuentan', () => {
    // Pagó el alojamiento entero pero no el consumo: debe 20.
    const r = {
      estado: 'in_house',
      total: 50,
      pagos: [{ tipo: 'saldo' as const, monto: 50, estado: 'aprobado' as const }],
      consumos: [{ cantidad: 1, precioUnitario: 20 }],
      estadias: [{ check_in: '2026-11-07', check_out: HOY }],
    }
    expect(saldoVencido(r, HOY)).toBe(true)
    expect(saldoVencido({ ...r, consumos: [] }, HOY)).toBe(false)
  })

  it('una cancelada o una pagada no generan aviso aunque tengan saldo', () => {
    const estadias = [{ check_in: '2026-11-01', check_out: '2026-11-05' }]
    expect(saldoVencido({ ...base, estado: 'cancelada', estadias }, HOY)).toBe(false)
    expect(saldoVencido({ ...base, estado: 'pagada', estadias }, HOY)).toBe(false)
  })
})

describe('las vistas de «Requiere atención»', () => {
  it('«Consumos sin facturar» usa los mismos estados que la facturación', () => {
    // Si divergieran, el aviso contaría reservas que la ficha no deja facturar.
    expect([...(definicionDe('sin_facturar').estados ?? [])].sort()).toEqual([...ESTADOS_FACTURABLES].sort())
  })

  it('las dos son vistas calculadas y tienen chip', () => {
    expect(definicionDe('por_cobrar').calculada).toBe('saldo_vencido')
    expect(definicionDe('sin_facturar').calculada).toBe('sin_facturar')
    expect(ORDEN_CHIPS).toContain('por_cobrar')
    expect(ORDEN_CHIPS).toContain('sin_facturar')
  })

  it('la ventana de «sin facturar» es de dos meses', () => {
    expect(VENTANA_SIN_FACTURAR_DIAS).toBe(60)
  })
})

describe('figuraEnPlanillaDelDia — la misma cuenta en el tablero y en el listado', () => {
  const HOY = '2026-12-12'
  const sale = { desde: '2026-12-09', hasta: HOY }
  const llega = { desde: HOY, hasta: '2026-12-15' }

  it('quien ya se fue sigue en las salidas del día', () => {
    // El tablero decía «Salidas hoy: 0» y su enlace abría una lista con siete.
    expect(figuraEnPlanillaDelDia('salidas', 'checkout', sale, HOY)).toBe(true)
    expect(figuraEnPlanillaDelDia('salidas', 'in_house', sale, HOY)).toBe(true)
  })

  it('quien ya llegó sigue en las llegadas del día', () => {
    expect(figuraEnPlanillaDelDia('llegadas', 'in_house', llega, HOY)).toBe(true)
    expect(figuraEnPlanillaDelDia('llegadas', 'pendiente', llega, HOY)).toBe(true)
  })

  it('una cancelada o un no-show no figuran en ninguna planilla', () => {
    for (const e of ['cancelada', 'no_show'] as const) {
      expect(figuraEnPlanillaDelDia('llegadas', e, llega, HOY)).toBe(false)
      expect(figuraEnPlanillaDelDia('salidas', e, sale, HOY)).toBe(false)
    }
  })

  it('usa la fecha que corresponde a cada planilla', () => {
    expect(figuraEnPlanillaDelDia('llegadas', 'in_house', sale, HOY)).toBe(false)
    expect(figuraEnPlanillaDelDia('salidas', 'in_house', llega, HOY)).toBe(false)
  })

  it('acepta exactamente los estados de la vista del listado', () => {
    for (const vista of ['llegadas', 'salidas'] as const) {
      const periodo = vista === 'llegadas' ? llega : sale
      const esperados = definicionDe(vista).estados ?? []
      for (const e of ['pendiente', 'confirmada', 'pagada', 'in_house', 'checkout', 'cancelada', 'no_show'] as const) {
        expect(figuraEnPlanillaDelDia(vista, e, periodo, HOY)).toBe(esperados.includes(e))
      }
    }
  })
})

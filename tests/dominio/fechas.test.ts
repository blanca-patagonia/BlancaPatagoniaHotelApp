import { describe, it, expect } from 'vitest'
import {
  sumarDias,
  diasEntre,
  listaDias,
  parsearPeriodo,
  contieneDia,
  nochesEnVentana,
  inicioFinDeMes,
  inicioFinDeSemana,
  hoyISO,
  formatoFecha,
  fechaHotel,
  fechaHoraHotel,
  horaHotel,
  saludoDelHotel,
  ZONA_HOTEL,
} from '@/lib/fechas'

describe('utilidades de fecha', () => {
  it('suma días cruzando meses', () => {
    expect(sumarDias('2025-11-28', 5)).toBe('2025-12-03')
  })

  it('cuenta noches entre dos fechas', () => {
    expect(diasEntre('2025-11-10', '2025-11-13')).toBe(3)
  })

  it('genera una lista de días consecutivos', () => {
    expect(listaDias('2025-11-10', 3)).toEqual(['2025-11-10', '2025-11-11', '2025-11-12'])
  })

  describe('«hoy» es el día del hotel, no el del servidor', () => {
    /*
      El hotel está en El Calafate (UTC−3) y Vercel corre en UTC. `hoyISO()`
      devolvía `new Date().toISOString().slice(0, 10)`, o sea el día **en UTC**:
      entre las 21:00 y la medianoche de El Calafate el sistema entero operaba
      con la fecha del día siguiente.

      Estos tests fijan instantes concretos en vez de leer el reloj, así que
      valen a cualquier hora y en cualquier máquina. Con la implementación vieja
      los tres primeros fallan.
    */

    it('a las 21:30 del hotel todavía es el mismo día, aunque en UTC ya sea otro', () => {
      // 00:30 UTC del 31 = 21:30 del 30 en El Calafate.
      const instante = new Date('2026-08-31T00:30:00Z')

      expect(instante.toISOString().slice(0, 10)).toBe('2026-08-31') // lo que daba antes
      expect(hoyISO(instante)).toBe('2026-08-30') // lo que corresponde
    })

    it('un minuto antes de la medianoche del hotel sigue siendo el día que termina', () => {
      // 02:59 UTC del 31 = 23:59 del 30 en El Calafate.
      expect(hoyISO(new Date('2026-08-31T02:59:00Z'))).toBe('2026-08-30')
    })

    it('cruza al día siguiente recién a las 03:00 UTC', () => {
      // 03:00 UTC del 31 = 00:00 del 31 en El Calafate.
      expect(hoyISO(new Date('2026-08-31T03:00:00Z'))).toBe('2026-08-31')
    })

    it('de día, cuando UTC y el hotel coinciden, no cambia nada', () => {
      // 15:00 UTC = 12:00 en El Calafate, mismo día.
      const instante = new Date('2026-08-30T15:00:00Z')
      expect(hoyISO(instante)).toBe('2026-08-30')
      expect(hoyISO(instante)).toBe(instante.toISOString().slice(0, 10))
    })

    it('no depende de la zona del proceso: la resuelve por la del hotel', () => {
      // Si `hoyISO()` mirara la zona local, en un runner distinto daría otra
      // cosa. Se compara contra la zona declarada, que es la única fuente.
      const ahora = new Date()
      const enElHotel = new Intl.DateTimeFormat('en-CA', {
        timeZone: ZONA_HOTEL,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(ahora)

      expect(hoyISO(ahora)).toBe(enElHotel)
    })

    it('la Argentina no aplica horario de verano: enero y julio son ambos UTC−3', () => {
      // Si alguien cambiara la zona por una con DST, esto lo delata.
      expect(hoyISO(new Date('2026-01-15T02:30:00Z'))).toBe('2026-01-14')
      expect(hoyISO(new Date('2026-07-15T02:30:00Z'))).toBe('2026-07-14')
    })

    it('devuelve el formato ISO que espera el resto del módulo', () => {
      expect(hoyISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    })
  })

  describe('mostrar un instante (fechaHotel · fechaHoraHotel · horaHotel)', () => {
    /*
      El mismo error que arregló `hoyISO`, del lado de lo que se muestra.

      Catorce pantallas hacían `new Date(iso).toLocaleDateString('es-AR')` sin
      zona, así que tomaban la del proceso: UTC en Vercel. Entre las 21:00 y la
      medianoche de El Calafate eso corre la fecha un día para adelante, y toda
      hora tres horas. Donde aparecía no era decorativo: la fecha de firma de un
      contrato, la de emisión de una nota de crédito y el registro de auditoría.

      Estos tests fallan con la implementación vieja: `toLocaleDateString` sin
      `timeZone` en un runner en UTC devuelve el 31.
    */

    // 00:30 UTC del 31 = 21:30 del 30 en El Calafate.
    const deNoche = new Date('2026-08-31T00:30:00Z')

    it('una fecha de la noche se muestra con el día del hotel, no el de UTC', () => {
      expect(fechaHotel(deNoche)).toBe('30/8/2026')
    })

    it('acepta un ISO igual que un Date', () => {
      expect(fechaHotel('2026-08-31T00:30:00Z')).toBe('30/8/2026')
    })

    it('deja pasar las opciones de formato sin perder la zona', () => {
      // Con la zona del proceso (UTC) diría 31.
      expect(fechaHotel(deNoche, { day: '2-digit', month: 'short', year: 'numeric' })).toBe(
        '30 de ago de 2026',
      )
    })

    it('la fecha y hora juntas también van en la hora del hotel', () => {
      expect(fechaHoraHotel(deNoche)).toBe('30/8/2026, 21:30:00')
    })

    it('la hora sola se corre las tres horas que corresponde', () => {
      expect(horaHotel(deNoche, { hour: '2-digit', minute: '2-digit' })).toBe('21:30')
    })

    it('la hora se dice en 24 horas y nunca queda ambigua', () => {
      // El ICU de Node formatea `es-AR` en 12 horas y `toLocaleString` no le
      // pone el a. m. / p. m.: las 21:30 salían como «09:30:00», idénticas a las
      // 9 de la mañana. En la auditoría y en el registro de errores eso vuelve
      // inservible el único dato que importa.
      const deManiana = new Date('2026-08-30T12:30:00Z') // 09:30 en el hotel
      expect(fechaHoraHotel(deManiana)).toBe('30/8/2026, 09:30:00')
      expect(fechaHoraHotel(deNoche)).not.toBe(fechaHoraHotel(deManiana))
      expect(horaHotel(deNoche)).toBe('21:30:00')
    })

    it('no depende de la zona del proceso', () => {
      // Misma comprobación que la de `hoyISO`: se compara contra la zona
      // declarada, que es la única fuente.
      const ahora = new Date()
      expect(fechaHotel(ahora)).toBe(ahora.toLocaleDateString('es-AR', { timeZone: ZONA_HOTEL }))
    })

    it('de día, cuando UTC y el hotel coinciden, no cambia nada', () => {
      expect(fechaHotel(new Date('2026-08-30T15:00:00Z'))).toBe('30/8/2026')
    })
  })

  describe('formatoFecha · una columna `date` no es un instante', () => {
    it('DD/MM/AAAA, sin tocar la hora ni la zona', () => {
      expect(formatoFecha('2026-09-09')).toBe('09/09/2026')
      expect(formatoFecha('2026-01-05')).toBe('05/01/2026')
    })

    it('NO retrocede un día, a diferencia de pasar la misma fecha por fechaHotel', () => {
      /*
        Encontrado probando `/panel/conciliacion/gastos` en el navegador: un
        gasto cargado el 9 se mostraba como del 8. `fechaHotel('2026-09-09')`
        arma `new Date('2026-09-09')` —medianoche UTC— y la reinterpreta en
        `America/Argentina/Rio_Gallegos` (UTC-3), que cae en el día ANTERIOR.
        Una columna `date` no tiene hora: no hay instante que reinterpretar.
      */
      expect(fechaHotel('2026-09-09')).toBe('8/9/2026')
      expect(formatoFecha('2026-09-09')).toBe('09/09/2026')
    })
  })

  it('parsea un daterange de Postgres', () => {
    expect(parsearPeriodo('[2026-07-27,2026-07-30)')).toEqual({
      desde: '2026-07-27',
      hasta: '2026-07-30',
    })
  })

  it('evalúa la pertenencia de un día al período [desde, hasta)', () => {
    const p = { desde: '2025-11-10', hasta: '2025-11-13' }
    expect(contieneDia(p, '2025-11-10')).toBe(true)
    expect(contieneDia(p, '2025-11-12')).toBe(true)
    expect(contieneDia(p, '2025-11-13')).toBe(false) // check-out: libre
  })

  it('prorratea las noches de una estadía dentro de una ventana', () => {
    const { inicio, fin } = inicioFinDeMes('2025-11')
    expect(nochesEnVentana({ desde: '2025-11-10', hasta: '2025-11-13' }, inicio, fin)).toBe(3)
    // Estadía a caballo entre octubre y noviembre → solo cuentan las de noviembre.
    expect(nochesEnVentana({ desde: '2025-10-30', hasta: '2025-11-03' }, inicio, fin)).toBe(2)
    // Fuera de la ventana → 0.
    expect(nochesEnVentana({ desde: '2025-12-01', hasta: '2025-12-05' }, inicio, fin)).toBe(0)
  })

  it('calcula inicio y fin (exclusivo) de un mes, incluido diciembre', () => {
    expect(inicioFinDeMes('2025-11')).toEqual({ inicio: '2025-11-01', fin: '2025-12-01' })
    expect(inicioFinDeMes('2025-12')).toEqual({ inicio: '2025-12-01', fin: '2026-01-01' })
  })
})

describe('semana (lunes a domingo)', () => {
  it('un martes resuelve al lunes de esa semana', () => {
    // 2026-09-15 es martes.
    expect(inicioFinDeSemana('2026-09-15')).toEqual({ inicio: '2026-09-14', fin: '2026-09-21' })
  })

  it('el propio lunes resuelve a sí mismo', () => {
    expect(inicioFinDeSemana('2026-09-14')).toEqual({ inicio: '2026-09-14', fin: '2026-09-21' })
  })

  it('un domingo resuelve al lunes anterior, no al siguiente', () => {
    // 2026-09-20 es domingo, último día de la semana que empezó el 14.
    expect(inicioFinDeSemana('2026-09-20')).toEqual({ inicio: '2026-09-14', fin: '2026-09-21' })
  })

  it('cruza el cambio de mes', () => {
    // 2026-09-30 es miércoles; esa semana termina el 2026-10-05.
    expect(inicioFinDeSemana('2026-09-30')).toEqual({ inicio: '2026-09-28', fin: '2026-10-05' })
  })
})

describe('fechaDelHotel e inicioDelDiaHotel · los días del hotel, no los de UTC', () => {
  it('un instante de las 22:00 del hotel es de ESE día, no del siguiente', async () => {
    const { fechaDelHotel } = await import('@/lib/fechas')
    // 01:00 UTC del 1/11 = 22:00 del 31/10 en El Calafate.
    expect(fechaDelHotel('2026-11-01T01:00:00Z')).toBe('2026-10-31')
    expect(fechaDelHotel('2026-11-01T03:00:00Z')).toBe('2026-11-01')
  })

  it('el día empieza a la medianoche del hotel (03:00 UTC)', async () => {
    const { inicioDelDiaHotel } = await import('@/lib/fechas')
    expect(new Date(inicioDelDiaHotel('2026-10-17')).toISOString()).toBe('2026-10-17T03:00:00.000Z')
  })
})

describe('saludoDelHotel — por la hora de El Calafate, no la del servidor', () => {
  // Las horas van en UTC: el hotel está tres horas atrás.
  it('a la mañana es «Buen día»', () => {
    expect(saludoDelHotel(new Date('2026-12-12T09:00:00Z'))).toBe('Buen día') // 06:00
    expect(saludoDelHotel(new Date('2026-12-12T14:59:00Z'))).toBe('Buen día') // 11:59
  })

  it('a la tarde es «Buenas tardes»', () => {
    expect(saludoDelHotel(new Date('2026-12-12T15:00:00Z'))).toBe('Buenas tardes') // 12:00
    expect(saludoDelHotel(new Date('2026-12-12T22:59:00Z'))).toBe('Buenas tardes') // 19:59
  })

  it('a la noche es «Buenas noches», también pasada la medianoche UTC', () => {
    // 23:40 del hotel = 02:40 UTC del día siguiente. Antes decía «Buen día».
    expect(saludoDelHotel(new Date('2026-12-13T02:40:00Z'))).toBe('Buenas noches')
    expect(saludoDelHotel(new Date('2026-12-12T23:00:00Z'))).toBe('Buenas noches') // 20:00
    expect(saludoDelHotel(new Date('2026-12-13T08:59:00Z'))).toBe('Buenas noches') // 05:59
  })
})

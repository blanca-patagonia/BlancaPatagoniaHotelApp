import { describe, it, expect } from 'vitest'
import { esCuentaDemo, leerAccesosDemo } from '@/lib/domain/cuenta'

describe('Accesos de la demo pública', () => {
  it('sin la variable no hay accesos: es el caso de la instalación del hotel', () => {
    expect(leerAccesosDemo(undefined)).toEqual([])
    expect(leerAccesosDemo('')).toEqual([])
  })

  it('lee rol, email y contraseña, en el orden en que están', () => {
    expect(leerAccesosDemo('Gerencia|g@demo.test|uno; Recepción | r@demo.test | dos ;')).toEqual([
      { etiqueta: 'Gerencia', email: 'g@demo.test', password: 'uno' },
      { etiqueta: 'Recepción', email: 'r@demo.test', password: 'dos' },
    ])
  })

  it('descarta lo que está a medias en vez de mostrarlo', () => {
    expect(leerAccesosDemo('Gerencia|g@demo.test;|x@demo.test|clave;suelto')).toEqual([])
  })

  it('reconoce la cuenta compartida sin importar mayúsculas, y ninguna otra', () => {
    const accesos = leerAccesosDemo('Gerencia|G@demo.test|uno')
    expect(esCuentaDemo(accesos, ' g@DEMO.test ')).toBe(true)
    expect(esCuentaDemo(accesos, 'otra@demo.test')).toBe(false)
    expect(esCuentaDemo(accesos, null)).toBe(false)
    expect(esCuentaDemo([], 'g@demo.test')).toBe(false)
  })
})

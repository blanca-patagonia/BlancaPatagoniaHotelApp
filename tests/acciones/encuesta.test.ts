import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { hayDB } from '../apoyo/db'
import { nuevoContexto, limpiar, destinoDe, formulario, crearHuespedDePrueba, type Contexto } from './entorno'

/**
 * Respuesta de la encuesta de satisfacción (portal, sin cuenta).
 *
 * Lo que se prueba es que una encuesta ya respondida no se pueda pisar. Antes la
 * acción leía «¿ya respondió?» y después escribía: dos envíos simultáneos (doble
 * clic, dos pestañas) leían los dos «no» y el segundo reemplazaba el puntaje del
 * primero. Ahora la condición va dentro del propio `update`, así que este test
 * —que llega con la encuesta ya respondida— pasa por esa misma guarda: si se la
 * quitara, el puntaje se sobrescribiría y el test fallaría.
 */

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`)
  },
}))
vi.mock('@/lib/limites', () => ({ permitirIntento: async () => true }))
vi.mock('@/lib/supabase/admin', async () => {
  const { clienteDePrueba } = await import('../apoyo/db')
  return { crearClienteAdmin: () => clienteDePrueba() }
})

describe.skipIf(!hayDB)('Server Action · responder la encuesta de satisfacción', () => {
  let ctx: Contexto
  let responderEncuesta: typeof import('@/app/(front-publico)/encuesta/[token]/actions').responderEncuesta

  beforeAll(async () => {
    ctx = nuevoContexto()
    responderEncuesta = (await import('@/app/(front-publico)/encuesta/[token]/actions')).responderEncuesta
  })

  afterAll(async () => {
    await limpiar(ctx)
  })

  /** Reserva mínima con su encuesta; devuelve el token. */
  async function encuestaDePrueba(respondida: { puntaje: number } | null = null): Promise<string> {
    const huespedId = await crearHuespedDePrueba(ctx, { doc_numero: `ENC${ctx.sufijo}${Math.random().toString(36).slice(2, 6)}` })
    const { data: reserva } = await ctx.db
      .from('reservas')
      .insert({ huesped_id: huespedId, estado: 'checkout', total: 100 })
      .select('id')
      .single()
    const reservaId = (reserva as { id: string }).id
    ctx.aBorrar.push({ tabla: 'reservas', id: reservaId })

    const { data: encuesta, error } = await ctx.db
      .from('encuestas_satisfaccion')
      .insert({
        reserva_id: reservaId,
        ...(respondida ? { puntaje: respondida.puntaje, respondida_en: new Date().toISOString() } : {}),
      })
      .select('id, token')
      .single()
    expect(error).toBeNull()
    const fila = encuesta as { id: string; token: string }
    ctx.aBorrar.push({ tabla: 'encuestas_satisfaccion', id: fila.id })
    return fila.token
  }

  async function puntajeDe(token: string): Promise<number | null> {
    const { data } = await ctx.db.from('encuestas_satisfaccion').select('puntaje').eq('token', token).single()
    return (data as { puntaje: number | null }).puntaje
  }

  it('guarda la respuesta de una encuesta sin responder', async () => {
    const token = await encuestaDePrueba()
    const destino = await destinoDe(() => responderEncuesta(formulario({ token, puntaje: 9, comentario: 'Muy lindo' })))
    expect(destino).toBe(`/encuesta/${token}?ok=1`)
    expect(await puntajeDe(token)).toBe(9)
  })

  it('no pisa una encuesta ya respondida: conserva el primer puntaje', async () => {
    const token = await encuestaDePrueba({ puntaje: 10 })
    const destino = await destinoDe(() => responderEncuesta(formulario({ token, puntaje: 1 })))
    expect(destino).toBe(`/encuesta/${token}?ok=1`)
    expect(await puntajeDe(token)).toBe(10)
  })

  it('dos envíos simultáneos dejan una sola respuesta', async () => {
    const token = await encuestaDePrueba()
    await Promise.all([
      destinoDe(() => responderEncuesta(formulario({ token, puntaje: 3 }))),
      destinoDe(() => responderEncuesta(formulario({ token, puntaje: 8 }))),
    ])
    expect([3, 8]).toContain(await puntajeDe(token))
  })

  it('un token que no existe vuelve con «enlace inválido»', async () => {
    const token = crypto.randomUUID()
    const destino = await destinoDe(() => responderEncuesta(formulario({ token, puntaje: 7 })))
    expect(destino).toBe(`/encuesta/${token}?error=invalida`)
  })
})

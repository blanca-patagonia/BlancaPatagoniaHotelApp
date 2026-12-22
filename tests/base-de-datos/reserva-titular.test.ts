import { describe, it, expect } from 'vitest'
import { hayDB, clienteDePrueba } from '../apoyo/db'

/**
 * Toda reserva tiene un huésped titular (migración 0128).
 *
 * Lo marcó el docente en el diccionario de datos: `reservas.huesped_id` figuraba
 * como no obligatoria y ninguna regla admite una reserva sin titular. Desde la
 * 0128 lo garantiza la base (`not null`), no solo la aplicación.
 */
describe.skipIf(!hayDB)('reservas · titular obligatorio', () => {
  it('la base rechaza una reserva sin huésped titular', async () => {
    const db = clienteDePrueba()
    const { data, error } = await db.from('reservas').insert({ estado: 'confirmada', total: 100 }).select('id')

    // Si por un error la insertara, se borra para no dejar basura en la base de tests.
    if (data?.length) await db.from('reservas').delete().eq('id', (data[0] as { id: string }).id)

    expect(error?.code).toBe('23502') // not_null_violation
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Las cuentas de la demo son compartidas y su clave es pública. Si un visitante
 * pudiera cambiarla, el siguiente ya no entraría.
 */
const updateUser = vi.fn(async () => ({ error: null }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`) } }))
vi.mock('@/lib/registro', () => ({ registrarError: vi.fn() }))
vi.mock('@/lib/limites', () => ({ permitirIntento: async () => true }))
vi.mock('@/lib/auth/session', () => ({ requerirSesion: async () => ({ email: 'gerencia@demo.test' }) }))
vi.mock('@/lib/supabase/server', () => ({
  crearClienteServidor: async () => ({
    auth: {
      updateUser,
      signInWithPassword: async () => ({ error: null }),
      getUser: async () => ({ data: { user: { email: 'gerencia@demo.test' } } }),
    },
  }),
}))

const { cambiarMiPassword } = await import('@/app/(front-gestion)/panel/cuenta/actions')
const { fijarNuevaPassword } = await import('@/app/(front-gestion)/login/actions')

function datos(): FormData {
  const f = new FormData()
  f.set('actual', 'clave-publica-1')
  f.set('nueva', 'clave-nueva-larga-22')
  f.set('repetida', 'clave-nueva-larga-22')
  return f
}

beforeEach(() => updateUser.mockClear())
afterEach(() => vi.unstubAllEnvs())

describe('Contraseña de las cuentas compartidas de la demo', () => {
  it('en la demo no se cambia, ni desde Mi cuenta ni desde el enlace de recuperación', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO_ACCESOS', 'Gerencia|gerencia@demo.test|clave-publica-1')
    expect((await cambiarMiPassword({}, datos())).error).toMatch(/demostración/)
    expect((await fijarNuevaPassword({}, datos())).error).toMatch(/demostración/)
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('en una instalación normal se cambia como siempre', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO_ACCESOS', '')
    expect((await cambiarMiPassword({}, datos())).ok).toBeTruthy()
    expect(updateUser).toHaveBeenCalledOnce()
  })
})

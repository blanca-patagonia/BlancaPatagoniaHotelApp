// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}))
vi.mock('@/app/(front-gestion)/login/actions', () => ({ iniciarSesion: vi.fn(async () => ({})) }))

const { FormularioLogin } = await import('@/app/(front-gestion)/login/formulario')
const valor = (n: string) => (document.querySelector(`[name="${n}"]`) as HTMLInputElement).value

afterEach(cleanup)

describe('Login con los accesos de la demo', () => {
  it('sin accesos, los campos nacen vacíos y no hay selector de rol', () => {
    render(<FormularioLogin />)
    expect(valor('email')).toBe('')
    expect(valor('password')).toBe('')
    expect(screen.queryByText(/Es una demostración/)).toBeNull()
  })

  it('en la demo llega cargado el primero, y elegir otro rol cambia los dos campos', async () => {
    render(
      <FormularioLogin
        accesos={[
          { etiqueta: 'Gerencia', email: 'g@demo.test', password: 'uno' },
          { etiqueta: 'Recepción', email: 'r@demo.test', password: 'dos' },
        ]}
      />,
    )
    expect(valor('email')).toBe('g@demo.test')
    expect(valor('password')).toBe('uno')
    await userEvent.click(screen.getByRole('button', { name: 'Recepción' }))
    expect(valor('email')).toBe('r@demo.test')
    expect(valor('password')).toBe('dos')
    expect(screen.getByRole('button', { name: 'Recepción' }).getAttribute('aria-pressed')).toBe('true')
  })
})

/**
 * Reglas de la cuenta propia (lógica pura).
 *
 * Vive acá y no en la Server Action para poder probar los casos de borde sin
 * base ni sesión, que es la convención del proyecto: las acciones orquestan, el
 * dominio decide.
 */

/**
 * Largo mínimo de una contraseña.
 *
 * Una sola regla para los tres caminos que fijan una contraseña: el alta que
 * hace un admin (`panel/usuarios`), el cambio desde «Mi cuenta» y la
 * recuperación desde el login. Estuvo separada —el alta pedía 8 y los otros dos
 * 6—, así que alguien recién dado de alta con 8 caracteres podía bajarla a 6 al
 * día siguiente. Las cuentas del staff ven datos de huéspedes y de pagos.
 *
 * Supabase Auth exige 6 por omisión: 8 lo cumple, y validarlo acá evita que el
 * error llegue recién del servidor y en inglés.
 */
export const LARGO_MINIMO_PASSWORD = 8

export interface CambioPassword {
  actual: string
  nueva: string
  repetida: string
}

/**
 * Devuelve el problema encontrado, o `null` si el cambio es válido.
 *
 * Un solo mensaje por vez y en español: enumerar tres errores juntos obliga a
 * leer una lista para entender qué hay que corregir.
 */
export function validarCambioPassword({ actual, nueva, repetida }: CambioPassword): string | null {
  if (!actual) return 'Escribí tu contraseña actual.'
  if (!nueva) return 'Escribí la contraseña nueva.'

  if (nueva.length < LARGO_MINIMO_PASSWORD) {
    return `La contraseña nueva tiene que tener al menos ${LARGO_MINIMO_PASSWORD} caracteres.`
  }

  if (nueva !== repetida) return 'La contraseña nueva y su repetición no coinciden.'

  // Cambiar por la misma no falla en Supabase, pero deja a quien lo hizo
  // creyendo que rotó la clave cuando no cambió nada. Es peor que un error.
  if (nueva === actual) return 'La contraseña nueva tiene que ser distinta de la actual.'

  return null
}

/* ─────────────────────────── datos propios del staff ─────────────────────── */

export const LARGO_MAXIMO_NOMBRE = 80
export const LARGO_MAXIMO_TELEFONO = 40

/**
 * Valida los datos que cada uno puede cambiar de su propio perfil.
 *
 * Devuelve el motivo del rechazo, o `null` si están bien.
 *
 * El nombre es obligatorio porque se usa en todos lados —quién firmó un cambio,
 * quién dejó un aviso, quién hizo el check-in—: un perfil sin nombre convierte
 * el rastro de auditoría en una lista de identificadores. El teléfono es
 * opcional y no se valida el formato: los internos, los celulares con
 * característica y los números del exterior se escriben distinto, y un patrón
 * estricto solo logra que la gente no lo cargue.
 */
export function validarMisDatos(nombre: string, telefono: string): string | null {
  const n = nombre.trim()
  if (!n) return 'Escribí tu nombre.'
  if (n.length > LARGO_MAXIMO_NOMBRE) {
    return `El nombre no puede tener más de ${LARGO_MAXIMO_NOMBRE} caracteres.`
  }
  if (telefono.trim().length > LARGO_MAXIMO_TELEFONO) {
    return `El teléfono no puede tener más de ${LARGO_MAXIMO_TELEFONO} caracteres.`
  }
  return null
}

/**
 * Aviso si una contraseña escrita tiene espacios al principio o al final.
 *
 * Pasa al pegarla desde un correo o un documento: se copia un espacio de más,
 * el ingreso falla con «Email o contraseña incorrectos» y no hay forma de ver
 * por qué (le pasó al docente al probar la demo). No se quita el espacio en
 * silencio: un espacio PUEDE ser parte de una contraseña, y probar las dos
 * variantes duplicaría los intentos que ve el freno a la fuerza bruta. Se avisa
 * y decide quien escribe.
 *
 * Devuelve `null` si no hay nada que avisar.
 */
export function avisoDeEspacios(password: string): string | null {
  if (!password) return null
  const alInicio = /^\s/.test(password)
  const alFinal = /\s$/.test(password)
  if (!alInicio && !alFinal) return null
  const donde = alInicio && alFinal ? 'al principio y al final' : alInicio ? 'al principio' : 'al final'
  return `La contraseña tiene un espacio ${donde}. Si la pegaste, revisá que no se haya copiado de más.`
}

/* ───────────────────────────────────────────── accesos de la demo ──── */

/** Un usuario de la demostración pública, para entrar sin pedir credenciales. */
export interface AccesoDemo {
  etiqueta: string
  email: string
  password: string
}

/**
 * Lee los accesos de la demo: `Rol|email|contraseña`, separados por `;`.
 *
 * Salen de `NEXT_PUBLIC_DEMO_ACCESOS`, que se define SOLO al compilar la
 * demostración. Sin ella la lista es vacía y el login se ve como siempre: una
 * instalación del hotel nunca muestra una credencial. Lo que esté mal escrito se
 * descarta, porque un acceso a medias en la pantalla sólo confunde.
 */
export function leerAccesosDemo(crudo: string | undefined): AccesoDemo[] {
  return (crudo ?? '')
    .split(';')
    .map((acceso) => acceso.split('|').map((parte) => parte.trim()))
    .filter((partes) => partes.length === 3 && partes.every(Boolean))
    .map(([etiqueta, email, password]) => ({ etiqueta, email, password }))
}

/** ¿Es una cuenta compartida de la demo? Su contraseña no la cambia un visitante. */
export function esCuentaDemo(accesos: readonly AccesoDemo[], email: string | null | undefined): boolean {
  const buscado = (email ?? '').trim().toLowerCase()
  return buscado !== '' && accesos.some((a) => a.email.toLowerCase() === buscado)
}

export const MENSAJE_CUENTA_DEMO =
  'Esta es una cuenta compartida de la demostración: su contraseña no se puede cambiar.'

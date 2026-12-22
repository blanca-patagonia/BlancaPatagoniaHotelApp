'use server'

import { redirect } from 'next/navigation'
import { esUuid } from '@/lib/domain/reserva-publica'
import { crearClienteAdmin } from '@/lib/supabase/admin'
import { puntajeValido } from '@/lib/domain/encuestas'
import { permitirIntento } from '@/lib/limites'
import { cortarSiFalla } from '@/lib/acciones'

/**
 * Registra la respuesta de la encuesta de satisfacción.
 *
 * Sin cuenta: el token de la URL es la credencial, igual que en la confirmación
 * de reserva. Se resuelve con `service_role`, de modo
 * que `anon` no necesita ninguna política sobre la tabla.
 */
export async function responderEncuesta(formData: FormData): Promise<void> {
  const token = String(formData.get('token') ?? '')
  const puntaje = Number(formData.get('puntaje'))
  const comentario = String(formData.get('comentario') ?? '').trim().slice(0, 1000)

  if (!esUuid(token)) redirect('/')
  if (!puntajeValido(puntaje)) redirect(`/encuesta/${token}?error=puntaje`)

  // Una encuesta se responde una vez. El límite evita que se inflen los
  // promedios de NPS, que alimentan los reportes de gestión.
  if (!(await permitirIntento('encuesta'))) {
    redirect(`/encuesta/${token}?error=limite`)
  }

  const admin = crearClienteAdmin()

  /*
    Una sola respuesta por encuesta: si no, el NPS se podría inflar.

    La condición «todavía sin responder» va DENTRO del `update`, no en una
    lectura previa. Leer primero y escribir después dejaba una ventana: dos
    envíos simultáneos (un doble clic, dos pestañas) leían los dos «sin
    responder» y el segundo pisaba la respuesta del primero. Con el filtro en la
    misma sentencia, Postgres deja escribir a uno solo.
  */
  const { data: escritas, error } = await admin
    .from('encuestas_satisfaccion')
    .update({
      puntaje,
      comentario: comentario || null,
      respondida_en: new Date().toISOString(),
    })
    .eq('token', token)
    .is('respondida_en', null)
    .select('id')
  // Sin esto el huésped veía «gracias» con la respuesta perdida, y el NPS se
  // calculaba sobre menos respuestas de las que la gente creyó dejar.
  cortarSiFalla(error, `/encuesta/${token}`, 'guardar')
  if (escritas && escritas.length > 0) redirect(`/encuesta/${token}?ok=1`)

  // No se escribió nada: o el enlace no existe, o la encuesta ya estaba
  // respondida. Una lectura fallida NO es «enlace inválido»: antes caía ahí y
  // al huésped se le decía que su enlace no servía cuando la que falló fue la base.
  const { data: encuesta, error: eEncuesta } = await admin
    .from('encuestas_satisfaccion')
    .select('id')
    .eq('token', token)
    .maybeSingle()
  cortarSiFalla(eEncuesta, `/encuesta/${token}`, 'guardar')

  redirect(encuesta ? `/encuesta/${token}?ok=1` : `/encuesta/${token}?error=invalida`)
}

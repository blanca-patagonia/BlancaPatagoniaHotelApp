import Link from 'next/link'
import { mensajeDe } from '@/lib/listados'
import { MENSAJES_NO_CARGABLE } from '@/lib/domain/servicio'
import { notFound } from 'next/navigation'
import { requerirAcceso } from '@/lib/auth/session'
import { crearClienteServidor } from '@/lib/supabase/server'
import { registrarFalla } from '@/lib/acciones'
import { nombreCompleto } from '@/lib/domain/huespedes'
import {
  ETIQUETAS_FOLIO,
  FOLIOS,
  agruparPorDepartamento,
  folioBEnUso,
  folioOpuesto,
  foliosCierran,
  importeLinea,
  totalesDeCuenta,
  type Folio,
  type LineaCuenta,
} from '@/lib/domain/folios'
import {
  opcionesDepartamentos,
  resolutorDepartamentos,
  type DepartamentoFila,
} from '@/lib/domain/departamentos'
import { formatoFechaCorta, parsearPeriodo, fechaDelHotel } from '@/lib/fechas'
import { BotonEnvio } from '../../../_components/boton-envio'
import {
  CAMPO,
  Campo,
  Encabezado,
  Etiqueta,
  Mensaje,
  Pagina,
  Tarjeta,
  botonClases,
} from '../../../_components/ui'
import { CargoManual, type OpcionDepartamento } from './cargo-manual'
import { guardarTitularB, moverAlojamientoDeFolio, moverConsumoDeFolio } from './actions'
import { formatearUSD, importe } from '@/lib/domain/moneda'

export const metadata = { title: 'Cuenta de la reserva — Blanca Patagonia' }

/**
 * Cuenta del huésped con folios, departamentos y split.
 *
 * ── Por qué es una pantalla aparte ──────────────────────────────────────────
 *
 * El detalle de la reserva ya tiene 700 líneas y muestra la cuenta consolidada, que
 * alcanza para el 90 % de los casos. Esto es la vista de administración: el detalle
 * línea por línea agrupado por departamento, los dos folios y el split. Meterlo
 * dentro del detalle habría empujado abajo del pliegue el resto —el estado, los
 * pagos, las acciones— para un caso que no es el diario.
 *
 * ── La invariante que la pantalla vigila ────────────────────────────────────
 *
 * La suma de los folios tiene que dar el total general. Si no da, se dice arriba:
 * mostrar números que no suman y dejar que quien cobra los descubra frente al
 * huésped es la peor forma de enterarse.
 */

const MENSAJES_ERROR: Record<string, string> = {
  ...MENSAJES_NO_CARGABLE,
  consumo_verificar: 'No se pudo verificar si la cuenta ya está facturada. No se movió nada.',
  folio: 'El folio indicado no existe.',
  mover: 'No se pudo mover el cargo de folio. Quedó donde estaba.',
  titular: 'No se pudo guardar el titular del folio B.',
}

interface ConsumoRow {
  id: string
  cantidad: number
  precio_unitario: number | string
  fecha: string
  folio: string
  comprobante: string
  nota: string
  moneda_origen: string | null
  importe_origen: number | string | null
  cotizacion_usada: number | string | null
  producto: { nombre: string } | null
  departamento_id: string | null
}

interface PagoRow {
  id: string
  tipo: string
  monto: number | string
  estado: string
  creado_en: string
  medio: string
}

export default async function CuentaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ error?: string; ok?: string }>
}) {
  await requerirAcceso('reservas')
  const { id } = await params
  const sp = await searchParams
  const supabase = await crearClienteServidor()

  const { data, error: eReserva } = await supabase
    .from('reservas')
    .select(
      'id, codigo, estado, total, folio_alojamiento, folio_b_titular, creada_en, ' +
        'huesped:huespedes!reservas_huesped_id_fkey(apellido, nombre), ' +
        'estadias(periodo, unidad:unidades(nombre))',
    )
    .eq('id', id)
    .maybeSingle()

  if (eReserva) registrarFalla(eReserva, 'reservas:cuenta_ficha')
  if (!data) notFound()

  const reserva = data as unknown as {
    id: string
    codigo: string
    estado: string
    total: number | string
    folio_alojamiento: string
    folio_b_titular: string
    creada_en: string
    huesped: { apellido: string; nombre: string } | null
    estadias: { periodo: string; unidad: { nombre: string } | null }[]
  }

  const [
    { data: consumosData, error: eConsumos },
    { data: pagosData, error: ePagos },
    { data: deptosData, error: eDeptos },
  ] = await Promise.all([
    supabase
      .from('consumos')
      .select(
        'id, cantidad, precio_unitario, fecha, folio, comprobante, nota, moneda_origen, ' +
          'importe_origen, cotizacion_usada, departamento_id, ' +
          'producto:productos_servicios(nombre)',
      )
      .eq('reserva_id', id)
      .order('fecha'),
    supabase
      .from('pagos')
      .select('id, tipo, monto, estado, creado_en, medio')
      .eq('reserva_id', id)
      .eq('estado', 'aprobado')
      .order('creado_en'),
    supabase
      .from('departamentos')
      .select('id, nombre, padre_id, orden')
      .eq('activo', true)
      .order('orden'),
  ])
  registrarFalla(eConsumos, 'reservas:cuenta_consumos')
  registrarFalla(ePagos, 'reservas:cuenta_pagos')
  registrarFalla(eDeptos, 'reservas:cuenta_departamentos')
  // Si `consumos` o `pagos` fallan, la cuenta se arma con menos líneas de las
  // reales y el chequeo "la cuenta no cierra" de más abajo queda ciego a eso.
  const fallaLectura = Boolean(eConsumos || ePagos || eDeptos)

  const consumos = (consumosData ?? []) as unknown as ConsumoRow[]
  const pagos = (pagosData ?? []) as unknown as PagoRow[]

  // La jerarquía se resuelve en la app y no con un embed anidado: PostgREST no
  // puede seguir una clave foránea auto-referencial hacia el padre —devuelve un
  // array vacío— y la cuenta mostraba «undefined › Bebidas»
  // (ver `lib/domain/departamentos.ts`).
  const filasDepto = (deptosData ?? []) as DepartamentoFila[]
  const resolverDepto = resolutorDepartamentos(filasDepto)
  const departamentos: OpcionDepartamento[] = opcionesDepartamentos(filasDepto)

  const estadia = reserva.estadias?.[0]
  const periodo = estadia ? parsearPeriodo(estadia.periodo) : null

  // ── Se arman las líneas de la cuenta ────────────────────────────────────────
  // Todo se modela igual —alojamiento, consumos y anticipos— para que el dominio
  // los ordene y los sume con el mismo código. Es lo que hace que no haya tres
  // formas distintas de calcular un total.
  const lineas: LineaCuenta[] = []

  lineas.push({
    id: 'alojamiento',
    clase: 'alojamiento',
    fecha: periodo?.desde ?? fechaDelHotel(reserva.creada_en),
    concepto: periodo
      ? `Alojamiento ${formatoFechaCorta(periodo.desde)} – ${formatoFechaCorta(periodo.hasta)}`
      : 'Alojamiento',
    comprobante: reserva.codigo,
    departamento: 'Alojamiento',
    subdepartamento: '',
    folio: (reserva.folio_alojamiento as Folio) ?? 'A',
    cantidad: 1,
    importeUnitario: Number(reserva.total),
  })

  for (const c of consumos) {
    lineas.push({
      id: c.id,
      clase: 'consumo',
      fecha: c.fecha,
      // La nota tiene prioridad: en un cargo manual el producto es genérico
      // («Cargo manual») y el concepto real está en la nota.
      concepto: c.nota || c.producto?.nombre || 'Consumo',
      comprobante: c.comprobante,
      departamento: resolverDepto(c.departamento_id).departamento,
      subdepartamento: resolverDepto(c.departamento_id).subdepartamento,
      folio: (c.folio as Folio) ?? 'A',
      cantidad: c.cantidad,
      importeUnitario: Number(c.precio_unitario),
      monedaOrigen: c.moneda_origen,
      importeOrigen: c.importe_origen == null ? null : Number(c.importe_origen),
    })
  }

  for (const p of pagos) {
    /*
      Un reembolso es plata que VOLVIÓ al huésped: entra como línea positiva y
      resta de lo anticipado. Antes se salteaba y la cuenta mostraba un saldo
      menor que el real —el de `resumenPagos`, que sí lo resta—, así que en el
      mostrador se cobraba de menos.
    */
    const esReembolso = p.tipo === 'reembolso'
    lineas.push({
      id: p.id,
      clase: 'anticipo',
      fecha: fechaDelHotel(p.creado_en),
      concepto: esReembolso
        ? `Reembolso (${p.medio})`
        : p.tipo === 'senia'
          ? `Anticipo (${p.medio})`
          : `Pago a cuenta (${p.medio})`,
      comprobante: '',
      departamento: 'Alojamiento',
      subdepartamento: '',
      // Los anticipos van al folio del alojamiento: es lo que se está pagando.
      folio: (reserva.folio_alojamiento as Folio) ?? 'A',
      cantidad: 1,
      importeUnitario: esReembolso ? Number(p.monto) : -Number(p.monto),
    })
  }

  const totales = totalesDeCuenta(lineas)
  const cierran = foliosCierran(lineas)
  const mostrarB = folioBEnUso(lineas, reserva.folio_b_titular)
  const huesped = reserva.huesped ? nombreCompleto(reserva.huesped) : 'Sin huésped'

  return (
    <Pagina ancho="ancho">
      <Link
        href={`/panel/reservas/${id}`}
        className="mb-4 inline-flex items-center gap-1 text-sm text-stone-500 transition hover:text-stone-800"
      >
        ‹ Volver a la reserva
      </Link>

      <Encabezado
        titulo={`Cuenta de ${reserva.codigo}`}
        descripcion={`${huesped}${estadia?.unidad ? ` · ${estadia.unidad.nombre}` : ''}`}
        icono="reportes"
        acciones={
          <Link href={`/panel/reservas/${id}/factura`} className={botonClases('secundario')}>
            Ver factura
          </Link>
        }
      />

      {sp.error && <Mensaje tono="error">{mensajeDe(MENSAJES_ERROR, sp.error, 'Ocurrió un error.')}</Mensaje>}
      {sp.ok === 'movido' && <Mensaje tono="ok">El cargo cambió de folio.</Mensaje>}
      {sp.ok === 'titular' && <Mensaje tono="ok">Titular del folio B guardado.</Mensaje>}

      {fallaLectura && (
        <Mensaje tono="error">
          No se pudieron leer todos los consumos o pagos de esta cuenta — puede faltar alguna línea.
          No factures hasta revisarlo a mano.
        </Mensaje>
      )}

      {/* La invariante: si los folios no suman el total general, se dice acá. */}
      {!cierran && (
        <Mensaje tono="error">
          <strong className="font-semibold">La cuenta no cierra:</strong> la suma de los folios no
          coincide con el total general. Hay alguna línea con un folio no válido. No factures hasta
          revisarlo.
        </Mensaje>
      )}

      {/* ── Totales ─────────────────────────────────────────────────────────── */}
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        {(mostrarB ? FOLIOS : (['A'] as const)).map((f) => {
          const t = totales.porFolio.find((x) => x.folio === f)!
          return (
            <div key={f} className="rounded-xl border border-stone-200 bg-white p-4">
              <h2 className="text-sm font-medium text-stone-700">{ETIQUETAS_FOLIO[f]}</h2>
              <p className="tabular mt-1.5 text-2xl leading-none font-semibold text-stone-900">
                {formatearUSD(t.saldo)}
              </p>
              <p className="mt-1 text-xs text-stone-500">
                {t.lineas} cargo(s) por {formatearUSD(t.cargos)}
                {t.anticipos > 0 && ` · anticipos ${formatearUSD(t.anticipos)}`}
              </p>
              {f === 'B' && reserva.folio_b_titular && (
                <p className="mt-1 text-xs font-medium text-stone-700">
                  A nombre de: {reserva.folio_b_titular}
                </p>
              )}
            </div>
          )
        })}

        <div className="rounded-xl border border-lago-300 bg-lago-50 p-4">
          <h2 className="text-sm font-medium text-lago-900">Total general</h2>
          <p className="tabular mt-1.5 text-2xl leading-none font-semibold text-lago-950">
            {formatearUSD(totales.saldo)}
          </p>
          <p className="mt-1 text-xs text-lago-800">
            cargos {formatearUSD(totales.cargos)} · anticipos USD{' '}
            {importe(totales.anticipos)}
          </p>
        </div>
      </div>

      {/* ── Titular del folio B ─────────────────────────────────────────────── */}
      <Tarjeta
        titulo="Folio B — quién lo paga"
        descripcion="Si la habitación la paga una empresa o agencia, acá va a nombre de quién se factura."
      >
        <form action={guardarTitularB} className="flex flex-wrap items-end gap-3 p-5">
          <input type="hidden" name="reserva_id" value={id} />
          <div className="w-full sm:w-80">
            <Campo etiqueta="Titular del folio B">
              <input
                name="titular"
                defaultValue={reserva.folio_b_titular}
                placeholder="Empresa SRL, agencia, acompañante…"
                className={CAMPO}
              />
            </Campo>
          </div>
          <BotonEnvio variante="secundario" cargando="Guardando…" extra="w-full sm:w-auto">
            Guardar
          </BotonEnvio>
        </form>
      </Tarjeta>

      {/* ── Detalle por folio ───────────────────────────────────────────────── */}
      <div className="mt-4 flex flex-col gap-4">
        {(mostrarB ? FOLIOS : (['A'] as const)).map((f) => {
          const grupos = agruparPorDepartamento(lineas, f)
          const t = totales.porFolio.find((x) => x.folio === f)!
          const anticipos = lineas.filter((l) => l.clase === 'anticipo' && l.folio === f)

          return (
            <Tarjeta
              key={f}
              titulo={ETIQUETAS_FOLIO[f]}
              descripcion={`Saldo ${formatearUSD(t.saldo)}`}
            >
              {grupos.length === 0 && anticipos.length === 0 ? (
                <p className="px-5 py-6 text-sm text-stone-600">
                  Este folio no tiene cargos. Se pueden mover desde el otro folio con el botón
                  «Mover a {f}».
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <caption className="sr-only">
                      Detalle del {ETIQUETAS_FOLIO[f]}, agrupado por departamento
                    </caption>
                    <thead>
                      <tr className="border-b border-stone-200 text-xs tracking-wide text-stone-500 uppercase">
                        <th className="px-4 py-2 text-left">Fecha</th>
                        <th className="px-4 py-2 text-left">Concepto</th>
                        <th className="px-4 py-2 text-left">Comprobante</th>
                        <th className="px-2 py-2 text-right">Cant.</th>
                        <th className="px-4 py-2 text-right">Importe</th>
                        <th className="px-4 py-2 text-left">Mover</th>
                      </tr>
                    </thead>

                    {grupos.map((g) => (
                      <tbody key={g.departamento}>
                        {/* Encabezado del departamento */}
                        <tr className="bg-stone-50">
                          <th
                            colSpan={4}
                            scope="colgroup"
                            className="px-4 py-1.5 text-left text-xs font-semibold tracking-wide text-stone-700 uppercase"
                          >
                            {g.departamento}
                          </th>
                          <td className="tabular px-4 py-1.5 text-right text-xs font-semibold text-stone-700">
                            {formatearUSD(g.total)}
                          </td>
                          <td />
                        </tr>

                        {[
                          ...g.sueltas.map((l) => ({ l, sub: '' })),
                          ...g.subgrupos.flatMap((s) =>
                            s.lineas.map((l) => ({ l, sub: s.subdepartamento })),
                          ),
                        ].map(({ l, sub }) => (
                          <tr key={l.id} className="border-t border-stone-100">
                            <td className="tabular px-4 py-2 whitespace-nowrap text-stone-600">
                              {formatoFechaCorta(l.fecha)}
                            </td>
                            <td className="px-4 py-2 text-stone-800">
                              {l.concepto}
                              {sub && (
                                <span className="ml-2 text-xs text-stone-500">{sub}</span>
                              )}
                              {/* Si se cobró en otra moneda, se dice: sin esto el
                                  huésped ve un importe en dólares que no coincide
                                  con lo que pagó y nadie sabe explicar por qué. */}
                              {l.monedaOrigen && (
                                <span className="block text-xs text-stone-500">
                                  cobrado en {l.monedaOrigen} {importe(Number(l.importeOrigen))}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2 text-xs text-stone-500">
                              {l.comprobante || '—'}
                            </td>
                            <td className="tabular px-2 py-2 text-right text-stone-600">
                              {l.cantidad}
                            </td>
                            <td className="tabular px-4 py-2 text-right font-medium text-stone-900">
                              {formatearUSD(importeLinea(l))}
                            </td>
                            <td className="px-4 py-2">
                              {mostrarB || l.folio === 'A' ? (
                                <form
                                  action={
                                    l.clase === 'alojamiento'
                                      ? moverAlojamientoDeFolio
                                      : moverConsumoDeFolio
                                  }
                                >
                                  <input type="hidden" name="reserva_id" value={id} />
                                  {l.clase !== 'alojamiento' && (
                                    <input type="hidden" name="consumo_id" value={l.id} />
                                  )}
                                  <input type="hidden" name="folio" value={folioOpuesto(f)} />
                                  <BotonEnvio variante="fantasma" cargando="…">
                                    Mover a {folioOpuesto(f)}
                                  </BotonEnvio>
                                </form>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    ))}

                    {/* Anticipos, aparte de los cargos: no son consumo, son plata
                        que ya entró. */}
                    {anticipos.length > 0 && (
                      <tbody>
                        <tr className="bg-emerald-50">
                          <th
                            colSpan={4}
                            scope="colgroup"
                            className="px-4 py-1.5 text-left text-xs font-semibold tracking-wide text-emerald-900 uppercase"
                          >
                            Anticipos y pagos
                          </th>
                          <td className="tabular px-4 py-1.5 text-right text-xs font-semibold text-emerald-900">
                            −{formatearUSD(t.anticipos)}
                          </td>
                          <td />
                        </tr>
                        {anticipos.map((l) => (
                          <tr key={l.id} className="border-t border-stone-100">
                            <td className="tabular px-4 py-2 whitespace-nowrap text-stone-600">
                              {formatoFechaCorta(l.fecha)}
                            </td>
                            <td className="px-4 py-2 text-stone-800">{l.concepto}</td>
                            <td className="px-4 py-2 text-xs text-stone-500">—</td>
                            <td />
                            <td className="tabular px-4 py-2 text-right font-medium text-emerald-800">
                              −{formatearUSD(Math.abs(importeLinea(l)))}
                            </td>
                            <td className="px-4 py-2">
                              <Etiqueta tono="neutro">no se mueve</Etiqueta>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    )}

                    <tfoot className="border-t-2 border-stone-300 bg-stone-50">
                      <tr>
                        <th colSpan={4} scope="row" className="px-4 py-2.5 text-left font-semibold text-stone-800">
                          Saldo del folio {f}
                        </th>
                        <td className="tabular px-4 py-2.5 text-right font-semibold text-stone-900">
                          {formatearUSD(t.saldo)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Tarjeta>
          )
        })}
      </div>

      <div className="mt-4">
        <Tarjeta
          titulo="Cargo manual"
          descripcion="Para lo que no está en el catálogo: lavandería, roturas, llamadas. Se puede cobrar en otra moneda."
        >
          <CargoManual reservaId={id} departamentos={departamentos} />
        </Tarjeta>
      </div>
    </Pagina>
  )
}

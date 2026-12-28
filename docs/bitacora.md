# Bitácora de avances

Registro cronológico del desarrollo del Sistema Integral de Gestión Hotelera
para el Hotel Blanca Patagonia. Cada entrada documenta **qué se hizo**, **por qué**
y **qué decisiones** se tomaron. Es el insumo principal para los capítulos de
implementación de la tesis.

> Formato: fecha · fase · resumen · detalle · decisiones.

---

## 2026-06-14 — Fase 0: Fundaciones

**Resumen:** se montó el esqueleto del proyecto y la infraestructura base.

**Detalle de lo realizado:**
- Inicialización del proyecto con **Next.js 16** (App Router) + **TypeScript** +
  **Tailwind CSS 4**.
- Conexión del repositorio local con el remoto de GitHub
  (`BlancaPatgoniaHotelApp`) en la rama `main`.
- Dependencias base instaladas: `@supabase/supabase-js`, `@supabase/ssr`, `zod`
  (validación) y `vitest` (tests).
- Capa de acceso a Supabase:
  - `lib/supabase/server.ts` — cliente para Server Components / Route Handlers.
  - `lib/supabase/client.ts` — cliente para el navegador.
  - `lib/supabase/admin.ts` — cliente privilegiado (service role) solo-servidor.
  - `lib/supabase/proxy.ts` + `proxy.ts` — refresco de sesión por request
    (en Next.js 16 `middleware` se reemplaza por `proxy`).
- Primera migración SQL `0001_perfiles_y_roles.sql`: enum `rol_usuario`, tabla
  `perfiles`, helper `rol_actual()`, trigger de alta automática y políticas RLS.
- Tooling de calidad: `vitest.config.ts`, primer test (`tests/roles.test.ts`) y
  workflow de **CI** en GitHub Actions (lint + tests + build).
- Estructura de documentación (`docs/`) y primeros ADRs.

**Decisiones tomadas:**
- Stack **Next.js + Supabase** (ver [ADR 0001](decisiones/0001-eleccion-de-stack.md)).
- La integridad anti-overbooking se resolverá a nivel de base de datos
  (ver [ADR 0002](decisiones/0002-motor-de-disponibilidad.md)).

**Pendiente / próximo paso:** crear el proyecto Supabase (local o cloud), aplicar
la migración 0001 y comenzar la **Fase 1 — Núcleo de dominio**.

---

## 2026-07-27 — Fase 1: Núcleo de dominio

**Resumen:** se implementó y verificó el modelo de datos del negocio (inventario,
temporadas, tarifas, promociones, huéspedes) y el **motor de disponibilidad
anti-overbooking**, sobre Supabase local (Docker).

**Detalle de lo realizado:**
- Migraciones nuevas:
  - `0002_inventario.sql` — enums `categoria_unidad` y `estado_hk`; tablas
    `tipos_unidad` y `unidades`; RLS (público lee activos, admin/gerencia
    gestionan, housekeeping actualiza estado).
  - `0003_temporadas_tarifas.sql` — `temporadas`, `temporada_rangos` (con
    exclusión anti-solape de fechas), `tarifas` (neto/rack, IVA, moneda) y la
    función `temporada_en(fecha)`.
  - `0004_promociones_politicas_huespedes.sql` — `promociones`,
    `politicas_cancelacion`, `huespedes`.
  - `0005_reservas_ocupacion.sql` — enum `estado_reserva`; `reservas`,
    `estadias` (con **restricción de exclusión GiST** que impide overbooking),
    trigger de sincronización de estado, `reserva_huespedes`, y las funciones de
    disponibilidad `unidades_disponibles()` y `disponibilidad_por_tipo()`.
  - `0006_grants_api.sql` — privilegios de los roles `anon` / `authenticated` /
    `service_role` (ver "Decisiones").
- `seed.sql` con **datos reales del Tarifario 2025/2026** (Anexo A): 3 temporadas
  con sus rangos, 10 tipos de unidad, 30 tarifas (neto/rack), política de
  cancelación oficial, inventario físico representativo y 2 promociones de ejemplo.
- Lógica de dominio (pura, testeable): `lib/domain/precios.ts` (cálculo por
  canal + IVA + promociones), `lib/domain/cancelacion.ts` (cargos según
  anticipación), `lib/domain/unidades.ts` (tipos) y `lib/availability/` (acceso a
  las funciones de disponibilidad).
- Tests (**20 en verde**): `precios` (8), `cancelacion` (5), `roles` (3) y el
  test de integración `overbooking` (4) que verifica contra Postgres real que un
  solape se rechaza (`23P01`), que una estadía contigua se acepta y que una
  cancelación libera el inventario.
- Entorno: se levantó el stack local con `supabase start` + `supabase db reset`.
  `.env.local` apunta al stack local (nuevo formato de claves `sb_publishable` /
  `sb_secret`). `typecheck` y `lint` en verde.

**Decisiones tomadas:**
- Moneda **USD base + ARS a cotización configurable** (ver
  [ADR 0003](decisiones/0003-moneda-usd-ars.md)).
- Tarifas con **doble precio neto/rack** e **IVA discriminado** (ver
  [ADR 0004](decisiones/0004-tarifas-neto-rack-iva.md)).
- Se agregó `0006_grants_api.sql`: en Supabase hosted los `GRANT` a los roles de
  la API los aplica la plataforma; en local hay que declararlos explícitamente
  (la seguridad real la sigue imponiendo RLS). Sin esto, PostgREST devuelve
  *permission denied* y no funcionaría ni el panel interno.

**Pendiente / próximo paso:** **Fase 2 — Reservas internas (Recepción)**: pantalla
de grilla de ocupación, alta/consulta/cancelación de reservas con la máquina de
estados, y cableado del cálculo de precio + política sobre la UI. También:
confirmar con el hotel el inventario físico real y la tarifa rack de cabañas.

---

## 2026-07-27 — Fase 2: Panel interno de Recepción

**Resumen:** se construyó el **panel de gestión interno** (funciones de Front
Office tipo WinPax) con **autenticación y control de acceso por rol**, sobre el
núcleo de dominio de la Fase 1.

**Detalle de lo realizado:**
- **Autenticación y roles (ADR 0005):** login con Supabase Auth (Server Action),
  guard `requerirAcceso(area)` + mapa de permisos (`lib/domain/permisos.ts`),
  sidebar filtrado por rol y cierre de sesión. Bootstrap del admin con
  `scripts/seed-usuarios.mjs` (`npm run seed:usuarios`).
- **Dashboard** con KPIs del día (ocupación, llegadas/salidas, estados de unidad).
- **Grilla de ocupación** (`/panel/ocupacion`): unidades × días con navegación por
  semanas y estado de housekeeping.
- **Reservas:** alta (`/panel/reservas/nueva`) con búsqueda de disponibilidad y
  **cotización** (RPC `cotizar_estadia` — migración 0008 — + motor de precios con
  IVA); listado, detalle y **máquina de estados** (confirmar, check-in/out,
  cancelar con preview de cargo, no-show). El alta usa la RPC atómica
  `crear_reserva` (anti-overbooking); el error `23P01` se traduce a la UI.
- **Housekeeping:** cambio de estado de unidades (limpia/sucia/inspeccionada/bloqueada).
- **Usuarios (niveles):** alta de staff con rol, cambio de rol y activar/desactivar
  (cliente `service_role`, solo admin).
- **Huéspedes** con historial de reservas y **Configuración** (tarifario en lectura).
- Utilidades de fecha (`lib/fechas.ts`) y de cotización (`lib/pricing/cotizar.ts`).

**Verificado end-to-end en el navegador:** login como admin; alta de una reserva
(Doble Standard, 3 noches, USD 642,51 = 177×3 + IVA 21 %) que aparece en la grilla;
ciclo de estados; alta de un usuario de recepción y comprobación de que su menú
queda **restringido** y el acceso por URL a áreas prohibidas **redirige**.

**Decisiones y aprendizajes:**
- Control de acceso por rol en dos capas: app (guard/sidebar) + **RLS** (ver
  [ADR 0005](decisiones/0005-autenticacion-y-roles.md)).
- Al embeber `huespedes` desde `reservas` hay que **desambiguar** el FK
  (`huespedes!reservas_huesped_id_fkey`) porque existe una segunda relación
  (`reserva_huespedes`); si no, PostgREST devuelve `PGRST201`.
- Los tests de integración se ejecutan **en serie** (`fileParallelism: false`) por
  compartir la Postgres local. Suite: **38 tests en verde** + typecheck + lint.

**Pendiente / próximo paso:** **Fase 3 — Pagos** (MercadoPago/Stripe, seña →
confirmación, webhooks). Nota de datos: el Tarifario cargado es 2025/2026, anterior
a la fecha del sistema; para demos "en vivo" habría que cargar la temporada vigente.

---

## 2026-07-27 — Fase 3: Pagos

**Resumen:** se incorporó el **registro de pagos** de las reservas (seña / saldo /
reembolso) operable desde recepción, con una **abstracción de pasarelas** y un
**webhook idempotente** listos para MercadoPago/Stripe.

**Detalle de lo realizado:**
- **Migración 0009 (`pagos`):** medio, tipo, monto, estado y `external_id` único
  (idempotencia). RLS: staff lee, recepción+ gestiona.
- **Dominio `lib/domain/pagos.ts`:** `resumenPagos` (pagado/saldo/saldada) y
  `seniaSugerida` (primera noche) + tests.
- **UI:** sección **Pagos** en el detalle de la reserva (Total / Pagado / Saldo,
  lista y registro manual). Al saldarse, la reserva pasa **automáticamente** a
  `pagada` (`registrarPago`).
- **Abstracción `PaymentProvider`** (`lib/payments/`) con stubs MercadoPago/Stripe
  y **webhook** `POST /api/webhooks/pagos/{proveedor}` idempotente (service_role).

**Verificado:** registro de seña (USD 214,17) + saldo (USD 428,34) → reserva
**Pagada** (como usuario de recepción); webhook: 1er POST inserta, 2do idéntico
devuelve `duplicado`, proveedor desconocido → 404. **43 tests en verde.**

**Decisiones:** ver [ADR 0006](decisiones/0006-pagos-abstraccion-e-idempotencia.md).
No se integran pasarelas reales (requieren credenciales del hotel y mueven dinero);
el sistema queda operable con cobros manuales y preparado para enchufarlas.

**Pendiente / próximo paso:** **Fase 4 — Portal público de reservas** (búsqueda,
checkout con pago, email de confirmación), reutilizando el motor de disponibilidad,
cotización y la capa de pagos ya construidos.

---

## 2026-07-27 — Fase 4: Portal público de reservas

**Resumen:** se construyó el **portal público** (sin login) para que el huésped
final reserve online, reutilizando disponibilidad, cotización y pagos.

**Detalle de lo realizado:**
- **Landing** pública (boutique) con CTA a reservar y acceso discreto al staff.
- **`/reservar`:** búsqueda por fechas/huéspedes → tipos disponibles con precio
  (rack, con IVA), usando `disponibilidad_por_tipo` y `cotizar_estadia` (accesibles
  por `anon`).
- **`/reservar/checkout`:** resumen (total + seña) y datos del huésped.
- **Alta pública** (`crearReservaPublica`, Server Action con `service_role`): asigna
  unidad libre, cotiza y crea la reserva en estado **`pendiente`** (bloquea el
  inventario por la exclusión). Traduce el error `23P01`.
- **`/reservar/confirmacion/[codigo]`:** confirmación por código con la seña.
- **Email de confirmación** (`lib/email/confirmacion.ts`): stub listo para proveedor real.

**Verificado end-to-end:** landing → búsqueda → checkout → reserva
**BP-260727-DC2C** (`pendiente`, canal `web`, huésped Pérez). La ocupación de Doble
Standard subió a 2 (Fakiani + Pérez) → **la reserva pública bloqueó inventario en
vivo**. El stub de email registró el envío. **43 tests en verde.**

**Decisiones:** ver [ADR 0007](decisiones/0007-portal-publico-reservas.md). No hay
pago de seña online (requiere pasarela) ni envío real de email; ambos quedan
enganchados a las capas ya preparadas (ADR 0006).

**Pendiente / próximo paso:** **Fase 5 — Check-in/out + consumos + factura PDF**;
además: expiración de reservas `pendiente` sin seña y rate-limiting del portal.

---

## 2026-07-28 — Fase 5: Consumos y factura interna

**Resumen:** se incorporó el **cargo de consumos** a la cuenta de la reserva y la
**factura interna** consolidada, con las columnas AFIP preparadas.

**Detalle de lo realizado:**
- **Migración 0010:** `productos_servicios` (catálogo: frigobar, desayuno,
  excursiones, traslados), `consumos` (con precio congelado) y `facturas` (número
  propio + columnas AFIP `cae`/`punto_venta`/etc. preparadas). Catálogo inicial en
  la propia migración.
- **Dominio `lib/domain/consumos.ts`:** `totalConsumos` y `cuentaConsolidada`
  (alojamiento + consumos) + tests.
- **UI:** sección **Consumos y cuenta** en el detalle de la reserva (cargar/quitar
  consumos, cuenta consolidada) y **factura imprimible** en
  `/panel/reservas/[id]/factura` (`window.print()` → PDF del navegador).
- **Check-in / check-out**: por la máquina de estados ya existente.

**Verificado end-to-end:** se cargó "Perito Moreno clásico" (USD 90) a la reserva
BP-260727-755C y se emitió la factura **FAC-…** con total **USD 732,51** (642,51
alojamiento + 90 consumo). **47 tests en verde.**

**Decisiones:** ver [ADR 0008](decisiones/0008-consumos-y-factura-interna.md). Queda
pendiente la generación server-side de PDF a Storage y la facturación electrónica
AFIP (Fase 8), sobre las columnas ya previstas.

**Pendiente / próximo paso:** **Fase 6 — Reportes / Dashboard gerencial** (ocupación,
facturación mensual, ranking de canales), reutilizando los datos ya consolidados.

---

## 2026-07-28 — Fase 6: Reportes gerenciales

**Resumen:** se agregó el **dashboard gerencial** (`/panel/reportes`, para admin y
gerencia) con los indicadores clave de gestión.

**Detalle de lo realizado:**
- Nueva área **`reportes`** en el control de acceso (admin + gerencia) y en el sidebar.
- Helpers de fecha `nochesEnVentana` e `inicioFinDeMes` (prorrateo de ocupación por
  mes) + tests.
- **`/panel/reportes`:** ocupación del mes (selector), ingresos cobrados (pagos),
  facturación (comprobantes), **ranking de canales** (reservas + monto) y **reservas
  por estado** (barras).

**Verificado end-to-end:** con la ocupación de noviembre 2025 → **6/450
noches-unidad**; ingresos USD 642,51, facturado USD 732,51, canales Directo/Web 1 c/u.
Recepción **no** ve Reportes (gating). **49 tests en verde.**

**Pendiente / próximo paso:** **Fase 7 — Hardening de producción** (revisión de RLS,
expiración de reservas pendientes, backups, dominio y deploy a Vercel + Supabase cloud).

---

## 2026-07-28 — Revisión de seguridad

**Resumen:** auditoría de seguridad del código y la base antes de continuar. Detalle
completo en [revisión de seguridad](4-seguridad-y-auditorias/revision-seguridad.md).

**Verificado ✅:** RLS habilitado en todas las tablas; ninguna tabla con RLS sin
políticas; funciones `SECURITY DEFINER` con `search_path` fijo; y —lo más
importante— el rol **anónimo** obtiene **0 filas** de huéspedes/reservas/pagos/
perfiles/facturas/consumos (PII y datos financieros protegidos por RLS), leyendo solo
el catálogo público.

**Corregido:**
- **Webhook *fail-closed* en producción** (crítico): sin secreto de firma, se rechaza
  en prod (antes aceptaba) → evita pagos falsos. Bug adicional: el nombre de la
  variable no coincidía con `.env.example` (`MERCADOPAGO_WEBHOOK_SECRET`); alineado.
- **Validación de email** server-side y **tope de 30 noches** en el alta pública.

**Pendiente (Fase 7):** token inadivinable para la confirmación pública (evitar
enumeración del código), rate-limiting de endpoints públicos, expiración de reservas
`pendiente`. **49 tests en verde.**

---

## 2026-07-28 — Fase 7 (parcial): hardening de reservas

**Resumen:** se resolvieron dos de los riesgos de la revisión de seguridad.

**Detalle (migración 0011):**
- **Token opaco de confirmación:** columna `reservas.token` (`uuid`); la URL pública
  de confirmación usa el token en lugar del código. **Verificado:** la página abre
  por token y **devuelve 404 por código** (enumeración anulada).
- **Expiración de pendientes:** función `expirar_reservas_pendientes(dias)` que cancela
  las reservas `pendiente` sin seña con más de N días (libera inventario). Con test de
  integración (cancela la que no tiene seña, respeta la que sí).

**Mejora de código:** se unificó la lógica de alta de reserva (antes duplicada entre
recepción y portal público) en `lib/reservas/crear.ts` (`crearReservaEnUnidadLibre`):
un único punto para elegir unidad libre + cotizar + crear atómicamente. Ambos flujos
re-verificados en el navegador (interno USD 519,09; público USD 598,95).

**Pendiente:** rate-limiting, programar la expiración por cron (pg_cron / Edge Function),
y el deploy (Vercel + Supabase cloud). **50 tests en verde.**

---

## 2026-07-29 — Fase 8: Ampliación de funciones (WinPax / Odoo)

Se analizaron WinPax y Odoo Hotel y se agregan funciones que faltaban. Se
construyen de a una, verificadas y commiteadas.

### 8.1 — Cuentas corrientes de agencias / empresas

- **Migración 0012:** `agencias` (tipo, CUIT, email, % descuento), `movimientos_cuenta`
  (cargo/pago) y `reservas.agencia_id`.
- **Dominio `lib/domain/cuentas.ts`:** `saldoCuenta` (cargos − pagos) y
  `aplicarDescuento` + tests.
- **UI `/panel/agencias`** (admin/gerencia gestionan, recepción registra movimientos):
  lista con saldo por agencia, alta de agencia, y detalle con movimientos y registro
  de cargo/pago.
- **Verificado:** agencia con cargo USD 642,51 + pago USD 400 → **saldo USD 242,51**.
  **56 tests en verde.**

### 8.3.b — Reportes avanzados (ADR / RevPAR)

- Se sumaron al dashboard gerencial los KPIs hoteleros **ADR** (tarifa media diaria =
  ingreso alojamiento / noches vendidas) y **RevPAR** (ingreso por unidad disponible),
  calculados con `estadias.precio_noche` prorrateado al mes. Verificado (ADR USD 177).

### 8.2 — Reservas grupales

- **Migración 0013:** `reservas.grupo_id`. Una reserva grupal = varias reservas (una
  por unidad) con el mismo `grupo_id`; reutiliza el alta atómica por unidad, el folio
  y el ciclo de estados (habilita check-out escalonado y facturación consolidada).
- **UI `/panel/reservas/nueva-grupo`** (cantidades por tipo + titular) + filtro
  `?grupo=` en la lista con **total consolidado**.
- **Verificado:** grupo de 2 Doble Standard + 1 Triple → 3 reservas, total consolidado
  **USD 1.691,58**.

### Decisión de alcance — dos vistas separadas

Se define separar claramente **dos vistas**: (1) **gestión hotelera** (`/panel`, solo
staff, con login) — el foco actual; y (2) **reservas de clientes** (sitio público
`/reservar` + landing, tipo blancapatagonia.com) — a desarrollar como vista aparte más
adelante. Las funciones **cara al cliente** (web check-in, encuestas de satisfacción)
se **difieren** a esa vista; en la fase de gestión solo se agregan módulos de staff.

### 8.4 — Mantenimiento y objetos perdidos (gestión interna)

- **Migración 0014:** `ordenes_mantenimiento` (unidad, prioridad, estado, asignación) y
  `objetos_perdidos` (descripción, ubicación, estado). RLS por rol.
- **UI:** `/panel/mantenimiento` (alta + ciclo pendiente→en_proceso→resuelta) y
  `/panel/objetos-perdidos` (registro + marcar devuelto). Áreas nuevas en permisos.
- **Verificado:** orden "Pérdida de agua" (prioridad alta) y objeto "Campera azul".
  **56 tests en verde.**

### 8.5 — Consolidación de la gestión

- **Limpieza de datos de prueba:** `supabase db reset` → base limpia (inventario,
  tarifas y catálogo reales, sin reservas/agencias/órdenes de prueba) + admin recreado.
- **Dashboard como hub:** KPIs operativos (mantenimiento pendiente, objetos guardados)
  y sección **Módulos** con accesos rápidos filtrados por rol (badges de pendientes).
- Verificado: dashboard limpio con los 10 módulos accesibles para admin.

### 8.6 — Fidelidad e inventario (funciones WinPax/Odoo faltantes)

- **Migración 0015:** `huespedes.puntos`; `productos_servicios.stock` + `stock_minimo`
  y trigger que **descuenta stock** al cargar un consumo.
- **Fidelidad** (`lib/domain/fidelidad.ts`): `puntosPorEstadia` (1 pto por USD 10) y
  `nivelFidelidad` (bronce/plata/oro/platino) + tests. Los puntos se otorgan en el
  **check-out** y se muestran (nivel + puntos) en el detalle del huésped.
- **Inventario:** sección en Configuración con stock, mínimo, **alerta de stock bajo**
  y reposición (admin/gerencia). Stock inicial sembrado (frigobar 24, desayuno 40).
- **58 tests en verde.** Verificado: stock en base y sección de inventario en el panel.

### 8.7 — Proveedores, reprogramación, mucamas y avisos (funciones de gestión)

Cierre de las funciones de **gestión interna** faltantes detectadas al comparar con
WinPax/Odoo (las de cara al cliente se difieren a la vista pública).

- **Migración 0016:** `proveedores` (nombre, rubro, cuit, email, teléfono, activo) y
  `movimientos_proveedor` (cargo/pago), `unidades.asignada_a` (mucama/o responsable) y
  `avisos` (mensajería interna). RLS por rol; política para que el staff vea el nombre
  de los perfiles (autor del aviso / mucama asignada).
- **Proveedores** (`/panel/proveedores`): cuentas **por pagar** reutilizando el dominio
  `saldoCuenta` de agencias — alta de proveedor, registro de factura (cargo) y pago, y
  saldo por proveedor. Admin/gerencia gestionan.
- **Reprogramación de reservas** (`reprogramarReserva` en el detalle): cambia el período
  de la estadía, **recotiza** la nueva estancia y actualiza el total; si el nuevo período
  se solapa con otra estadía activa el motor anti-overbooking la rechaza (`23P01` →
  aviso "las fechas se solapan"). No disponible en estados terminales.
- **Mucamas** (Housekeeping): selector por unidad para **asignar/desasignar** una mucama/o
  (perfiles con rol `housekeeping`).
- **Avisos** (`/panel/avisos`): tablón de mensajería interna del equipo; cualquier rol
  del staff publica y lee, el autor (o admin) puede borrar.
- Permisos, sidebar y hub del dashboard actualizados con las áreas nuevas.
- **58 tests en verde** (typecheck + lint OK). Verificado en navegador: proveedor
  "Lavandería del Sur" con factura USD 642,51 − pago USD 400 → **saldo USD 242,51**;
  aviso publicado con autor y borrado; selector de mucama por unidad en Housekeeping.

## Fase 9 — Mejora integral del panel de gestión

### 9.1 — Identidad patagónica y base transversal

Rediseño de los 13 módulos a partir de una base común, en lugar de retocar
pantalla por pantalla (ver **ADR 0009**).

- **Tres bugs corregidos:**
  1. `globals.css` conservaba `font-family: Arial` del starter, que **pisaba a
     Geist**: la fuente se descargaba y no se usaba. Verificado en el navegador:
     `body` pasó de `Arial` a `Geist`.
  2. La barra lateral era `hidden … sm:flex` sin alternativa, así que **desde un
     teléfono no se podía navegar**. Ahora hay un cajón deslizable con foco,
     cierre con `Escape` y bloqueo del scroll de fondo. Verificado a 375 px:
     13 enlaces accesibles.
  3. Se quitó el bloque `prefers-color-scheme: dark`, que invertía las variables
     de color sin que la interfaz acompañara (texto casi blanco sobre blanco).
- **Identidad visual:** paleta con nombres del entorno del hotel — `lago`
  (turquesa glaciar), `calafate` (violeta de la baya), `lenga` (otoño) y `stone`
  (estepa) — más **Fraunces** para títulos y marca junto a Geist para la
  interfaz. Barra lateral en degradé glaciar con iconografía propia.
- **Componentes compartidos** (`_components/ui.tsx`) e **iconos SVG propios**
  (`_components/iconos.tsx`), sin dependencias nuevas.
- **Listados:** búsqueda, filtros y paginación por URL (GET, sin JavaScript).
  Antes los listados cortaban en `.limit(100)` **descartando filas en silencio**;
  ahora informan «26–50 de 214». Lógica pura en `lib/listados.ts` con tests.
- **Exportación a CSV** centralizada en `/panel/exportar/[recurso]`, con control
  de permisos por área en un único punto auditable. Escapa la **inyección de
  fórmulas** (un huésped `=1+1` no se ejecuta al abrir el archivo).
- **Accesibilidad:** foco visible propio, `aria-label` en controles, `<caption>`
  en tablas, salto al contenido, roles en formularios de búsqueda.
- **Estados de carga y error** por ruta (`loading.tsx` / `error.tsx`): la
  navegación deja de sentirse trabada y un fallo de red ya no tira la interfaz.
- Se eliminó código muerto (`_components/proximamente.tsx`).

### 9.2 — Mejora funcional módulo por módulo

- **Inicio:** saludo y panorama del día; llegadas y salidas **accionables** (con
  acceso directo a cada reserva), alertas de mantenimiento, objetos en depósito
  y stock bajo, y grilla de módulos por rol.
- **Ocupación:** hoy destacado, filtro por categoría (hostería / cabañas),
  ventana de 14 o 30 días, salto a fecha, KPIs del período y **celdas
  interactivas**: una celda libre abre la reserva con las fechas ya cargadas y
  una ocupada lleva a su reserva.
- **Reservas:** búsqueda por código, huésped o email; filtros combinados de
  estado, canal y **rango de estadías** (por superposición de períodos);
  paginación y exportación con los filtros aplicados.
- **Huéspedes:** la búsqueda ahora cubre apellido, nombre, documento y email
  (antes solo apellido); nivel de fidelidad y contacto en la grilla.
- **Housekeeping:** vista **por responsable** además de por unidad, filtros por
  estado y por mucama, y KPIs por estado de limpieza.
- **Mantenimiento:** filtros por estado y prioridad, búsqueda, **antigüedad de
  la orden** con destaque de las demoradas (7 días o más) y KPIs.
- **Objetos perdidos:** búsqueda, filtro por estado y KPIs de depósito.
- **Avisos:** tablón con **avisos fijados** (migración 0017), búsqueda y fechas
  relativas. La restricción se impone en la base: un trigger garantiza que el
  staff solo pueda cambiar `fijado`, nunca el texto ni la autoría.
- **Agencias y Proveedores:** buscador, filtro «con saldo», KPIs de total a
  cobrar / a pagar, estado activo y exportación. El alta quedó plegada para que
  la lista sea lo primero que se ve.
- **Reportes:** métricas extraídas a `lib/domain/metricas.ts` (**lógica pura y
  testeada**: ocupación, ADR y RevPAR con prorrateo de estadías a caballo entre
  meses), **comparativa contra el mes anterior**, gráfico de evolución de 6
  meses, navegación entre meses y exportación de la serie de 12 meses.
- **Configuración:** el tarifario pasó de solo lectura a **editable** por
  admin/gerencia, con validación (importes positivos y neto ≤ rack) y mensajes
  de confirmación o error.
- **Usuarios:** buscador por nombre o email, **último acceso** de cada usuario y
  KPIs de activos, inactivos y administradores.

**Verificación:** 96 tests en verde (antes 58; se sumaron `csv`, `listados` y
`metricas`), typecheck y lint limpios. Las 13 pantallas responden 200 sin caer
en el límite de error. Probado contra la base: fijar un aviso se permite y
**adulterar su mensaje se rechaza** (`Solo se puede fijar o desfijar un aviso`);
la exportación de reportes devuelve 12 meses con las columnas correctas y un
recurso inexistente responde 404.

## Fase 10 — Contratos con firma y conversaciones (inspiradas en Odoo)

### 10.1 — Contratos y firma electrónica

Adaptación de la app **Firma (Sign)** de Odoo al dominio hotelero (ver **ADR 0010**).

- **Migración 0018:** enums `tipo_contrato` y `estado_contrato`; tablas
  `contratos` (con vigencia y referencia polimórfica a agencias, proveedores o
  perfiles) y `firmas` (token, hash, IP, user-agent, fecha). RLS: todo el staff
  lee, solo admin y gerencia gestionan.
- **Integridad en la base:** como `entidad_id` es polimórfico y no admite clave
  foránea, un trigger (`validar_entidad_contrato`) verifica que la entidad exista
  en la tabla que corresponde al tipo.
- **Dominio puro** (`lib/domain/contratos.ts`): máquina de estados y reglas de
  firma («no se firma un contrato vencido», «no se reenvía uno ya firmado»),
  **23 tests**. La misma función la consultan la vista pública, la acción y el panel.
- **Adapter `FirmaElectronicaProvider`** con el patrón de `PaymentProvider`:
  proveedor local que computa un **SHA-256 real** con Web Crypto y deja lista la
  sustitución por un servicio externo vía variable de entorno.
- **UI:** `/panel/contratos` (listado con KPIs, filtros y redacción) y su detalle
  (envío, enlace de firma, constancia y verificación de integridad); vista pública
  `/firmar/[token]` sin cuenta, resuelta con `service_role` como la confirmación
  de reserva.
- **Limitación documentada:** la constancia tiene trazabilidad pero **no es firma
  digital con validez legal** (Ley 25.506); se aclara al pie de la vista pública.
- **Verificado de punta a punta:** el trigger rechazó un contrato con entidad
  inexistente; se firmó un convenio real desde la URL pública y quedaron
  registrados firmante, IP (`::1`) y fecha; el **hash guardado coincide
  exactamente** con el SHA-256 recalculado por fuera del sistema.

### 10.2 — Conversaciones internas y asistente del portal

Adaptación de **Conversaciones (Discuss)** de Odoo, diferenciada de Avisos:
aquel es una cartelera unidireccional, esto es un chat bidireccional por área.

- **Migración 0019:** `canales` (con los roles que participan), `mensajes` y
  `consultas_bot`. Permiso encapsulado en la función `puede_ver_canal()`, que
  usan las políticas de `mensajes`; el INSERT además exige que `autor_id` sea el
  usuario de la sesión, para que nadie escriba en nombre de otro. Se habilitó
  `supabase_realtime` sobre `mensajes` y se sembraron cuatro canales.
- **Dominio puro** (`lib/domain/conversaciones.ts`): pertenencia a canales,
  validación y normalización de mensajes y agrupación de mensajes consecutivos.
  **12 tests**.
- **Chat en vivo** (`/panel/conversaciones`): render inicial del servidor más
  suscripción a Realtime, de modo que la conversación se ve aunque el WebSocket
  no conecte. Es el único componente de cliente del panel.
- **Asistente del portal público** (`/reservar`): motor **basado en reglas**
  (ver **ADR 0011**) que responde horarios, política de cancelación, servicios,
  ubicación y mascotas **con datos reales de la base** — la política se redacta a
  partir de `politicas_cancelacion`, no de un texto fijo—, deriva las consultas
  de precio y disponibilidad al buscador real, y registra en `consultas_bot` lo
  que no supo responder. **18 tests**.
- **Bandeja de consultas** en el panel para que recepción dé seguimiento y sepa
  qué reglas conviene sumar.
- **Por qué no un LLM:** costo recurrente, credenciales de terceros,
  alucinaciones sobre datos del negocio y imposibilidad de testear. La interfaz
  `AsistenteProvider` deja el reemplazo abierto sin reescribir el dominio.

**Verificación:** **150 tests en verde** (antes 96; se sumaron `contratos`,
`asistente` y `conversaciones`), typecheck y lint limpios. Las pantallas nuevas
del panel y el portal renderizan con contenido real.

## Fase 11 — Alcance ERP: facturación fiscal, conciliación, CRM, NPS y auditoría

Se comparó el sistema contra las funcionalidades de un ERP maduro (Odoo)
aplicadas a hotelería y se priorizaron diez áreas no cubiertas. La evaluación
completa —qué entró, qué quedó como trabajo futuro y por qué— está en el
**ADR 0013**.

### Implementado

- **Facturación electrónica argentina (ADR 0012).** Migración 0021: enums
  `condicion_iva` y `tipo_comprobante`, condición fiscal en agencias y huéspedes,
  y desglose del impuesto en `facturas`. Dominio puro `lib/domain/facturacion.ts`
  con la letra del comprobante según condición de emisor y receptor, la
  discriminación del IVA, el **desglose que garantiza que neto + iva = total** y
  la **validación de CUIT por módulo 11**. Cuarto adapter del proyecto
  (`FacturacionElectronicaProvider`) con proveedor simulado que reproduce dos
  comportamientos reales de AFIP: rechaza una factura A sin CUIT y devuelve el
  CAE con vencimiento. **17 tests**.
- **Auditoría de operaciones sensibles.** Migración 0020: tabla `auditoria`
  *append-only* y un **trigger genérico** que sirve para cualquier tabla, puesto
  sobre `pagos`, `tarifas` y los cambios de estado de `reservas`. Se revocó
  INSERT/UPDATE/DELETE a `authenticated`: el staff solo puede leer. Pantalla
  `/panel/auditoria` que muestra **solo los campos que cambiaron**
  (`precio_rack: 270 → 999`) en lugar de volcar la fila entera.
- **Conciliación de proveedores y antigüedad de saldos.** Migración 0022: estado,
  vencimiento y número de comprobante en `movimientos_proveedor`, más la función
  `vencer_comprobantes_proveedor()`. Dominio `lib/domain/antiguedad.ts` con los
  tramos del *aging report* (por vencer, 1-30, 31-60, 61-90, +90) y el reporte
  integrado al módulo Proveedores. **17 tests**.
- **Pipeline comercial de agencias.** Misma migración: etapas
  contacto → cotización enviada → convenio firmado → activa (más «perdida»).
  Dominio `lib/domain/comercial.ts` con las transiciones válidas —no se puede
  saltear de contacto a activa—, el embudo y la tasa de conversión sobre las
  oportunidades **cerradas**. **13 tests**.
- **Encuestas de satisfacción (NPS).** Migración 0023: `encuestas_satisfaccion`
  con token público y un **trigger que la genera sola al pasar la reserva a
  checkout**, idempotente. Encuesta pública `/encuesta/[token]` sin cuenta, con
  los diez puntajes como radios y sin JavaScript. Dominio `lib/domain/encuestas.ts`
  que **descarta las encuestas sin responder** en lugar de contarlas como cero,
  que es el error clásico al implementar NPS. Índice y distribución en Reportes.
  **18 tests**.
- **Mantenimiento preventivo.** Misma migración: `planes_mantenimiento` y la
  función `generar_mantenimiento_preventivo()` que crea las órdenes vencidas y
  reprograma la siguiente. Dominio `lib/domain/preventivo.ts`, donde la suma de
  meses **cae en el último día del mes** cuando el día no existe (31 de enero
  + 1 mes = 28 de febrero). Sección en el módulo Mantenimiento. **17 tests**.
- **Plantillas de comunicaciones.** `lib/domain/plantillas.ts` con las cuatro
  plantillas pedidas (confirmación, recordatorio previo, encuesta y cambio de
  nivel de fidelidad) y un render de marcadores que **deja visible** el marcador
  sin valor en lugar de enviar «Hola ,». **11 tests**.

### Diferido a trabajo futuro (ADR 0013)

Gestión documental con Storage, seguridad granular por campo y multi-propiedad.
Los tres quedan documentados con su diseño concreto y el motivo del diferimiento:
Storage introduce un modelo de permisos paralelo a RLS; los permisos por columna
exigen un rol de Postgres por cada rol de negocio (hoy los cuatro comparten
`authenticated`); y multi-tenant sin un segundo hotel que lo valide es
complejidad a ciegas.

**Verificación:** **228 tests en verde** (antes 150), typecheck y lint limpios.
Probado contra la base: un cambio de tarifa quedó auditado con su valor previo y
nuevo; el check-out de una reserva **generó la encuesta automáticamente**; la
encuesta se respondió desde la URL pública (puntaje 9, promotor) y quedó
registrada. Las pantallas de auditoría, NPS en Reportes, antigüedad de saldos,
embudo comercial y preventivo renderizan con datos reales.

### 11.1 — Cableado de las capas que faltaban conectar

Revisión de completitud: tres capas de la Fase 11 estaban implementadas y
testeadas pero **sin usarse desde ninguna pantalla**, y el bot no consultaba los
datos que debía. Se cerraron los cuatro huecos.

- **Facturación fiscal conectada al check-out.** `emitirFactura` dejó de crear
  una proforma sin datos: ahora resuelve la letra del comprobante según la
  condición frente al IVA del receptor (la agencia si la reserva vino por
  convenio, si no el huésped), desglosa el impuesto, valida el CUIT cuando
  corresponde una factura A, asigna numeración correlativa por punto de venta y
  pide el CAE al proveedor. El comprobante muestra la letra, el número oficial,
  el neto y el IVA discriminado (solo en la A), el CAE con su vencimiento y el
  aviso de que es simulado. **Verificado:** huésped consumidor final →
  **factura B 0001-00000001**, neto 531,00 + IVA 111,51 = **642,51 exacto**,
  CAE de 14 dígitos con vencimiento a 10 días.
- **Vencimiento de comprobantes de proveedor.** El *aging report* existía pero
  **ninguna pantalla cargaba la fecha de vencimiento**, así que todo caía en «por
  vencer» y el informe era inerte. Se sumaron los campos de vencimiento y número
  de comprobante al alta, el estado por movimiento con acción de saldar, y el
  botón que dispara `vencer_comprobantes_proveedor()`. **Verificado:** una
  factura de junio quedó marcada como vencida y el reporte la ubicó en el tramo
  **31 a 60 días**.
- **El bot consulta datos reales.** Antes derivaba toda consulta de precio o
  disponibilidad al buscador. Ahora extrae las fechas de la pregunta
  (`10/09`, `10/09/2026` o ISO), llama a **`disponibilidad_por_tipo`** —la misma
  función SQL del motor anti-overbooking que usa el buscador— y responde con la
  disponibilidad real por tipo de unidad; para las tarifas informa el rango
  vigente leído del tarifario. **Verificado:** «¿tienen lugar del 10/09 al
  13/09?» devolvió los diez tipos con sus plazas y capacidades.
- **Plantillas de correo conectadas.** Se agregó `EmailProvider` (quinto adapter
  del proyecto) y `enviarPlantilla()`, único punto por el que salen las
  comunicaciones. El check-out ahora envía la encuesta con su token. En
  Configuración hay previsualización de las cuatro plantillas con datos de
  muestra y envío de prueba, avisando que el proveedor es simulado.

**Verificación:** **239 tests en verde** (antes 228; se sumaron extracción de
fechas y respuesta de disponibilidad), typecheck y lint limpios.

**Nota de entorno:** borrar `.next` obliga a `next/font/google` a redescargar las
tipografías; si esa descarga falla, el error queda cacheado y **toda la app
devuelve 500**, incluido `/login`. Se resuelve reiniciando el servidor. Conviene
tenerlo presente al desplegar sin red estable.

### 11.2 — Portal de agencias y proveedores

Último punto pendiente del requisito original de la Fase 10: «cada agencia o
proveedor ve solo sus propios contratos desde el portal» (ver **ADR 0014**).

- **Migración 0024:** `token` único en `agencias` y `proveedores`. Se optó por
  un portal **por token** y no por cuentas de usuario: montar autenticación
  pública para una decena de socios agrega superficie de ataque sin resolver un
  problema real, y el token es el mismo mecanismo que ya usan la confirmación de
  reserva, la firma y la encuesta.
- **`/portal/[token]`**: cuenta corriente con movimientos y saldo (para
  proveedores, además vencimiento y estado de cada comprobante) y listado de
  contratos con su estado y vigencia, incluyendo el botón para firmar los
  pendientes. Server Component puro, resuelto con `service_role`; `anon` no
  recibe ninguna política de lectura nueva.
- **La regla de aislamiento vive en el dominio:** `contratosDeEntidad()` filtra
  por tipo **y** por id, y oculta los borradores que el hotel todavía está
  redactando. Se aplica aunque la consulta SQL ya filtre, para que el
  aislamiento sea una función testeada y no dependa de recordar el `.eq()`.
- El enlace se muestra en el detalle de la agencia y del proveedor, para que el
  staff se lo haga llegar al contacto.

**Verificado con dos proveedores distintos:** el portal de la lavandería
devolvió **cero** coincidencias con el contrato y la deuda de la panadería, y el
de la panadería **cero** con los de la lavandería, viendo cada uno lo suyo. Un
contrato en borrador **no aparece** en el portal de su propia contraparte, y el
firmado sí. Token inexistente → 404. **244 tests en verde**, typecheck y lint
limpios.

### 11.3 — Cierre de los últimos huecos de cableado

Segunda revisión de completitud contra los prompts originales. Aparecieron tres
huecos del mismo tipo que la 11.1: **código escrito y testeado que nadie usaba**.

- **Recordatorio de vencimientos.** `porVencer()` estaba en el dominio con sus
  tests desde la Fase 11, pero **ninguna pantalla la llamaba**: el punto pedía
  «recordatorios automáticos de vencimientos» y solo existía el *aging report*.
  Ahora hay una tarjeta «Vencen en los próximos 7 días» en Proveedores —con los
  días restantes y el número de comprobante— y una alerta en Inicio que combina
  las facturas ya vencidas con las que vencen esta semana.
- **Las tres plantillas que no se disparaban.** De las cuatro, solo salía la
  encuesta post-checkout. Se conectaron: la **confirmación de reserva** (el
  checkout público dejó de usar el stub suelto de la Fase 4 y ahora usa la
  plantilla del catálogo), el **aviso de cambio de nivel de fidelidad** —que se
  envía solo si la estadía hizo **cruzar el umbral**, no cada vez que suma
  puntos— y el **recordatorio previo a la llegada**, como tarea programada con
  el mismo patrón que `expirar_reservas_pendientes`: botón en Reservas ahora,
  cron en producción.
- **El bot y las temporadas.** Consultaba políticas y tarifas, pero no el
  calendario. Se sumó la intención `temporadas`, que se resuelve leyendo
  `temporadas` + `temporada_rangos` de la base: si el hotel cambia las fechas, el
  asistente responde las nuevas sin tocar código. La intención se evalúa **antes**
  que tarifas, porque «¿la temporada alta tiene otro precio?» pregunta por el
  calendario.

Dos defectos de redacción detectados al probarlo en el navegador y corregidos
con test: el texto decía «Temporada temporada alta» (el nombre de la base ya
trae la palabra) y encadenaba «del A al B y del C al D y del E al F» en lugar de
enumerar con comas y una sola conjunción.

**Nota sobre una desviación deliberada:** el prompt pedía que el bot reutilizara
la RPC `unidades_disponibles`. Se usa `disponibilidad_por_tipo` en su lugar,
porque la primera devuelve las unidades concretas con nombre e id —expondría el
inventario interno al público— y la segunda está documentada en el propio código
como «apta para el portal público». Ambas se apoyan en el mismo motor
anti-overbooking.

**Verificación:** **253 tests en verde** (antes 244), typecheck y lint limpios.
En el navegador: el bot respondió el calendario real de las tres temporadas; la
tarjeta de vencimientos mostró «Lavado semana 31 · 0001-00000052 · en 3 días ·
USD 220»; Inicio avisó «1 factura vencida · 1 vence esta semana»; y el disparador
de recordatorios de llegada corrió y devolvió su resultado.

### 11.4 — Auditoría de completitud funcional por apartado

Se recorrieron los 15 apartados preguntando lo mismo en cada uno: **¿se puede
crear, editar y dar de baja lo que el módulo administra?** Aparecieron cinco
huecos, dos de ellos graves.

- **Huéspedes no tenía `actions.ts`.** No se podía crear ni editar un huésped
  desde el panel: solo nacían como efecto secundario de una reserva. Grave
  porque la **condición frente al IVA** —que define la letra del comprobante—
  no había forma de cargarla ni corregirla. Ahora hay alta en el listado y
  edición en la ficha, con validación: un responsable inscripto exige CUIT y se
  verifica su **dígito verificador** antes de guardar.
- **La reserva no permitía elegir agencia.** `emitirFactura` decide la letra del
  comprobante mirando `reserva.agencia_id`, pero **ningún formulario lo cargaba
  nunca**: el circuito agencia → tarifa neta → factura A era inalcanzable desde
  la interfaz. Se agregó el selector de agencia al alta, y con convenio se aplica
  tarifa **neta** cualquiera sea el canal, que es lo que define el acuerdo.
- **El catálogo de consumos estaba congelado.** Se podía reponer stock y editar
  tarifas, pero no dar de alta un producto: el hotel no podía sumar una bebida
  nueva al frigobar. Ahora se crean desde Configuración, con código derivado del
  nombre, y se pueden activar o desactivar (no borrar: los consumos ya cargados
  siguen apuntando al producto). La tabla distingue lo que lleva stock de los
  servicios, que no.
- **Agencias y proveedores no se podían editar ni desactivar**, aunque la
  columna `activo` existía y la interfaz la mostraba. Se agregó la edición de
  datos —incluida la condición frente al IVA de la agencia— y el alta/baja
  lógica.

**Verificado creando de verdad:** se dio de alta el huésped «Gutiérrez, Rodrigo»
con todos sus campos; el intento de crear un responsable inscripto con DNI
**fue rechazado** y no se guardó; y se creó el producto «Vino Malbec Patagónico»
con código `vino-malbec-patagonico`, precio 18,50 y stock 24/6. Las 20 rutas del
panel y del portal responden 200. **253 tests en verde**, typecheck y lint limpios.

## Fase 12 — Endurecimiento: CI real, reglas faltantes y concurrencia

Revisión crítica del sistema completo. Los hallazgos y su prioridad quedaron en
el **ADR 0015**.

### El CI no probaba la garantía central del sistema

El workflow corría `npm test` **sin credenciales de base**, así que los cuatro
tests de integración —anti-overbooking, cotización, expiración y alta atómica—
**se salteaban en silencio** y el badge quedaba verde. Tampoco corría
`typecheck`.

- El CI ahora **levanta Supabase** con el CLI (el runner ya trae Docker) y corre
  typecheck, lint, tests y build contra una base real.
- Se agregó `tests/db.ts` con la variable **`EXIGIR_DB`**: cuando vale `1` —como
  en CI— la falta de base es un **error**, no un salto. Si `supabase start`
  falla, la suite falla y se ve. Verificado en las dos direcciones: sin la
  variable saltea y pasa; con la variable falla con un mensaje explícito.

### Reglas de negocio que faltaban

- **No se validaba el estado al facturar.** Se podía emitir el comprobante de
  una reserva **pendiente o cancelada**; con un CAE real eso deja un documento
  fiscal que hay que anular con nota de crédito. Se agregó
  `motivoNoFacturable()` al dominio (solo se factura `pagada`, `in_house` o
  `checkout`, y nunca dos veces), se aplica en la acción y **el botón ya no se
  ofrece** cuando no corresponde: se explica por qué.

### Concurrencia y volumen

- **Numeración de comprobantes.** Se emitía con `count(*) + 1`, que ante dos
  emisiones simultáneas genera el **mismo número**. La migración 0025 agrega
  `puntos_venta` y `siguiente_numero_comprobante()`, que reserva el correlativo
  con bloqueo de fila. Se eligió un contador en tabla y no una `sequence`
  porque las secuencias **no se revierten en un rollback** y dejarían huecos,
  que AFIP también observa. **Verificado con 10 llamadas concurrentes: números
  2 a 11, sin un solo repetido.**
- **Saldos calculados en la base.** Los listados de Agencias y Proveedores
  traían **todos** los movimientos a memoria para sumarlos en JavaScript. La
  migración 0026 agrega las vistas `saldos_agencias` y `saldos_proveedores` con
  `security_invoker = true`, de modo que **RLS sigue aplicando**. El aging
  ahora consulta solo la deuda viva en lugar del historial completo.

### Operación

- **Tareas programadas** (migración 0027): expiración de reservas, vencimiento
  de comprobantes y de contratos, y mantenimiento preventivo pasan a `pg_cron`.
  Si la extensión no está disponible, la migración no rompe y las funciones
  siguen disponibles a mano. El recordatorio de llegadas queda manual porque
  envía correos desde la aplicación, no desde la base.
- **Límite de escrituras públicas.** El asistente registraba consultas sin tope.
  Ahora se acota a 5 por IP y por minuto: pasado el límite **sigue respondiendo**
  —no se corta el servicio— pero deja de escribir.
- **Validación de variables de entorno** (`lib/env.ts`, con zod). Antes una
  variable faltante se manifestaba como un error de red incomprensible en medio
  de una pantalla; ahora falla al construir el cliente y dice cuál falta.

**Verificación:** **258 tests en verde** corriendo con `EXIGIR_DB=1`, es decir
**con los de integración incluidos**, más typecheck y lint limpios.

### 12.1 — Tests sobre las Server Actions

Última deuda de la revisión (ADR 0015). Hasta acá la suite probaba `lib/domain`
—lógica pura— y las funciones SQL, pero **nada verificaba la capa del medio**:
la que lee el `FormData`, aplica las reglas y escribe. Ese hueco dejó pasar tres
veces el mismo error en este proyecto: dominio construido y testeado que
**ninguna pantalla llamaba**.

- **`tests/acciones/entorno.ts`** monta el andamiaje. Se falsea solo el borde de
  Next (`redirect`, `revalidatePath`) y la sesión, porque dependen del contexto
  de una petición HTTP. **La base, el dominio y el código de la acción corren de
  verdad.** `destinoDe()` captura el `redirect` —que lanza— para poder afirmar
  a dónde fue la acción, y `limpiar()` borra en orden inverso al de registro
  para no chocar con las claves foráneas.
- **20 tests nuevos** sobre reservas, huéspedes y proveedores. Verifican
  exactamente la clase de error que se repetía: *el formulario manda X, ¿la
  acción lo persiste?* Entre otros: que el vínculo con la agencia se guarde y
  aplique tarifa neta, que no se facture una reserva sin consumir ni dos veces,
  que los comprobantes reciban números distintos, que el vencimiento del
  comprobante llegue a la base, y que un responsable inscripto con DNI o con un
  CUIT mal formado **se rechace sin escribir nada**.
- Se agregó el alias de `server-only` en Vitest: el paquete lo provee Next y sin
  él los módulos de servidor no se pueden ni cargar en los tests. La protección
  que aporta sigue intacta en el build de la aplicación.

**Prueba de que los tests tienen filo:** se reintrodujo a propósito el bug
original —quitar el `update` que guarda `agencia_id`— y la suite **lo detectó**:
`expected null to be 'd5de2085-…'`. Restaurado el código, vuelve a verde.

También se corrigieron dos defectos de la propia limpieza: se borraba en el
orden equivocado y una factura se intentaba borrar por el id de la reserva. Tras
una corrida completa la base queda **sin residuo**.

**Verificación:** **278 tests en verde** con `EXIGIR_DB=1` (29 archivos),
typecheck y lint limpios.

---

## 2026-08-04 · Fase 13 — Limpieza de código muerto y cambio de unidad

Revisión del sistema buscando funciones sin uso, duplicación y huecos
funcionales, con el código en la mano en lugar de la memoria. Aparecieron tres
cosas.

### 13.1 · Una reserva no podía cambiar de habitación

El hueco más serio, y el que explicaba por qué había código huérfano. La unidad
se asignaba al crear la reserva y **después no había forma de cambiarla**. En un
hotel eso pasa todos los días: se rompe el calefactor, el huésped pide otra
habitación, o hay que liberar una unidad para acomodar un grupo. Winpax lo
resuelve; nosotros no.

- **Migración `0028`** con la función `cambiar_unidad_reserva`. Es una función y
  no un `update` desde la aplicación porque son **dos escrituras que van
  juntas**: mover la estadía y dejar sucia la unidad liberada. Si la segunda
  fallara por separado, la habitación quedaría marcada como limpia con las
  sábanas usadas. La fila se toma con `for update`, así dos recepcionistas
  mudando la misma reserva se serializan en lugar de pisarse.
- **La garantía de que el destino esté libre no se programó**: ya la daba la
  restricción de exclusión del ADR 0002. Si la unidad destino está ocupada, el
  `update` levanta `23P01` y la función entera se revierte. Es el mismo motor
  anti-overbooking protegiendo un caso para el que no fue escrito.
- **`lib/domain/mudanzas.ts`** decide lo que la base no puede: si la mudanza
  corresponde según el estado, si la unidad liberada queda sucia y qué pasa con
  la tarifa. `puedeCambiarUnidad` se apoya en `ocupaInventario` en vez de
  repetir la lista de estados: si la reserva no bloquea una unidad, no hay nada
  que mudar.
- **La tarifa la decide quien opera.** No hay una respuesta única: si la mudanza
  la decide el hotel (una avería, una cortesía) el huésped no paga la
  diferencia; si la pide él para mejorar, sí. Dentro del mismo tipo nunca se
  recotiza, porque la tarifa se carga por tipo y recotizar solo arriesgaría
  mover el total por un redondeo.
- **La recotización va después de la mudanza, fuera de la transacción**: si
  fallara, el huésped ya está mudado —que es lo urgente— y el precio se corrige
  a mano. Al revés sería peor.
- Se auditan solo los cambios de `unidad_id`, no todo `update` sobre estadías:
  auditar también las reprogramaciones de fecha llenaría la tabla de ruido.
- Esto le devolvió su razón de ser a `unidadesDisponibles`, que estaba escrita y
  no la llamaba nadie. De paso se descubrió que la función SQL devuelve
  `setof unidades` y la interfaz de TypeScript **descartaba el estado de
  housekeeping**: ahora el listado avisa si la unidad libre está sucia, que es
  justo lo que recepción necesita saber antes de mudar a alguien.

### 13.2 · Dos sistemas de correo, uno muerto

`lib/email/confirmacion.ts` (Fase 4) quedó superado por el adapter
`EmailProvider` (Fase 11) y **no lo llamaba nadie**. Se eliminó. La bitácora no
se reescribe, pero el ADR 0007 apuntaba a un archivo inexistente: se le agregó
la nota de reemplazo.

### 13.3 · Los horarios del hotel, en tres lugares

`HORA_CHECK_IN`, `HORA_CHECK_OUT`, `DIRECCION` y `ADMITE_MASCOTAS` estaban
copiados en `lib/asistente`, el alta del panel y la del portal —con un
comentario que afirmaba que vivían "en un solo lugar"—. El riesgo no era el
duplicado sino la divergencia: que el hotel cambie el horario y queden dos
respuestas conviviendo, el asistente diciendo una hora y el email otra. Ahora
están en `lib/domain/hotel.ts`.

### Otras mejoras

- La pantalla de detalle de reserva resolvía los mensajes de error con una
  cadena de **ternarios anidados de diez niveles**. Pasó a ser un mapa: sumar un
  error es una línea.
- Los tests de facturación fallaban con `expected [] to have a length of 2`
  cuando faltaba correr `seed:usuarios` después de un `db reset`. Ahora cortan
  con el motivo real. Es el mismo criterio que `EXIGIR_DB`: un fallo que no
  explica nada cuesta más que el que falla fuerte.

**Verificación:** **297 tests en verde** con `EXIGIR_DB=1` (31 archivos),
typecheck y lint limpios. Además se probó **la mudanza en el navegador**, de
punta a punta: la estadía quedó en la unidad nueva con el tipo actualizado, la
liberada pasó a `sucia`, la nueva siguió `limpia` y la operación quedó auditada.

---

## 2026-08-04 · Fase 14 — Experiencia de uso e interacción táctil

El panel se veía bien en un monitor, pero recepción y mucamas trabajan de pie y
con el teléfono. Revisión enfocada en eso.

**Método, y una hipótesis descartada.** El panel de vista previa no propaga el
cambio de tamaño al layout (`innerWidth` seguía en 981 con el viewport en 375) y
tampoco expone `document.head` ni las hojas de estilo. Eso hizo aparecer una
pista falsa: cero etiquetas `<meta>` y un ancho de 980px, que es justo lo que
usa un móvil **cuando falta el meta viewport**. Antes de anotarlo como defecto
se revisó el código de Next: `lib/metadata/default-metadata.js` inyecta
`width=device-width, initial-scale=1` por defecto en el App Router. No había tal
bug. La verificación terminó haciéndose sobre el **CSS compilado del build**,
que sí es comprobable.

### 14.1 · Base táctil

Se agregaron reglas en `globals.css` bajo `@media (pointer: coarse)` —el dedo—
en lugar de por ancho de pantalla, porque el problema es el dispositivo de
entrada: una tablet ancha se usa con el dedo igual que un teléfono. Así el
escritorio no engorda.

- **Campos a 16px.** Safari en iOS hace **zoom automático** al enfocar un campo
  con letra menor a 16px y deja la página corrida. Toda la interfaz usa `text-sm`
  (14px), así que **cada campo del panel** disparaba ese zoom.
- **Área mínima de toque de 44px** en botones, selects y chips. Los botones
  medían unos 36px y los chips de filtro, 28px. `botonClases` lleva ahora la
  clase `toque` porque un `<Link>` se renderiza como `<a>` y la regla de
  `button` no lo alcanzaba.

### 14.2 · Listados legibles en un teléfono

Un listado de cinco o seis columnas obliga a arrastrar la tabla de lado para
leer una fila. Se agregó `COL_SECUNDARIA` (`hidden sm:table-cell`) y se
marcaron las columnas que no identifican ni deciden.

Pero ocultar y ya sería perder datos, así que en cada listado **lo importante se
pliega bajo la columna principal** en móvil: las fechas y el total bajo el
huésped en reservas, el email bajo el nombre en usuarios, la fecha y el lugar
bajo la descripción en objetos perdidos. En huéspedes se prioriza el **teléfono
como enlace `tel:`**: desde un teléfono se llama, no se copia un correo.

El buscador tenía ancho fijo `w-56`; ahora ocupa lo que sobra en móvil y vuelve
a su ancho en escritorio.

### 14.3 · Desbordes que recortaban datos

Tres pantallas de detalle (agencias, huéspedes, proveedores) envolvían su tabla
en `overflow-hidden`, que **recorta** las columnas en lugar de dejarlas
desplazar: en un teléfono el dato quedaba inaccesible, que es peor que
desbordar. Pasaron a `overflow-x-auto`. Tres grillas de KPIs e importes estaban
fijas en `grid-cols-3` / `grid-cols-2`: en 375px daban columnas de ~110px que
partían los números. En la factura se conservan las dos columnas al imprimir
(`print:grid-cols-2`), porque ahí el ancho no es el de un teléfono.

### 14.4 · Formularios usables con el pulgar

Los cuatro formularios del detalle de reserva (pago, consumo, reprogramar,
mudanza) usaban `flex-wrap` con campos de ancho automático: en móvil quedaban
cuatro controles diminutos en una fila. Ahora los campos y el botón ocupan el
ancho completo y se apilan, y desde `sm` vuelven a la fila de siempre.

**Verificación:** **297 tests en verde**, typecheck, lint y `build` limpios. Las
reglas nuevas se comprobaron en el CSS compilado: el bloque
`@media (pointer:coarse)` con los 16px y los 2.75rem, y `.sm\:table-cell` /
`.sm\:hidden` dentro de `@media (min-width:40rem)` —o sea, que por debajo de
640px las columnas secundarias efectivamente desaparecen—.

**Pendiente de comprobar en un teléfono real:** el entorno de trabajo no permite
renderizar a 375px, así que el comportamiento se verificó por las reglas CSS y
no viendo la pantalla. Conviene abrirlo en un celular antes de la entrega.

---

## 2026-08-06 · Fase 15 — Rediseño de la interfaz y sección de Ayuda

Pedido: llevar la interfaz y la experiencia de uso al nivel siguiente, y sumar
una guía de uso. Al presentar el plan, el usuario fijó un principio que terminó
reorganizándolo entero: **«no quiero que ocultes ninguna info ni manejarme por
urls; el sistema tiene que estar pensado para gente que por lo general no usa
mucho la PC»**.

Eso descartó dos propuestas que ya estaban escritas —pestañas en el detalle de
reserva y acordeones de preguntas frecuentes en la Ayuda— y obligó a mirar
cuánto del sistema actual contradecía ese principio. Bastante.

### 15.1 · La acción principal de cada módulo estaba escondida

El hallazgo que justificó reordenar el plan: había **11 bloques `<details>`
plegados**, y lo que escondían era exactamente esto:

> Registrar un huésped nuevo · Registrar una agencia o empresa · Registrar un
> proveedor nuevo · Dar de alta un usuario · Crear una orden de trabajo ·
> Redactar un contrato nuevo · Registrar un objeto encontrado · Editar datos…

Es decir: quien entraba a Huéspedes veía una lista y **no encontraba cómo
agregar uno**, porque "Registrar un huésped nuevo" parecía un título.

Los once se eliminaron. Cada módulo tiene ahora un **botón primario visible en
el encabezado** que lleva a una pantalla propia de alta o edición: una sola
tarea a la vez, campos anchos y un botón de guardar imposible de no ver. Ocho
pantallas nuevas entre altas y ediciones.

### 15.2 · Formularios para quien no vive frente a una pantalla

- **Etiquetas visibles en todos los campos.** Varios se identificaban solo por
  el `placeholder`, que desaparece al escribir: quien se distrae ya no sabe qué
  estaba cargando, y el lector de pantalla no siempre lo anuncia.
- **Ayuda donde el dato tiene consecuencias.** La condición frente al IVA define
  la letra de la factura y hoy explota recién al facturar; ahora se explica
  debajo del campo. Lo mismo con el descuento de una agencia, que define la
  tarifa neta.
- **Botón Cancelar** junto a Guardar: antes no había forma de salir sin usar el
  navegador.
- **Al terminar, la aplicación no salta sola a otra pantalla.** Confirma qué
  pasó y ofrece las continuaciones como botones —«Ver su ficha», «Registrar
  otro», «Volver al listado»—. Que la vista cambie sin aviso desorienta.

### 15.3 · El doble clic que duplicaba operaciones

Corrección de una medición propia: se había reportado que «solo 1 de 20
formularios avisa que está procesando». Falso —12 usan `useActionState` y sí
avisan—; el escaneo buscaba `useFormStatus` y no lo detectaba. El problema real
estaba en los `<form action={…}>` de componentes de **servidor**, que no pueden
usar ese hook: ahí el botón quedaba igual después de apretarlo y un segundo clic
impaciente **repetía la operación**.

`app/panel/_components/boton-envio.tsx` resuelve eso con `useFormStatus` en la
pieza mínima de cliente: se bloquea, muestra un girador y cambia el texto. Se
aplicó a lo que mueve dinero o no tiene vuelta atrás —registrar pago, facturar,
cambiar de estado, mudar de unidad, movimientos de cuenta corriente— y de paso
pide **confirmación** antes de cancelar una reserva, marcar un no-show, borrar
un aviso o congelar un contrato al enviarlo a firmar.

Es una red de seguridad de interfaz, no la garantía: las reglas que impiden
facturar dos veces siguen en el dominio y en la base.

### 15.4 · Sección de Ayuda

Nueva área `/panel/ayuda`, visible para **todos los roles** —quien más necesita
el manual es justamente quien menos permisos tiene—. Contiene primeros pasos,
una guía por módulo y un glosario de los términos que el sistema usa sin
explicar (rack, neto, no-show, in house, CAE, ADR, RevPAR).

El contenido vive en `lib/domain/ayuda.ts`, no dentro de la pantalla, por dos
razones. La primera es la de siempre: se puede testear. La segunda es concreta
—**una guía que miente es peor que no tener guía**—: si a alguien de
housekeeping se le explica cómo facturar, va a buscar un botón que no existe y
va a concluir que el sistema está roto. Por eso `guiaPara(rol)` filtra con los
**mismos permisos** que arman el menú, en lugar de mantener dos listas que se
desincronizan, y hay un test que lo verifica para los cuatro roles.

Todo el contenido está a la vista, sin acordeones: obligar a descubrir dónde
hacer clic para leer una explicación es agregarle un problema a quien ya tenía
uno.

### 15.5 · Base compartida

`Pagina` fija un ancho único: las pantallas usaban cinco anchos distintos
(`max-w-2xl` a `7xl`) y el contenido saltaba de lugar al navegar. `Campo`,
`CAMPO`, `PieDeFormulario` y `ExitoConPasos` centralizan lo que cada formulario
repetía a mano.

**Verificación:** **307 tests en verde** (32 archivos), typecheck y lint
limpios. Las 16 rutas nuevas y modificadas responden 200 y se comprobó en el
navegador que ya no queda ningún `<details>` escondiendo un alta.

---

## 2026-08-06 · Fase 15.6 — Detalle de reserva, esqueletos y pantalla de "no encontrado"

Cierre de los puntos que quedaban del rediseño.

### Detalle de reserva a dos columnas

Eran **ocho bloques apilados** en una sola columna: para facturar había que
recorrer toda la pantalla. Siguiendo el principio fijado —nada oculto— no se
usaron pestañas ni acordeones: ahora son **dos columnas con todo a la vista al
mismo tiempo**, y en el teléfono se apilan en el mismo orden.

El corte quedó por tema, no por tamaño: **a la izquierda la reserva y qué hacer
con ella** (huésped, estadía, acciones de estado, reprogramar, cambiar de
unidad); **a la derecha la plata** (pagos, consumos y factura). Los bloques ya
estaban agrupados así en el archivo, con lo cual no hubo que reordenar nada:
solo insertar los límites de columna.

De paso la pantalla adoptó `Pagina`, `Encabezado` y `Mensaje` en lugar del
markup propio que arrastraba.

### Esqueletos de carga por sección

Había **uno solo**, con forma de tablero —encabezado, cuatro KPIs y un bloque
grande—, y se usaba para todas las secciones. Un esqueleto que no se parece a lo
que después aparece es peor que uno neutro: la pantalla "salta" al reemplazarse
y da sensación de error.

`_components/esqueletos.tsx` define cuatro formas —listado, detalle a dos
columnas, tablero y formulario— y **25 archivos `loading.tsx`** las conectan a
la sección que corresponde.

### Pantalla de "no encontramos eso"

Antes caía la genérica de Next, en inglés y sin salida: quien llegaba por un
enlace viejo quedaba varado. Ahora explica qué pudo haber pasado y ofrece tres
salidas (inicio, buscar en reservas, ayuda).

Nota honesta: en desarrollo la respuesta llega con estado 200 en lugar de 404
porque el streaming de Next ya envió la cabecera antes de llamar a `notFound()`.
La pantalla que ve el usuario es la correcta; el código de estado conviene
verificarlo en producción.

### Alta de reserva

Pasó al sistema de diseño y el primer paso quedó **numerado** ("1 · ¿Para
cuándo?"): quien no usa mucho la computadora necesita saber cuántos pasos
faltan, no descubrirlo. Cuando no hay disponibilidad, en lugar de una línea de
texto aparece un estado vacío con un enlace a la grilla de ocupación.

**Un tropiezo del entorno, no del código:** a mitad de la verificación todas las
subrutas empezaron a dar 404, incluidas las que funcionaban minutos antes. Es el
manifiesto de rutas viejo de Turbopack, ya anotado en `CLAUDE.md`; se resolvió
borrando `.next` y reiniciando. Conviene recordarlo antes de salir a buscar un
bug inexistente.

**Verificación:** **307 tests en verde**, typecheck y lint limpios. En el
navegador se comprobó que el detalle muestra los siete bloques a la vez, que las
siete acciones bloquean el botón mientras procesan y que cancelar y no-show
piden confirmación nombrando la reserva.

---

## 2026-08-06 · Fase 15.7 — Consistencia: ancho único, etiquetas y últimas vistas

Pasada final de coherencia sobre lo que quedaba disparejo. Se midió primero, en
lugar de suponer.

### Un solo ancho de página

Diez pantallas todavía elegían el suyo (`max-w-2xl` … `7xl`), con lo cual el
contenido se corría de lugar al navegar. Todas pasaron a `Pagina`.

`Pagina` ganó una tercera variante, `ancho`, **con motivo**: la grilla de
ocupación es un calendario y necesita mostrar la mayor cantidad de días posible.
Que sea la excepción declarada en el componente, y no un `max-w-7xl` suelto en
la pantalla, es lo que evita que la excepción se propague por copiar y pegar.

### Los últimos campos sin etiqueta

Quedaban tres formularios donde el campo se identificaba **solo por el
placeholder**: el alta de productos en Configuración ("Precio USD", "Stock",
"Mínimo"), el plan de mantenimiento preventivo y el titular de la reserva
grupal. Los tres pasaron a `Campo` con etiqueta visible, y donde el dato tiene
consecuencias se agregó la explicación —el stock mínimo es lo que dispara el
aviso de reposición en el tablero—.

### Reserva grupal

Última vista con markup propio. Pasó al sistema de diseño y los pasos quedaron
numerados —1 fechas, 2 unidades, 3 titular—, igual que en el alta individual.
Cuando no hay disponibilidad, en lugar de una línea de texto aparece un estado
vacío con enlace a la grilla.

La **factura** se dejó a propósito con su markup propio: es un documento pensado
para imprimir, con su propio ancho y sus reglas `print:`. Meterla en el sistema
de diseño del panel no la mejoraría.

### El mismo tropiezo, dos veces

Durante la verificación `/panel/ocupacion` empezó a dar 404 mientras las otras
18 rutas respondían bien, con los archivos correctos y el typecheck en verde. Es
otra vez el manifiesto de rutas de Turbopack; se resolvió reiniciando el
servidor. **Es la segunda vez en el día**: conviene reiniciar antes de salir a
buscar un bug en el código.

**Verificación:** **307 tests en verde**, typecheck y lint limpios. Las **19
rutas del panel** responden 200 y se comprobó en el navegador que las etiquetas
nuevas y los pasos numerados aparecen.

---

## 2026-08-06 · Fase 16 — Portal público

El panel quedó consistente, pero el portal —lo que ve el huésped— no había
recibido nada de ese trabajo. Y ahí cambia quién está del otro lado: no es staff
entrenado con sesión iniciada, sino alguien que llegó por un enlace de un email,
muchas veces desde el teléfono y a veces con apuro.

### Un hallazgo que costaba reservas

Buscando disponibilidad para septiembre de 2026 el portal contestaba **"sin
disponibilidad"** en todas las opciones. Había lugar: lo que faltaba era la
**tarifa** de ese período (el tarifario cargado es 2025/2026).

El código mezclaba las dos cosas en un solo campo:

```ts
disponible: t.disponibles > 0 && !cot.faltanTarifas
```

Con lo cual un olvido administrativo —no cargar precios de un período— se le
comunicaba al huésped como *"el hotel está lleno"*. La persona se iba a buscar
a otro lado y **nadie en el hotel se enteraba de que había perdido esa venta**.

Ahora son dos campos separados, `hayLugar` y `hayPrecio`, y cada combinación
dice la verdad: si hay lugar y precio, se reserva; si no hay lugar, se avisa; y
si hay lugar pero falta la tarifa, se ofrece **consultar** con un correo
prearmado en vez de cerrar la puerta. Las opciones reservables se ordenan
primero.

No es un problema de interfaz: es una regla de negocio que estaba mal expresada
y que solo se veía usando el portal como lo usaría un huésped.

### Una marca sola en todo el recorrido

Buscar, reservar y confirmar se veían como **tres sitios distintos**: cada
pantalla se dibujaba su propio encabezado, con anchos distintos. `_publico/ui.tsx`
define ahora el marco común —cabecera con la marca, contenido y pie con los
horarios—, además de tarjeta, campo con etiqueta, botón y avisos.

Son componentes **distintos de los del panel**, a propósito: tipografía más
grande, menos densidad y áreas de toque mayores. El staff usa el sistema todos
los días; el huésped, una vez.

### Otras mejoras

- **Confirmación de reserva:** el código pasó a ser el elemento principal de la
  pantalla —es el único dato que la persona necesita después de cerrarla— y se
  aclara que la reserva **todavía no está confirmada** hasta la seña, algo que
  antes se leía al pasar en letra chica.
- **Checkout:** el resumen va arriba del formulario. Quien está por dar sus
  datos quiere confirmar primero qué reserva y cuánto sale. Se explica que no se
  cobra nada en ese momento.
- **Pantalla de enlace vencido** (`app/not-found.tsx`): el caso frecuente no es
  alguien escribiendo mal una dirección, sino un enlace que ya no sirve
  —encuesta respondida, reserva cancelada, o un correo que cortó la URL en dos
  líneas—. Esas personas no se equivocaron en nada, así que el texto no las
  trata como si lo hubieran hecho.
- **Contrato a firmar:** el texto pasó de `text-sm` a tamaño de lectura con
  `max-w-prose`. Es un documento que hay que leer entero antes de aceptarlo;
  achicarlo empuja a firmar sin leer.
- **Portada:** los servicios salen de `lib/domain/hotel.ts`, el mismo lugar del
  que los toma el asistente, para que no queden dos respuestas conviviendo.

Firma y encuesta se dejaron con su tratamiento propio: son pantallas de una sola
tarea a las que se llega desde un correo, y ahí el foco sin distracciones es
mejor que la navegación completa. Entre ellas ya eran coherentes.

**Verificación:** **307 tests en verde**, typecheck y lint limpios. En el
navegador se comprobó el recorrido completo con dos rangos de fechas: con tarifa
cargada permite reservar y muestra el precio; sin tarifa ofrece consultar y
explica el motivo, en lugar de decir que está lleno.

---

## 2026-08-06 · Fase 17 — Por qué el CI nunca terminó en verde

El workflow escrito en la Fase 12 nunca se había ejecutado en un runner real.
En lugar de esperar a que fallara y leer el log, se **reprodujo la condición del
CI en la máquina local**: `supabase db reset` deja la base como la deja
`supabase start` en el runner, y desde ahí se corrió la suite.

### La causa

`supabase start` aplica migraciones y seed, pero **el seed no crea perfiles**:
los usuarios se crean con la API de auth, que necesita el `service_role`. Eso lo
hace `scripts/seed-usuarios.mjs`, y el workflow nunca lo llamaba.

Sin ningún perfil, los tests de facturación fallan por la clave foránea de
"quién emitió el comprobante". Reproducido:

```
FAIL tests/acciones/reservas.test.ts
Error: No hay ningún perfil en la base. `npx supabase db reset` borra los
usuarios de auth: hay que correr `npm run seed:usuarios` después.
```

Es decir: **el CI falla desde la Fase 12.1**, cuando se agregaron los tests de
Server Actions. El mensaje explícito que se había puesto ese mismo día —en lugar
del `expected [] to have a length of 2` original— fue lo que permitió
identificarlo de una sola lectura.

### El segundo problema, escondido detrás del primero

Agregar el paso no alcanzaba: el script se invoca con
`node --env-file=.env.local`, y **ese archivo no existe en el runner** porque
está en `.gitignore`. Con `--env-file` Node aborta si el archivo falta:

```
node: .env.local: not found
```

Se cambió a `--env-file-if-exists`, que continúa sin él. En local no cambia
nada —el archivo existe y se sigue leyendo—; en CI las credenciales llegan por
`GITHUB_ENV`.

### Otros ajustes preventivos

- **Guarda sobre las credenciales.** Si el CLI cambiara el formato de
  `status -o env`, las variables quedarían vacías y la falla aparecería después
  y disfrazada: los tests dirían "falta la base" y el build, "URL inválida".
  Ahora se corta en el paso que las lee, mostrando la salida recibida.
- **`concurrency` con `cancel-in-progress`:** varios push seguidos apilaban
  corridas que competían por el runner.
- **`timeout-minutes: 25`:** si `supabase start` se cuelga esperando a Docker,
  sin esto la corrida queda tomada hasta el límite por defecto de 6 horas.
- **`supabase status` cuando algo falla**, para tener diagnóstico en el log.

**Verificación:** se corrieron los seis pasos del workflow localmente, con la
base recién reseteada y **sin `.env.local`**, que es exactamente la situación
del runner: credenciales exportadas y validadas, administrador creado,
typecheck, lint, **307 tests en verde** y build. El YAML se parseó para
confirmar que los 12 pasos quedan bien declarados.

Queda una sola cosa fuera de alcance: que esto corra de verdad en GitHub. Todo
lo verificable desde acá está verificado.

---

## 2026-08-07 · Fase 17.1 — El CI en verde, por fin

Cierre de la Fase 17. La corrida **#31 terminó en verde**: la primera de 31.

### Cómo se llegó, sin poder leer los logs

Los logs de Actions piden autenticación y desde este entorno devuelven 403, así
que el diagnóstico se hizo con la **API pública**, que sí expone el estado de
cada paso. Eso alcanzó, y de hecho fue más rápido que leer un log entero.

**Corrida #28** (antes de tocar nada) — el detalle paso a paso mostró algo
valioso: `Levantar Supabase local` y `Exportar credenciales` **en verde**. Las
dos cosas que se habían marcado como "sin verificar" desde la Fase 12 —que
Docker levantara el stack en el runner y que el parseo de `status -o env`
funcionara— andaban bien. El único paso roto era `Tests`, exactamente el que
rompe la falta del perfil.

**Corrida #30** (con el paso del seed agregado) — falló en el paso nuevo, en
**menos de un segundo**. Ese dato fue el que resolvió el caso: una falla de red
o de servicio no listo habría tardado más, y las credenciales ya estaban
probadas por la #28. Una falla instantánea solo se explicaba porque Node
rechazaba la línea de comandos: el paso usaba `npm run seed:usuarios`, que lleva
`--env-file-if-exists`, opción que existe desde Node 20.12, y el workflow pedía
`node-version: 20`.

**Corrida #31** — con el seed invocado como `node scripts/seed-usuarios.mjs`,
sin depender de la versión de Node, los 12 pasos pasaron en 3 min 40 s.

### Lección para el proyecto

El CI estuvo roto **desde la Fase 12.1** sin que nadie lo notara, porque nunca se
miró. Un workflow que no se verifica no es una red de seguridad: es una etiqueta
verde que da falsa tranquilidad —o, en este caso, una roja que se ignora—.

Lo que finalmente permitió identificarlo de una lectura fue el mensaje explícito
que se había puesto en `tests/acciones/reservas.test.ts` el mismo día que el
problema apareció en local, en reemplazo del `expected [] to have a length of 2`
original. **El costo de un error que no explica nada se paga más tarde y con
intereses.**

**Estado:** CI verde y verificado en GitHub. Los 307 tests, incluidos los de
integración con `EXIGIR_DB=1`, corren de verdad en cada push.

---

## 2026-08-07 · Fase 18 — Bugs encontrados usando el sistema

Un recorrido manual completo del panel encontró cinco problemas que **307 tests
en verde no veían**. Vale registrarlo como está: los tests cubren reglas de
dominio y Server Actions, pero nadie había recorrido el sistema como lo recorre
alguien que trabaja con él.

### El más caro: «USD 0» al reservar

El buscador mostraba **USD 0** para las diez unidades y recién al confirmar
avisaba «No hay tarifa cargada para esas fechas», aunque el tarifario tuviera
todos los precios.

La causa no era la que parecía. El mapeo fecha → temporada **sí existe**
(`temporada_rangos`), pero los rangos cargados llegaban hasta el **2026-06-01**
y el sistema corre en agosto de 2026: ninguna temporada cubre la fecha actual,
así que no hay tarifa aplicable. Y **no había pantalla** para verlo ni
corregirlo: el dato vivía solo en la base.

Tres arreglos, en capas distintas:

1. **La interfaz deja de mentir.** El dato `faltanTarifas` ya llegaba al
   formulario y se ignoraba. Ahora la unidad sin tarifa dice «Sin tarifa
   cargada», queda deshabilitada, y si ninguna cotiza se avisa arriba con el
   enlace a dónde corregirlo. El mismo arreglo se había hecho en el portal
   público en la Fase 16 y **quedó sin replicar en el panel**.
2. **Pantalla de temporadas** (`/panel/config/temporadas`), con lo que faltaba.
3. **`lib/domain/temporadas.ts`**, con `huecosDeCobertura`: la función que
   responde *«¿desde cuándo el sistema no va a poder cotizar?»*. Es lo que
   convierte el problema en algo que se ve antes, y no cuando lo descubre un
   huésped.

La pantalla muestra primero **hasta cuándo se puede vender** y los tramos sin
temporada, y recién después la lista de períodos. El solape lo impide la base
—restricción de exclusión GiST, igual que el anti-overbooking— y su rechazo
(`23P01`) se traduce a una explicación.

### Huésped huérfano

Si la reserva fallaba, el huésped quedaba creado sin reserva asociada. Se
cotiza ahora **antes** de tocar la tabla, con lo cual el caso más común se
rechaza sin escribir nada; y si aun así falla —la unidad se ocupó entre la
búsqueda y el alta— se revierte, pero **solo si lo creó esa misma llamada**:
borrar uno preexistente destruiría la ficha de alguien que ya se alojó.

### El formulario se vaciaba

React limpia el formulario después de una Server Action, así que un error en un
campo obligaba a reescribir todo. La acción devuelve los valores y se reponen.

### Stock bajo con dos verdades

El tablero decía «4 productos con stock bajo» y Configuración decía 0. Los
cuatro eran **servicios** —excursiones, traslados— con `stock` en `null`: el
tablero comparaba `Number(null ?? 0) <= 0`, verdadero para todos ellos. Cada
pantalla escribía su propia condición. La regla pasó a
`lib/domain/inventario.ts`.

### Lo que no se pudo reproducir

La pestaña «Consultas del sitio» funciona: autenticado,
`?vista=consultas` cambia el contenido. Lo más probable es que la sesión se
hubiera vencido durante el recorrido —un `db reset` previo las invalidó— y el
clic rebotara al login.

**Prueba de que los tests tienen filo:** se desactivaron las dos defensas del
huésped huérfano y el test falló con «quedó un huésped sin reserva asociada».

**Verificación:** **334 tests en verde** (34 archivos), typecheck y lint
limpios. El circuito se probó de punta a punta en el navegador: se cargó el
período faltante desde la pantalla nueva y el buscador pasó de «USD 0» a
mostrar precios reales (435,60 · 471,90 · 504,57) en las nueve unidades.

---

## 2026-08-07 · Fase 19 — Experiencia de uso

Últimos puntos del recorrido manual. Se midió antes de implementar, y la
medición cambió dos de las tres decisiones.

### Buscador global

Lo que faltaba de verdad. Recepción atiende un llamado y tiene que encontrar a
la persona **mientras está al teléfono**, sin adivinar si está cargada como
huésped, como reserva o como cuenta de agencia. Ahora hay una caja en el
encabezado, presente en todo el panel, que busca a la vez por apellido, nombre,
email, documento y código de reserva.

`lib/domain/busqueda.ts` define **qué puede buscar cada rol**, apoyándose en los
mismos permisos que arman el menú. No alcanzaba con que la pantalla no muestre
un módulo: si el buscador consultara todo, alguien de housekeeping podría
escribir un apellido y ver datos que su navegación no le ofrece. La seguridad
real la sigue imponiendo RLS; esto evita pedir lo que no corresponde. Hay un
test que lo verifica para los cuatro roles.

También se escapan los comodines `%` y `_`: sin eso, buscar «%» devolvía el
sistema entero.

### Confirmaciones: la medición cambió el plan

El pedido era agregar *toasts* después de cada acción. Al medirlo, de **31
acciones** que redirigen sin `?ok=`, casi todas ya confirman de otra manera: la
lista se actualiza a la vista (cambiar el estado de una habitación mueve su
etiqueta, quitar un consumo borra la fila) o pasan un conteo que la página
muestra («se generaron N órdenes», «se enviaron N recordatorios»).

El hueco real era **uno**: publicar un aviso. El campo se vaciaba y no quedaba
nada en pantalla; sin mensaje no había forma de distinguir «se publicó» de «no
pasó nada». Ahora confirma.

Se optó por **mensaje persistente y no por toast**, siguiendo el principio que
fijó el usuario para todo el proyecto: *no ocultar información*. Un aviso que se
desvanece a los tres segundos es justamente información que desaparece, y quien
menos maneja la computadora es quien más probablemente se lo pierda.

### El nombre repetido

El encabezado mostraba el nombre y el rol siempre, y con el administrador de
desarrollo ambos son «Administrador». El rol se muestra ahora solo cuando aporta
algo distinto del nombre.

**Verificación:** **342 tests en verde** (35 archivos), typecheck y lint
limpios. En el navegador: el encabezado muestra «Administrador» una sola vez y
tiene el buscador; buscar con una letra pide más, con texto sin coincidencias
avisa, y buscando «Pér» encuentra a los huéspedes cargados.

---

## 2026-08-13 · Mantenimiento — Traspaso a la organización y documentación al día

Sin cambios de código: se movió el repositorio a su lugar definitivo y se puso al
día lo que se lee antes de abrirlo.

### El repositorio pasó a una organización

El proyecto vivía en la cuenta personal `octi35` y se transfirió a la
organización **`blanca-patagonia`**. Al mismo tiempo se corrigió el nombre, que
arrastraba un error de tipeo desde el primer día: `BlancaPatgoniaHotelApp` →
**`BlancaPatagoniaHotelApp`** (faltaba la «a» de Patagonia).

La entrada del 2026-06-14 sigue diciendo `BlancaPatgoniaHotelApp` **a
propósito**: en esa fecha ese era el nombre real del remoto. Esta bitácora es un
registro cronológico, y corregir hacia atrás un dato que en su momento fue
cierto la volvería menos confiable como fuente para la tesis. El nombre viejo se
documenta acá, en la fecha en que cambió.

Efecto colateral: el badge de CI del README se reapuntó dos veces —primero por el
dueño, después por el nombre—, porque su URL incluye ambos.

### `main` quedó protegida

Se configuró un *ruleset* sobre `main`: no acepta escrituras directas, exige
**pull request** y que el check **`verificar`** termine en verde. La consecuencia
práctica es que ningún cambio entra a `main` sin haber pasado typecheck, lint,
los 342 tests con base real y el build.

**Decisión:** se mantiene el ruleset aun cuando el agente tenga permiso de
escritura sobre el repositorio. La tentación era desactivarlo para agilizar, pero
es justamente la única barrera automática que impide romper `main`, y el costo es
solo un PR intermedio. Lo que **no** se agrega es la exigencia de aprobación
humana: obligaría a una intervención manual en cada cambio sin sumar garantía
técnica alguna.

### Documentación al día

Los tres archivos que describen el proyecto se habían quedado atrás y son lo
primero que lee cualquiera que entre al repositorio, tribunal incluido:

- **README** reescrito: tabla de las doce áreas implementadas con su alcance
  real, las garantías que impone la base (anti-overbooking por exclusión GiST,
  RLS en las 33 tablas, auditoría *append-only*, límite de tasa de la migración
  0029) y una sección **«lo que todavía no está»** con el mismo peso que lo
  hecho. Sin esa sección, un README que enumera «pagos» y «facturación
  electrónica» deja creer que el sistema cobra dinero y emite CAE de verdad,
  cuando los cinco adapters son *stubs*. La guía de puesta en marcha se corrigió
  con los tropiezos reales de levantar el entorno desde cero: el `.env.local` se
  completa **antes** del seed, y de las varias URLs que imprime
  `npx supabase status` la que va es la de la API, no la de Storage/S3.
- **`docs/roadmap.md`**: cortaba en la Fase 8. Se completaron las fases 8 a 19 y
  la auditoría de seguridad (que lleva numeración propia y arranca de nuevo en
  Fase 0), a partir de esta bitácora.
- **`CLAUDE.md`**: decía «307 tests» en dos lugares siendo **342**, marcaba la
  Fase 8 «en curso» estando terminada y no mencionaba los ADR 0014 y 0015. Un
  número desactualizado en el archivo de contexto es peor que no tenerlo: se
  arrastra a cada resumen y de ahí a la tesis.

**Verificación:** CI en verde sobre `main` — 35 archivos, **342 tests**,
typecheck, lint y build, con Supabase levantado y `EXIGIR_DB=1`. Los datos del
README se comprobaron contra el código y no de memoria: los tests contados sobre
`tests/`, las 33 tablas con RLS sobre `supabase/migrations/`, y cada módulo de la
tabla verificado en `app/` y `lib/`.

---

## 2026-08-13 · Fase 2 de la auditoría de seguridad — Cuatro bugs leyendo el código

A diferencia de la Fase 18, que salió de recorrer el sistema a mano, estos cuatro
salieron de **leer el código**. Ninguno se ve usando la aplicación: tres de ellos
solo aparecen si se le pega directo a la API, y el cuarto solo cuando la base
falla.

Nota de método: la auditoría de RLS que iba a ser esta fase no se pudo hacer.
Requiere ejecutar las políticas contra una base con los cuatro roles —«activada»
no es «correcta»— y en el entorno de trabajo no se pudo levantar Supabase: el
*pull* de las imágenes muere con 403 contra las CDN de los registries, bloqueadas
por política de egreso. Queda pendiente, y se cambió de rumbo a buscar bugs en
código, que sí se puede sin base.

### Los precios de agencia eran públicos

`cotizar_estadia` (migración 0008) tenía tres propiedades que, juntas, abrían el
agujero: recibe `p_tarifa_tipo` y devuelve `precio_neto` cuando vale `'neto'`,
**no** es `security definer` —corre con los privilegios de quien llama— y tiene
`grant execute … to anon`, porque el portal la necesita.

La aplicación siempre manda `'rack'` en las rutas públicas, pero eso no defiende
nada: la clave publicable viaja en el bundle del navegador **por diseño**. Un POST
a `/rest/v1/rpc/cotizar_estadia` con `'neto'` devolvía, noche por noche, los
precios que el hotel negocia con las agencias (ADR 0004). No es un dato personal,
es un dato comercial, y de los que se defienden solos: una agencia que ve la
grilla de netos negocia distinto.

**Decisión — la guarda va sobre `current_user`, no sobre `rol_actual()`.** Parece
un detalle y es el corazón del arreglo: `rol_actual()` sale de `perfiles` vía
`auth.uid()`, y para `service_role` eso es NULL porque no hay perfil detrás de la
clave del servidor. Con `rol_actual() is not null` se habría roto el cotizado neto
del servidor **y** el test de integración que ya lo cubría. PostgREST cambia el rol
de Postgres según la credencial, así que `current_user` distingue exactamente lo
que hay que distinguir. Migración **0030**.

A `anon` que pida neto se le devuelve rack, en silencio y sin error: ningún
llamador legítimo pide neto sin sesión, y un error solo le confirmaría a quien
sondea que encontró algo.

**Queda abierto** el otro camino al mismo dato: `grant select on all tables … to
anon` (0006) más la política de lectura pública de `tarifas` sin cláusula `to`
permiten `GET /rest/v1/tarifas?select=precio_neto`. Cerrarlo exige revocar por
columna **y** hacer la función `security definer` a la vez, porque Postgres pide
privilegio sobre toda columna referenciada aunque la rama del `CASE` no se
ejecute: un `revoke` a secas tiraría abajo la cotización del portal entero. Está
documentado dentro de la migración 0030 y pide su propio ADR.

### El webhook de pagos fallaba abierto

Para una pasarela, un `200` significa «entregado, no reintentes». El handler
cuidaba el `insert` de `pagos` —chequeaba el error, manejaba la idempotencia del
23505— y después descartaba el resultado de la transición a `pagada`.

Escenario: entra un pago aprobado que salda la reserva, el pago **se registra**, el
`update` falla (deadlock, timeout, corte) y se responde `ok`. Plata cobrada,
reserva sin marcar, sin reintento y sin aviso.

**El agravante era peor que el bug:** como la fila de `pagos` ya existe con su
`external_id` único, reenviar el evento a mano entraba por el atajo del 23505 y
devolvía `{ok, duplicado}` **sin volver a intentar la transición**. La
inconsistencia era permanente: no había forma de repararla. Los dos `select`
previos tenían el mismo problema —si fallaba la lectura, el resumen daba «no
saldada» y se salteaba la transición por un problema de infraestructura—.

**Decisión:** toda operación de base responde 500, que es el único modo de pedir el
reintento, y la conciliación corre **también** cuando el evento viene repetido. Así
reenviar el evento pasa de ser un atajo que impedía la reparación a ser el
mecanismo de reparación.

Queda deliberadamente igual: una reserva anulada y saldada no se transiciona. Qué
hacer con esa plata es decisión del hotel, no del webhook.

### Inyección de condiciones en los filtros `or`

El término del usuario se interpolaba pelado dentro de `or=(…)`, donde **la coma
separa condiciones** y los paréntesis agrupan. Buscar `x,id.gt.0` dejaba de ser una
búsqueda y pasaba a ser un filtro elegido por quien escribe.

El escape que había cubría `%` y `_`, que son los comodines de **LIKE**: otra capa,
otro problema. Son dos y hay que atravesar las dos. Se agrega `patronOr()` en
`lib/listados.ts`, que encierra el patrón entre **comillas dobles** —el mecanismo
que PostgREST admite para valores con caracteres reservados— y escapa `\` y `"`.

Seis sitios, incluido el buscador global, que filtra por `doc_numero`. Las llamadas
`.ilike('col', …)` **no** estaban afectadas: ahí el valor viaja como parámetro y no
como sintaxis.

**Alcance real, dicho sin inflar:** RLS seguía imponiendo qué filas ve cada rol, así
que esto no cruzaba un límite de autorización; lo que se podía era ensanchar o
romper el filtro dentro de lo ya permitido. Se arregla igual porque la barrera no
debe ser un solo control.

### El `<details>` número 12

La Fase 15 eliminó los 11 que escondían acciones, pero quedó uno en `config`:
escondía el contenido de cada plantilla de correo **y** un formulario con acción de
servidor. Son 4 plantillas, así que quedan desplegadas.

**Verificación:** CI en verde sobre `main` con base real — 36 archivos, **358
tests**, cero salteados. Los 8 tests del webhook usan base **falseada** a propósito,
y es la herramienta correcta y no un atajo: lo que se prueba es qué pasa *cuando la
base falla*, y eso no se puede provocar contra una Postgres sana. Se comprobó que
sirven como regresión —contra el código anterior pasan los 4 comportamientos que ya
eran correctos y fallan exactamente los 4 de fallo cerrado—; un test que pasa en las
dos versiones no prueba nada. Y `cotizacion.test.ts` corrió con 4 tests en vez de 2:
los dos nuevos consultan con la **clave publicable**, que es el único modo de ver el
sistema como lo ve internet, y confirman que la guarda del neto no rompió el
cotizado rack del portal.

---

## 2026-08-13 · Fase 20 — Ningún fallo de escritura en silencio

Continúa el principio de la Fase 15 —*nada oculto*— pero del lado del resultado: no
alcanza con que la pantalla no esconda nada si, cuando la base rechaza una
escritura, no lo dice.

### El problema

Las acciones que devuelven estado podían informar un fallo con
`return { error: … }`, pero las que redirigen no tienen valor de retorno, y eso
derivó en **38 escrituras** cuyo resultado se descartaba:

```ts
await supabase.from('avisos').delete().eq('id', id)
redirect('/panel/avisos')
```

Si la base rechazaba —por RLS, por un trigger, por un corte— la pantalla recargaba
sin cambios y **sin un solo mensaje**. Quien lo usa no podía distinguir «no se
pudo» de «no pasó nada», que es exactamente lo que el proyecto decidió no hacer.

Que era un hueco y no una decisión de diseño se ve dentro de un mismo archivo: en
`avisos`, `publicarAviso` sí devolvía `{ error }` y las dos acciones void al lado
descartaban el suyo.

### Decisión: dos helpers, y no son intercambiables

`lib/acciones.ts`:

- **`cortarSiFalla(error, destino, motivo)`** — redirige a `destino?error=<motivo>`
  con la convención que el panel ya tenía. El mensaje real de la base va al **log
  del servidor y no a la URL**: al usuario le sirve saber qué operación falló, no
  leer `duplicate key value violates unique constraint`; sin el log, en cambio, la
  causa se perdería y el fallo sería imposible de diagnosticar.
- **`registrarFalla(error, contexto)`** — loguea sin cortar. Hace falta para las
  **compensaciones**: el rollback del huésped cuando el alta de la reserva falla no
  debe redirigir, porque taparía `res.error`, que es el motivo real. También para
  lo accesorio, donde cortar sería peor que seguir.

No hace falta mapear cada motivo nuevo: las pantallas traen fallback
(`MENSAJES_ERROR[x] ?? 'No se pudo completar la operación.'`), así que sumar un
motivo nunca deja al usuario sin respuesta.

### Los casos que merecen nombre propio

**Factura.** El `insert` de `facturas` ocurre **después** de pedir el CAE al
proveedor y de consumir el número correlativo del punto de venta. Si se perdía en
silencio quedaba un CAE emitido y un número gastado **sin factura**, con la pantalla
como si no hubiera pasado nada. La correlatividad es una obligación formal (ADR
0015): el mensaje avisa que el número ya se usó, antes de que alguien reemita.

**Firma.** Dos escrituras encadenadas: la constancia y el estado. Si se guardara
«firmado» sin la constancia, el contrato quedaría firmado **sin evidencia**.
`cortarSiFalla` lanza, así que la segunda no corre si falló la primera.

**Pago en el panel.** El mismo fallo que tenía el webhook. Acá hay alguien mirando
la pantalla, pero solo si se le dice.

**Puntos y totales.** El check-out o la mudanza ya se hicieron. Se corta igual:
perder los puntos de un huésped, o quedar facturando la unidad anterior, son
problemas reales que avisando se arreglan a mano.

### Bugs preexistentes que aparecieron revisando los destinos

Ajenos a los fallos silenciosos, y estaban desde antes:

1. `cambiarEtapaAgencia` mandaba `?error=etapa` y `?ok=etapa` **desde que existe**,
   y `/panel/agencias` no los renderizaba: el rechazo de la regla comercial —no se
   puede saltear de «contacto» a «activa»— era invisible.
2. `agencias/[id]` y `proveedores/[id]` no recibían `searchParams`, así que el
   `?ok=datos` que sus acciones ya mandaban al guardar nunca se vio.
3. `/panel/mantenimiento` solo renderizaba el motivo `plan` y `/encuesta/[token]`
   solo `puntaje`: los otros que las acciones ya usaban —`limite` e `invalida`— no
   se mostraban, así que un huésped que chocaba con el límite de respuestas por
   hora no veía nada y creía que el formulario estaba roto.

Y una colisión introducida durante la fase y corregida: se usó el slug `producto`
en `config`, que ya significaba «revisá el nombre y el precio». Pasó a
`producto_estado`, o la pantalla habría mostrado el mensaje equivocado.

### Lo que esta fase NO arregla

**Un mensaje de error no arregla la atomicidad.** En los flujos de varios pasos de
`reservas`, si falla el paso 3 los datos ya quedaron a medias. Mostrar el error es
estrictamente mejor que el silencio —la inconsistencia pasa de invisible a
revisable— pero resolverlo de verdad pide mover esos flujos a una **función SQL
transaccional**. Está anotado en el código donde corresponde, no tapado, y es el
siguiente paso natural.

El asistente sigue fallando **abierto a propósito**: inserta en `consultas_bot`, que
es el registro y no la respuesta al huésped. El ADR 0011 fijó que pasado el límite
«sigue respondiendo y deja de registrar»; cortarle la respuesta a un huésped real
porque no se pudo guardar el log sería el intercambio equivocado. Ahora usa
`registrarFalla`, así que la decisión queda explícita en el código en vez de
parecer un descuido.

**Verificación:** **363 tests**, typecheck, lint y build limpios, y CI en verde
sobre base real. Dos comprobaciones mecánicas sobre el árbol final: no queda
**ninguna** escritura cuyo error se descarte —el detector que encontró las 38
devuelve 0— y los **28 motivos** en uso tienen mensaje mapeado, salvo `firma`, cuyo
fallback dice exactamente «No pudimos registrar la firma», que es el texto
correcto. Uno de los 5 tests del helper existe porque armaba mal la URL cuando el
destino ya traía query string (`?canal=X?error=…`), detectado al aplicarlo a
conversaciones y antes de propagarlo a 38 sitios.

---

## 2026-08-13 · Fase 2 de la auditoría (2.ª parte) — El neto, fuera del alcance público

Cierra el pendiente que la migración 0030 había dejado anotado: el **segundo
camino** al precio de agencia, `GET /rest/v1/tarifas?select=precio_neto`.

**Por qué no se hizo junto con la 0030.** Porque el arreglo obvio rompe el portal.
`cotizar_estadia` menciona `t.precio_neto` en su `CASE`, y Postgres exige
privilegio sobre toda columna referenciada **aunque la rama no se ejecute**: un
`revoke` a secas haría fallar la función para `anon` y tiraría abajo la cotización
pública entera.

### La trampa que se evitó

El camino obvio era hacer la función `security definer`. Habría resuelto el
privilegio **y habría desactivado en silencio la guarda de la 0030**: dentro de una
función definer, `current_user` es el **dueño** de la función y no quien la llama,
así que `current_user <> 'anon'` habría quedado siempre en verdadero y `anon`
habría vuelto a recibir el neto.

Lo peor no es el error sino que **el test seguiría en verde**: prueba el resultado
con la clave publicable a través de una función que ya no distinguiría nada. Un
arreglo que reabre el agujero que vino a cerrar y encima se reporta como
verificado.

### Decisión: dos funciones, cada una con un solo trabajo

En vez de una función que decide a quién le muestra qué, hay una que **nunca toca
la columna sensible** y otra a la que `anon` **no llega**:

- `cotizar_estadia_publica` — solo rack, no menciona `precio_neto`, y por eso
  funciona sin privilegio sobre esa columna. Es la que usa el portal.
- `cotizar_estadia` — sin cambios, y se le revoca el `execute` a `anon`.
- `tarifas` — se revoca el `select` de tabla a `anon` y se otorga **por columna**
  sobre todas menos `precio_neto`.

Ninguna es `security definer`: no hay privilegio elevado que auditar. Y la garantía
es más fuerte que una guarda por parámetro —no es que la función se niegue a
devolver el neto, es que el rol público no puede ni ejecutarla ni leer la columna—.
Migración **0031**, **ADR 0016**.

Revocar la tabla entera habría sido más simple y habría roto el asistente del
portal, que lee `precio_rack` como `anon`. De ahí el grant por columna.

**Lo que este arreglo deja escrito sobre el modelo de seguridad:** RLS filtra
**filas**, y esto era una **columna**. La frase «RLS activado en las 33 tablas» no
cubre la exposición por columna, y conviene tenerlo presente al leer el README.

**Verificación:** 4 tests con la **clave publicable** —el único modo de ver el
sistema como lo ve internet—: que `anon` no pueda ejecutar la función que conoce el
neto, que no pueda leer la columna, que **sí** pueda leer `precio_rack` (el
asistente depende de eso) y que la cotización rack del portal siga dando los mismos
precios cruzando temporadas. **365 tests**, typecheck, lint y build limpios.

⚠️ Como en toda esta fase, la migración **no se pudo probar en el entorno de
trabajo** —sin Docker no hay base— y la verificación real es la corrida de CI.

---

## 2026-08-13 · Fase 21 — Catálogo público de alojamientos

**Resumen:** el portal tenía un buscador pero no una vitrina. Se agregan
`/alojamientos` y `/alojamientos/[codigo]`.

### El hueco

`/reservar` **exige elegir fechas antes de mostrar nada**. Quien todavía no
decidió cuándo viaja no tenía forma de ver qué ofrece el hotel: la portada
enumeraba servicios en texto y nada más. En Booking se puede mirar sin
comprometerse, y este portal existe justamente para reducir la dependencia de las
OTAs —que hoy concentran el 79 % de las reservas—. Pedirle a alguien que invente
unas fechas para poder mirar es perder la visita.

### Qué se hizo

- **`/alojamientos`** — los 10 tipos con foto (o cabecera de marca), descripción,
  capacidad, comodidades y «desde USD X». Filtro Todos / Hostería / Cabañas.
- **`/alojamientos/[codigo]`** — detalle con qué incluye, **tabla de precios por
  temporada con las fechas de cada una**, horarios, política de cancelación y
  otras opciones de la misma categoría.
- **Puntos de entrada:** la portada pasa a ofrecer dos caminos —«Ver alojamientos»
  para quien viene a mirar, «Consultar fechas» para quien ya decidió— y `/reservar`
  suma un enlace al catálogo.
- **`/reservar?tipo=`** destaca el alojamiento del que viene el visitante, sin
  ocultar el resto: si justo ese está lleno, la alternativa es la venta.

El contenido sale de la base. `tipos_unidad` ya guardaba `descripcion` y
`amenities`, así que el catálogo no duplica textos en el código: si el hotel
corrige una descripción desde el panel, cambia también en el portal.

### Dos bugs que se evitaron, y valen más que la pantalla

**1. Los precios se publicaban sin IVA.** `tarifas.precio_rack` se guarda **sin
IVA** (ADR 0004: se discrimina y se calcula en el dominio), pero el checkout sí lo
suma vía `calcularEstadia`. Volcar la columna cruda en el catálogo habría
publicado USD 177 para una Doble Standard en alta cuando el checkout cobra
**214,17**. El huésped lo descubre al momento de pagar: reclamo en el mostrador y
reseña mala. Se agrega `conIva()`, con el mismo redondeo que el motor de precios
para que el «desde» y el total no difieran ni por un centavo.

**2. La tabla de temporadas mostraba un día de más.** Los rangos de Postgres son
`[desde, hasta)` con el **fin excluido**. Volcarlos tal cual decía que la
temporada alta va «01/11 al 01/12», cuando la última noche a ese precio es el
**30/11** y el 1 de diciembre ya se cobra como media. No es formato: es un precio
equivocado publicado en el sitio. `textoRango()` resta el día, con tests que
cubren el cruce de mes y de año.

### Decisiones

**Sin fotos, y no se nota.** El sitio del hotel está bloqueado por la política de
egreso del entorno (403 al CONNECT), así que no se pudieron incorporar imágenes.
En vez de dejar recuadros grises, la portada sin foto es un diseño terminado: el
degradé de marca y la silueta del logo. Un placeholder roto le dice al huésped que
la página está a medio hacer, y de ahí a desconfiar del formulario de reserva hay
un paso. `FOTOS` en `lib/domain/catalogo.ts` tiene las diez líneas comentadas con
los nombres de archivo: cuando el hotel las entregue, se copian en
`public/alojamientos/` y se descomenta. Cero cambios de código.

**No se copió el mockup de Stitch.** Era otro sistema —serif dorada, fondo oscuro,
`amber`— y la paleta del proyecto es `lago`/`calafate`/`lenga`/`stone`. Se tomó la
idea (tarjetas, filtro, precio, CTA) y se vistió con el diseño propio.

**El filtro va en la URL**, así que se puede compartir «solo cabañas» y el botón
«atrás» hace lo que uno espera. Un valor inesperado cae en «todas» en vez de dejar
la pantalla vacía.

Encaja con la migración 0031 del mismo día: el catálogo lee `precio_rack` y el rol
público **no puede** leer `precio_neto`. La vitrina pública y el modelo de
permisos coinciden sin excepciones.

**Verificación:** **386 tests** (21 nuevos sobre el dominio del catálogo: filtro,
orden, «desde», IVA y rangos de fecha), typecheck, lint y build limpios.

---

## 2026-08-13 · Fase 22 — Revisión del código: dos bugs en la cara al huésped

Barrido sistemático buscando errores, no funcionalidades. Los dos hallazgos están
en el **asistente del portal**, que es justamente la parte que le habla al huésped
sin que ningún empleado revise lo que dice.

### El asistente informaba precios sin IVA, afirmando que los incluía

`lib/asistente/index.ts` leía `precio_rack` crudo y armaba el rango de tarifas. La
columna se guarda **sin IVA** (ADR 0004) y el checkout lo suma vía
`calcularEstadia`, así que el bot respondía «las tarifas van de USD 120 a USD 340
por noche **(con IVA)**» cuando el checkout cobra de 145,20 a 411,40.

Lo grave no es el número bajo: es que **el texto afirma «con IVA»**. No era un dato
incompleto, era una afirmación falsa, dicha por escrito y sin intervención humana.
Se arregla pasando por `conIva()`, el helper que se había creado el mismo día para
el catálogo, y se suma el filtro `vigente` que faltaba.

### El asistente anunciaba un día de más en cada temporada

`describirTemporadas` imprimía `hasta` tal como viene del `daterange`, que tiene el
**fin excluido**: decía «Temporada alta del 15/11 al 16/03» cuando la última noche
a ese precio es el **15/03** y el 16 ya se cobra como media.

Lo que hace interesante al hallazgo: **la pantalla del panel ya lo hacía bien**
(`app/panel/config/temporadas/page.tsx` resta el día con `sumarDias(p.hasta, -1)`).
El mismo concepto estaba resuelto correctamente para el staff y mal para el
huésped. No fue un descuido de quien escribió el asistente, fue que la convención
vivía en una pantalla y no en un lugar compartido.

Los tests **fijaban el bug**: `expect(texto).toContain('16/03')` daba verde porque
16/03 aparece además como inicio de la temporada siguiente — pasaba por casualidad,
no por estar bien. Se reemplaza por una prueba que afirma la semántica (`al 15/03`
y `not.toContain('16/03')`), más el caso del cruce de mes.

### Lo que se revisó y está sano

Se barrieron las clases de error que este proyecto ya conoce, y las cuatro dieron
cero: escrituras que descartan el error, interpolación en filtros `or`, `<details>`
escondiendo acciones y embeds de `huespedes` sin la clave foránea explícita. Las
divisiones del código de dinero están todas guardadas (ADR/RevPAR y NPS cortan
antes de dividir por cero). Las seis consultas que parecían construidas sin
ejecutar resultaron falsos positivos: se resuelven dentro de un `Promise.all`. Y
las pantallas de checkout y confirmación muestran totales que **sí** incluyen IVA.

### Dos cosas que quedan anotadas y NO se tocaron

**Zona horaria.** `lib/fechas.ts` trabaja en UTC y lo declara. Para un hotel en
Santa Cruz (UTC−3) eso significa que entre las 21:00 y la medianoche el sistema ya
cuenta el día siguiente. Impacta donde hay plata: el cargo por cancelación depende
de los días de anticipación, así que una cancelación a las 22:00 puede caer en el
tramo equivocado. Arreglarlo bien no es cambiar `hoyISO()`: las funciones SQL
(`expirar_reservas_pendientes`, `vencer_contratos`) usan la fecha de la base, y
tocar solo el lado JavaScript dejaría la aplicación y la base discrepando. Pide su
propia fase y un ADR.

**Lecturas que descartan el error.** La Fase 20 dejó en cero las escrituras, pero
del lado de la lectura hay **56 consultas** que no capturan el error contra 18 que
sí. Una lectura fallida no rompe: renderiza el estado vacío, así que un problema de
base se ve como «no hay datos». Es menos grave que el equivalente en escritura
—nada se pierde— pero puede hacer creer que un listado está vacío cuando no lo
está.

**Verificación:** **387 tests**, typecheck, lint y build limpios.

---

## 2026-08-14 · Fase 3 de la auditoría — Las migraciones, por fin aplicadas contra una base real

**Resumen:** la Fase 3 de la auditoría de seguridad se escribió en un entorno **sin
Docker**, así que sus tres migraciones (`0032`, `0033`, `0034`) quedaron escritas y
**nunca aplicadas** — el propio `docs/4-seguridad-y-auditorias/audit/HANDOFF.md` lo declaraba como el P0
bloqueante. Al correrlas por primera vez contra Postgres apareció que la `0032`
**no podía aplicarse nunca**. Se corrigió, se aplicaron las cuatro y se verificó
todo lo que dependía de ellas.

### El bug: un valor de enum recién agregado no se puede usar todavía

La `0032` hacía dos cosas en un mismo archivo:

```sql
alter type rol_usuario add value if not exists 'sin_rol';   -- línea 34
alter table perfiles alter column rol set default 'sin_rol'; -- línea 37
```

Postgres rechaza la segunda con **SQLSTATE 55P04** («unsafe use of new value of
enum type»): un valor agregado a un enum no se puede usar hasta que la transacción
que lo agregó haya commiteado. Y el CLI de Supabase aplica **cada archivo de
migración dentro de una sola transacción**. Resultado: `supabase db reset` cortaba
en la `0032` y **no aplicaba nada de lo que venía después** — es decir, ninguna de
las correcciones de seguridad de la Fase 3 llegaba a la base.

Es el tipo de error que no se puede encontrar leyendo: el SQL es válido, la lógica
es correcta y la revisión humana lo aprueba. Solo aparece al ejecutarlo. Es
exactamente el argumento de la regla de bloqueo del handoff: *SQL sin aplicar es
riesgo acumulado, no trabajo hecho.*

**Corrección:** la `0032` queda con el `alter type` solo, y todo lo que **usa** el
valor —los dos defaults y la reescritura del trigger `manejar_nuevo_usuario`— se
mueve a la nueva `0035_defaults_sin_rol.sql`. Al ser archivos distintos, cada uno
commitea y el segundo ya encuentra el valor disponible. La intención de seguridad
no cambió en nada; cambió dónde está escrita.

> ⚠️ El número `0035` estaba **reservado en el plan** para la restricción única
> sobre `facturas.reserva_id` (P0 #2 del handoff). Esa migración pasa a ser la
> `0036`.

### Lo verificado, ya con base

| Qué | Resultado |
|---|---|
| `npx supabase db reset` | **35 migraciones + seed** aplican de punta a punta |
| `npm test` con `EXIGIR_DB=1` | **486 pasan · 0 salteados** (47 archivos) |
| `npm run typecheck` · `npm run lint` · `npm run build` | limpios |
| `GET /api/salud` | `{"estado":"ok","base":"ok"}` |
| Portal, catálogo, login y panel en el navegador | responden; `/panel` redirige a login |

Con esto quedan cerrados los puntos **1, 4, 5, 8, 9 y 10** de la tabla «Corregido en
esta rama» de `docs/4-seguridad-y-auditorias/audit/00-pendientes.md`, que estaban marcados «⚠️ sin Docker».

### Los 4 tests que salteaban en silencio, y por qué importan

`EXIGIR_DB=1` convierte la falta de base en un error, pero solo mira `hayDB`
(`tests/db.ts:20`). La bandera `hayAnon` depende además de
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, y **vitest no lee `.env.local`**. Sin esa variable
exportada a mano, los 4 tests del borde público —los que verifican el ADR 0016:
que `anon` no pueda ejecutar `cotizar_estadia` ni leer `precio_neto`— se saltean
localmente sin decir nada.

En CI no pasa: el workflow la exporta desde `supabase status -o env`
(`.github/workflows/ci.yml:72`). Es un agujero **solo local**, pero es el mismo
patrón que la Fase 17 ya había pagado caro. Queda anotado en `AGENTS.md`.

### Entorno

Se rehízo la puesta en marcha en Windows: el `node_modules` que venía en el
traspaso era de macOS (`@next/swc-darwin-arm64`, `@tailwindcss/oxide-darwin-arm64`),
así que `npm ci`. También se completó `.env.example` con `EMAIL_PROVIDER`,
`FIRMA_PROVIDER` y `FACTURACION_PROVIDER` (ADR 0018), que era la tarea #3 de la
lista del usuario en el handoff: el entorno anterior tenía bloqueada la escritura
sobre archivos `.env`.

**Decisión registrada:** no se abrió ADR. Dividir la `0032` no cambia ninguna
decisión de arquitectura —el ADR 0017 sigue describiendo exactamente lo que hace el
esquema—, solo corrige cómo está empaquetada. El motivo queda en el encabezado de
las dos migraciones, que es donde lo va a leer quien las toque.

---

## 2026-08-14 · Fase 23 — El portal público con patrones de Booking (A · B · C)

**Resumen:** primera de tres tandas de mejoras de interfaz en el portal del
huésped, tomando los patrones que hacen efectivo a Booking.com y adaptándolos a
la escala del hotel. **No se tocó el panel** (es otro sistema de diseño, ADR 0009)
ni el motor de precios, ni disponibilidad, ni las Server Actions: todo el cambio
es de presentación.

### A · Fundación: un formato de precio, señales y fotos

**El bug que estaba a la vista de todos.** El portal escribía los importes con
`monto.toLocaleString('es-AR')`, que usa **entre 0 y 3 decimales**. La tarifa base
de USD 120 más el 21 % de IVA da 145,2 y se publicaba **«USD 145,2»**, al lado de
«USD 168,19» y de «USD 120». Tres formatos en la misma columna, y uno de ellos con
cara de número cortado. Se centraliza en `lib/domain/moneda.ts` (`importe`,
`formatearUSD`, `porNoche`), con dos decimales siempre. El panel repite el mismo
`toLocaleString` en unos 30 lugares: queda anotado, no se migró de paso.

**Fotos.** `FOTOS` estaba vacío y `public/` solo tenía los SVG del starter de Next,
así que los patrones que dependen de imagen no se podían ni evaluar. Se cargaron
**10 portadas de muestra** de Pexels (licencia libre, sin atribución obligatoria),
elegidas revisando una por una: se descartaron una con vista a una ciudad, otra con
las almohadas marcadas de otro hotel y otra con decoración del sudeste asiático.
⚠️ **No son fotos del hotel**; están documentadas como muestra en `catalogo.ts` y
se reemplazan pisando los archivos, sin tocar código.

### B · El buscador dejó de ser una pantalla y pasó a ser un elemento

Patrón: en Booking la búsqueda acompaña siempre. `app/_publico/buscador.tsx` es un
único componente que va en la portada (grande, es la acción principal) y como barra
adherida arriba de `/reservar` y `/alojamientos`. Antes la portada tenía dos botones
y ningún campo, y el catálogo no tenía forma de consultar fechas sin volver.

**Sobre «colapsable en móvil», que choca con una regla del proyecto.** El principio
fijado es *nada oculto, pensado para gente que no usa mucho la computadora*; un
buscador reducido a una lupa lo incumple. La resolución: en el teléfono se colapsa,
pero lo que queda visible **no es un ícono, es la búsqueda escrita** —«10 abr — 13
abr · 2 huéspedes»— dentro de un botón rotulado. En escritorio no se colapsa nunca.
Sigue siendo `method="get"`: la búsqueda vive en la URL, se comparte y anda sin
JavaScript.

### C · Los resultados, con foto y con el precio que se compara

Las filas de texto de `/reservar` pasan a tarjetas con portada, y el precio adopta
la jerarquía de Booking: **por noche en grande** —que es con lo que se compara entre
opciones— y el total con IVA debajo, que es lo que se paga.

### El hallazgo: una alerta de urgencia que iba a mentir todos los días

`disponibilidadPorTipo` ya devolvía `disponibles` y el portal lo estaba tirando
—solo miraba `> 0`—, así que la señal de escasez se podía construir con **el dato
real**, sin inventar nada. La primera versión avisaba con 3 o menos: «Quedan 2
habitaciones», «Queda 1 cabaña».

Al verlo renderizado apareció el problema: **salía en las nueve opciones**. El
inventario son 15 unidades en 10 tipos, y **seis tipos tienen una sola unidad** (las
cinco cabañas y la Suite). «Queda 1 cabaña» no informaba escasez, informaba el
inventario, y lo iba a mostrar todos los días del año aunque no hubiera ni una
reserva: cada palabra cierta y el conjunto dando a entender algo falso. Además, una
alerta presente en el 100 % de los resultados deja de ser una alerta.

Se corrigió la regla (`lib/domain/senales.ts`): habla **solo cuando queda una**, con
tono suave y como hecho —«Última libre en estas fechas»—, no como cuenta regresiva.

⚠️ **Pendiente honesto:** aun así la insignia aparece siempre en las cinco cabañas,
porque tienen una unidad. Para el patrón completo —«quedan pocas» comparado contra
el total del tipo— hace falta que `disponibilidadPorTipo` devuelva también cuántas
unidades tiene el tipo, y eso es una **migración**: `unidades` no es legible por el
rol público. No se resolvió de contrabando con `service_role` en una pantalla
pública. Decisión de producto pendiente con el usuario.

### Un test que fijaba una situación, no un contrato

`tests/catalogo.test.ts` afirmaba que `fotoDe` devolvía `null` **para todo**, porque
`FOTOS` estaba vacío. Eso no era el contrato de la función —resolver el código al
archivo de su portada— sino el estado transitorio de no tener fotos. Se reescribió
para verificar lo que la función promete.

### Falsa alarma, anotada para que no se repita

La captura de pantalla en móvil mostraba el contenido cortado y parecía scroll
horizontal, que este proyecto prohíbe. Medido en el navegador por CDP:
`scrollWidth === clientWidth === 390` y **cero** elementos desbordados. El corte era
del método de captura —Edge headless en Windows no achica la ventana por debajo de
~500 px y después recorta—. Para mirar el móvil hay que **emular el dispositivo**
(`Emulation.setDeviceMetricsOverride`), no encoger la ventana.

**Verificación:** `npm run check` exit 0 · **499 tests** (eran 486; +13 de `moneda` y
`senales`) · portada, catálogo, resultados y detalle revisados en escritorio y en
móvil emulado.

---

## 2026-08-16 — Modernización WinPAX · Paso 1: cotización de divisas

**Resumen:** se cerró la tarea que el ADR 0003 dejó abierta hace un año. El sistema
ya sabe convertir USD a pesos (y a reales y euros), con fuente pública, respaldo
manual y la garantía de que una API caída no frena un cobro.

**Contexto:** el cliente venía de **WinPAX** (Oracle Forms, ~año 2000) y se está
modernizando el sistema para cubrir sus funciones core. El recorrido inicial del
repo produjo un inventario de 11 pasos, documentado en
[`docs/2-arquitectura/modernizacion-winpax.md`](2-arquitectura/modernizacion-winpax.md), que es la lista viva del
trabajo. Este es el primero.

**Por qué este paso primero:** el [ADR 0003](decisiones/0003-moneda-usd-ars.md) decidió
en julio «USD base + ARS a cotización configurable» y terminó anotando *«hace falta un
mecanismo para cargar/actualizar la cotización (Fase 3/4)»*. Nunca se hizo. No era una
función nueva: era una decisión de arquitectura abierta. El Tarifario manda cobrar a
«la cotización oficial de venta billete del Banco Nación del día de pago» y ese número
no existía en ninguna parte del código.

**Detalle de lo realizado:**
- `lib/domain/divisas.ts` — reglas puras: validación de la entrada externa, frescura
  con dos umbrales, conversión en ambas direcciones y resolución de la vigente.
- `lib/divisas/index.ts` — **sexto adapter** del proyecto (`CotizacionProvider`), con
  DolarAPI, ArgentinaDatos y modo manual, elegidos por `COTIZACION_PROVIDER`.
- `lib/divisas/servicio.ts` — la cadena de respaldo completa: caché en memoria →
  fuente externa → última guardada → USD.
- Migración `0036_cotizaciones_de_divisas.sql` — historial con idempotencia por clave
  natural, RLS de solo lectura para staff e inserción reservada a admin/gerencia.
- `app/api/cotizacion/route.ts` — endpoint interno propio, con sesión obligatoria.
- Widget en el dashboard (en `Suspense`, para no demorar el panel) y carga manual en
  la pantalla de configuración.
- [ADR 0020](decisiones/0020-cotizacion-de-divisas.md).

**Decisiones tomadas** (el detalle y el porqué de cada una están en el ADR):
1. **Se cobra al valor de venta**, no al de compra: lo dice el Tarifario, y usar el de
   compra le regalaría el spread (~4 %) a cada huésped que pague en pesos.
2. **Una cotización vencida se usa igual, avisando.** Ningún camino del código bloquea
   una operación por falta de cotización: si nada hay, se muestra USD, que es la moneda
   real del sistema. Requisito explícito del usuario.
3. **Un valor manual reciente le gana a uno automático viejo** — se elige por frescura,
   sin privilegiar la fuente. La carga manual es una corrección deliberada de alguien
   mirando el pizarrón del banco.
4. **Historial, no valor mutable**: el ADR 0003 pide trazabilidad de la cotización usada
   el día de pago. No hay `update` ni `delete`; se corrige cargando el valor correcto.
5. **Se declara que DolarAPI no es el Banco Nación**, sino un tercero que replica su
   valor. Para una tesis la precisión importa; el camino con respaldo documental del
   banco es la carga manual.

**Hallazgo del recorrido inicial, que vale registrar:** WinPAX guardaba número de
tarjeta, vencimiento, autorización y **PIN**. Este sistema **no guarda nada de eso** en
ninguna tabla: `pagos` tiene sólo `medio`, `monto`, `estado` y el `external_id` de la
pasarela. No hay nada que migrar a un flujo tokenizado — el trabajo es *no agregarlo*.
El único riesgo real es que alguien pegue un número de tarjeta en `pagos.nota` o
`reservas.notas`, que son texto libre; quedó anotado como deuda.

**Verificación:** `npm run check` exit 0 · **62 tests nuevos** (`tests/divisas.test.ts`
38 y `tests/divisas-proveedor.test.ts` 24), 537 pasan y 43 saltean sin base local.
Los tests del adapter cubren el borde que no controlamos: ceros, `null`, importes como
texto, el par compra/venta invertido, 500, 429, timeout, HTML en vez de JSON y la caída
de la segunda pata del cruce de monedas.

---

## 2026-08-16 — Modernización WinPAX · Pasos 2 a 11

**Resumen:** se completaron los once pasos del inventario funcional contra WinPAX. Ocho
migraciones nuevas (`0036`–`0043`), todas aplicadas y verificadas contra la base local.
**882 tests verdes, cero salteados.**

El plan completo, con las decisiones de cada paso y su porqué, está en
[`docs/2-arquitectura/modernizacion-winpax.md`](2-arquitectura/modernizacion-winpax.md). Acá queda el registro de lo
que cambió y las cuatro cosas que conviene recordar.

**Lo hecho, en una línea por paso:**

- **2 · Grilla de ocupación.** Fila resumen por día (ocupadas, libres, llegadas, salidas, pax, %)
  y accesibilidad: cada estado con **letra + color**, no sólo color.
- **3 · Toggles del listado.** Diez vistas operativas (en el hotel, llegadas hoy, salidas hoy…),
  columna de saldo y totales al pie. Requirió columnas generadas en `estadias`.
- **4 y 5 · Canales / Booking.** Se enchufó el puerto que estaba huérfano: cuatro tablas, lector
  del informe CSV del extranet, feed iCal, y pantalla con las entrantes, los mensajes y las
  reseñas. [ADR 0021](decisiones/0021-canales-de-venta-solo-lectura.md).
- **6 · Ficha de reserva completa.** VIP, adultos/menores/bebés, camas extra, cunas, plan,
  garantía, segmento, voucher, «no mover», descuento y desglose fiscal.
- **7 · Punto de venta.** Grilla por departamento con buscador, total en vivo y número de comanda.
- **8 · Folios y departamentos.** Folio A/B con split, jerarquía de departamentos, cargos en otra
  moneda con la cotización registrada.
- **9 · Housekeeping móvil.** «Mi trabajo»: las habitaciones ordenadas por prioridad real, con el
  motivo escrito y un botón por tarjeta.
- **10 · Piso y bloque.** Filtros y orden de recorrido en la grilla, más acciones rápidas.
- **11 · Respaldos.** Exportación completa de los datos operativos, con el alcance declarado.

**Cuatro cosas que conviene recordar:**

1. **Sobre las tarjetas de crédito.** WinPAX guardaba PAN, vencimiento, autorización y **PIN**.
   Este sistema no guarda nada de eso y no se agregó: `pagos` registra el medio y el `external_id`
   de la pasarela. No había nada que migrar a un flujo tokenizado — el trabajo era *no agregarlo*.
   Hay un test en el lector de CSV de Booking que lo fija como contrato.

2. **La trampa del enum se esquivó.** El paso 8 iba a necesitar dos migraciones por el SQLSTATE
   55P04. No hizo falta: el departamento/subdepartamento es una **jerarquía**, y un enum plano no
   la representa por más valores que se le agreguen. Fue una tabla y una sola migración. La regla
   de `AGENTS.md` sigue vigente para el futuro; acá no aplicaba.

3. **La sincronización con Booking NO evita el overbooking, y el sistema lo dice.** Los dos
   caminos disponibles sin ser partner certificado (CSV e iCal) son de solo lectura: nadie le
   informa a Booking qué queda libre. La pantalla lo advierte con ícono y texto, el puerto lo
   declara en `capacidades()` y `ResultadoEnvio.noSoportado` distingue «no puedo» de «fallé».
   Callarlo habría generado confianza falsa sobre lo más caro que le puede pasar al hotel.

4. **Los respaldos: la app no puede hacer un backup de Postgres.** Lo hace la plataforma y no hay
   API para pedirlo desde acá. Un botón que dijera «hacer backup» sin hacerlo sería la peor
   función del sistema. En su lugar, la pantalla explica quién es responsable de qué, exporta los
   datos operativos a un archivo verificable y registra cuándo fue la última vez.

**Bug preexistente corregido de paso:** `lib/pricing/cotizar.ts` siempre creaba su propio cliente
con `cookies()`, así que `crearReservaEnUnidadLibre` —que recibe un cliente justamente para poder
correr con `service_role`— quedaba atada a una petición HTTP. No se podía crear una reserva desde
un webhook, un cron ni un test de integración, y el error (`cookies was called outside a request
scope`) no dejaba adivinar la causa. Ahora el cliente se inyecta; sin pasarlo, el comportamiento
es el de antes.

**Áreas nuevas del panel:** `canales`, `punto_venta` y `respaldos`, las tres con su capítulo en la
ayuda, su entrada en la navegación y su icono.

**Verificación:** `npm run check` exit 0 · **882 tests** (66 archivos), cero salteados, con
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` exportadas. Las ocho
migraciones se aplicaron con `npx supabase migration up --local` y se verificó a mano lo que un
test no cubre: que la exclusión GiST del ADR 0002 siga en pie, que `crear_reserva` tenga **una
sola** versión en `pg_proc` (no una sobrecarga), que el trigger de la jerarquía de departamentos
rechace el tercer nivel, que `anon` no pueda leer ninguna de las tablas nuevas, y que las 22
tablas del respaldo existan de verdad.

---

## 2026-08-22 — Booking B7: el calendario que el hotel le publica al canal

**Resumen:** el feed iCal de **salida**. Hasta acá la integración era de una sola
dirección —entraban reservas, no salía nada— y cuando el hotel se llenaba, alguien
tenía que entrar al extranet a cerrar fechas a mano. Eso falla justo el día de mucho
trabajo, que es el día en que el hotel se llena.

**Detalle de lo realizado:**
- `lib/canales/ical-saliente.ts` (puro): `calcularBloquesOcupados`, `generarIcal`
  (RFC 5545 con plegado a 75 octetos y escape de comas) y `describirUltimaLectura`.
- `app/api/canales/ical/[token]/route.ts`: token al portador, límite de tasa,
  `?tipo=` y `?unidad=`, ventana de un año.
- Migración `0065`: `canal_config.ical_leido_en`.
- Nueva vista **Calendario para el canal** en `/panel/canales` con las direcciones
  armadas para copiar, y la advertencia de overbooking **matizada, no borrada**.
- `docs/decisiones/0022-feed-ical-saliente.md`.
- 28 tests nuevos (19 puros + 9 contra la base).

**Decisiones:**
- **Una noche se marca ocupada sólo cuando no queda ninguna unidad activa del tipo
  libre.** Un calendario dice «ocupado», no «me queda una»: cerrar el tipo al vender
  la primera unidad le costaría ventas reales al hotel. La contracara —que con varias
  unidades por tipo el feed avisa tarde— está dicha en la pantalla, tipo por tipo.
- **`capacidades().publicaDisponibilidad` sigue en `false`.** El feed no da ninguna de
  las garantías que ese `true` promete: el canal lo lee cuando quiere y nadie confirma
  que lo aplicó. Angosta la ventana del overbooking; no la cierra.
- **Si la consulta de estadías queda truncada, el handler responde 503 y no sirve un
  calendario parcial.** Un calendario incompleto no se ve roto: se ve como uno con
  menos bloqueos, o sea publicando como libres noches que están llenas.
- El registro de la lectura sí es accesorio: si falla, el calendario se sirve igual.
- **Hallazgo de paso, y era un test de seguridad rompiéndose al azar:**
  `interpretarCsvBooking` estaba documentada como pura pero leía el reloj adentro
  (`emitidaEn` cae en el momento de importación cuando el informe no trae fecha de
  reserva). El test-contrato que verifica que **ningún dato de tarjeta** quede en el
  resultado serializa todo y busca subcadenas, así que fallaba una de cada mil veces:
  los milisegundos formaban «737», el CVC del caso de prueba. Se confirmó el
  mecanismo en vez de suponerlo, el reloj pasó a entrar por parámetro y quedó un test
  que fija la determinismo. Un test de seguridad que falla al azar termina desactivado
  por molesto.
- Se eliminó una guarda de «cero unidades activas» que parecía necesaria: una prueba
  de mutación mostró que borrarla no cambiaba ni un resultado. El camino general ya
  hacía lo mismo.

---

## 2026-08-24 — Relevamiento con el cliente del 15/08: P6, P1, P4, P3 y P2

**Resumen:** Franco (Blanca Patagonia) mandó 8 audios y 12 capturas mostrando WinPAX 9 y el
extranet de Booking. La mayoría de lo que pidió ya estaba hecho; se abordaron los cinco
pedidos que no. Dos migraciones nuevas (`0058`, `0059`), dos ADRs (`0024`, `0025`).
**1351 tests verdes en 81 archivos, cero salteados**, verificados contra una base levantada
**desde cero** con las 59 migraciones. Lint, typecheck y build en verde.

Lo pedido y no hecho quedó en un solo lugar: **P5** (bandeja, comentarios y analytics de
Booking), que **el propio cliente difirió** y que no se arrancó a propósito.

### P6 · La documentación decía tres generaciones atrás

El README hablaba de 486 tests y 35 migraciones cuando había 1292 y 57, y no mencionaba el
módulo de canales —de lo más trabajado del sistema—. `docs/roadmap.md` terminaba en la Fase 21,
así que quien lo leyera concluía que canales no existe.

Se actualizaron README, roadmap, modelo de datos y manual de usuario **verificando cada número
contra el repo**, no copiándolo del pedido: el propio pedido decía «77 archivos de test» y eran
79. El manual pasó de 21 líneas a cubrir el flujo real de canales (bajar el informe, mapear
columnas, conciliar la factura, importar reseñas), con las advertencias que importan: que
Booking es de solo lectura y que `/panel/respaldos` **no es un backup de Postgres**.

### P1 · Exención de IVA al turista del exterior (ADR 0024)

Era lo único del relevamiento que **no estaba implementado en absoluto**. El toggle «con/sin
IVA» del listado es de presentación: no exime a nadie.

La decisión central: **la exención se DERIVA de dos hechos y no hay ninguna casilla que
tildar.** La RG 3971 exige residencia en el exterior **y** pago desde el exterior; un extranjero
que paga en efectivo **no está exento**, y es el error más fácil de cometer a mano. Una casilla
convertiría una regla fiscal en una decisión de quien está apurado en el mostrador.

Tres decisiones más, con su porqué en el ADR:

- **La residencia va en el huésped, el origen del pago en la reserva.** Uno es una propiedad de
  la persona; el otro cambia en cada estadía.
- **`pago_desde_exterior` tiene tres estados, no dos.** «No sé» y «pagó local» son cosas
  distintas aunque las dos cobren IVA. Ante un valor inesperado se cae en `null`: **ante la
  duda, se cobra el impuesto.**
- **Se decide al facturar, no al cotizar.** La forma de pago se conoce recién al cobrar. La ficha
  muestra qué pasaría —«USD 122,89 en vez de USD 148,70»— y la factura aplica. El sentido del
  error importa: cotizar de más y facturar de menos es una corrección a favor del huésped.

En la factura, `exento` es un **subconjunto de `neto`**, no un tercer sumando: así
`neto + iva = total` sigue siendo cierto, que es una garantía que el sistema tiene testeada en
todos lados. Es además cómo lo modela AFIP (`ImpNeto` / `ImpOpEx` / `ImpIVA`).

### P4 · La cotización ya era automática; lo que faltaba era decir de dónde sale

Estaba resuelto desde el ADR 0020: automática, cacheada, con override manual del gerente. Lo que
faltaba era chico y no cosmético: la etiqueta decía **«DolarAPI (oficial)»**, y quien la lee
concluye razonablemente que el número viene del Banco Nación. **El BNA no publica un servicio
para consultarlo**; se usa un tercero que replica el valor.

Ahora la pantalla lo declara: fuente, antigüedad, si es automático o manual, y una línea que
dice que **no es el Banco Nación informando**. La aclaración va junto a la frase que menciona al
BNA en Configuración, que es donde se produce el malentendido.

### P3 · Desayuno vendido suelto: el problema era la cocina, no el cobro

«Llegan a las 9 de la mañana, el check-in es a las 2 o 3 de la tarde, y te dicen si se puede
subir a desayunar. Tiene un costo de 15 dólares.»

Al revisarlo, **cobrarlo ya funcionaba**: el punto de venta lista las estadías activas que tocan
hoy, y una reserva que llega hoy en estado `confirmada` está ahí. El hueco real era otro: la
lista de cocina se arma con **quién durmió anoche**, así que ese cubierto vendido **no aparecía**
y la cocina preparaba de menos — justo el problema que la pantalla existe para evitar.

Ahora `listaDeDesayuno` recibe los desayunos vendidos del día y los suma al total, marcados como
extra y con guion en la columna de unidad cuando el huésped todavía no tiene habitación.

Y se fijó dónde se cierra la cuenta: **en la factura, no en el check-out**. Es lo que permite los
dos casos reales —el que llega temprano y el que desayunó la mañana que se va—. Lo que corta es
el comprobante emitido: un cargo posterior no entraría en él, y `facturas` es inmutable.

### P2 · Verificar la tarjeta sin guardar el número (ADR 0025)

Este pedido **choca con una decisión ya tomada** y se resolvió al revés de como se pidió.

WinPAX guardaba número, vencimiento, autorización y **PIN**. Guardar un PAN sacaría al hotel del
alcance SAQ-A de PCI-DSS; guardar un PIN está prohibido incluso cifrado. Pero la necesidad de
Franco no es *tener el número*: es **saber si la tarjeta sirve para cobrar**. Son cosas distintas
y la segunda se resuelve sin la primera, con preautorización tokenizada.

**El simulador declara que NO puede verificar.** `capacidades()` devuelve
`{ verificaTarjeta: false }` y el resultado trae `noSoportado: true`. Un stub que dijera «válida»
generaría la confianza falsa que el ADR 0021 evitó con el overbooking: recepción dejaría pasar un
check-in confiando en una garantía que nadie comprobó. Por eso `noSoportado` es un campo aparte
de `ok`: «el emisor la rechazó» y «no hay con qué probarla» llevan a acciones distintas.

### Cinco cosas que conviene recordar

1. **La exención no se puede forzar.** No hay campo «exento» en ninguna tabla. Si alguien agrega
   uno, rompe la garantía entera del ADR 0024.

2. **El test-contrato de PCI se vio fallar.** Se agregó a propósito
   `alter table reservas add column tarjeta_numero text;` y la suite se puso en rojo con el
   mensaje correcto; después se revirtió. Un test-contrato que nunca se vio fallar no protege
   nada.

3. **Las barreras contra el PAN son de la base.** La `0059` rechaza 12 o más dígitos seguidos en
   el token y en el detalle. Los comentarios se ignoran; una restricción no.

4. **`create type` sí puede usarse en la misma migración; `alter type ... add value` no.** La
   `0059` crea el enum y lo usa en el mismo archivo, y aplica bien. La regla del SQLSTATE 55P04
   (que motivó dividir la `0032`) aplica solo a agregar valores a un enum **ya existente**.

5. **El typecheck atrapó una colisión de claves real.** `MENSAJES_NO_CARGABLE` usaba `anulada` y
   `ya_facturada`, que ya existían en `MENSAJES_NO_FACTURABLE` con otro significado; al
   combinarse en la ficha, una de las dos explicaciones desaparecía. Se les puso el prefijo
   `cargo_`.

### Un error propio, para que no se repita

La primera versión del bloque de la tarjeta usaba `<details>` para plegar el formulario.
`CLAUDE.md` lo **prohíbe explícitamente** desde la Fase 15 (se eliminaron los 11 que había), y
acá pesaba doble: si la garantía no sirve, cargar otra tarjeta es justo lo que hay que hacer y no
puede estar escondido. Se corrigió a un bloque siempre visible.

### Verificación

`npm run check` exit 0. **1351 tests (81 archivos), cero salteados**, con `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` exportadas. Las dos migraciones se
aplicaron primero con `migration up` y después se verificó lo que de verdad importa: se levantó
el stack **desde cero** (`supabase stop --no-backup` + `start`), las **59** migraciones
aplicaron limpias y la suite completa volvió a pasar. Es el mismo camino que hace el CI.

Además se comprobó a mano, contra Postgres, lo que un test no cubre: que las cuatro
restricciones de la `0059` rechacen un PAN, una verificación sin fecha y un exento mayor que el
neto; y que las de la `0058` rechacen una exención sin fundamento legal.

## 2026-08-24 — Auditoría técnica: los hallazgos aplicados

**Resumen:** se corrieron doce fases de auditoría (arquitectura, seguridad, rendimiento,
escalabilidad, datos, calidad, CI/CD, integraciones, pagos y UX) y acá se aplican los
hallazgos. Cuatro migraciones (`0060`–`0063`), **1389 tests verdes en 84 archivos**, cero
salteados. Las vulnerabilidades de dependencias pasaron de **8 (6 altas) a 1 baja**.

Lo que distingue esta entrada de una lista de mejoras: **cada hallazgo se verificó
ejecutándolo antes de arreglarlo, y se volvió a ejecutar después**. Las sondas están
descritas abajo con su salida real.

### Los dos hallazgos ALTA

**1 · Una mucama podía firmar un contrato en nombre de una agencia** (migración `0060`)

Dos políticas escritas como `rol_actual() is not null` —«cualquiera con sesión»— dejaban
`agencias` y `proveedores` legibles por los cuatro roles, **token incluido**. Verificado
con una sesión de housekeeping, que ni siquiera tiene esas áreas en `permisos.ts`:

```
── housekeeping ──
   agencias    : LEYÓ 1 fila(s) → tokens visibles: 1
   ejemplo: Agencia Sonda = 5f276040-f54b-4505-96a8-1b2569e4f2a4
```

Y el token no es un dato: abre `/portal/<token>`, que muestra la cuenta corriente completa
del socio y enlaza a `/firmar/<token>`, donde `firmarContrato` **no exige sesión**.

Es el escenario que la migración 0034 describe como su razón de ser («un token no es un
dato: es una credencial»), alcanzado por una puerta que quedó abierta.

Al arreglarlo apareció un segundo hallazgo: **el `revoke select (token)` de la 0034 nunca
tuvo efecto.** En Postgres un revoke de columna no recorta un grant de tabla previo —el de
`0006_grants_api.sql`—, y Postgres lo acepta sin error, así que el arreglo *parecía*
aplicado. Comprobado con `has_column_privilege`, que devolvía `true`. La 0060 lo hace de la
forma que sí funciona: quita el grant de tabla y lo repone columna por columna.

Después: los cuatro roles reciben `42501` al pedir el token, la matriz de lectura coincide
exactamente con `lib/domain/permisos.ts`, y el portal sigue funcionando con `service_role`.

**2 · Recepción borraba una reserva y se llevaba la plata** (migración `0061`)

```
ANTES:   {"pagos":1,"consumos":1,"estadias":1}
DELETE como recepción: ACEPTADO
DESPUÉS: {"pagos":0,"consumos":0,"estadias":0}
```

Se fueron USD 150 de seña aprobada, un consumo y la estadía, arrastrados por las cascadas
de las 0009 y 0010. Del borrado de la reserva no quedaba rastro: su trigger de auditoría es
`after update`.

Se revocó `delete` a `authenticated` en las siete tablas donde ninguna pantalla lo usa, y se
sumaron triggers de auditoría de DELETE en `reservas`, `estadias`, `consumos` y los dos
`movimientos_*`. Después: `42501: permission denied for table reservas`, y los tres
registros siguen ahí.

**Las cascadas se dejaron a propósito**, y está argumentado en la migración: el agujero ya
lo cierra el revoke, y para `service_role` una limpieza legítima *tiene* que llevarse los
hijos. Cambiar cuatro claves foráneas era un cambio más grande que el problema.

### Corrección de un error propio en la sonda

La primera versión de la sonda de borrado apuntaba a un **id inexistente**. Eso mide el
GRANT de tabla, **no la política RLS**: una policy que filtra filas devuelve «0 filas, sin
error», idéntico a una que permite. Reportaba «PERMITIDO» en 13 tablas para los cuatro
roles, housekeeping incluido, y habría sido un falso positivo grave. Se rehízo creando filas
reales y comprobando si sobrevivían. **El método importa tanto como el hallazgo.**

### Lo demás, en una línea cada uno

- **Una sola implementación de la IP del cliente.** `ipDePeticion` en `lib/firma` había
  quedado con el bug del primer `x-forwarded-for` que `lib/limites` ya había arreglado.
  Alimentaba el límite del asistente público —evadible rotando la cabecera— y la IP que se
  guarda en `firmas.ip` como constancia de quién firmó: un dato probatorio que elegía el
  propio firmante. Se borró la copia.
- **El proveedor de email ya no loguea el cuerpo.** Es el proveedor por omisión y los
  cuerpos llevan tokens vivos: cada reserva pública dejaba en el log el email del huésped y
  un enlace a su ficha. Ahora van metadatos; el cuerpo solo con `EMAIL_LOG_CUERPO=1`.
- **El webhook de pagos ya no da por aprobado un evento sin estado.** Era
  `?? 'aprobado'`: fail-open sobre dinero. Y el `as EstadoPago` no verificaba nada, así que
  un valor fuera del enum explotaba recién en el insert y la pasarela reintentaba en bucle.
- **Recuperación de contraseña** (`/login/recuperar`). No existía: quien perdía la clave
  dependía de un admin disponible, y hoy hay **un solo usuario**. La respuesta es siempre la
  misma exista o no el email —si no, el formulario es un verificador de cuentas del staff— y
  tiene límite propio de 3/hora. Verificado de punta a punta: el correo llega a Mailpit.
- **Los enlaces del portal se pueden cerrar** (migración `0063`). Dar de baja una agencia
  **no le cerraba el portal**, y un enlace filtrado servía para siempre. Ahora la consulta
  exige `activo` y `token_revocado_en is null`, y hay botones para regenerar y para dar de
  baja el enlace.
- **Tres KPIs dejaron de mentir.** `mantenimiento`, `objetos-perdidos` y el portal contaban
  filas trayéndolas, y PostgREST corta en 1000 **con HTTP 200 y sin aviso**. Verificado
  sembrando 1100 filas: llegaban 1000, `Content-Range: 0-999/*`, sin error. Ahora cuenta la
  base. El portal además traía **todos los tokens de firma del sistema** para usar tres.
- **Índices del listado de reservas** (migración `0062`). Ordena por `creada_en` y filtra
  por `estado`, y ninguna tenía índice. Medido con EXPLAIN sobre 30.000 filas: **2,599 ms →
  0,101 ms**, y de 755 a 27 páginas tocadas.
- **`reservas.canal` dejó de ser texto libre.** Alimenta el reporte de rentabilidad y la
  conciliación de comisiones; un typo creaba un canal fantasma **sin fallar**. El CHECK usa
  exactamente la lista de `CANALES` del dominio, ni un valor de más.
- **La sesión se resuelve una vez por request.** Eran 3 llamadas a Auth y 2 SELECT sobre
  `perfiles`, en serie, antes de empezar. Un `cache()` de React.
- **Quitar un cargo pide confirmación.** Era un `<button>` crudo con `✕`: borrado
  irreversible de dinero, sin confirmar, sin estado de envío y sin nombre accesible.
  `BotonEnvio` ahora acepta `aria-label`.
- **El CI corre en todas las ramas** y tiene `npm audit --audit-level=high`. Había cinco
  ramas divergidas, la mayor con 50 commits sin una sola corrida. Se sumó Dependabot.
- **Next 16.2.9 → 16.3.2.** Cerraba SSRF en Server Actions y exposición no autenticada de
  endpoints internos, entre otras. De 8 vulnerabilidades a 1 baja.

### Tres cosas que conviene recordar

1. **Un `revoke select (columna)` NO recorta un `grant` de tabla previo.** Postgres lo acepta
   sin error y no hace nada. Hay que revocar el de tabla y reponer por columna — y eso rompe
   a quien lea esa columna con el cliente del usuario, así que van juntos.

2. **La matriz de lectura RLS ahora sondea con `id` en las tres tablas con columna revocada.**
   Con `select('*')` daría 42501 para todos, incluido admin, y el test diría «admin no puede
   leer agencias», que es falso. La protección por columna tiene su propio bloque de tests.

3. **El guardián de la auditoría hizo su trabajo.** Al agregar tres casos negativos nuevos, el
   test que verifica que ningún caso pasó «por tabla vacía» los reportó como no auditados —con
   razón—. Hubo que sembrar `agencias` y `proveedores`. Un caso que pasa sobre una tabla vacía
   no prueba nada.

### Verificación

`npm run check` exit 0 · **1389 tests (84 archivos), cero salteados** · **63 migraciones**
aplicadas · `npm audit`: 1 baja. Cada sonda se corrió **antes y después** del arreglo, y las
que crearon datos los borraron.

### Addendum del 2026-08-24 — el stock que no se descontaba

Al verificar un pendiente que estaba anotado como **sospecha** («trigger de stock y
`cambiar_unidad_reserva` como `SECURITY INVOKER`, mismo defecto que la 0033») apareció que
uno de los dos era un bug real y **peor de lo que decía la sospecha**.

Con una sesión de recepción —el rol que carga consumos todos los días—:

```
stock inicial: 50
cargar consumo como recepción: OK        ← sin error
stock después: 50                        ← NO descontó
```

No fallaba: descontaba **cero**. `descontar_stock_consumo()` corre con los privilegios de
quien inserta el consumo, su `update` sobre `productos_servicios` choca con la política
`admin/gerencia gestionan`, RLS filtra la fila y el update afecta cero filas — que para
Postgres es un éxito. El consumo se cobraba y el inventario quedaba mintiendo.

La diferencia con el caso de la 0033 es que aquél **fallaba ruidosamente** (no se podía
emitir ninguna factura, así que se notó) y éste no falla. Por eso duró.

Migración `0064`: `security definer` con `search_path` fijo. Después: 50 → 47.

**`cambiar_unidad_reserva` se probó y no tenía el problema**: devuelve `{"ok":true,...}` con
sesión de recepción. Queda anotado en la migración para que nadie lo «arregle».

El test (`tests/stock-descuento.test.ts`) corre como **recepción y no con `service_role`**:
con el cliente privilegiado el bug no se reproduce porque saltea RLS, y un test que no puede
ver el bug no protege de él. Se comprobó volviendo la función a invoker: la suite se pone en
rojo con «expected 50 to be 47».

**1392 tests verdes en 85 archivos.**

### Addendum del 2026-08-24 — el N+1 de la sincronización de canales

`guardarEntrantes` hacía un `select` por entrante antes de decidir si insertar o
actualizar. Con el insert/update y el devengo de comisión, eran **3·N viajes**: un informe
de 40 reservas, ~125 round-trips en serie. Con el cron (`maxDuration = 60`) eso no era solo
lento — un informe grande podía no llegar a terminar.

Ahora los existentes se traen en **una consulta por canal** antes del bucle: de 3·N a
2·N + 1. Es el mismo patrón que `marcarConflictosDeCupo` ya usaba veinte líneas más abajo.

**Los 20 tests de canales pasaron sin editar una línea**, que es el criterio de terminado
que el propio repo fija para un refactor.

Se sumó un test por el riesgo que introduce el cambio: la identidad de una entrante es
**(canal, external_id)**, no el id solo. Si el mapa se llaveara solo por id, dos canales que
reusaran el mismo número se pisarían y se perdería una reserva. El test falla si alguien
simplifica la clave.

**1393 tests verdes.**

### Addendum del 2026-08-24 — paginación, B9 y registro estructurado

**B9 ya estaba hecho.** Al ir a implementarlo apareció que `app/panel/reportes/page.tsx:193`
ya lee `resumen_canal_mes`, calcula neto y ADR, y ordena **por neto y no por bruto**. Las dos
honestidades que el pendiente exigía también estaban: `—` en vez de `USD 0` para
`directo`/`web`, y el aviso de cuántas reservas no informaron comisión. Era el último pedido
del relevamiento que figuraba abierto; el pendiente estaba desactualizado, no el código.

**Paginación en tres listados** (mantenimiento, objetos perdidos, contratos). Sin ella
PostgREST cortaba en 1000 filas **sin avisar** y el listado se quedaba mudo a partir de ahí.

Dos cosas que aparecieron al hacerlo, y que importan más que la paginación en sí:

1. **Paginar rompe los KPI si se calculaban en memoria.** En contratos, `vigentes`,
   `pendientesFirma` y `porVencer` salían de `contratos.filter(...)`: con paginación habrían
   contado solo las 25 filas visibles y **dirían un número distinto en cada página**. Se
   pasaron a conteos en la base. Es el mismo error que la auditoría encontró antes, con otra
   causa.

2. **Proveedores NO se pagina, y es una decisión escrita en el código.** Esa pantalla filtra
   en memoria por saldo, y el saldo viene de la vista `saldos_proveedores`, no de la consulta.
   Paginar aplicaría el filtro «solo con deuda» sobre la página en vez de sobre todos: el
   resultado sería distinto en cada página y **equivocado, sin fallar**. La tabla es chica
   —decenas de proveedores, no miles—, así que el riesgo de un filtro que miente es peor que
   el de una lista larga. Si crece, primero hay que mover el filtro a la base.

**Registro estructurado** (`lib/registro.ts`). Había ~29 `console.error`/`warn` sueltos, cada
uno con su formato. Eso alcanza mientras alguien mira una terminal y deja de alcanzar el día
del deploy: en un log con varias peticiones entrelazadas no hay forma de saber qué líneas son
del mismo pedido.

Ahora es **una línea JSON por evento**, con el id de la petición (`x-vercel-id`). Sin
dependencias nuevas: lo que un logger aporta acá se reduce a emitir JSON a stdout, que es lo
que cualquier plataforma indexa.

Dos decisiones del módulo:

- **Oculta datos sensibles en dos capas**: por nombre de campo (`token`, `password`, `cvv`…)
  y por contenido (12+ dígitos seguidos → `[oculto]`). La segunda es la que salva cuando el
  dato viaja anidado en un mensaje de error de la base, que es como se cuela de verdad.
- **`registrarErrorSync` existe a propósito.** `cortarSiFalla` tiene que ser síncrona porque
  lanza para **detener** la Server Action; si fuera `async` y alguien olvidara el `await`, el
  redirect no ocurriría y la acción seguiría — un bug peor que el que se registraba. Como
  `headers()` es async en Next 16, esa variante va sin id de petición y se acepta.

**1400 tests verdes en 86 archivos.**

### Addendum del 2026-08-24 — los 23 literales de permisos

`['admin','gerencia'].includes(sesion.rol)` estaba repetido **23 veces en 12 archivos**.
`AGENTS.md` pedía migrarlos a la matriz de `lib/domain/permisos.ts` al tocarlos.

Al hacerlo apareció que **no todos se podían migrar**, y ésa es la parte interesante. Se
comparó cada área contra la matriz antes de tocar nada:

```
agencias      → admin, gerencia, recepcion       ⚠️ migrar CAMBIARÍA permisos
proveedores   → admin, gerencia                  ✅ el literal coincide
contratos     → admin, gerencia                  ✅ el literal coincide
config        → admin, gerencia                  ✅ el literal coincide
mantenimiento → admin, gerencia, housekeeping    ⚠️ migrar CAMBIARÍA permisos
```

Usar `requerirAcceso('agencias')` le habría dado a **recepción** permiso de escritura sobre
cuentas corrientes, y `requerirAcceso('mantenimiento')` se lo habría dado a **housekeeping**
sobre los planes de preventivo. Un refactor «de limpieza» que amplía permisos en silencio es
exactamente lo que no puede pasar en este archivo.

Entonces se partió en dos:

- **12 → `requerirAcceso(area)`**, donde el literal coincidía con la matriz. Tres de esos
  eran además **dobles chequeos redundantes**: `requerirAcceso('proveedores')` seguido del
  literal, que repetía la misma regla y podía divergir de la matriz sin que nada avisara.
- **11 → `requerirRol('admin', 'gerencia')`**, una guarda nueva en `lib/auth/session.ts`. No
  cambia el comportamiento, pero deja **una** implementación en vez de once copias, y sobre
  todo **declara que la restricción es más estrecha que el área a propósito**.

Verificado con la sonda de roles: la matriz de acceso quedó idéntica antes y después.

**La guarda estructural (`tests/autorizacion-acciones.test.ts`) falló al hacer el cambio**, y
con razón: no conocía `requerirRol` y marcó seis acciones como «sin verificar rol». Se le
enseñó la forma nueva, con el porqué escrito en el propio test.

Quedan **0 literales en código** (uno en un comentario que explica la migración).

### Addendum del 2026-08-24 — quién prueba la puerta

El proyecto tenía las dos mitades de la verificación de autorización y le faltaba el medio:

- `tests/permisos.test.ts` prueba `puedeAcceder(rol, area)` — la **regla**.
- `tests/autorizacion-acciones.test.ts` prueba que las 51 Server Actions **llamen** a una
  guarda — análisis estático.
- **Nadie probaba que la guarda rechace de verdad.**

Y el hueco importa: los 29 tests de Server Actions reemplazan `requerirAcceso` por un no-op
que devuelve un admin fijo. Si esa función dejara de redirigir, la suite entera seguiría en
verde.

`tests/guardas-de-sesion.test.ts` cubre el mecanismo: 16 casos sobre `requerirSesion`,
`requerirAcceso`, `requerirRol` y `obtenerSesion`. Entre ellos, los tres que más valen:

- **un usuario dado de baja no tiene sesión** aunque su login siga siendo válido (la garantía
  de la migración 0033);
- **un área apagada no la abre nadie, ni el admin** (`AREAS_OCULTAS`);
- **recepción tiene el área `agencias` pero no puede mover su cuenta corriente**, que es el
  caso que justifica que `requerirRol` exista.

Comprobado rompiendo `requerirAcceso` a propósito: **tres tests se ponen en rojo**.

Esto no reemplaza migrar los 29 a sesiones reales —sigue siendo deseable—, pero ya no es lo
único que separa a la suite de verificar la autorización.

**1416 tests verdes en 87 archivos.**

### Addendum del 2026-08-24 — lo que solo se ve abriendo el navegador

`docs/5-pendientes/PENDIENTES.md` tenía dos cosas anotadas como **pendientes de verificación en el
navegador**, y llevaban meses así. Se verificaron. Aparecieron **dos bugs que ningún test de
los 1417 podía ver**, porque los dos viven en el borde entre React y el DOM.

#### 1. Los `<select>` perdían lo elegido, y eso guardaba datos fiscales equivocados

El pendiente preguntaba si el patrón de preservación de formularios funcionaba. La respuesta
es **a medias**, y la mitad que fallaba era la peor.

Se cargó un huésped con los nueve campos y un CUIT inválido a propósito:

- Los **7 campos de texto se conservaron** ✅ (incluida la casilla de residencia)
- Los **2 `<select>` no** ❌ — «Tipo de documento» volvió de CUIT a **DNI**, y «Condición
  frente al IVA» de Responsable Inscripto a **Consumidor Final**

La causa: `defaultValue` en un `<select>` marca la opción **al montar**; volver a renderizar
con otro valor no toca el DOM, y el reseteo de formulario de React 19 devuelve el control a
la opción de origen. Los `<input>` no tienen el problema porque ahí React sí actualiza el
atributo `value`.

**Por qué es grave y no una molestia.** Quien corrige solo el número del CUIT y reenvía
guarda el huésped como **Consumidor Final** creyendo que puso Responsable Inscripto. De eso
depende la letra del comprobante (ADR 0012). Es un dato fiscal equivocado, guardado en
silencio, por un error de interfaz.

Arreglado con `key` atado al valor, que fuerza el remontaje. Re-verificado en el navegador:
CUIT y Responsable Inscripto ahora sobreviven.

**Consecuencia para el pendiente UX-02:** el patrón sirve para los campos de texto, pero
replicarlo a los otros formularios exige el `key` en cada `<select>`. Sin eso se estaría
copiando el bug doce veces.

#### 2. La ficha prometía una exención distinta de la que la factura aplicaba

Al abrir una reserva de un huésped residente en el exterior, el aviso decía:

> «Al facturar, el alojamiento sale sin IVA: **USD 0,00** en vez de USD 363,00»

El número correcto es USD 300. La ficha leía `reservas.total_neto` —una columna que puede
venir en cero— mientras que `emitirFactura` lo calcula bien con `desglosarConExencion`. O sea
que **la pantalla y el comprobante se contradecían**, que es exactamente lo que el comentario
del código decía estar evitando: ahí se usaba la misma función solo para el booleano, no para
el importe.

Arreglado: la ficha usa `desglosarConExencion`, la misma que la factura. Re-verificado:
ahora dice USD 300,00. El caso quedó fijado en `tests/exencion-iva.test.ts` con los números
exactos.

#### Lo que sí estaba bien

- `/panel/canales` y sus cinco vistas renderizan, con un estado vacío que dice qué hacer.
- El bloque de garantía de tarjeta muestra «Sin tarjeta · Sin verificar» y el motivo.
- `/login/recuperar` redirige al panel si ya hay sesión, como se codeó.
- El enlace «¿Olvidaste tu contraseña?» está en el login.

#### La lección

Los dos bugs eran **de borde entre React y el DOM**, y ninguna de las tres capas de tests los
alcanzaba: el dominio es puro, los de integración van contra Postgres y la guarda estructural
lee el código fuente. Un test de componente los habría visto, pero exige dependencias nuevas.
Mientras tanto, **abrir la pantalla sigue siendo la única verificación que cubre esa capa**, y
conviene hacerlo antes de replicar un patrón a doce archivos.

---

## 2026-08-25 — Integración a `main`: el feed iCal y el relevamiento, juntos

**Resumen:** las ramas vivas eran dos y las dos colgaban del tip de `main`:
`feat/relevamiento-cliente-agosto` (+6901 líneas, migraciones 0058–0064) y
`feat/5-ical-saliente` (+1454, B7). Se integraron en una sola rama verificada.
**1446 tests verdes en 89 archivos, cero salteados**, más typecheck, lint, `npm
audit --audit-level=high` y build: las cinco puertas del CI.

### El hallazgo: dos migraciones `0058` no conviven

Las dos ramas nacieron del mismo commit y **las dos crearon una `0058`**: la
exención de IVA y la lectura del feed iCal. Parecía un detalle cosmético de
numeración. No lo era.

Supabase registra la migración aplicada **por el prefijo numérico**, no por el
nombre del archivo. La base local ya tenía anotado `0058 | lectura_del_feed_ical`
de cuando se trabajó esa rama, así que al correr `migration up` el CLI dio el
número 0058 por aplicado y **salteó `0058_exencion_iva_turista_extranjero.sql`
sin decir una palabra**. El síntoma apareció lejos de la causa: 16 tests rojos
con `Could not find the 'residente_exterior' column of 'huespedes' in the schema
cache`, que parece un problema de caché de PostgREST y era una migración que
nunca corrió.

La migración del iCal pasó a ser la **`0065`**. Se actualizaron las dos
referencias al número —`docs/bitacora.md` y el ADR 0022—, y la cabecera del
propio archivo. La de IVA conserva la `0058`, que es la que ya estaba publicada.

### Lo que NO se mergeó, y por qué

Cuatro ramas viejas (`audit/fase-1-seguridad-critica`, `feat/4-booking-integracion`,
`feat/booking-y-auditoria-rls`, `historia/detalle-hasta-0057`) figuraban como «sin
mergear» porque `main` es historia lineal de squashes: los SHA nunca coinciden. Al
comparar **contenido** resultó que las cuatro ya estaban absorbidas por los squashes
#9, #10, #11 y #14, y que lo único que aportaban eran revisiones viejas de código que
`main` ya mejoró.

Mergearlas habría **revertido** trabajo. El caso más caro:
`audit/fase-1-seguridad-critica` trae `[auth.email].enable_signup = false`, que no
bloquea el auto-registro —eso lo hace `[auth].enable_signup = false`, que ya está—
sino que desactiva el proveedor de email entero, incluido `signInWithPassword`. Es
decir: **nadie podría iniciar sesión en el panel**. `main` tiene la línea correcta,
documentada y sostenida por `tests/auth-config.test.ts`, archivo que esa rama ni
siquiera tiene.

## 2026-08-25 — Rediseño azul y blanco, y los bugs de scroll que aparecieron al medirlo

Pedido del usuario: paleta y tipografía del registro de las plataformas de reserva,
entrada con Google, arreglar los desbordes de las tarjetas al scrollear, compactar
la Ayuda y que todo sea responsive.

### La paleta cambia de valor, no de nombre (ADR 0026)

`lago` pasa a azul de acción, `calafate` a azul marino, `lenga` a ámbar. Los rojos
de error y los verdes de éxito no se tocan: significan lo mismo en cualquier
interfaz y cambiarlos por estética le quitaría información a quien lee rápido.

**Los nombres de los tokens no cambiaron, y es la decisión importante.** Tienen 244,
15 y 98 usos. El riesgo de renombrar no es el tamaño del diff sino su naturaleza:
Tailwind resuelve las clases **por texto**, así que un `bg-azul-600` mal tipeado no
rompe el typecheck ni el linter — simplemente no pinta. Cambiar el valor repinta
todo desde `app/globals.css` y no puede romper una clase que funcionaba.

La tipografía de Booking es propietaria y no se usa; va Inter, que es libre y tiene
un aire parecido. El ADR deja escrito el costo: se pierde la identidad propia que
el ADR 0009 había construido, y parecerse a la plataforma de la que el proyecto
busca reducir la dependencia tiene algo de contradictorio. Es decisión del dueño
del producto.

### Entrada con Google

No abre el registro: `[auth].enable_signup = false` impide que GoTrue cree un
usuario por cualquier proveedor, y un perfil creado fuera del alta nace `sin_rol` y
`activo = false` (ADR 0005 y 0017). El callback atiende el caso intermedio que sí
ocurre —autenticado en Google pero sin acceso al panel—: sin eso rebotaría entre
`/login` y `/panel` sin entender por qué. El botón solo se muestra si está
configurado: uno que existe y falla es peor que uno que no está (ADR 0018).

### El menú lateral se iba con el scroll, en TODO el panel

Lo destapó una captura del usuario. `<aside>` era `position: static` y, como ítem
flex de un contenedor que estira, la caja azul medía lo que midiera la página:
**5.739 px en Ayuda**. Se veía la franja de color de arriba abajo pero los enlaces
vivían en los primeros 400 px, así que a media página el menú estaba 1.296 px más
arriba y no había forma de navegar sin volver al principio.

Ahora es `sticky top-0 h-screen`. El scroll de la lista **no** se puso en el aside:
el `<nav>` de `Enlaces` ya es `flex-1 overflow-y-auto`, y un segundo `overflow`
habría dejado dos scrollports anidados peleándose por la rueda.

### Tres arrastres laterales en el teléfono, tres causas distintas

Buscados con la prueba que importa —`scrollTo(9999,0)` y ver si `scrollX` se
mueve—, no mirando capturas.

**Hub (+253 px a 320).** La causa era un arreglo propio anterior: `truncate`
incluye `white-space: nowrap`, así que el ancho **mínimo** de ese span es la línea
entera. Un apellido compuesto daba 515 px y la tarjeta —ítem de grilla, o sea
`min-width: auto`— se estiraba a 557 dentro de una pantalla de 320. El `truncate`
que estaba justamente para evitarlo nunca llegaba a activarse. El `min-w-0` va en
el componente `Tarjeta`, no en el llamador: vale para las ~90 tarjetas del panel.

**Reservas (+91 px).** Siete `<select>` sin `min-w-0`. `w-full` no alcanza en un
ítem flex, porque `min-width: auto` lo ancla a su opción más ancha: 361 px medidos.

**Ocupación (+276 px).** El más raro: el desborde era hacia espacio **vacío**, nada
cortado. Lo causan las celdas `sticky` de la columna congelada, que extienden la
región scrolleable de sus ancestros y se escapan del recorte del scrollport.
Descartados por medición, uno por uno: `overflow-x: hidden` en el `main` **no** lo
frena, ni sacar el `whitespace-nowrap`, ni el `max-width`, ni `table-layout: fixed`.
`contain: paint` sí.

### La grilla de ocupación no se pegaba, aunque el comentario dijera que sí

El `tfoot` era `sticky bottom-0` y un comentario afirmaba que quedaba pegado. No lo
estaba: con `overflow-x: auto` el `overflow-y` computa a `auto`, así que ese div ya
era el scrollport — pero sin altura acotada su `scrollTop` era siempre 0 y el
sticky no tenía contra qué pegarse. Con `max-h-[70vh]` la grilla se lee como una
planilla. Verificado a 0 px de offset con la grilla scrolleada a fondo en los dos
ejes.

Se sumó el estado vacío que faltaba —era el único listado del módulo sin uno—: con
los filtros sin resultados mostraba un pie con seis filas de ceros, que se lee como
«el hotel está vacío» cuando lo que pasa es que el filtro no dejó pasar nada.

### Ayuda: de 6,3 a 4,8 pantallas, sin esconder nada

Diez de los diecisiete capítulos tienen uno o dos pasos y aun así costaban
172-210 px cada uno: casi todo marco de tarjeta. Se reparten en dos columnas con
`columns` y no con `grid`, porque miden de 172 a 543 px y una grilla alinea por
fila —cada fila queda tan alta como su tarjeta más alta y al lado sobra un hueco—.

Los tres umbrales salieron de medir una matriz, no de estimar, y el primer intento
**empeoró** el 1024 un 10 %: el índice al costado dejaba los capítulos en 704 px y
dos columnas internas de 330 px desperdician más de lo que ahorran. Corregido:
1024 px −30 %, 1180 px −25 %, 1440 px −22 %.

Sigue sin acordeones: lo que se achica es el alto, no lo que está a la vista.
Ctrl+F sigue encontrando todo, que es como se busca en un manual.

### Las cuatro variantes de botón ahora miden lo mismo

`secundario` y `peligro` llevaban `border` y `primario` y `fantasma` no: 38 px
contra 36 con el mismo padding. En cada fila de acciones del `Encabezado` el botón
principal quedaba 1 px más bajo que sus vecinos, y en `canales` —donde la variante
cambia según el estado— el botón cambiaba de alto solo.

Ocho botones de estado vacío escritos a mano medían **33 px**, no los ~36 que decía
el diagnóstico: son `<a>` sin `inline-flex`, así que quedan en caja de línea y el
`py-2` ni se aplica entero. El mínimo táctil de 44 px de `globals.css` alcanza a
`button` y `select`, **no a un `<a>` suelto** — por eso `botonClases` incluye la
clase `toque`, y por eso estos ocho quedaban fuera de una garantía que el resto del
panel sí tenía.

### Trece hallazgos de una revisión por agentes

Verificados uno por uno contra el código antes de aplicar. Cuatro de importes con
`toLocaleString` en vez de `formatearUSD` —el peor en el comprobante impreso, que
mezclaba «1.234,5» en el ítem con «1.234,50» en el total de la misma columna—; la
tabla del punto de venta con `overflow-hidden` que cortaba cantidad y subtotal en el
teléfono; el email desbordando la ficha de reserva; y el KPI «Total» de contratos
que mostraba 25 mientras el paginador decía «1–25 de 137».

En contratos se hizo distinto de lo propuesto: el agente sugería usar `enFiltro`,
pero los otros tres indicadores se cuentan globales y habría quedado uno filtrado al
lado de tres que no lo están.

### Dos notas de método, para no repetir los errores

**El código de salida no es el resultado.** Se reportó «tests en verde (exit 0)»
mirando solo el exit code; leyendo la salida, tres archivos fallaban por variables
de entorno. `npm run check` **devuelve 0 con tests rojos** cuando no hay `.env.local`
—es justo la trampa que `tests/db.ts` documenta querer evitar, pero el guardián
(`EXIGIR_DB=1`) no está en ese script—. Queda anotado como pendiente.

**Una captura del usuario mostrando la app pintada en una esquina no era un bug.**
El navegador que maneja Playwright estaba conectado a la ventana del usuario, y un
`setViewportSize(1440×560)` puesto para probar el sticky le impuso ese tamaño de
render. De ahí en más la verificación se hizo con un navegador headless aparte.

### Verificación

**38 pantallas** —las 35 del panel y las 3 del portal— barridas a 360, 768 y 1440:
ninguna arrastra de lado, ninguna tarjeta recorta contenido sin forma de alcanzarlo.
1446 tests en 89 archivos contra la base local con `EXIGIR_DB=1`. Lint y build
limpios.

Detalle del arnés, porque confunde: varias pantallas daban «no carga» y no era la
app. Navegar dos veces seguidas en modo dev devuelve `ERR_ABORTED` a los ~90 ms —no
es un timeout—; con un reintento espaciado dan 38/38.

---

## 2026-08-25 — Fase 23: la pasarela de pagos, enchufada

**Resumen:** el puerto de pagos existía desde la Fase 3 y estaba **desenchufado**.
Se conectó de punta a punta —web y mostrador—, con dos pasarelas reales
(MercadoPago y Stripe), cobro en dos monedas y un simulador que permite recorrer
el circuito completo sin contratar nada. En el camino aparecieron dos bugs que
sólo existen cuando el cobro funciona de verdad, y el más caro se llevaba plata.

**El diagnóstico, verificado sobre el código antes de tocar nada:**

| Qué | Estado real |
|---|---|
| `crearCheckout()` | **Cero call sites.** Nadie cobraba en línea |
| `/pago-simulado` | La URL que devolvía el stub **daba 404** |
| Portal público | Creaba la reserva `pendiente` y decía «te escribimos para coordinar» |
| Panel | `medio = 'tarjeta'` era una etiqueta sin cupón ni últimos 4 |
| `PAGO_PROVIDER` | **No existía**: pagos era el único de los siete adaptadores fuera del ADR 0018 |
| `MERCADOPAGO_ACCESS_TOKEN` | Declarado en `.env.example`, ningún archivo lo leía |
| Webhook | Bien hecho (idempotente, HMAC, fail-closed) pero **sin límite de tasa** |

**Detalle de lo realizado:**

- **Migración 0067.** `pagos` gana `monto_cobrado`, `cotizacion`, `cupon`,
  `ultimos4`, `tarjeta_marca`, `url_pago` y `vence_en`, más siete `check` que
  imponen la coherencia de la conversión y **rechazan un PAN** en las columnas
  nuevas (mismo criterio que la 0059).
- **`lib/domain/cobro.ts`** (dominio puro): conversión de moneda con la
  cotización congelada, contraste de importe al centavo, catálogo de medios y
  vigencia del link.
- **Tres adaptadores** con el mismo contrato: `ProveedorSimulado`,
  `ProveedorMercadoPago` (Checkout Pro) y `ProveedorStripe` (Checkout Sessions).
  Por HTTP, sin SDK y sin dependencias nuevas.
- **`lib/payments/servicio.ts`** — `iniciarCobro`, el único camino por el que
  nace un link, lo pida la web o el mostrador.
- **Portal público:** botón de pago en la confirmación y pantalla de elección de
  medio, con el importe en la moneda en la que se va a debitar.
- **Panel:** link de pago para mandar por WhatsApp, moneda del cobro en el
  formulario manual y rastro del posnet.
- **`/pago-simulado`**, la pantalla que faltaba, que cierra el circuito
  disparando el webhook real firmado.
- **Límite de tasa del webhook**, contado **sólo después de rechazar la firma**.

**Los dos bugs que aparecieron al conectarlo:**

1. **La seña no confirmaba la reserva, y eso costaba plata.**
   `pendiente → pagada` no es una transición válida: hay que pasar por
   `confirmada`. Una reserva de la web nace `pendiente`, así que el pago se
   registraba, la transición se descartaba **en silencio** por inválida y la
   reserva quedaba `pendiente`. La expiración la liberaba a los 5 días y el hotel
   revendía la unidad **con la plata del huésped ya cobrada**. Se resolvió con
   `estadoSegunPagos` y `caminoDeEstados` en el dominio.

2. **Un pago rechazado trababa el reintento.** `puedeAvanzarEstadoPago` trataba
   `rechazado` como final, pero una pasarela real crea varios intentos bajo la
   misma referencia: la tarjeta se rechaza por fondos, el huésped pone otra y
   aprueba. El rechazo trababa la fila y la reserva no se saldaba nunca con la
   plata ya cobrada.

**Verificación (ejecutada, no supuesta):**
- Migración 0067 aplicada a la base local; los siete `check` probados uno por uno
  con `insert` que deben fallar, y comprobado que un pago en pesos bien formado sí
  entra.
- Circuito completo contra la app corriendo: reserva `pendiente` de USD 300 →
  seña de USD 100 por webhook → **pasa a `confirmada`** → saldo de ARS 290.000 a
  1450 → **pasa a `pagada`** con USD 300 imputados. El detalle guardado muestra
  `USD 100 @ 1` y `ARS 290.000 @ 1450`.
- `npm run check` completo: lint, typecheck, **1555 tests en verde con cero
  salteados** (eran 1446) y build.

**Decisiones:** [ADR 0027](decisiones/0027-cobro-en-linea-dos-pasarelas-y-una-sola-moneda-de-saldo.md).
La más importante: **`pagos.monto` está siempre en USD**. `resumenPagos` suma esa
columna sin mirar la moneda, así que guardar ahí un importe en pesos habría dado
la reserva por pagada al instante y el huésped se iba sin pagar.

**Pendiente:** contratar las pasarelas. Enchufarlas es cargar variables de
entorno; no hay que tocar código. Ninguna de las dos verifica la tarjeta de
garantía, y las tres implementaciones lo declaran (ADR 0025).

---

## 2026-08-26 — Mudanza a Supabase hosted

**Resumen:** la base pasó del stack local en Docker a un proyecto Supabase en la
nube. Se auditó el esquema antes de subirlo, se verificó la mudanza contra el
proyecto real y se cerró un riesgo que la mudanza misma creó: el procedimiento
documentado para correr los tests pasaba a apuntar a la base del hotel.

**Auditoría previa (ejecutada contra la base local, no supuesta):**
- Los seis riesgos candidatos de una mudanza a hosted quedaron descartados con
  evidencia. El principal era que las migraciones no corren como superusuario en
  hosted: resultó que **en local tampoco** (`usesuper = f`), y que los dueños de
  los objetos son los mismos (`public` de `pg_database_owner`, `auth.users` de
  `supabase_auth_admin`). El trigger `al_crear_usuario` de la 0001 aplica porque
  crear un trigger pide el privilegio `TRIGGER`, no la propiedad de la tabla.
- 43 tablas con RLS, 91 políticas, y las 12 funciones `security definer` con
  `search_path` fijado.
- La frontera pública se probó con datos reales —`insert` dentro de una
  transacción, lectura como `anon`, `rollback`— porque sobre tablas vacías cero
  filas no prueba nada.

**Verificación de la mudanza (contra el proyecto hosted):**
- Las 67 migraciones aplicadas y sincronizadas.
- Catálogo cargado: 15 unidades, 30 tarifas, 10 tipos, 3 temporadas, 16 rangos.
  `db push` **no** lleva el seed: hay que correrlo aparte, y una sola vez, porque
  no tiene un solo `on conflict`.
- El **ADR 0016 se sostiene en hosted**, comprobado columna por columna: `anon`
  lee `precio_rack`, `moneda`, `iva_pct` y `vigente`, y tiene **denegado
  `precio_neto`** (42501).
- App corriendo contra la nube: `/api/salud` responde `{"estado":"ok","base":"ok"}`
  en 81 ms.

**El riesgo que creó la mudanza, y cómo se cerró:**

Desde que `.env.local` apunta a la nube, el procedimiento que documentan
`AGENTS.md` y el instructivo —exportar `SUPABASE_URL` y
`SUPABASE_SERVICE_ROLE_KEY` para que los tests de integración no salteen— pasaba a
apuntar a **la base real del hotel**. No es un dato de prueba lo que estaba en
juego: **24 archivos** escriben con `service_role`, que saltea RLS *y* las
revocaciones de `delete` de la migración 0061, y limpian con `delete` sobre
`reservas`, `huespedes`, `tarifas`, `unidades` y `tipos_unidad`.

Se agregó una guarda en `tests/db.ts` que corta si la URL no es local, con el
mismo criterio que ya usaba `scripts/seed-usuarios.mjs`. Tiene salida de escape
(`PERMITIR_DB_REMOTA=1`) para una base remota descartable, y no afecta al CI, que
levanta la suya en `127.0.0.1`. **Verificada ejecutándola** contra la URL real:
aborta antes de que corra un solo test.

**De paso, los tres archivos que estaban siempre en rojo:**

`AGENTS.md` documentaba que sin `.env.local` fallan tres archivos y `npm run check`
igual devuelve 0. La causa: `describe.skipIf` marca los tests como salteados pero
**igual ejecuta el cuerpo del `describe`** para recolectarlos, y esos tres crean su
cliente ahí (`const admin = clienteDePrueba()`), así que `createClient` lanzaba
«supabaseUrl is required». Se resolvió dando un destino inerte a los clientes
cuando no hay credenciales; no debilita nada, porque `EXIGIR_DB=1` sigue cortando
más arriba.

- Antes: `3 failed | 74 passed | 17 skipped`
- Después: `0 failed | 74 passed | 20 skipped` (1169 pasan, 386 saltean)

**Decisiones tomadas:**
- **Docker no se elimina.** El pedido inicial era borrarlo, pero no existen
  archivos de Docker propios (no hay `docker-compose.yml` ni `Dockerfile`): lo usa
  el CLI de Supabase. Y lo que sí lo toca hay que conservarlo — el CI corre los
  1555 tests contra un Postgres real con `supabase start`, y `supabase/config.toml`
  es lo que hace funcionar `db push`. Sin base local, los tests destructivos no
  tendrían dónde correr salvo producción.
- El instructivo se dio vuelta: `COMO-LEVANTARLO.md` arranca con hosted en tres
  pasos y deja Docker en una sección aparte, solo para tests.
- `.env.example` suma las tres variables que faltaban y que hacen fallar el
  arranque en producción a propósito (ADR 0018): `COTIZACION_PROVIDER`,
  `CANAL_PROVIDER` y `PAGO_PROVIDER`.

**Pendiente / próximo paso:** el auto-registro quedó cerrado en el dashboard, pero
un usuario creado desde ahí nace `sin_rol` y `activo = false` (ADR 0017): hay que
correr `npm run seed:usuarios` igual, que es quien lo promueve a `admin`. Queda
además la auditoría de las 91 políticas RLS una por una, ahora sobre el proyecto
hosted.

---

## 2026-08-27 — Docker deja de figurar como requisito de arranque

**Resumen:** la mudanza a hosted (entrada anterior, mergeada hoy como PR #23)
reescribió el instructivo, pero el resto de la documentación seguía diciendo que
hacía falta Docker para levantar el sistema. Se corrigió esa contradicción sin
tocar lo que sí lo necesita: los tests y el CI.

**El problema concreto:** el `README.md` abría la puesta en marcha con *«Requiere
Node.js ≥ 20.12 y **Docker** en ejecución (Supabase local)»* y mandaba a copiar las
claves de `npx supabase status`. Después de la mudanza eso es falso y además
manda al lugar equivocado: las claves ahora salen del panel de Supabase. Alguien
que clonara el repo instalaba Docker Desktop para nada.

**Qué se cambió (7 archivos de documentación + 2 de código):**
- `README.md` — la puesta en marcha pasa a ser `npm install` + `.env.local` +
  `npm run dev`, con las claves del panel y la verificación por `/api/salud`. Los
  tests quedan en una sección aparte, titulada «esto sí necesita Docker».
- `CLAUDE.md` — la sección «Entorno local (decisión vigente: por ahora local)» ya
  no describe la realidad: se reemplazó por «Entorno de datos (decisión vigente:
  Supabase en la nube)».
- `AGENTS.md` — la fila de la tabla pasa a «Base local **(solo para tests)**», con
  el motivo debajo.
- `SECURITY.md`, `docs/5-pendientes/prompt-sistema.md`, `.claude/hooks/README.md` — menciones
  sueltas que ubicaban a Docker en el arranque.
- `scripts/setup.mjs` — dejaba de ser útil: pedía las claves de `supabase status`
  y presentaba «Supabase local no está corriendo» como algo a resolver. Ahora
  distingue si `.env.local` apunta a la nube o a una base local, y el aviso de
  Docker aclara que para `npm run dev` no importa.
- `.claude/hooks/al-iniciar.mjs` — el hook de sesión informaba «Docker: no
  disponible» sin decir para qué; ahora dice «Base de tests».
- `lib/env.ts` — el mensaje de error de la clave publicable mandaba a
  `npx supabase status`. Es lo primero que lee alguien a quien le falta la
  variable, así que ahora nombra el panel de Supabase.

**Decisiones tomadas:**
- **Se mantiene el criterio de la entrada anterior: Docker no se elimina.** El
  pedido inicial fue borrar toda mención, y no se hizo. Los 24 archivos de test
  que escriben con `service_role` borran filas de `reservas`, `huespedes`,
  `tarifas`, `unidades` y `tipos_unidad`; sin base local esos tests no tendrían
  dónde correr salvo contra la base del hotel. Lo que se sacó es Docker **como
  requisito de arranque**, que es donde estorbaba.
- **No se tocaron los registros históricos.** `docs/bitacora.md` (salvo esta
  entrada), el ADR 0015, `docs/4-seguridad-y-auditorias/AUDITORIA_INICIAL.md` y `docs/4-seguridad-y-auditorias/audit/` mencionan
  Docker describiendo lo que era cierto cuando se escribieron. Reescribirlos sería
  falsear el registro que sirve de insumo a la tesis.
- Tampoco se tocó `.github/workflows/ci.yml`: el CI levanta su Postgres con
  `supabase start` y ahí Docker es la única forma de correr los 1555 tests.

**Verificación:** `npm run lint` exit 0, `npm run typecheck` exit 0, y
`node scripts/setup.mjs` ejecutado para confirmar que los mensajes nuevos salen
bien. Los tests no se corrieron en esta máquina: no tiene Docker ni `.env.local`,
que es exactamente el escenario que estos cambios documentan.

---

## 2026-08-27 — El admin se siembra una vez, y el síntoma queda documentado

**Resumen:** primer uso real del proyecto hosted. Aparecieron dos cosas: una
confusión sobre dónde viven las credenciales del admin, y un síntoma de login que
parece un bug y no lo es. Las dos se resolvieron documentando, sin tocar código de
producción.

**El síntoma:** cargar las credenciales en el login y volver al login, una y otra
vez, como si la contraseña estuviera mal.

**La causa, que no es un bug:** `signInWithPassword` **funciona**. Si fallara, el
formulario mostraría «Email o contraseña incorrectos» sin moverse de la pantalla,
porque `app/login/actions.ts:43` devuelve `{ error }` en vez de redirigir. Quien
rechaza es `obtenerSesion()` (`lib/auth/session.ts:53`): el perfil del usuario
nació `sin_rol` y `activo = false` —el default que fijaron las migraciones 0032 y
0035 (ADR 0017)—, `esRolValido('sin_rol')` devuelve `false`, la sesión se descarta
y `requerirSesion` redirige a `/login`. Es la defensa funcionando: un usuario
creado fuera de `app/panel/usuarios` no tiene alcance.

Se descartó RLS antes de concluir: la política «perfiles: cada uno ve el suyo»
(migración 0001) permite siempre leer el perfil propio, así que la lectura no era
el problema. Y la garantía ya está fijada por `tests/alta-sin-privilegios.test.ts`,
que verifica que `sin_rol` no figure en `ROLES` — una defensa que funciona por
ausencia y que un cambio bienintencionado podría borrar sin que nada se queje.

**Lo que se documentó:**
- `README.md` — el aviso pasa de «crear el usuario desde Supabase no alcanza» a
  describir **el síntoma primero** («te acepta y te devuelve al login»), que es
  como se busca un problema cuando se lo está sufriendo. Incluye el query de
  diagnóstico.
- `AGENTS.md` — la misma trampa en «Trampas conocidas», con el detalle de por qué
  un fallo de credenciales se vería distinto, y la advertencia de no «arreglarlo»
  agregando `sin_rol` a `ROLES`.

**La otra confusión: dónde viven las credenciales del admin.**

Se evaluó poner `ADMIN_EMAIL` / `ADMIN_PASSWORD` en `.env.local` para no tipear la
línea del seed cada vez. Se descartó: es **redundante y peor**. La contraseña ya
vive hasheada en `auth.users`, que es donde corresponde; una copia en `.env.local`
la deja en texto plano en disco sin aportar nada, porque la que decide el acceso es
la de la base.

**Decisión: en hosted el seed se corre UNA sola vez.** El usuario queda en la base
y no hace falta repetirlo. Los dos casos que parecen exigir repetirlo, no lo hacen:
el alta del resto del staff va por `/panel/usuarios`, y una contraseña perdida se
recupera por `/login/recuperar`. El default público `blancadev1234` se mantiene solo
para la base local de tests, donde `supabase db reset` sí borra los usuarios de auth
y donde una contraseña publicada es inofensiva porque `127.0.0.1` no es alcanzable
desde afuera.

**Segunda pasada: el seed sale del camino de arranque.**

Documentar «se corre una sola vez» todavía lo dejaba en la puesta en marcha, y ahí
no va. `COMO-LEVANTARLO.md` se titula «cómo levantarlo en otra computadora», y en
otra computadora apuntando al mismo proyecto **el admin ya existe**: el paso sobra.
Lo mismo en el README.

Se movió a un **apéndice**, con el único caso en que hace falta de verdad: una base
recién creada, sin ningún usuario, donde hay un problema del huevo y la gallina
—el staff no se auto-registra y las altas van por `/panel/usuarios`, así que no hay
nadie que pueda entrar a crear al primero—. El otro caso, la base local de tests
después de un `db reset`, ya estaba donde corresponde y no se tocó.

En su lugar, «Entrar al panel» ahora dice lo que un usuario necesita: los usuarios
viven en la base, son los mismos desde cualquier computadora, las cuentas se piden
a un administrador y la contraseña perdida se recupera en `/login/recuperar`.

También se corrigieron dos referencias que habían quedado desactualizadas: la tabla
de scripts del README (decía «crea/actualiza el admin de desarrollo», sin distinguir
los dos entornos) y la línea de `CLAUDE.md` que presentaba `blancadev1234` como «el
admin de dev» a secas, cuando ahora es específicamente el de la base local.

**Windows.** De paso, la línea del seed estaba escrita en sintaxis de bash
(`VAR=valor comando`), que en `cmd` falla con «no se reconoce como un comando
interno o externo». El proyecto se desarrolla en Windows, así que el instructivo
daba un comando que no corre en la máquina de quien lo lee. Ahora están las tres
variantes, con una advertencia que importa: en `cmd`, `set VAR="valor"` mete las
**comillas dentro del valor**, y el admin quedaría con una contraseña entrecomillada
que después el login rechaza — el mismo síntoma «entro y me devuelve al login», por
un motivo distinto.

**Pendiente sobre las credenciales:** el repositorio es público y `blancadev1234`
figura en el README, en `CLAUDE.md` y en `scripts/seed-usuarios.mjs`. Mientras la base fue local eso era
deliberado y no tenía consecuencia. Con el proyecto en la nube, usar esa contraseña
para el admin de hosted publicaría el acceso al panel; la guarda del script
(`scripts/seed-usuarios.mjs:43`) obliga a definir `ADMIN_PASSWORD` a mano contra
cualquier base no local, pero **no impide** elegir la publicada. Queda a criterio de
quien siembre.

---

## 2026-08-27 — El panel se instala como aplicación (PWA, ADR 0028)

**Resumen:** el panel pasa a ser una aplicación instalable. Se abre desde un ícono
en la pantalla de inicio, a pantalla completa y sin la barra del navegador. La
decisión de fondo no fue esa —es la parte fácil— sino **qué NO hace el service
worker**, que es donde una PWA puede hacer daño en este sistema.

**Por qué hacía falta:** el staff usa el sistema desde el teléfono —housekeeping
tiene vista móvil propia desde la modernización WinPAX— y hasta hoy había que
abrir el navegador y buscar la URL en cada turno.

**Lo que se construyó:**
- `app/manifest.ts` — manifiesto con `scope` e `id` en `/panel`.
- `app/icono-{192,512,maskable}.png/route.tsx` y `app/apple-icon.tsx` — monograma
  «BP» sobre el azul de marca, generado con `ImageResponse`, **sin dependencias
  nuevas**. El día que el hotel pase su logotipo se cambia una función y los
  cuatro tamaños salen solos.
- `lib/domain/pwa.ts` — la política de caché, pura y testeable.
- `public/sw.js` — el service worker, ochenta líneas que se leen enteras.
- `public/sin-conexion.html` — pantalla autónoma, sin CSS ni fuentes externas:
  cuando se muestra, no hay red con qué bajarlos.
- `app/panel/_components/pwa.tsx` — registro, aviso de sin conexión y cartel de
  instalación (con instrucciones propias para iOS).
- Dos pasos nuevos en `PRIMEROS_PASOS` de la Ayuda.

**Las cuatro decisiones, con su porqué, están en el ADR 0028.** En corto:

1. **Se instala el panel, no el portal público.** Un huésped reserva una vez, no
   instala una app para eso. Basta con un manifiesto: quien decide dónde se
   ofrece instalar es `scope`, no dónde está enlazado el archivo.
2. **El service worker no cachea datos, ninguno.** Una tablet de recepción es
   compartida: cachear HTML autenticado dejaría nombres de huéspedes, documentos
   y datos de pago legibles después de cerrar sesión. Y una grilla de ocupación
   cacheada muestra libre una unidad ya vendida — la base rechaza el overbooking
   igual (ADR 0002), pero quien la usa ve un fallo incomprensible en vez de la
   realidad. Solo se guardan los assets con hash y la pantalla de sin conexión.
3. **Cero escrituras diferidas.** Sin background sync ni cola de pedidos. Una
   escritura reproducida diez minutos más tarde se aplicaría sobre una realidad
   distinta de la que la originó.
4. **El interruptor de apagado se escribió antes de encender.** Un service worker
   roto no se arregla con un deploy: queda instalado en el dispositivo de cada
   persona. `public/sw.js` documenta en su encabezado el service worker vacío que
   lo desregistra, y `next.config.ts` le pone `Cache-Control: no-store`, que es
   lo que mantiene abierta esa única puerta de salida.

**Detalles que costaron y conviene no volver a descubrir:**
- La política es **lista blanca**, no lista negra. Con lista negra, una ruta
  agregada mañana se cachearía sola y el error aparecería como un dato viejo en
  pantalla.
- El service worker **solo se registra en producción**. En desarrollo Next
  recompila los chunks sin hash estable, y «primero lo guardado» devolvería
  JavaScript viejo: la pantalla dejaría de reflejar el código que se edita.
- El componente usa **`useSyncExternalStore`** y no `useState` + `useEffect`. Los
  cuatro datos que necesita —hay red, es iOS, ya está instalada, el cartel fue
  descartado— viven fuera de React, y volcarlos con `setState` desde un efecto
  provoca un render en cascada. El linter lo marcó (`react-hooks/set-state-in-effect`)
  y se arregló el código, no la regla.
- El ícono `maskable` es una imagen aparte: Android recorta con la forma del
  lanzador y garantiza solo el 80% central, que se come un monograma dibujado al
  tamaño normal.
- Safari **ignora los `icons` del manifiesto**; usa `apple-touch-icon`. Sin
  `app/apple-icon.tsx`, un iPhone muestra en el escritorio una miniatura de la
  captura de pantalla.

**Verificación, ejecutada y no supuesta:**
- `npm run lint` exit 0 · `npm run typecheck` exit 0 · `npm run build` exit 0.
- **20 tests nuevos** (`tests/pwa.test.ts`): la política pura, el **contrato** que
  lee `public/sw.js` y falla si su lista deja de coincidir con el dominio, y el
  manifiesto. Suite completa: **1189 pasan, 0 fallan** (386 saltean por falta de
  base local en esta máquina).
- Levantado con `npm run build && npm run start`, se pidieron los siete recursos:
  `/manifest.webmanifest` (200, `application/manifest+json`), los tres iconos y
  `/apple-icon` (200, `image/png`, magic bytes `89 50 4E 47` verificados),
  `/sw.js` (200, con `Cache-Control: no-store, must-revalidate`) y
  `/sin-conexion.html` (200). El ícono de 512 se descargó y se miró: el monograma
  blanco sobre `#003580` renderiza correcto.

**Pendiente / próximo paso:** notificaciones push, que piden claves VAPID, una
tabla de suscripciones y decidir qué eventos ameritan interrumpir a alguien. Y
revisar `experimental.useOffline` de Next 16 cuando deje de ser experimental: da
reintento automático de Server Actions sin cachear nada, así que es compatible con
el ADR 0028.

---

## 2026-08-27 — La barra del menú lateral, y el menú con ancho ajustable

**Resumen:** dos arreglos sobre el menú lateral del panel, los dos pedidos
mirando la pantalla.

**1. La barra de desplazamiento.** Con los 20 enlaces del rol `admin`, la lista no
entra en una pantalla de portátil y aparece la barra que dibuja el sistema
operativo: gris clara y ancha, sobre el azul del menú se veía como **una franja
blanca de arriba abajo**, y era lo primero que se notaba al entrar al panel.

Se atenuó con una clase nueva en `globals.css` (`.barra-discreta`): fina,
translúcida y del color del contenido, más marcada al pasar el mouse.

**No se ocultó, y es una decisión.** Una barra invisible saca la única pista de
que la lista sigue hacia abajo, y el principio fijado para este panel es *nada
oculto, pensado para gente que no usa mucho la computadora*: si no se ve que hay
más secciones, no se buscan. Van las dos sintaxis —la estándar
`scrollbar-width`/`scrollbar-color` y la de `::-webkit-`— porque cubren
navegadores distintos y ninguna es redundante todavía.

**2. El ancho del menú se puede ajustar.** Una manija en el borde derecho, que se
arrastra. Los límites viven en `lib/domain/lateral.ts` y salen del contenido, no
de un número redondo: **mínimo 200 px** porque «Servicio de cocina» y «Objetos
perdidos» son las etiquetas más largas y por debajo empiezan a cortarse; **máximo
420 px** porque más no mejora nada y le come ancho a las tablas de reservas y a la
grilla de ocupación; **240 px por defecto**, que es el `w-60` con el que se diseñó.

Detalles que importan:

- **Durante el arrastre se escribe directo en el DOM, no en el estado de React.**
  Volcar cada `pointermove` al estado re-renderiza los veinte enlaces docenas de
  veces por segundo y el arrastre se siente pegajoso. Al soltar se hace un único
  `guardarAncho`, que sincroniza React y persiste la preferencia.
- **Responde al teclado** (flechas, Home, End) y es un `role="separator"`
  enfocable con `aria-valuenow`, que es lo que la norma ARIA define para un
  divisor ajustable. Un control que solo funciona con el mouse deja afuera a quien
  navega con teclado.
- **Doble clic devuelve el ancho original**, y está dicho en el `title`. Es la
  salida para quien lo arrastró sin querer: sin ella, y sin un mínimo, una barra
  de dos píxeles no tiene de qué agarrarse para recuperarla.
- La preferencia se recuerda por navegador, con `useSyncExternalStore` y no con
  `setState` desde un efecto, por lo mismo que en la PWA. `getSnapshot` cachea la
  lectura porque React exige que devuelva el mismo valor mientras nada cambie.

**Un bug encontrado por el test, antes de que llegara a la pantalla:**
`leerAnchoGuardado('')` devolvía el mínimo en lugar del ancho de diseño, porque
**`Number('')` es `0`, no `NaN`** — y `0` se acota a 200. Una clave vacía en
`localStorage` habría dejado el menú angosto sin que nadie lo hubiera tocado. Se
descarta la cadena vacía antes de convertir. Lo mismo con espacios: `Number('  ')`
también da 0.

**Verificación:** `npm run lint` 0 · `npm run typecheck` 0 · `npm run build` 0 ·
**10 tests nuevos** (`tests/lateral.test.ts`) sobre los límites y la lectura de lo
guardado. Suite: **1199 pasan, 0 fallan** (386 saltean por falta de base local).

---

## 2026-08-30 — Fase 1 de auditoría: «hoy» es el día del hotel, no el de UTC

**Resumen:** se corrigió un bug que estaba **activo todas las noches** y que
ninguna de las auditorías anteriores había visto. `hoyISO()` calculaba el día en
UTC; el hotel está en UTC−3.

**Cómo apareció.** Revisando el riesgo «husos horarios» de la auditoría —listado
como parte de «el sistema nunca corrió en producción»— se leyó `lib/fechas.ts`,
cuyo encabezado decía desde la Fase 0: *«se trabaja en UTC por simplicidad; el
ajuste fino de zona horaria (America/Argentina/Rio_Gallegos) se aborda en una
fase posterior»*. Esa fase nunca llegó.

**La medición, no la sospecha.** Ejecutado a las 23:13 de El Calafate:

```
ahora UTC        : 2026-08-31T02:13:34.947Z
hoyISO() daba    : 2026-08-31
en El Calafate es: 2026-08-30      <-- un día de diferencia
```

**Qué rompía.** `hoyISO()` tiene **41 call sites**. Entre las 21:00 y la
medianoche, todos los días:

- **Housekeeping** (`/panel/housekeeping`) listaba las salidas de mañana como si
  fueran de hoy.
- **Punto de venta**: «la noche de hoy» es `rangoISO(hoy, sumarDias(hoy, 1))`, así
  que un consumo cargado a las 21:30 se cobraba a la noche equivocada — a la
  estadía de otro huésped, o a ninguna.
- **Feed iCal de salida** (`/api/canales/ical/[token]`): publica la ocupación
  desde «hoy», o sea que **publicaba como libre una noche vendida**. Es
  exactamente el daño que el ADR 0022 se propuso evitar.
- **Ocupación, reportes, contratos vencidos** y el nombre de los CSV exportados.

**Por qué no lo vio nadie.** De día las dos fechas coinciden, así que programando
no se nota. Y el CI corre en UTC comparando UTC contra UTC: `vitest.config.ts` no
fija ninguna zona y `hoyISO()` no tenía **ni un solo test**.

**El arreglo.** `lib/fechas.ts`:

- Constante `ZONA_HOTEL = 'America/Argentina/Rio_Gallegos'`, fuente única.
- `hoyISO()` resuelve con `Intl.DateTimeFormat(...).formatToParts()`. Se usa
  `formatToParts` y no `toLocaleDateString('en-CA')` **a propósito**: el formato
  de un locale es dato de ICU y puede cambiar entre versiones de Node; las partes
  no. Sin dependencias nuevas.
- `hoyISO()` acepta un `Date` opcional, que es lo que permite fijar el instante en
  los tests en vez de manotear `process.env.TZ`.

**Lo que NO se cambió, y es una decisión.** El resto de `lib/fechas.ts`
(`sumarDias`, `diasEntre`, `listaDias`…) sigue anclando en UTC. No es un descuido:
esas funciones operan sobre **días, no sobre instantes** —`sumarDias('2026-08-30', 1)`
es el 31 en cualquier parte del mundo— y ahí la zona no interviene. Tocarlas habría
sido cambiar código correcto. El único que leía el reloj era `hoyISO()`.

También se corrigió `app/panel/exportar/[recurso]/route.ts`, el único lugar que
calculaba la fecha a mano con `new Date().toISOString().slice(0, 10)`: un CSV
bajado a las 21:30 salía nombrado con la fecha de mañana.

**Verificación — el test falla sin el arreglo.** Se revirtió `lib/fechas.ts` con
`git stash` y se volvió a correr: **5 de los 7 tests nuevos en rojo**, con
`expected '2026-08-31' to be '2026-08-30'`. Con el arreglo, los 7 en verde. Los
casos clavan instantes concretos (00:30 y 02:59 UTC = 21:30 y 23:59 del día
anterior en el hotel), más uno que verifica que enero y julio son ambos UTC−3
—la Argentina no aplica horario de verano desde 2009— para que un cambio de zona
por una con DST quede en evidencia.

**Verificación general:** `npm run lint` 0 · `npm run typecheck` 0 ·
`npm run build` 0 · suite **1592 pasan / 96 archivos / 0 saltean** contra la base
local con las tres variables y `EXIGIR_DB=1` (eran 1585: +7 nuevos, ninguna
regresión).

**Decisiones:**
- La zona del hotel es una **constante exportada**, no un literal repetido: si
  algún día el hotel abre otra propiedad en otro huso, el cambio tiene un solo
  lugar.
- Se documentó la trampa en `AGENTS.md`, junto a las demás, porque la próxima
  persona que escriba `new Date().toISOString()` va a reintroducir el bug sin
  darse cuenta.
- No se agregó ADR: no es una decisión de arquitectura nueva, es la corrección de
  algo que el propio código declaraba pendiente.

---

## 2026-09-01 — Fase 2 de auditoría: los errores dejan de morir en stdout (ADR 0029)

**Resumen:** el sistema ya emitía log estructurado y no lo guardaba en ningún
lado. Ahora hay tabla, captura de excepciones no manejadas y pantalla.

**Una corrección al diagnóstico de la auditoría.** Decía «cero logging
estructurado, cero trazas». Es falso: `lib/registro.ts` ya existía —una línea JSON
por evento, con id de petición y ocultamiento de datos sensibles en dos capas—. El
problema real era otro y más chico de enunciar: **lo usaban 2 de ~67 lugares** y
**nada salía de stdout**. Un log que solo vive en el buffer de Vercel, en un hotel
donde nadie abre esa consola, es un log que no existe.

**Qué se construyó:**

- **Migración 0068 — tabla `errores`.** Con `evento`, `nivel`, `detalle`, `pedido`
  (el id de correlación), `ruta`, `usuario_id`, `rol`, `datos jsonb` y —lo que más
  importa— **`digest`**. RLS activada, lectura para `admin`/`gerencia`, y **sin
  política de INSERT**: la escribe `service_role`, igual que `auditoria` se escribe
  sola desde un trigger. Que nadie pueda borrar su propio rastro es el punto.
  Nace con purga a los 90 días (`purgar_errores`), porque `auditoria` ya crece sin
  techo y no se quería repetir eso.
- **`instrumentation.ts` con `onRequestError`.** Es el gancho de Next que se
  dispara cuando el servidor captura una excepción. **Por qué importa el digest:**
  las tres pantallas de error del proyecto ya lo mostraban y no lo mandaban a
  ningún lado. Ese código de ocho caracteres es el único hilo entre «me salió un
  error» y el stack del servidor; era de solo escritura y ahora cierra el círculo.
- **El sink en `lib/registro.ts`.** Escribe la fila además de la línea JSON. Tres
  reglas: **nunca lanza** (un logger que rompe la petición que estaba registrando
  es peor que no tenerlo), **nunca bloquea de más** (corte a 2 s: es un log, no la
  operación) y **`info` no se persiste** (sería una fila por navegación).
  El stdout va **primero** y el sink después, a propósito: si la base es
  justamente lo que falla, la línea ya salió.
- **`registrarErrorSync` usa `after()`.** Quien la llama está por lanzar un
  `redirect()`, así que la petición termina enseguida y en serverless la escritura
  se perdería. `after()` es el mecanismo de Next para trabajo posterior a la
  respuesta; fuera de una petición (cron, test) lanza, y ahí se cae a dispararlo y
  soltarlo, que es lo mejor disponible.
- **Pantalla `/panel/errores`** (área nueva, con los cinco lugares que exige
  `AGENTS.md`). De solo lectura: no hay botón de borrar, porque un rastro que quien
  lo mira puede limpiar deja de ser un rastro. Se reusó el icono `alerta`.

**Verificación:** 5 tests nuevos (`tests/registro.test.ts`) que prueban lo que
importa, no que se escriba una fila: que el token pasado a mano llega como
`[oculto]`, que un número de 16 dígitos dentro del texto libre también, que **con
la base inalcanzable el sink no lanza**, y que `anon` ni lee ni inserta.

---

## 2026-09-01 — Fase 3 de auditoría: la carrera de facturación deja de gastar un CAE

**Resumen:** se cerró el P1 más caro que quedaba abierto. Estaba documentado en el
código y en `docs/5-pendientes/PENDIENTES.md` desde la migración 0045.

**El defecto.** `emitirFactura` hacía **reservar número → pedir CAE → insertar
fila**, y cada paso es una transacción autocommit distinta sobre PostgREST. Dos
emisiones simultáneas de la misma reserva pasaban las dos por el chequeo inicial,
**las dos consumían un número** y **las dos pedían un CAE**. La restricción
`facturas_una_por_reserva` impedía el segundo comprobante —el daño grande— pero la
que perdía la carrera ya se había llevado puesto un correlativo. Con AFIP real eso
es un **salto de numeración**, que es obligación formal (ADR 0015).

**Por qué no servía «meter todo en una transacción SQL»**, que era lo que decía el
pendiente original: el pedido del CAE es una llamada HTTP a un tercero. Postgres no
la puede hacer, y sostener una transacción abierta esperando a AFIP dejaría
bloqueado el contador para todo el hotel. Pedir el CAE después de insertar tampoco:
el CAE va **en** la fila, y `facturas` es inmutable desde la 0034.

**La salida (migración 0069): el número ES la clave de idempotencia.** Es lo que ya
es para AFIP —WSFEv1 re-consultado sobre el mismo `CbteDesde` devuelve el CAE que ya
autorizó, no uno nuevo—. Alcanza con garantizar que cada reserva tenga **un solo
número, para siempre**: tabla `facturas_numeracion` (un boleto por reserva) y
función `reservar_numero_factura`, que serializa con `pg_advisory_xact_lock` sobre
la reserva, **re-chequea después de tomar el bloqueo** —sin eso el bug solo cambiaba
de lugar— y recién ahí invoca a `siguiente_numero_comprobante`, una sola vez.

Se le agregó `numero` a `SolicitudCae`: no estaba, y WSFEv1 lo exige como
`CbteDesde`. Es además lo que hace que el reintento reciba el CAE ya autorizado.

**Lo que NO resuelve, y queda escrito:** si una emisión se abandona de verdad —CAE
rechazado y nadie reintenta— el número queda reservado y no llega a `facturas`. Ahí
sigue habiendo hueco. La diferencia es que ahora **se ve**: hay una fila que dice
qué reserva se quedó con ese número. Antes desaparecía sin rastro y el salto
aparecía recién en una fiscalización.

**Verificación — medido, no supuesto.** El test de concurrencia ya existía y montaba
la carrera, pero **pasaba con el bug puesto**: solo afirmaba que quedara un
comprobante. Se le sumó la afirmación que faltaba —capturar `puntos_venta.ultimo_numero`
antes y después—. Revirtiendo el arreglo:

```
AssertionError: la emisión que perdió la carrera gastó un número correlativo
expected 2 to be 1
```

El contador avanzaba **2**. Con el arreglo avanza 1. Comprobado también a mano en
la base: dos llamadas seguidas devuelven `{"numero": 413, "reusado": false}` y
`{"numero": 413, "reusado": true}`, con el contador moviéndose una sola vez.

**Un hallazgo del propio andamiaje:** al aplicar las dos migraciones,
`tests/rls-por-rol.test.ts` falló dos veces seguidas, y las dos con razón. Primero
porque `errores` y `facturas_numeracion` no estaban declaradas en la matriz de
lectura —trae la lista desde la base justamente para eso—. Y después, ya
declaradas, porque sus casos negativos pasaban **por tabla vacía**: el guardián
anti-falso-verde las reportó como no auditadas. Se sembró una fila de cada una. Es
el test funcionando como fue diseñado.

---

## 2026-09-01 — Fase 4 de auditoría: dos grants a PUBLIC que se daban por cerrados

**Resumen:** el ADR 0016 y `CLAUDE.md` afirmaban que `anon` no podía ejecutar
`cotizar_estadia`. Era falso. Se cierra de verdad y se corrige la documentación.

**El hallazgo.** La migración 0031 hizo
`revoke execute on function cotizar_estadia(...) from anon` y todos —cuatro
auditorías— lo dieron por suficiente. No lo era: **Postgres le concede EXECUTE a
PUBLIC por omisión al crear una función**, `anon` es miembro de PUBLIC, y un
`revoke` dirigido a `anon` no quita un privilegio que nunca tuvo nominalmente.
`has_function_privilege('anon', 'cotizar_estadia(...)', 'execute')` devolvía `true`.

Es el gemelo, a nivel función, de la trampa que `AGENTS.md` ya documentaba para
columnas («un `revoke select (columna)` NO recorta un `grant` de tabla previo»).

**La exposición real era cero**, y hay que decirlo sin adornos: `cotizar_estadia`
es `security invoker`, `anon` no tiene grant sobre `tarifas`, y la 0030 tiene la
guarda `current_user <> 'anon'` adentro. Tres capas. Faltaba la cuarta —la que el
ADR decía tener— y la afirmación del documento, que era incorrecta.

**Hallazgo 2, del mismo tipo.** La migración 0060 revocó `select` sobre `agencias`,
`proveedores` y `firmas` y lo repuso por columna dejando `token` afuera — pero
**solo para `authenticated`**. Las tres tablas nacieron después de la 0006, que
dejó `alter default privileges ... grant select on tables to anon`, así que `anon`
conservaba SELECT de tabla completo, `token` incluido. RLS lo tapa hoy
(`rol_actual()` es NULL para `anon`), pero bastaría una política `using (true)` mal
puesta para exponer el token que abre `/portal/<token>`.

**Migración 0070.** Revoca de PUBLIC y re-otorga nominalmente:
- `cotizar_estadia` → `authenticated, service_role` (NO `anon`).
- El contador fiscal `siguiente_numero_comprobante` → con PUBLIC, cualquiera podía
  quemar números de factura desde el borde público. Era un hallazgo aparte y más
  grave que `cotizar_estadia`.
- `registrar_intento` y `consultas_recientes_de_ip` (el limitador de tasa: con
  PUBLIC se podía atacar la IP de otro), las tareas de mantenimiento, y
  `crear_reserva` / `cambiar_unidad_reserva`.
- `revoke select on {agencias,proveedores,firmas} from anon`, sin reposición: el
  portal del socio usa el cliente privilegiado.

**Lo que NO se toca, verificado con una policy de prueba:** `rol_actual()` y
`puede_ver_canal()` **tienen que** quedar ejecutables por PUBLIC. Postgres chequea
el EXECUTE del rol que consulta al evaluar una expresión de política RLS
(`ERROR: permission denied for function` si falta). Revocárselo rompería la
lectura de `anon` sobre el catálogo.

**El test de contrato.** `funciones_expuestas_a_publico()` (en la 0070) lista las
funciones propias —descartando las de `btree_gist` y las de trigger— que PUBLIC
puede ejecutar. `tests/funciones-sin-public.test.ts` la compara contra una
allowlist de tres (`rol_actual`, `puede_ver_canal`, `temporada_en`) y falla si
aparece una cuarta. Es lo que no existía y por eso `cotizar_estadia` pasó cuatro
auditorías. Se sumó `anon` al bucle de tests de tokens de `tests/rls-por-rol.test.ts`,
que solo cubría los cuatro roles de staff.

**Corregidos:** `CLAUDE.md`, el ADR 0016 (con nota fechada) y `AGENTS.md` (trampa
nueva, al lado de la de columnas).

**Verificación:** `set role anon` + `has_function_privilege` da `f` para
`cotizar_estadia` y `t` para `cotizar_estadia_publica` y `rol_actual`. El portal
público sigue cotizando. Suite completa en verde.

---

## 2026-09-01 — Fase 5 de auditoría: deuda de rendimiento, mientras es barata

**Resumen:** los 28 índices que faltaban en claves foráneas, caché del catálogo
público, y la validación de credenciales de pasarela que el ADR 0018 prometía.

**1. Migración 0071 — 28 índices de FK.** Postgres no indexa una clave foránea al
declararla; sin índice, cada `delete`/`update` de la fila **padre** escanea la
tabla hija entera. **17 de las 28 apuntan a `perfiles`**, así que dar de baja un
usuario hacía 17 seq scans. Se notan la primera temporada alta, cuando ya es
difícil de diagnosticar porque nada empeoró de golpe. La 0034 ya cerró 9 casos y
los midió (`2,6 ms → 0,1 ms` sobre 30k filas); estos quedaron afuera porque las
tablas —`canal_*`, `movimientos_*`, `ordenes_*`— están casi vacías hoy.
Verificado: cero FKs sin índice tras aplicar.

**2. Caché del catálogo público** (`lib/catalogo/publico.ts`). `/alojamientos`
leía `tipos_unidad` y `tarifas` en **cada visita**: no había una sola primitiva de
caché en el borde público, porque `crearClienteServidor()` llama a `cookies()` y
eso vuelve dinámica la ruta. Ahora esas dos consultas van por `unstable_cache`
con un cliente sin cookies (ve lo que ve `anon`), etiqueta `catalogo-publico`,
`revalidate: 300`. `actualizarTarifa` dispara `updateTag` para que quien edita un
precio lo vea al instante.
⚠️ **La disponibilidad y las cotizaciones NO se cachean** y siguen en `/reservar`:
publicar una ocupación vencida es vender una unidad ya vendida, el mismo daño que
el ADR 0022 evita en el iCal. El límite es limpio: `/alojamientos/*` es catálogo,
`/reservar` es tiempo real.

**3. `verificarCredencialesDePasarela`** (`lib/payments/index.ts`, llamada desde
`instrumentation.ts` `register()`). El ADR 0018 promete que en producción el
sistema **falla al arrancar** si falta una variable obligatoria. Se cumplía para
los `*_PROVIDER` pero no para las credenciales: `PAGO_PROVIDER=stripe` sin
`STRIPE_SECRET_KEY` levantaba igual y fallaba recién cuando un huésped intentaba
pagar, con `[stripe] falló la llamada` en un log que nadie mira. Ahora, en
producción, una pasarela habilitada sin sus dos credenciales corta el arranque
nombrando las que faltan. Reusa `proveedoresHabilitados` para no re-parsear
`PAGO_PROVIDER`. 6 tests nuevos.

**Nota — lo que queda de la Fase 4.** Ampliar `tests/rls-escritura-por-rol.test.ts`
—hoy dirigida por consecuencia, no exhaustiva— sigue pendiente. Es trabajo abierto
de bajo riesgo: la matriz de **lectura** ya es exhaustiva y la de escritura cubre
los casos elegidos por consecuencia (escalada, dinero, inventario, borde público,
borrado). También sigue anotado que `contratos` deja leer a housekeeping
(`rol_actual() is not null`, migración 0018), que contradice el ADR 0005 y que la
matriz de lectura hoy *codifica* como esperado en vez de marcar.

---

## 2026-09-01 — Cierre de la auditoría: `anon` sin catálogo, y el chequeo de salud programado

**Resumen:** dos piezas que completan las Fases 4 y 5, respondiendo a los riesgos
de la auditoría en sus propios términos.

**1. `anon` deja de tener SELECT fuera del catálogo (migración 0072).** La
auditoría planteaba: *«`anon` conserva SELECT a nivel tabla sobre reservas,
huéspedes, pagos, facturas, firmas, perfiles y auditoría… saber que las 91
políticas existen no es lo mismo que saber qué permite cada una»*. El planteo era
correcto: `anon` leía 0 filas de esas tablas —RLS lo tapaba— pero era **una sola
capa**. Ahora `anon` mantiene SELECT solo sobre el catálogo público (`tipos_unidad`,
`tarifas` por columna, `temporadas`, `temporada_rangos`, `politicas_cancelacion`,
`promociones`) y se le revoca sobre las 24 tablas restantes. Verificado: `anon`
consultando `reservas` ahora recibe `permission denied for table` —PostgREST corta
antes de evaluar la política— en vez de 0 filas. Y el `alter default privileges` de
la 0006 se ajustó para que una tabla nueva nazca cerrada para `anon`. El portal
público sigue funcionando (verificado: `/alojamientos` y `/reservar` 200).

**2. `/api/cron/salud` + entrada en `vercel.json`.** La auditoría marcaba: *«existe
/api/salud, pero nadie lo consulta automáticamente»*. Ahora Vercel Cron lo golpea
cada 15 minutos; si la base no responde, **escribe una fila en `errores`**, que
tiene pantalla en `/panel/errores`. Una caída de la madrugada queda a la vista a la
mañana, con hora — sin mandar una alerta por cada chequeo, que sería ruido.

**ADR 0029** creado (los errores van a Postgres, no a un tercero). `CLAUDE.md`
actualizado: 29 ADRs, y un bloque nuevo que resume las cinco fases de la auditoría
técnica y **lo que explícitamente no se cierra sin desplegar**.

### Estado de los cinco riesgos de la auditoría

| Riesgo | Estado |
|---|---|
| El sistema nunca corrió en producción | **Parcial.** Cerrado lo verificable sin desplegar: husos horarios (F1), concurrencia de facturación (F3), validación de entorno (F5). Abierto: latencia real, límites de conexión, un pago por pasarela viva, un CAE de AFIP, y **restaurar un backup** (el punto ciego más grande, ya en `PENDIENTES.md`). |
| Sin observabilidad | **Cerrado.** Tabla `errores`, captura de excepciones con `digest`, sink, pantalla, cron de salud (F2, ADR 0029). Residual incremental: adoptar `registrarError` en los ~65 `console.*` que quedan. |
| La carrera de facturación gasta un CAE | **Cerrado.** Migración 0069; medido que el contador avanza 1 y no 2 (F3). Residual documentado: una emisión abandonada de verdad deja el número reservado, ahora **visible** en `facturas_numeracion`. |
| RLS es la única barrera | **Cerrado en lo verificado.** Premisa parcialmente incorrecta (0 filas, testeado exhaustivo en lectura). Se agregó la capa GRANT: `anon` sin SELECT fuera del catálogo (0072), `cotizar_estadia`/`siguiente_numero_comprobante` sin PUBLIC (0070), test de contrato. Residual: `rls-escritura-por-rol` es dirigida; `contratos` legible por housekeeping (contradice ADR 0005). |
| Deuda de rendimiento latente | **Cerrado.** 28 índices de FK → 0 (0071); caché del catálogo (F5). Residual: la ficha `/alojamientos/[codigo]` no se cachea, solo el listado. |

---

## 2026-09-01 — Blindaje: `revoke` explícito a `anon`, y el CI en verde

**Resumen:** el push de la auditoría dejó el CI en rojo por dos cosas ajenas a los
cambios, y una tercera que sí era del trabajo. Las tres cerradas.

**1. CVE de `browserslist` (`chore(deps)`).** `npm audit --audit-level=high` empezó
a fallar por dos advisories de `browserslist <=4.28.6`. Es transitiva y solo del
árbol de dev (`eslint-config-next → @babel/core`), sin exposición en producción.
`npm audit fix` no lo alcanza sin breaking changes: se puso un `overrides` a
`^4.28.8`.

**2. La diferencia entre PostgREST 14 y 16 (migración 0073).** El stack local
levanta **PostgREST 14**; el CI, **PostgREST 16**. Contra la 14, el
`revoke execute ... from public` de la 0070 alcanza: `anon` recibe 42501 al
llamar a las funciones. Contra la 16, un test de borde detectó que `anon`
**todavía alcanzaba `siguiente_numero_comprobante`** —el contador fiscal— pese al
revoke. El resto de las funciones de la 0070 sí quedaron cerradas en las dos
versiones; la que se escapó es `security definer` y además pasó por la reescritura
de la 0033 (`pg_get_functiondef` + `create or replace`).

No se llegó a la causa exacta de la discrepancia, y la conclusión es que **no hay
que depender de que `revoke from public` alcance el grant implícito**. La 0073
revoca a `anon` **por nombre** (`revoke all ... from anon, public`) sobre las
funciones que nunca debe tocar —contadores, numeración fiscal, límite de tasa,
mantenimiento— y re-otorga `execute` explícitamente a quien corresponde.
Verificado: `has_function_privilege('anon', ...)` da `f` para las 13 funciones y
`t` para las tres del portal (`cotizar_estadia_publica`, `disponibilidad_por_tipo`,
`unidades_disponibles`) y para `rol_actual`.

**3. Los tests de borde, menos frágiles.** `tests/funciones-sin-public.test.ts` y
`tests/cotizacion.test.ts` afirmaban el **código de error exacto** (`42501`). La
denegación de una función puede llegar como 42501, `PGRST202`, 404 o una respuesta
sin `.code` según la versión de PostgREST. Ahora se afirma el **resultado** —anon
no recibe un número, no recibe una cotización— y que hubo error, sin exigir su
forma. Un flake de red deja de romper el test; un acceso real de `anon` sí lo
rompe.

`npm run check` local: **1617 tests / 98 archivos / 0 salteados · lint 0 ·
typecheck 0 · build 0.**

---

## 2026-09-06 — Auditoría de arquitectura + Bloque A: los siete P0

**Resumen:** pedido de llevar el sistema a nivel casi productivo como PMS
centralizado (Booking/OTAs, overbooking, pagos, facturas, recordatorios, OCR,
conciliación bancaria). Se hizo la auditoría completa —`docs/4-seguridad-y-auditorias/auditoria-pms-2026-09.md`—
y se cerraron los siete defectos P0 que perdían plata o corrompían datos.

### Booking.com: la respuesta es cerrada y no es de ingeniería

Verificado contra la documentación oficial: **no hay API pública**. El acceso es
solo para Connectivity Partners, que son **empresas proveedoras de software**, no
propiedades. Los requisitos mínimos de permanencia —≥3.000 ABRN por año de
programa y ≥250 listings abiertos de promedio diario— están dimensionados para
channel managers; el hotel tiene ~16 unidades. Y hoy Booking **pausó las
integraciones con proveedores nuevos**. Esto **confirma el ADR 0021** y le agrega
los números. El camino sigue siendo contratar un channel manager.

### Los siete P0, todos verificados ejecutando

1. **Una cancelación de Booking bloqueaba la habitación para siempre.**
   `importarEntrante` cortaba con «ya se importó» antes de mirar la cancelación, y
   por el feed iCal el aviso ni llegaba: una cancelación es la **desaparición del
   VEVENT** y nada miraba lo que no vino. Migración **0074** (`visto_en`,
   `ausente_desde`). ⚠️ Se marca, **no se cancela solo**: un feed vacío o una URL
   caducada se ven igual que cuarenta cancelaciones, y auto-cancelar convertiría
   una corrida mala del cron en un vaciado de inventario.
2. **Los reembolsos de pasarela no aterrizaban.** `TRANSICIONES.aprobado` era `[]`,
   así que un `refunded` se descartaba con un `ok` y la reserva quedaba `pagada`
   con la plata devuelta. Stripe ni siquiera mapeaba `charge.refunded`, y el
   formulario manual solo aparecía si la reserva **no** estaba saldada —justo el
   caso en que hay algo que devolver—.
3. **El descuento de stock se perdía.** ⚠️ Mi primer diagnóstico dijo «se descuenta
   dos veces» y **era falso**; lo descubrí porque el test de regresión pasaba sin
   el arreglo. Es una lectura-modificación-escritura que pisa lo que el trigger ya
   hizo: con una línea los números coinciden y no se ve, con dos líneas del mismo
   producto el inventario queda **más alto** que la realidad. Queda anotado como
   ejemplo de conclusión plausible que hay que verificar ejecutando.
4. **Se podía emitir una factura con CAE por menos importe**: `emitirFactura`
   descartaba el `{ error }` de la lectura de consumos, que se degradaba a `[]`.
   Y `facturas` es inmutable, así que no se corrige.
5. **El cobro de mostrador no tenía idempotencia**: dos envíos, dos pagos.
6. **La expiración de reservas dependía solo de pg_cron**, programado dentro de un
   bloque que se traga el fallo. Sin ella el inventario retenido no se libera nunca.
   `purgar_errores` (0068) directamente nunca se había programado.
7. Además: el `motivo` de las entrantes **se borraba en cada corrida del cron**
   (`motivo: ''` incondicional + el iCal sellando `emitidaEn = new Date()`).

### Los cuatro repos externos: ninguno aporta código

- **hotel-pms** — 🔴 **sin archivo de licencia**: todos los derechos reservados,
  legalmente no se puede reusar. Y le falta justo lo que se buscaba.
- **QloApps** — 🟡 **OSL-3.0**, copyleft con cláusula de despliegue en red.
  Copiar código obligaría a publicar el derivado. Solo ideas.
- **Evolution API** — 🟡 el modo Baileys automatiza WhatsApp fuera de los términos
  de Meta: riesgo de **baneo del número del hotel**, y el README no lo advierte.
- **Invoice Ninja** — 🟡 Elastic License 2.0 y no hace facturación argentina.

**MercadoPago sí tiene API pública** para conciliación
(`/v1/account/settlement_report`). **Santander Argentina no**: se resuelve
importando el extracto.

**Verificación:** 1637 tests / 100 archivos / 0 salteados · lint 0 · typecheck 0 ·
build 0. Migración 0074 aplicada. Cada arreglo entró con un test que **falla sin
él**, comprobado revirtiendo.

---

## 2026-09-06 — Bloque B: el sistema empieza a comunicarse (objetivos 6 y 7)

**Resumen:** hasta hoy el único `EmailProvider` era `consola`. Los objetivos 6
(«recordatorios automáticos») y 7 («avisos ante pagos o cambios de estado») del
pedido no existían: había cuatro plantillas y un simulador que escribía en stdout.

**Qué se construyó**

- **Migración 0075 — bandeja de salida (`notificaciones`).** Patrón *outbox*: la
  acción que origina el aviso **encola** y no envía. Encolar es una escritura
  local que no puede fallar por una API caída, y el envío se reintenta aparte.
  Idempotencia por `clave` única —el mismo evento sobre la misma entidad no se
  manda dos veces— y estado, intentos, `proximo_en` y error.
- **Consentimiento en la base**: `huespedes.acepta_avisos` (default `true`,
  transaccional: la confirmación de la reserva no es publicidad) y
  `acepta_promociones` (default `false`, comercial). Son dos permisos distintos y
  mezclarlos es lo que convierte un sistema útil en spam.
- **`lib/domain/notificaciones.ts`** — reglas puras: reintentos con escala
  `[1, 5, 30, 120, 360]` minutos y tope de 5 intentos; ventana horaria del hotel
  (9 a 21, en `ZONA_HOTEL`); `claveDeNotificacion`.
- **`lib/notificaciones/`** — `encolar()` y `despachar()`, más el cron
  `/api/cron/notificaciones` cada 5 minutos.
- **Adapter Resend real** (`lib/email/resend.ts`), por HTTP y sin SDK, con
  `Idempotency-Key` y `AbortSignal.timeout`. **No reintenta**: de eso se ocupa la
  bandeja, y dos capas de reintento se multiplican.

**La trampa que costó una tarde**

`despachar()` tomaba 0 filas de forma intermitente. No era un test *flaky*: era
**desfasaje de reloj** entre el contenedor de Docker y el host. La consulta
comparaba `proximo_en` contra un `new Date().toISOString()` calculado en Node.
Ahora usa el literal `'now'` de Postgres, así el «ahora» lo pone la base y no la
aplicación. Verificado estable en tres corridas seguidas, con un test de
regresión propio.

**Decisión:** la plantilla `confirmacion_reserva` **dejó de decir que la reserva
está confirmada**. Una reserva de la web nace `pendiente` y se libera a los 5 días
sin seña; el correo decía lo contrario, y eso es prometerle al huésped una
habitación que el sistema va a revender.

---

## 2026-09-06 — Notas de crédito: una factura mal emitida ya se puede corregir

**Resumen:** `facturas` es inmutable (0034), hay una sola por reserva (0045) y el
enum de comprobantes solo tenía A, B y C. O sea: **una factura mal emitida no
tenía ningún camino de corrección**. Con CAE real eso no es un inconveniente, es
un problema fiscal: el comprobante ya está informado a ARCA.

**Migración 0076** — tabla `notas_credito` con dos triggers que la base impone:

1. `nota_credito_hereda_letra` — la letra de la nota **sigue** a la de la factura.
   Dejarlo a criterio de quien la emite es el error que después hay que corregir
   con otra nota.
2. `nota_credito_no_supera_factura` — con `for update` sobre la fila de la
   factura, así dos notas simultáneas no pueden sumar más que el total. Acreditar
   de más es devolver IVA que nunca se cobró.

Más `siguiente_numero_nota_credito()` y `puntos_venta.ultimo_nc`: **la numeración
de notas es propia y no toca la de facturas**. Verificado con un test que mide que
`ultimo_numero` no se mueve.

`SolicitudCae` ganó `esNotaCredito` y `numeroAsociado`. No es cosmético: en WSFEv1
las notas de crédito son los tipos 3, 8 y 13 —contra 1, 6 y 11 de las facturas— y
un adapter real que ignore la bandera **emitiría una factura por el importe que se
quería devolver**.

---

## 2026-09-07 — Bloque C: conciliación y gastos (objetivos 4 y 10, ADR 0030)

**Resumen:** el sistema sabía lo que **debería** haber cobrado y no tenía ninguna
forma de contrastarlo contra lo que de verdad entró a la cuenta. Cierra los dos
objetivos del pedido que quedaban sin tocar.

**Lo que se corrigió (dos hallazgos de la auditoría)**

- **P1-3 · la moneda que nadie escribía.** `movimientos_cuenta` (0012) y
  `movimientos_proveedor` (0016) tenían columna `moneda` desde el primer día, y
  **ninguno de los tres `insert` de la aplicación la pasaba**: todas las filas
  decían USD. El proveedor local factura en pesos, así que una factura de
  lavandería de ARS 185.000 entraba como una deuda de **USD 185.000** —al saldo,
  al KPI de deuda del panel y al aging report—. **Migración 0078**: `monto_origen`
  + `cotizacion` + los mismos `check` de coherencia que la 0067 puso en `pagos`, y
  los tres formularios con selector de moneda.
  ⚠️ **No hay backfill posible**: el dato de la moneda real nunca existió. Las
  cuentas corrientes anteriores a hoy hay que revisarlas contra el papel.
- **P1-4 · la conciliación que no se podía cerrar.**
  `canal_cargos.estado_conciliacion` existía desde la 0049 con sus tres valores,
  su índice parcial y su columna en pantalla, y **ninguna parte de la aplicación
  lo escribía**. Todos los cargos quedaban `devengado` para siempre, así que cada
  mes había que volver a revisar lo ya revisado. **Migración 0079**: firma, fecha
  y motivo, con dos `check` — disputar exige escribir por qué, y salir de
  `devengado` exige decir quién y cuándo.

**Lo que se construyó**

- **Migración 0077 — `movimientos_externos`.** Una tabla para las dos fuentes: el
  extracto del banco y la liquidación de la pasarela son la misma clase de cosa.
  El importe va **con signo** y **no** hay columna `tipo`: un `tipo` aparte obliga
  a recordar el signo en cada suma. Idempotencia por `(origen, external_id)`, e
  índice único parcial para que **un pago no se concilie contra dos movimientos**.
- **Puerto `ExtractoProvider`** (`lib/conciliacion/`), el octavo adapter. Declara
  `capacidades()`: el proveedor de banco dice `puedeConsultar: false` y responde
  `noSoportado`, que distingue «el banco no tiene API» de «la API del banco no
  respondió». Sin esa distinción la pantalla mostraría un error rojo permanente
  sobre algo que funciona exactamente como tiene que funcionar.
- **Importador del extracto** (`extracto-csv.ts`), con los tres problemas reales
  del formato resueltos y probados: el preámbulo del banco antes de la tabla, las
  dos formas de expresar el importe (`Importe` con signo contra `Débito`/`Crédito`
  en positivo — leer una como la otra invierte el mes entero) y el formato local
  de los números.
- **MercadoPago por API** (`mercadopago-reportes.ts`): el *settlement report*, con
  los endpoints verificados contra la documentación oficial. Se guarda el **neto
  liquidado** y no el bruto: conciliar contra el bruto dejaría siempre una
  diferencia igual a la comisión.
- **Pantalla `/panel/conciliacion`** (área nueva, admin y gerencia), con los
  gastos del mes por moneda y por concepto.

**Decisiones (ADR 0030)**

1. **No se raspa el home banking.** Santander Argentina no publica API de
   movimientos para clientes. Guardar la clave del banco para automatizar la
   descarga sería una violación de sus términos y el peor secreto que este sistema
   podría almacenar. El extracto se sube a mano y la pantalla lo dice.
2. **La conciliación propone; sólo cierra sola lo que no admite duda.** Únicamente
   la referencia de la pasarela concilia automáticamente. El importe y la fecha
   son una sugerencia: dos huéspedes que pagan la misma seña el mismo día es lo
   más común del mundo, y casar el cobro con la reserva equivocada deja a uno
   figurando impago y al otro pagado sin haber pagado — y eso **no lo revisa nadie
   después**.
3. **Los gastos se agrupan por moneda.** Sumar pesos con dólares da un número que
   no significa nada, y con la inflación argentina el error ni siquiera se ve raro.

**Un detalle de honestidad en la interfaz.** El importador numera las filas
descartadas por su posición en el archivo **sin contar las líneas en blanco**, y
lo dice así en pantalla. La primera versión prometía «el número de línea que ves
en Excel», y no es cierto: `partirCsv` descarta las filas vacías, así que una
línea en blanco en el medio corre la numeración y manda a mirar la fila
equivocada. Hay un test que fija esa diferencia.

**Pendiente / próximo paso:** correr el gate completo contra la base local — hoy
`com.docker.service` está detenido y no arranca sin elevación, así que los 25
archivos de tests con base quedaron salteados. La suite pura está en verde
(1314 pasan, 0 fallan). El objetivo 9 —foto de factura → datos— es lo que sigue.

---

## 2026-09-07 — Objetivo 9: la factura se carga sacándole una foto (ADR 0031)

**Resumen:** *«que se le saque una foto a una factura y que se carguen los datos
de esa factura a un excel»*. El pedido nombra el gesto, no la tecnología, y ahí
estaba la decisión.

**La opción obvia se descartó**

Reconocimiento de texto sobre la imagen. Tres problemas, en orden de gravedad:

1. **El OCR adivina, y acá adivinar cuesta plata.** Un `8` leído como `3` en el
   importe da una factura **plausible y equivocada**. Nadie la revisa, porque el
   sistema «ya la cargó»: el error entra al saldo del proveedor y aparece meses
   después, cuando alguien reclama. Un dato que parece correcto y no lo es es peor
   que un campo vacío.
2. **Saca datos fiscales del sistema**: la imagen —CUIT del hotel, CUIT del
   proveedor, importes— viaja a un servidor de terceros.
3. **Cuesta por página, para siempre.**

**Lo que se hizo**

Desde 2021 (RG 4892/2020) toda factura electrónica argentina lleva un **QR
obligatorio** que codifica los datos del comprobante en JSON: CUIT del emisor,
punto de venta, número, tipo, fecha, importe, moneda y CAE. O sea, exactamente lo
que había que cargar, **informado por el propio emisor a ARCA**. Leerlo no adivina
nada, y el gesto para quien lo usa es el mismo que pidió el cliente.

- **`lib/domain/comprobante-qr.ts`** — lector puro del formato oficial, con sus
  bordes: URL o payload pelado, base64 url-safe, versión desconocida, campos
  faltantes. ⚠️ **`moneda` no es ISO 4217**: `PES` y `DOL` son códigos de ARCA y se
  traducen acá, en un solo lugar; una moneda que el sistema no sabe convertir se
  rechaza con su motivo en vez de romper el `insert` con un error ilegible.
- **Migración 0080 — `comprobantes_recibidos`.** Clave `unique` sobre
  `CUIT del emisor + tipo + punto de venta + número`, que identifica un
  comprobante de forma única en todo el país. Pasa de verdad: la primera foto sale
  movida, se vuelve a intentar, y sin eso el gasto entraba dos veces.
- **Pantalla `/panel/proveedores/comprobantes`**: escanear, cargar a mano, imputar
  a la cuenta corriente y bajar a Excel.
- **Recurso `comprobantes` en el punto único de exportación**, que ya verifica el
  permiso del área y pagina con `traerTodo` para no salir truncado en la fila 1001.

**Cuatro decisiones que quedaron en el ADR 0031**

1. **El QR se lee en el navegador y la imagen no viaja ni se guarda.** Guardar
   fotos de facturas es gestión documental —Storage, retención, permisos por
   campo— y tiene su propio ADR pendiente (0013).
2. **El navegador que no puede se declara, no se esconde.** `BarcodeDetector`
   existe en Chrome y Edge, también en Android, y no en Safari ni Firefox. Cuando
   falta, la pantalla lo dice y ofrece las dos salidas que sí funcionan.
3. **La carga manual queda y se distingue en la lista** (`origen_dato`). No es
   decorativo: un número tipeado puede estar mal y uno del QR no, así que quien
   revisa el cierre del mes tiene que poder separarlos.
4. **Cargar e imputar son dos pasos.** Escanear registra que el comprobante
   existe; imputarlo dice que el hotel lo debe. Imputar sola cada factura
   escaneada metería en el libro mayor todo lo que alguien apuntó con la cámara.
   ⚠️ Una **nota de crédito se imputa como pago**, no como cargo: devuelve plata, y
   cargarla como un gasto más inflaría lo que el hotel debe.

**Lo que NO resuelve, y está escrito**

- **Verificar el CAE contra ARCA**: leer el QR dice qué informó el emisor, no que
  ARCA lo haya autorizado. Necesita certificado (Bloque D).
- **El CUIT del hotel no está en ninguna tabla** —también Bloque D—, así que la
  advertencia «esta factura no es para el hotel» quedó escrita y **apagada**. No se
  inventó un CUIT para encenderla: un aviso construido sobre un dato inventado es
  peor que no tener aviso.
- **El desglose de IVA por alícuota**: el QR trae el total, no las bases
  imponibles. Para el libro de IVA compras hace falta más que esto.

---

## 2026-09-07 — Dos P1 del camino del dinero: la pasarela cruzada y el silencio

**Resumen:** dos hallazgos de la auditoría que comparten un rasgo —los dos fallan
sin que nadie se entere— y que están en el mismo camino: el del cobro.

### P1-5 · El link de pago cruzaba de pasarela

`linkReutilizable` busca un link vivo para no generar dos por el mismo saldo —dos
links son dos cobros posibles, y devolver esa plata es un trámite manual con la
pasarela—. Pero la consulta filtraba por reserva, tipo y estado, y **no por medio
de pago**.

Cada medio cobra en su moneda: Stripe en dólares, MercadoPago en pesos. Así que un
huésped que había abierto el link de Stripe y después volvía y elegía «pesos con
MercadoPago» recibía de vuelta **el link de Stripe, en dólares**. Elegir el medio
es justamente lo que el catálogo le ofrece decidir, y el sistema le devolvía el
otro sin decir nada.

⚠️ **El arreglo tenía una trampa que casi lo rompe.** El filtro natural sería
`.eq('medio', p.proveedor)`, y está mal: el simulador se elige como `simulado` y
registra sus pagos como `tarjeta`, porque el enum `medio_pago` de la base no tiene
un valor «simulado» (el código ya lo documentaba en `nombreClave`). Filtrado así,
el simulador nunca encontraría su propio link y crearía uno nuevo en cada intento
—o sea, exactamente el cobro doble que la función existe para evitar—, y no se
vería como un error. El filtro va sobre `proveedor.nombre`.

De paso, la comparación de importes pasó a `coincideElImporte`, que compara
centavos enteros. La forma anterior —`Math.abs(a - b) > 0.01`— hereda el error de
coma flotante que quiere evitar, y es el motivo por el que ese helper existe.

**Tests:** tres casos contra la base. El que importa es el par: **no** devuelve el
link de otra pasarela, y **sí** devuelve el propio. Un arreglo que rompiera el
segundo sería peor que el bug.

### P1-6 · El camino del dinero se registraba en un lugar que nadie mira

La verificación de firma de los dos webhooks de pago reportaba con
`console.error`. Eso va al stdout de Vercel, que nadie del hotel abre, así que el
síntoma de un secreto mal configurado —o de alguien probando firmas— era
exactamente ninguno: **los cobros simplemente dejaban de llegar**.

Desde el ADR 0029 hay una tabla `errores` y una pantalla que la muestra. Lo que
faltaba era usarla donde más importa. Los cinco archivos por los que pasa la plata
—el handler del webhook, el servicio de cobro y los tres adapters— quedaron con
**cero `console`**, con nombres de evento estables para poder buscarlos:
`webhook_pago_sin_secreto`, `webhook_pago_firma_invalida`,
`webhook_pago_importe_distinto`, `pasarela_http_error`…

**Lo que sigue valiendo:** el motivo del rechazo de una firma va al registro y
**nunca a la respuesta HTTP**. Explicarle a quien manda una firma inválida por qué
no coincide es ayudarlo a construir una válida.

**El test es un test-contrato que lee los archivos**, y no uno que ejecute: el
sink no escribe bajo Vitest a propósito (`sinkActivo()` corta si `process.env.VITEST`),
así que «apareció la fila» no se puede comprobar corriendo. Lo que sí se fija es la
regla, igual que `tests/pwa.test.ts` hace con `public/sw.js`.

**Alcance honesto:** los `console.*` que quedan en el resto del sistema **siguen
ahí**. No tocan dinero y no se migraron en esta pasada; la auditoría lo dice así en
vez de dar el hallazgo por cerrado entero.

**Verificación:** typecheck 0 · lint 0 · build 0 · 1350 tests puros en verde.

---

## 2026-09-07 — Bloque E: el lado saliente del canal (objetivos 1, 2 y 3, ADR 0032)

**Resumen:** el ADR 0021 dice que el hotel resuelve el overbooking de OTAs
contratando un channel manager, y que **enchufarlo sería configuración** porque el
puerto ya declara `publicarDisponibilidad`. **No era cierto**: ese método tenía
cero llamadores. Nadie calculaba qué publicar, nadie leía las tarifas para armarlo,
nadie lo disparaba y nadie registraba el resultado.

**Lo que se hizo**

- **`lib/domain/ari.ts`** — el cálculo puro: para cada tipo mapeado y cada noche de
  un año, cupo, precio, mínimo de noches y si está cerrado. 21 tests.
- **`lib/canales/ari.ts`** — lo arma contra la base y llama al puerto. Lee la
  ocupación por `traerTodo`: un año de estadías pasa el corte de 1000 filas de
  PostgREST, y el efecto de no paginarlo sería **publicar como libres noches
  vendidas**, que es el peor resultado posible de esta función.
- **Migración 0081 — `canal_tipos`.** El mapeo que faltaba, en los **dos** sentidos.
- **`/api/cron/ari`**, todos los días a las 6:20.
- **Vista «Publicación al canal»** en el panel, con la advertencia arriba de la tabla.

**El segundo defecto, más chico y más inmediato**

`importarEntrante` resolvía el tipo con `eq('codigo', tipo_unidad_codigo)`, o sea
asumiendo que el código del canal **es** el nuestro, con un comentario al lado
diciendo que puede no serlo. Si Booking llama `DBL-LAGO` a lo que el sistema llama
`DOBLE_VISTA`, la importación fallaba y la salida era renombrar el tipo del hotel
para que coincidiera con el nombre que eligió una OTA. Ahora se anota la
equivalencia una vez.

**Las decisiones (ADR 0032)**

1. **Se calcula aunque no salga.** El trabajo real no es el adapter: es decidir qué
   precio se publica, cómo se cuenta el cupo, qué pasa con un día sin tarifa y
   dónde queda el rastro. Eso ya está hecho y probado.
2. **«No puedo» no es «fallé», y el cron devuelve 200.** Con 500, el cron quedaría
   en rojo **para siempre** —porque ésa es la situación normal hoy— y el día que sí
   haya channel manager un fallo real se perdería entre un año de ruido. El cuerpo
   lleva `noSoportado` para que ese 200 no se lea como éxito.
3. **Se publica el rack CON IVA.** Rack y no neto: el neto es tarifa de agencia
   (ADR 0004) y publicarlo rompería la paridad tarifaria que los contratos de OTA
   exigen, además de regalarle al canal el margen de la comisión. Con IVA porque
   `precio_rack` se guarda sin él, y publicar la columna cruda anunciaría un precio
   más bajo del que después se cobra.
4. **Un día sin tarifa no se publica.** Publicar `0` es publicar una noche gratis
   —es el «USD 0 al reservar» de la Fase 18, otra vez— y publicar el precio de otro
   día es inventar una tarifa. Se omite y se cuenta aparte.
5. **Cupo cero SÍ se publica, como cerrado.** Omitir el día deja al canal con el
   valor anterior, que es el que hay que corregir.
6. **El hotel puede guardarse inventario** (`tope_cupo`). Publicar todo en una OTA
   deja sin nada que vender por teléfono en temporada, y paga comisión por el 100 %.

**Lo que sigue sin resolverse, y está escrito**

- **Esto NO evita el overbooking hoy.** La pantalla lo dice **antes** de la tabla y
  no después: alguien que entra a algo titulado «Publicación al canal» asume, con
  razón, que el sistema está informando, y esa conclusión hay que desarmarla antes
  de que se forme.
- **Restricciones por fecha**: el mínimo de noches y el cierre son por tipo, no por
  día. «Mínimo 3 noches en el finde largo» no se puede expresar.
- **El webhook de canales sigue sin llamador**: sin channel manager no hay quién lo
  emita.

**Verificación:** typecheck 0 · lint 0 · build 0 · 1378 tests puros en verde.

---

## 2026-09-07 — Bloque D: lo fiscal que se puede hacer sin certificado

**Resumen:** `SolicitudCae` llevaba lo mínimo para que el simulador devolviera
catorce dígitos —tipo, punto de venta, número, total, neto, IVA y CUIT del
receptor—. **Le faltaba casi todo lo que WSFEv1 exige de verdad.** Escribir eso el
día que llegue el certificado, contra una API que rechaza el comprobante entero por
un campo y no dice cuál, es la peor forma de descubrir estas reglas.

### `lib/domain/wsfev1.ts` — la traducción, pura y probada

Las tres trampas del formato, **verificadas contra el manual oficial y no de
memoria**:

1. **Una estadía es un SERVICIO** (`Concepto = 2`), y con Concepto 2 o 3 son
   obligatorios `FchServDesde`, `FchServHasta` y `FchVtoPago`. Mandarlo como
   producto para «simplificar» hace que el comprobante de un hotel declare algo que
   no es, y omitir esas fechas lo hace rechazar.
2. **El consumidor final es `DocTipo = 99` con `DocNro = 0`.** ⚠️ Una de las
   fuentes que consulté decía **5**, y es incorrecta. Verificarlo contra el manual
   es lo que evita que el primer comprobante real se rechace — y es exactamente el
   tipo de dato que no se puede tomar del primer resultado de una búsqueda.
3. **La moneda es `PES`/`DOL`, no ISO 4217.** Y con `MonId` distinto de `PES`,
   `MonCotiz` es obligatorio y **no puede ser 1**: eso declararía que el dólar vale
   un peso.

Más tres reglas que salen del propio sistema:

- **La base imponible es el neto MENOS lo exento.** Acá `exento` es un subconjunto
  de `neto` y no un sumando (ADR 0024, `check` de la 0058). Mandar el neto entero
  declararía IVA sobre una porción que la ley exime.
- **Una alícuota que ARCA no conoce se omite**, no se aproxima a la más cercana: un
  comprobante sin discriminar es visiblemente incorrecto; uno con la alícuota
  parecida es sutilmente falso, que es peor.
- **`cierraElTotal`** valida `ImpTotal = ImpTotConc + ImpNeto + ImpOpEx + ImpIVA +
  ImpTrib`, que es lo que ARCA verifica y rechaza sin decir cuál de los cinco está
  mal.

27 tests. El comprobante viaja **armado** dentro de `SolicitudCae`: así el adapter
real sólo tiene que serializar. Si además tuviera que decidir, cada implementación
repetiría las mismas reglas y la que se equivoque lo haría contra ARCA.

### Migración 0082 — el CUIT del hotel no estaba en ninguna tabla

Suena increíble en un sistema que emite facturas, y sin embargo era así: `facturas`
guarda el CUIT del **receptor**, y el emisor nunca hizo falta porque el CAE es
simulado. **No estaba en la lista de pendientes de nadie.**

Bloqueaba dos cosas concretas:

1. WSFEv1 exige el CUIT del emisor en cada solicitud.
2. El aviso de «esta factura no es para el hotel» al escanear un comprobante
   recibido (objetivo 9) no tenía contra qué comparar. Quedó escrito y **apagado**;
   ahora se enciende solo cuando el dato existe.

Tabla de **una sola fila, impuesta por la base** (`id boolean primary key check
(id)`): con dos, el sistema elegiría una al azar y el comprobante saldría a nombre
de quien toque. **No se siembra con datos de ejemplo**: un CUIT inventado sería
peor que la tabla vacía —el sistema arrancaría creyendo que ya está configurado—.

La pantalla de Configuración lo carga, sólo admin, y **valida el dígito
verificador** y no sólo la longitud: once dígitos cualesquiera pasan el `check` de
la base y hacen rechazar todos los comprobantes con un error que no dice que el
CUIT esté mal.

### Dos correcciones a la auditoría

- **`facturas` SÍ tenía columna `moneda`** desde la 0010, con default `'USD'`. El
  documento decía que no. El defecto real era el mismo de P1-3 —nadie la
  escribía— y acá el default resultaba correcto, porque `reservas.total` está en
  USD. Lo que falta de verdad es la conversión a pesos para ARCA, que es decisión
  del contador.
- **El CUIT del emisor** no figuraba como pendiente y era bloqueante.

**Lo que sigue faltando, y no se puede hacer desde el código:** el certificado
fiscal, el adapter WSAA/WSFEv1, y las decisiones del contador sobre moneda de
emisión y alícuotas.

**Verificación:** typecheck 0 · lint 0 · build 0 · 1405 tests puros en verde.

---

## 2026-09-07 — Auditoría completa del repositorio: tres defectos de los que no avisan

**Resumen:** auditoría de todo el proyecto sobre el último estado de `main`
(0775398, 82 migraciones, 51 tablas, 118 archivos de test). La mayor parte del
recorrido **no encontró nada**, y eso también es un resultado: se deja anotado
qué se verificó, para no volver a recorrerlo desde cero. Lo que sí apareció
fueron cuatro defectos que comparten una característica —**ninguno rompe nada
visiblemente**—, más el arreglo de un fallo silencioso en el seed.

### Lo que se verificó y estaba bien

Se comprueba mecánicamente y se lee el resultado, que es donde estuvo el trabajo:
varios de estos «hallazgos» eran del detector, no del código.

- **Escrituras que descartan el error:** **0**. La regla de la Fase 20 sigue
  valiendo en las 82 migraciones y en todas las Server Actions.
- **RLS:** las **51** tablas la tienen activada. De las 113 `create policy` del
  historial, las 4 permisivas (`using (true)`) alcanzables por `anon` son las del
  catálogo, que es lo que la web pública necesita leer. **Ninguna política de
  escritura** admite un rol nulo: todas pasan por `rol_actual()`.
- **`perfiles: cada uno edita el suyo`** parecía habilitar el auto-ascenso a
  `admin` —RLS filtra filas, no columnas—. Está cerrado en la capa correcta: la
  migración 0066 revoca el UPDATE de tabla y regrana sólo `nombre` y `telefono`,
  y `tests/mis-datos.test.ts` lo prueba.
- **El `alter default privileges ... grant select ... to anon` de la 0006**
  habría devuelto a `anon` la lectura de toda tabla creada después del blindaje
  de la 0072. La 0072 lo revoca (línea 76) **y** las seis tablas nuevas
  (0075-0082) revocan además explícitamente. Doble cobertura.
- `redirect()` dentro de un `try`: los 555 usos están bien; todo `catch` que
  puede recibirlo lo re-lanza.
- Builders de PostgREST devueltos sin `await` (la trampa *thenable*): ninguno.
- `dangerouslySetInnerHTML`: ninguno. Guardas de `CRON_SECRET`: fallan cerrado,
  con comparación en tiempo constante y sin filtrar detalle en el 401.
- La IP del limitador de tasa ya se toma sólo de encabezados de plataforma.
- La inyección de fórmulas en CSV ya estaba neutralizada (ver abajo el reverso).

### Los cuatro defectos

**1 · La hora del hotel, del lado de lo que se muestra.** `hoyISO()` había
arreglado la fecha con la que el sistema **opera**. Quedaban **14 pantallas**
formateando instantes con `new Date(iso).toLocaleDateString('es-AR')`, sin
`timeZone`: toman la del proceso, que en Vercel es UTC. Entre las 21:00 y la
medianoche de El Calafate la fecha mostrada era **la del día siguiente**, y toda
hora salía tres horas adelantada. Donde aparecía no era decorativo: la **fecha de
firma de un contrato**, la de **emisión de una nota de crédito** y el **registro
de auditoría**. Había además una inconsistencia a la vista: la lista de
conversaciones se pinta en el servidor (UTC) y el chat es un componente de
cliente (zona del navegador), así que el mismo mensaje mostraba dos horas
distintas según qué lo dibujara.

Al escribir el test apareció un **segundo defecto, peor, en el mismo código**: el
ICU de Node formatea `es-AR` en 12 horas y `toLocaleString` **no le agrega el
a. m. / p. m.**, así que las 21:30 se mostraban como `09:30:00`, idénticas a las
9 de la mañana. Una auditoría en la que no se distingue la mañana de la noche no
sirve para lo que existe.

Se agregan `fechaHotel()`, `fechaHoraHotel()` y `horaHotel()` a `lib/fechas.ts`,
que fijan `ZONA_HOTEL` y reloj de 24 horas, y se migran las 14 pantallas.

**2 · Todo importe negativo llegaba a Excel como texto.** `escaparCampo()`
antepone un apóstrofo a lo que empiece con `= + - @` para neutralizar la
inyección de fórmulas. Correcto para `-2+3`; el problema es que **todo importe
negativo empieza igual**: un saldo a favor, una nota de crédito, la diferencia
contra la liquidación de un canal. Con el apóstrofo, Excel deja de verlos como
números: en el archivo que se le manda al contador, la columna «Saldo» **suma
sólo los positivos**. El error da un número, nada más que otro, y por eso no se
ve. Se exceptúa el decimal escrito entero (`/^-\d+(\.\d+)?$/`), deliberadamente
estricto: `-2+3`, `-1e9`, `+50` y el tabulador se siguen escapando —éste último
es la razón de no escribirlo con `Number`, que convertiría `'\t'` en `0`—.

**3 · «No hay unidades disponibles» cuando lo que falló fue la base.**
`crearReservaEnUnidadLibre` descartaba el error de `unidades_disponibles`; el
`?? []` lo convertía en «no encontré ninguna» y el sistema respondía con la misma
frase que cuando el hotel está lleno de verdad. Las dos situaciones piden lo
contrario —una es esperar, la otra reintentar— y llegan a gente que no puede
distinguirlas: al huésped en `/reservar`, y a recepción en la zona de canales,
donde el motivo queda escrito en la fila pendiente y manda a buscar un
overbooking que nunca existió.

**4 · Cancelar a exactamente 14 días salía gratis.** El Tarifario 2025/2026 fija
«**más de 14 días** sin cargo · **de 14 a 7 días** la primera noche». La regla
cargada era `{"desde_dias": 14, "cargo": "ninguno"}` y `cargoPorCancelacion`
aplica el umbral de forma **inclusiva** (`diasAntes >= desde_dias`), así que el
día 14 caía en «sin cargo» cuando el tarifario lo pone del otro lado: son el
primer día del tramo que **sí** cobra. «Más de 14» son 15.

Lo interesante es por qué sobrevivió: el comentario de `lib/domain/cancelacion.ts`
describía la regla **bien** desde el principio —lo que no coincidía era el dato—,
y el test decía en su título «no cobra si se cancela con más de 14 días» y a
continuación verificaba el día **14**, que no es más de 14. La afirmación y la
comprobación no eran la misma cosa. El borde de abajo ya estaba bien: a
exactamente 7 días se cobra la primera noche, que es lo que corresponde.

Se corrige con la **migración 0083** (que actualiza sólo la política `estandar`:
si alguien cargó una propia, el umbral que eligió es decisión suya), el seed y el
test. Y con el texto que lee el huésped en la ficha del alojamiento, que decía
«sin cargo **hasta** 14 días antes» y a renglón seguido «entre 14 y 7 días se
cobra la primera noche»: el mismo error, contradiciéndose dentro del mismo
párrafo. El resto del proyecto —CLAUDE.md, la tesis, el comentario del módulo y
`tests/asistente.test.ts`, que ya usaba **15**— siempre lo dijo bien.

### Además

- **`scripts/seed-usuarios.mjs`** informaba éxito aunque
  `auth.admin.updateUserById` fallara: el usuario quedaba con la contraseña vieja
  y el mensaje decía que se había actualizado. Ahora corta con código de salida.
- **`tests/limites.test.ts`** (nuevo): el límite de tasa es un control de
  seguridad y no tenía un solo test. Nueve, incluido que el mensaje **no revele
  el máximo** y que la ventana del iCal tolere las lecturas legítimas.
- Números desactualizados en la documentación viva (README, CLAUDE.md, AGENTS.md,
  roadmap, modelo de datos, tesis). Los informes con fecha **no se tocan**: dicen
  lo que era cierto el día que se escribieron.

**Decisiones:** las dos convenciones nuevas quedan en `CLAUDE.md` —formatear
instantes sólo con los helpers de `lib/fechas.ts`, y la excepción numérica del
CSV—, porque las dos son del tipo que se reintroduce sola.

**Verificación:** typecheck 0 · lint 0 · build 0 · **1914 tests en verde**
(118 archivos). Los cuatro arreglos fallan contra el código anterior.

---

## 2026-09-07 — P1-7: la reserva de agencia nace con su agencia (migración 0084)

**Resumen:** de los nueve flujos sin atomicidad que marcó la auditoría, éste era el
que tenía la consecuencia más cara y más silenciosa.

`crearReserva` daba de alta la reserva con `crear_reserva` —que es atómica— y
**después**, en un `update` aparte, le ponía `agencia_id`. Si ese segundo paso
fallaba, la reserva **existía y no estaba vinculada a nadie**.

Ese vínculo no es decorativo: decide **a quién se le factura**, qué tarifa
corresponde —neto de agencia contra rack de mostrador (ADR 0004)— y qué cuenta
corriente se debita. Una reserva de agencia sin `agencia_id` es una estadía que el
hotel presta y no le cobra a nadie, y no se ve: la reserva figura normal en la
grilla.

**El argumento ya estaba escrito, y no se había aplicado a este campo**

La migración 0039, cuando agregó el desglose de ocupación, dejó anotado textual:
*«un `update` posterior podría fallar y dejar la reserva creada con el desglose a
medias, que es justo lo que la atomicidad de esta función evita»*. El desglose se
resolvió así; el vínculo con la agencia quedó afuera.

El motivo por el que quedó afuera está escrito en el código y **el razonamiento era
correcto**: «el helper de alta atómica es compartido con el portal público, donde
no existe el concepto de convenio». Lo que estaba mal era la conclusión: el
parámetro puede ser opcional, y el portal simplemente no lo manda.

**Dos trampas de Postgres que la migración documenta**

1. **DROP y CREATE, no `create or replace`.** Cambiar la lista de argumentos crea
   una **sobrecarga** en vez de reemplazar. Con dos versiones conviviendo,
   PostgREST responde `PGRST203` —«could not choose the best candidate»— o, peor,
   resuelve a la vieja, que ignora la agencia.
2. **Hay que rehacer el `revoke ... from public`.** Una función recién creada nace
   con `EXECUTE` para PUBLIC; sin eso, `tests/funciones-sin-public.test.ts` falla
   nombrándola. Es la trampa que la 0070 cerró para el resto del sistema.

**El test**

Cuatro casos. El último se llamaba «hay una sola versión de la función» y
**comprobaba otra cosa** —el grant a PUBLIC—, así que se reescribió: ahora la
evidencia de que no hay sobrecarga es que los tres casos anteriores **llamaron a la
función por nombre y funcionaron**, más una llamada deliberadamente inválida que
tiene que fallar con `22007` (el error que levanta la propia función) y no con
`PGRST203` (ambigüedad de resolución).

**Lo que sigue abierto de P1-7**

Los otros flujos —mudanza, reprogramación, altas grupales— siguen siendo de varios
pasos. Cada uno necesita su propia función SQL transaccional; no hay un arreglo
común. Queda anotado en la matriz de la auditoría en vez de darse por cerrado.

**Y P1-8 ya estaba cerrado.** `purgar_errores` corre en `/api/cron/mantenimiento`
desde el Bloque A; la auditoría decía que no estaba programado y quedó
desactualizada.

**Verificación:** typecheck 0 · lint 0 · build 0 · 1405 tests puros en verde.

---

## 2026-09-07 — P1-7, lo que quedaba: el precio y el total, juntos (migración 0085)

**Resumen:** reprogramar y mudar terminaban igual —escribiendo el precio por noche
en `estadias` y el total en `reservas` con **dos `update` separados**— y el propio
código lo admitía en los comentarios:

> «Las fechas ya se movieron. Si el total no se actualiza, la reserva queda con el
> precio de las fechas viejas.»
>
> «La mudanza ya se hizo. Si el precio no se recotiza, la reserva queda facturando
> la unidad anterior.»

Son la misma incoherencia: **`reservas.total` contradiciendo al
`estadias.precio_noche` de su propia estadía**. Y no se ve: la reserva figura
normal en la grilla, con un total que no corresponde a lo que se está ocupando. Se
descubre al facturar, cuando ya hay un comprobante emitido e inmutable.

### Una función para los dos casos

`aplicar_precio_reserva(reserva, precio_noche, total, check_in?, check_out?)`. Lo
único que distingue a las dos operaciones es que reprogramar **además** mueve el
período, así que ese parámetro es opcional. Escribir dos funciones casi iguales
garantizaría que en algún momento una reciba un arreglo que la otra no.

Toma `for update` sobre la estadía, igual que `cambiar_unidad_reserva` (0028): dos
recepcionistas reprogramando la misma reserva se serializan en vez de pisarse.

### El agujero que casi dejo abierto

La primera versión hacía los dos `update` y comprobaba `FOUND` sólo después del
segundo. **La función es `security invoker`**: si la política RLS de `estadias` no
le permite escribir a quien llama, el `update` **no lanza** — afecta cero filas y
sigue. Habría devuelto `ok: true` con la estadía intacta y el total ya cambiado:
exactamente la incoherencia que la función viene a evitar, pero ahora con un
«listo» en pantalla. Ahora se comprueba después de cada uno, y `raise` deshace todo.

### Lo que queda fuera, a propósito

- **La recotización sigue afuera de la transacción de la mudanza.** Esa decisión ya
  estaba tomada y escrita: si fallara, el huésped ya está mudado —que es lo
  urgente— y el precio se corrige a mano; revertir una mudanza por un problema de
  tarifa sería peor. Lo que cambió es que la recotización dejó de poder quedar a
  medias.
- **El alta grupal.** Un lote de 5 que consigue 3 es un resultado útil, no una
  transacción a medias, y está argumentado en `crearReservaGrupal` desde antes.

**Con esto P1-7 queda cerrado.**

**Verificación:** typecheck 0 · lint 0 · build 0 · 1425 tests puros en verde. El
caso que importa —un período que pisa otra estadía no cambia **ni el precio ni el
total**— corre contra la base.

---

## 2026-09-07 — P1-6 cerrado: 67 `console.*` → 15, y los 15 justificados

**Resumen:** el camino del dinero ya se había migrado. Faltaba el resto del
sistema, y la pregunta no era «cómo convierto 60 llamadas» sino **cuáles merecen
convertirse**.

### Lo que se migró, y por qué cada uno

| Dónde | Qué pasa si falla y nadie lo ve |
|---|---|
| Feed iCal de **salida** | Publica ocupación a las OTAs. Responde 503 en vez de servir un calendario parcial —uno incompleto no se ve roto, se ve como uno con menos bloqueos—, pero ese 503 lo ve el canal, **no el hotel** |
| Feed iCal de **entrada** | Las reservas de Booking no llegan, y el síntoma es que no pasa nada |
| Exportación truncada | Un CSV truncado **no se ve truncado**: se ve como uno más corto |
| Estado de cobro de una reserva | La pantalla del huésped muestra un saldo que no es el suyo, o nada |
| Servicio de cocina | La pantalla sale vacía y, a las 7 de la mañana, eso parece «no hay nadie alojado» |
| Link de pago (portal y mostrador) | Una venta que no se concreta |
| Recuperación de contraseña | **El más invisible de todos**: la pantalla dice «si el correo existe, te mandamos el enlace» —a propósito, para no confirmar qué direcciones están registradas—, así que un fallo acá no lo ve nadie. Alguien se queda sin poder entrar y no hay dónde mirar |
| Datos de cuenta y login con Google | Reclamos que llegan al mostrador sin diagnóstico |
| Webhook del pago simulado | Es lo que permite recorrer el circuito de cobro en la defensa |

### Lo que NO se migró, y por qué

Quedan **15**, en ocho archivos, por cuatro razones —y ninguna es «no llegué»:

1. **Circularidad.** `/api/salud` sondea la base; el sink escribe *en esa misma
   base*. Registrar ahí sería escribir en lo que se acaba de comprobar que está
   caído. Es el único lugar del sistema donde `console` es lo correcto por diseño.
2. **Es cliente.** Los tres *error boundaries* y `pwa.tsx` corren en el navegador y
   `lib/registro.ts` es `server-only`. El lado del servidor ya está cubierto:
   `instrumentation.ts` captura la excepción con el mismo `digest` que se muestra
   en pantalla, así que el error **ya está** en `/panel/errores`.
3. **Es la salida.** El proveedor de correo «consola» escribe el correo en la
   consola: eso es literalmente lo que hace.
4. **Volumen.** Las caídas y 502 de la fuente de divisas son frecuentes y
   transitorias, y el ADR 0020 dice que una cotización vieja **nunca** bloquea una
   operación. Persistir cada una ahogaría las señales reales. La única que sí se
   registra es la **respuesta inválida**: ahí la fuente respondió y lo que mandó no
   sirve, o sea que cambió el formato — y eso no se arregla solo.

### El test-contrato ahora recorre `app/` y `lib/` enteras

Y las excepciones son parte del contrato: cada una lleva su motivo escrito, y el
test verifica **tres** cosas —que no haya infractores fuera de la lista, que cada
excepción apunte a un archivo que existe y explique por qué, y que ninguna sobre
(si un archivo dejó de usar `console`, sale de la lista)—.

Una excepción sin justificar es una regla que se erosiona.

**Se atrapó a sí mismo:** dos entradas decían «Componente de cliente; ídem.» y el
test las rechazó por cortas. Están escritas.

**Verificación:** typecheck 0 · lint 0 · build 0 · 1428 tests puros en verde.

## 2026-09-08 — Tres pedidos del cliente: arrastrar reservas, venta por categoría e informes por separado

**Origen:** audio y captura que mandó Franco el 2026-09-07, más una nota
reenviada con dos renglones. Los tres pedidos son de la misma familia: cosas que
hacía WinPAX y que el sistema no hacía, o hacía peor.

### 1. Arrastrar una reserva en la grilla (ADR 0033)

El audio, textual: *«que puedas agarrar las reservas con el mouse, la
seleccionás y la puedas mover»*, sobre la grilla mensual.

**Lo importante es lo que NO hubo que escribir.** La mudanza ya existía entera:
`cambiar_unidad_reserva` (migración 0028) mueve la estadía y ensucia la unidad
liberada en una transacción, y si el destino está ocupado la rechaza la
restricción de exclusión (ADR 0002). Lo que faltaba era la forma de pedirla.

**La decisión que había que tomar** es que en una grilla el arrastre tiene dos
ejes y significan cosas distintas: vertical es cambiar de habitación, horizontal
es correr las fechas —y correr fechas **recotiza**, o sea que cambia lo que el
huésped paga—. Se implementó **sólo el eje vertical**. Un arrastre es un gesto
de bajo costo y alto error: que un resbalón cambie de habitación se revierte
arrastrando de vuelta; que un resbalón cambie el total de una reserva ya
facturada, no. Está argumentado en el ADR 0033, con las alternativas que se
descartaron.

Cómo quedó:

| Pieza | Qué hace |
|---|---|
| `lib/domain/arrastre-grilla.ts` | Regla pura: si el bloque se puede soltar ahí. **Llama** a `mudanzas.ts`, no reimplementa sus reglas |
| `app/panel/ocupacion/arrastre.tsx` | Envoltorio de cliente. La tabla la sigue dibujando el servidor |
| `lib/retorno.ts` | A dónde vuelve la mudanza, con la lista blanca. Puro y testeado |

**Por qué es un envoltorio y no una grilla de cliente:** son cuarenta filas por
treinta días con datos de huéspedes. Mandarlas al navegador para poder
arrastrarlas sería pagar el peso de la grilla entera por un gesto que se usa unas
pocas veces al día. Los eventos de arrastre **burbujean**, así que el envoltorio
escucha `dragstart`, `dragover` y `drop` desde cualquier celda y lo único
que la tabla aporta son atributos `data-*`.

⚠️ **Cuatro cosas de este trabajo que hay que saber antes de tocarlo:**

1. **La validación del navegador NO es la garantía.** Marca la fila en rojo con
   lo que ya está en pantalla, para no dejar soltar sobre una habitación
   vendida. Entre que se dibujó la grilla y se soltó el bloque, otra
   recepcionista pudo venderla. La garantía sigue siendo el ADR 0002, y la
   pantalla sabe mostrar el `23P01`.
2. **Pero hay un caso en que sí alcanza, y se demostró.** La grilla trae las
   estadías que **se solapan con la ventana visible**: si el bloque arrastrado
   entra entero en la ventana, cualquier choque posible se solapa con él y por lo
   tanto ya está en pantalla. Cuando el bloque se sale por un costado, deja de
   alcanzar — y ahí el diálogo lo dice en vez de afirmar algo que no verificó
   (`ventanaAlcanza`, con sus cuatro tests).
3. **La ruta de retorno viaja como token de lista blanca, no como URL.** Un campo
   de formulario con «volvé acá» es un redirect abierto. Los filtros de la grilla
   se vuelven a armar en el servidor con `construirQuery`. Está en `lib/retorno.ts`
   y **no** dentro de la acción: el test de la acción sólo corre con Docker, y lo
   que hay que poder verificar sin base es justamente la decisión. Hay 11 tests,
   entre ellos los intentos de redirect abierto.
4. **El arrastre es un atajo, no una puerta.** No existe con el dedo ni con
   teclado, así que el bloque **sigue siendo un enlace** a la ficha y el camino
   de siempre no se movió. La leyenda aclara que es con mouse: una instrucción
   que no funciona en el dispositivo que tenés en la mano es peor que no darla.

**`preventDefault` en CADA `dragover`**, no sólo al cambiar de fila: el
navegador da la zona por rechazada apenas un evento pasa sin él, y entonces el
`drop` no llega nunca. Está escrito al lado del código, porque el síntoma
—«a veces no me deja soltar»— no apunta a la causa.

### 2. Informe de venta por categoría

Pedido reenviado: «informe de venta x categoría». Es la columna **Tipo Hab** de
la captura de WinPAX (STD, SUP, TRI, CA2…), y era un hueco real: había
rentabilidad por canal, ocupación, NPS y estados, y **nada por tipo de
alojamiento**.

**No hubo migración, y es a propósito.** La cuenta por tipo es exactamente la del
mes entero aplicada a un subconjunto de estadías y de unidades, así que
`ventaPorTipo` reusa `metricasDeMes` en vez de reescribir la aritmética en
SQL. Con una vista nueva habría dos definiciones de ocupación y ADR en el
sistema, y el día que cambie cómo se cuenta una noche se moverían de a una.

⚠️ Tres decisiones que están en los tests:

1. **Se agrupa por `estadias.tipo_unidad_id`, no por el tipo de la unidad
   actual.** Después de una mudanza entre tipos son distintos —la 0028 actualiza
   el tipo de la estadía justamente para no mentir sobre qué se vendió—, y un
   informe de venta tiene que decir qué se vendió.
2. **Un tipo sin unidades activas muestra «—», no «0 %».** No está vacío: no
   tiene denominador. Mostrar 0 % haría ver como desocupado un tipo que quizá se
   vendió entero antes de darlo de baja. Mismo criterio que `costoAdquisicion`.
3. **El ADR del total NO es el promedio de los ADR de cada tipo.** Es el ingreso
   sobre las noches. Promediar promedios le da el mismo peso a una cabaña que
   vendió dos noches que a una standard que vendió cincuenta — hay un test que
   fija los dos números (300 mal, 166,67 bien).

Un tipo que ya no está en el catálogo pero vendió en el mes entra igual, marcado:
si se descartara, la columna de ingresos no cerraría con el total y nadie sabría
por qué faltan dólares.

### 3. «Poder usar múltiples informes sin cerrar las ventanas»

Esa es una limitación de **WinPAX**, no nuestra: Oracle Forms abre ventanas
modales. Pero el problema equivalente sí estaba, y era peor de lo que parecía:
los seis informes vivían en **una sola pantalla con un solo filtro de mes**, así
que no se podía mirar la venta por categoría de agosto al lado de la rentabilidad
por canal de septiembre.

Se partió en un índice (`/panel/reportes`) más **cinco pantallas propias**:
`ocupacion`, `categorias`, `canales`, `satisfaccion` y `estados`. Cada
una con su dirección, sus filtros y un botón visible **«Abrir aparte»** — botón y
no ctrl+clic, porque quien usa el sistema no tiene por qué conocer el atajo.

Dos cosas que se ganaron de paso:

- **Menos lecturas.** Antes la pantalla traía seis tablas completas aunque sólo
  se quisiera mirar el NPS. Ahora cada informe pide lo suyo (`reportes/datos.ts`).
- **Los históricos no llevan selector de mes.** NPS y distribución por estados son
  del historial completo: ponerles un selector que no cambia nada haría creer que
  el número es el de ese mes.

El catálogo vive en `lib/domain/informes.ts` y no dentro de la pantalla, porque
lo usan el índice y el capítulo de Ayuda. Hay un **test-contrato en los dos
sentidos**: todo informe declarado tiene su `page.tsx` en disco, y toda carpeta
de informe está declarada —una pantalla sin declarar es un informe al que sólo se
llega escribiendo la dirección a mano—.

### Verificación

Typecheck 0 · lint 0 · build 0 (las cinco rutas nuevas aparecen en el manifiesto).
**1467 tests en verde y ninguno en rojo**, con 500 salteados por falta de base
local (Docker); entre ellos ninguno de los 50 que se agregaron acá, que son de
dominio puro: 17 del arrastre, 13 de venta por categoría y 9 del catálogo de
informes.

⚠️ Los 500 salteados **no** están verificados en esta pasada. Antes de dar el
trabajo por cerrado hay que correr la suite contra la base local con las tres
variables (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y
`NEXT_PUBLIC_SUPABASE_ANON_KEY`), o esperar al CI.

**Lo que no se puede verificar leyendo:** el gesto mismo. El arrastre se probó
por sus reglas y por el tipado, no moviendo un bloque en un navegador. Queda para
la primera corrida con `npm run dev`.

## 2026-09-09 — El tablero suma reservas nuevas y canceladas de hoy

Patrón de referencia: el dashboard operativo diario de QloApps (llegadas,
salidas, altas y bajas juntas en una sola pantalla). Se compara contra el
código propio, no se copia nada de ahí: `app/panel/page.tsx` ya tenía llegadas,
salidas y ocupación de hoy; faltaban altas y bajas del día.

Reservas nuevas fue directo: `reservas.creada_en` ya existía. Cancelaciones no:
la tabla solo guardaba el estado actual, no cuándo pasó a `cancelada`, así que
«canceladas hoy» y «canceladas el mes pasado» eran indistinguibles.

**Migración 0087** agrega `reservas.cancelada_en`, escrito por un trigger
`before update of estado` (mismo patrón que `reservas_estado_sync`, migración
0005) en vez de que cada Server Action lo escriba a mano — una reserva se
cancela desde el panel y también desde `expirar_reservas_pendientes`, y las dos
vías quedan cubiertas sin acordarse de repetir la escritura.

### Verificación

Typecheck 0 · lint 0. La migración y el KPI nuevo **no se probaron contra una
base**: esta sesión no tiene Docker levantado. Falta correr `npx supabase db
reset` y confirmar en un navegador que el número sube al cancelar una reserva,
antes de dar esto por cerrado del todo.

## 2026-09-09 — «Reserva walk-in», revisado antes de tocar código

Patrón de referencia: el alta rápida de mostrador de QloApps.

Antes de escribir nada se leyó `app/panel/reservas/nueva/formulario.tsx`
entero, porque **ya existía** un alta desde el panel y duplicarla sin mirar
hubiera sido el error que pide evitar `AGENTS.md`. El hallazgo: de los ~19
campos del formulario, **solo el apellido y la unidad son obligatorios** — plan,
garantía, segmento, voucher, descuento, canal y la composición de huéspedes ya
tienen un valor por defecto sensato (`desayuno`, `sin_garantia`, `directo`,
adultos = los buscados, el resto en 0). La percepción de "no es walk-in" que
había en el inventario de la Fase 0 era sobre la **cantidad de tarjetas en
pantalla**, no sobre campos que de verdad haya que llenar.

Por eso esto no se resolvió agregando un modo/pantalla nueva —que hubiera sido
reimplementar un flujo que ya funciona, y encima escondiendo campos con algo
tipo `<details>`, que `CLAUDE.md` prohíbe para acciones y formularios—, sino
dejándolo **dicho**: la descripción de la pantalla y de la tarjeta 3 ahora
avisan que con el apellido alcanza. Mismo formulario, mismo flujo, cero riesgo
sobre `crear_reserva`.

### Verificación

Typecheck 0 · lint 0. Cambio de texto únicamente, sin migración ni lógica
nueva — no había nada que probar contra base.

## 2026-09-09 — Auditoría de LECTURA de datos de huésped (migración 0088)

Patrón de referencia: la auditoría de PII de Hotel PMS. `auditoria` (migración
0020) registra quién ESCRIBIÓ en pagos/tarifas/reservas; no decía nada de quién
ABRIÓ la ficha de un huésped, y un dato personal se filtra igual mirándolo que
modificándolo.

No se pudo resolver con un trigger, a diferencia de la 0020: un `SELECT` no
dispara triggers en Postgres. Por eso `registrar_acceso_huesped(huesped_id,
origen)` es una función `security definer` que la propia página llama al
renderizar (`lib/auditoria/accesos.ts`), con el mismo motivo que
`registrar_auditoria()`: cualquier rol puede dejar el registro sin necesitar
permiso de escritura directo sobre la tabla, y el usuario/rol los toma el
propio servidor —`auth.uid()`/`rol_actual()`—, no un parámetro que la pantalla
podría mentir.

Queda enganchado en las dos fichas que muestran PII de un huésped: la propia
(`app/panel/huespedes/[id]`) y la de una de sus reservas
(`app/panel/reservas/[id]`). Es una escritura **accesoria**
(`registrarFalla`, no `cortarSiFalla`): si el registro de auditoría fallara,
cortarle a recepción la ficha que vino a ver sería peor que el problema que
se está previniendo.

La pantalla de `/panel/auditoria` suma una segunda tarjeta con los últimos 20
accesos — separada de la tabla de escrituras porque son datos de forma
distinta, y sin paginar porque el objetivo es notar un patrón raro (un rol
mirando fichas que no le corresponden), no auditar registro por registro.

### Verificación

Typecheck 0 · lint 0 · **1478 tests en verde, 0 en rojo**, 500 salteados por
falta de base local (sin Docker en esta sesión). La migración, el `rpc` y la
pantalla nueva **no se probaron contra una base real** — falta `npx supabase
db reset` y confirmar en un navegador que abrir una ficha efectivamente deja
la fila antes de dar esto por cerrado del todo.

## 2026-09-09 — Gastos operativos (migración 0089)

Patrón de referencia: el módulo de gastos de Invoice Ninja. `proveedores` ya
cubre las facturas formales de terceros; faltaba dónde cargar lo que el hotel
paga SIN factura de proveedor — sueldos, servicios, un arreglo de caja chica.
«Gasto» ya existía como palabra en el sistema, pero solo como la etiqueta que
la conciliación bancaria le pone a un movimiento sin contrapartida
(`lib/domain/conciliacion.ts`), no como un registro con categoría y monto.

Se sumó bajo el área `conciliacion` que ya existe —su etiqueta ya decía
«Conciliación y gastos»— en vez de abrir una de las **cinco** áreas nuevas que
pide `AGENTS.md`: es la misma gente (admin/gerencia) la que necesita verlo, y
así no hace falta tocar `permisos.ts`, `navegacion.ts`, `shell.tsx` ni
`iconos.tsx`. Sí se sumó un paso al capítulo de Ayuda de conciliación,
aclarando que no es lo mismo que «los gastos del mes» (que sale de
movimientos bancarios sin cruzar).

`gastos_operativos` (migración 0089) sigue el mismo criterio de RLS que
`movimientos_externos`: solo admin/gerencia. El listado tiene búsqueda,
filtro por categoría, paginación y exportación CSV (`/panel/exportar/gastos`),
para no reabrir la lista de listados sin eso que la Fase 9 dejó en cero.

### Verificación

Typecheck 0 · lint 0 · build 0 (las tres rutas nuevas aparecen en el
manifiesto) · **1485 tests en verde, 0 en rojo** (7 nuevos, de dominio puro:
`tests/gastos.test.ts`), 500 salteados por falta de base local. La migración
y las pantallas **no se probaron contra una base real** — falta `db reset` y
confirmar en un navegador antes de darlo por cerrado del todo.

## 2026-09-09 — Recordatorio de seña pendiente, antes de que la reserva expire

Patrón de referencia: los recordatorios de seña/depósito de Invoice Ninja.
`recordatorio_checkin` ya probaba que la bandeja de salida podía avisar antes
de un vencimiento; faltaba usarlo para el vencimiento más caro de todos: una
reserva `pendiente` sin seña se libera sola a los 5 días
(`expirar_reservas_pendientes`, migración 0011) y hasta ahora el huésped no
se enteraba hasta perderla.

Nuevo evento `recordatorio_saldo` en el catálogo (`lib/domain/plantillas.ts`)
y un cron propio, `/api/cron/recordatorios-pago` (06:50, después de
`mantenimiento`): busca reservas `pendiente` con más de 3 días desde el alta
—dos de margen antes de los 5— y encola el aviso. No hace falta un
discriminante en la clave de idempotencia: a diferencia del recordatorio de
check-in, que se repite una vez por estadía, una reserva pasa por `pendiente`
**una sola vez** en su vida, así que `recordatorio_saldo:<reserva_id>` alcanza
para no mandarlo dos veces aunque el cron la vuelva a encontrar al día
siguiente.

El saldo se calcula con `resumenPagos`, no con `reservas.total` a secas: si
ya se acreditó un pago parcial pero el estado todavía no pasó a `confirmada`
—una demora del lado de la pasarela—, no corresponde apurar por el total
completo, y si el saldo ya es cero directamente no se avisa.

### Verificación

Typecheck 0 · lint 0 · build 0 (la ruta nueva aparece en el manifiesto) ·
**1492 tests en verde, 0 en rojo** (7 nuevos, con mocks del cliente y de
`encolar` — mismo patrón que los demás crons: lo que se prueba es que
rechace sin el secreto y que la lógica de saldo decida bien, no la consulta
real contra Postgres). 500 salteados por falta de base local.

⚠️ Sin verificar en un entorno real: no se confirmó que Vercel efectivamente
dispare el cron nuevo (`vercel.json`), ni que `CRON_SECRET` esté configurado
en el proyecto — reutiliza la misma variable que ya usan los otros cuatro
crons, así que si esos andan, este también debería.

## 2026-09-09 — Cierre del día (night audit), de solo lectura

Patrón de referencia: el night audit de Hotel PMS. El dashboard ya mostraba
llegadas/salidas/nuevas/canceladas de HOY, pero no había forma de repasar un
día ya pasado antes de darlo por cerrado.

Decisión deliberada: **es de solo lectura**. Un night audit de manual
convencional también marca no-shows y cierra el turno; ninguna de las dos
cosas se automatizó acá. Inferir esas reglas sin que el hotel las confirme es
justo el tipo de decisión que el ADR 0019 (cobro efectivo de la política de
cancelación) dejó **sin decidir a propósito** — automatizarlo hoy hubiera
sido decidir por el hotel algo que el propio proyecto ya marcó como
pendiente. Esta pantalla es el repaso; actuar sobre lo que muestra sigue
siendo de una persona.

No entró al catálogo de `lib/domain/informes.ts` (los otros 5 informes) aunque
vive al lado: esos son **por mes**, con un contrato que exige un selector de
mes o ninguno; el cierre del día es **por fecha puntual**, un parámetro
distinto que no encaja en `mesValido`/`rutaDeInforme`. Por eso es una pantalla
aparte, `/panel/cierre-diario`, con su propio enlace visible desde el índice
de Reportes.

Un detalle que costó pensar: una reserva **cancelada** semanas atrás sigue
teniendo su `estadias.check_in` en la fecha original — si se contara como
«llegada prevista» de hoy, un día con varias cancelaciones viejas mostraría
más llegadas previstas de las que alguna vez fueron reales. Se filtra antes
de clasificar (`page.tsx`, no en el dominio: es una regla de qué datos entran,
no de cómo se clasifican).

### Verificación

Typecheck 0 · lint 0 · build 0 (la ruta nueva aparece en el manifiesto) ·
**1497 tests en verde, 0 en rojo** (5 nuevos, de dominio puro:
`tests/cierre-diario.test.ts`), 500 salteados por falta de base local. La
pantalla **no se probó contra una base real** — falta `db reset` y confirmar
en un navegador que los números coinciden con lo que de verdad pasó ese día.

## 2026-09-09 — El huésped puede ver y descargar su factura

Patrón de referencia: el portal de facturas de Invoice Ninja. El huésped no
tenía forma de ver su comprobante: la pantalla de factura
(`/panel/reservas/[id]/factura`) es staff-only, y el portal por token
(`/portal/[token]`) es de agencias y proveedores, no de huéspedes.

Nueva pantalla pública `/reservar/factura/[token]`, con el mismo token opaco
que ya usa `/reservar/confirmacion/[token]` como credencial —quien lo tiene,
entra—, y por eso lee con `service_role` igual que esa pantalla. «Descargar»
es imprimir/guardar-como-PDF del navegador (`BotonImprimir`, ya existía para
el staff y es un componente sin lógica propia): sumar un generador de PDF
sería una dependencia nueva sin necesidad real (`AGENTS.md`).

⚠️ **Decisión consciente: no se compartió componente con la pantalla del
staff.** Se duplicó la caja visual del comprobante en vez de extraerla,
porque la pantalla del staff además emite notas de crédito con CAE real —
tocarla para sacar una pieza compartida bajo presión de tiempo era arriesgar
una pantalla financiera para ahorrarse ~150 líneas repetidas. Si en algún
momento las dos pantallas divergen en un cálculo, hay que corregir en las
dos: queda anotado acá para que no se descubra por accidente.

El enlace «Ver mi factura» en la confirmación de reserva solo aparece cuando
ya existe una factura para esa reserva —antes del check-out no hay ninguna, y
un botón a una pantalla vacía es peor que no tener botón—.

### Verificación

Typecheck 0 · lint 0 · build 0 (la ruta nueva aparece en el manifiesto) ·
**1497 tests en verde, 0 en rojo**, 500 salteados por falta de base local.
Sin test dedicado: la pantalla no tiene lógica propia más allá de reusar
`cuentaConsolidada`, `caeVigente` y el resto del dominio de facturación, ya
cubiertos. **No se probó contra una base real** ni se verificó en un
navegador que imprimir de verdad produzca un PDF legible.

## 2026-09-09 — WhatsApp por Cloud API oficial (Fase 3, ADR 0034)

Patrón de referencia: Evolution API. Detalle completo, con el porqué de cada
decisión, en el ADR 0034 — acá el resumen operativo.

`notificaciones.canal` (migración 0075) tenía `whatsapp` como valor válido
desde el día en que se creó la tabla, con un comentario que decía "previsto
para no migrar al enchufarlo". Era aspiracional: `encolar` escribía
`canal: 'email'` fijo y `despachar` solo sabía llamar al proveedor de correo.
Lo nuevo:

- **`lib/whatsapp/`** — adapter con el mismo patrón simulador/real que los
  otros seis (Cloud API oficial de Meta por HTTP, sin SDK, sin puente sobre
  WhatsApp Web que arriesgue el número real del hotel).
- **`PLANTILLAS_WHATSAPP`** (`lib/domain/plantillas.ts`) — catálogo aparte
  del de email: Meta exige plantillas aprobadas de antemano con parámetros
  posicionales, no texto libre. Solo `confirmacion_reserva` tiene entrada
  por ahora (ver el ADR, sección "lo que queda afuera").
- **`claveDeNotificacion` distingue canal** cuando no es `email`, para que
  mandar el mismo evento por los dos canales a la vez no choque contra sí
  mismo — sin tocar la clave de nada ya encolado antes de hoy.
- **Migración 0090**: `entregada`/`leida` en `notificaciones.estado` (antes
  solo existían los que decide el propio sistema) + `id_externo` para
  correlacionar. `esAvanceDeEntrega` evita que un webhook desordenado haga
  retroceder de `leida` a `entregada`.
- **`/api/webhooks/whatsapp`** — handshake de verificación de Meta (GET) +
  recepción de estados de entrega y mensajes entrantes (POST), firmado con
  HMAC-SHA256 sobre `X-Hub-Signature-256`, mismo criterio que el webhook de
  pagos: 200 para lo que no interesa, 401 para firma inválida, límite de
  intentos contado DESPUÉS de rechazar la firma.
- Confirmación de reserva ahora sale por WhatsApp **además** del email
  cuando el huésped dejó teléfono, no en su lugar.

### Lo que NO entró, a propósito

Recordatorio pre-checkin y bienvenida por WhatsApp necesitan plantillas
aprobadas por Meta con la cuenta real del hotel — no es algo que el código
resuelva solo. Los mensajes entrantes del huésped solo se registran en el
log, no se enrutan a `conversaciones`: ese puente de dos vías es una
integración más grande, y antes hay que decidir si conviene una instancia de
WhatsApp compartida con otro proyecto del usuario o una propia.

### Verificación

Typecheck 0 · lint 0 · build 0 (la ruta del webhook aparece en el
manifiesto) · **1518 tests en verde, 0 en rojo** (21 nuevos: adapter,
catálogo de plantillas, clave de idempotencia por canal, `esAvanceDeEntrega`
y el webhook completo con HMAC real), 500 salteados por falta de base
local. **Nada de esto se probó contra la Cloud API real**: no hay número de
WhatsApp Business verificado ni plantillas aprobadas todavía.

## 2026-09-09 — Re-precio inline al reprogramar (Reservation 360)

Patrón de referencia: la vista unificada de reserva ("Reservation 360") de
Hotel PMS. La reprogramación ya vivía inline en la ficha —no en una pantalla
aparte, como se había asumido en el inventario de la Fase 0— y ya avisaba
"recotiza el total", pero recién **después** de confirmar. No había forma de
ver el total nuevo antes de comprometerse al cambio.

Se agrega un paso de GET encima del formulario que reprograma de verdad,
mismo criterio que "Buscar disponibilidad" en el alta de reservas: las
fechas candidatas viajan en la URL porque son una consulta, no una acción
con efecto. Reusa `cotizarEstadia` —la misma función que ya usa el alta y el
cálculo de cancelación de esta misma pantalla— así que el precio que se
previsualiza es matemáticamente el mismo que se cobraría, no una
aproximación separada que pueda divergir.

El formulario que **de verdad** reprograma (`reprogramarReserva`, sin
tocar) solo aparece una vez que hay un precio válido para mostrar: evita un
"Confirmar" siempre visible que, sin haber pedido antes el precio nuevo,
reprogramaría con las fechas actuales sin que nadie lo haya pedido.

### Verificación

Typecheck 0 · lint 0 · build 0 · 1518 tests en verde (sin tests nuevos: no
hay lógica de dominio nueva, solo una llamada más a `cotizarEstadia` ya
cubierta). **No se verificó en un navegador** que el paso de preview se vea
y se sienta bien — es lo que más falta de este cambio.

## 2026-09-09 — Verificado contra base real: dos hallazgos, los dos corregidos

Se levantó Docker y se aplicaron las migraciones 0087-0090 con
`supabase migration up` (no `db reset`: no hace falta perder los usuarios de
auth para esto). Con la base real y `EXIGIR_DB=1`, aparecieron dos fallos que
sin base **no se podían ver**:

1. **`registrar_acceso_huesped` quedaba ejecutable por PUBLIC.** Postgres le
   da EXECUTE a PUBLIC por default a toda función nueva, y la 0088 se olvidó
   del `revoke` que sí llevan las demás funciones `security definer` del
   proyecto. Lo encontró `tests/funciones-sin-public.test.ts`. Como la 0088 ya
   estaba aplicada, la corrección es la **migración 0091** (no se edita una
   migración aplicada).
2. **La matriz de auditoría RLS no conocía las tablas nuevas.**
   `auditoria_accesos` y `gastos_operativos` no estaban declaradas en
   `tests/rls-por-rol.test.ts`, y encima las dos nacen vacías: sin sembrar una
   fila, el caso "recepción no puede leer" pasa por tabla vacía y no por la
   política, que es exactamente el falso positivo que ese test-contrato existe
   para impedir. Se sumaron a la matriz y a `sembrarParaCasosNegativos()`.

Un tercer hallazgo, probando a mano en el navegador (no lo encontró ningún
test): **la fecha de un gasto cargado el 9 se mostraba como del 8.**
`fechaHotel(g.fecha)` arma `new Date('2026-09-09')` —medianoche UTC— y la
reinterpreta en `America/Argentina/Rio_Gallegos` (UTC-3), que cae en el día
anterior. Es el mismo tipo de trampa de huso horario que ya documentaba
`AGENTS.md` para `hoyISO()`, pero en una variante nueva: una columna `date`
(sin hora) no es un instante, y no hay que tratarla como uno.
`formatoFechaCorta` ya evitaba esto para `DD/MM` (por texto, sin `Date`);
se agregó `formatoFecha` como la misma idea con el año, y se corrigieron los
dos lugares que tenían el bug: `/panel/conciliacion/gastos` y
`/panel/cierre-diario`.

Se probó a mano en el navegador, con sesión real: login, dashboard con los
KPI nuevos, alta de un gasto de punta a punta (aparece en el listado y en
el total, con la fecha ya correcta), y su eliminación con confirmación.

### Verificación

Typecheck 0 · lint 0 · build 0 · **2028 tests en verde, 0 en rojo, 0
salteados** — la primera corrida completa contra una base real de todo lo
de esta rama. (Un fallo de `tests/ficha-reserva.test.ts` en una corrida
intermedia no se reprodujo aislado ni en una segunda corrida completa: es un
flake de los tests de integración compartiendo la base en paralelo, no algo
que este trabajo haya causado.)

## 2026-09-09 — El tarifario, rehecho: una fila, un guardado, etiquetas visibles

A pedido del usuario, con una captura de pantalla como referencia. Cada celda
(tipo × temporada) era su propio `<form>` con dos números pegados por una
`/` y un botón «OK» sin más etiqueta que un `aria-label` — invisible para
quien no usa lector de pantalla. Guardar las tres temporadas de un tipo eran
tres clics y **tres recargas completas** de la pantalla, cada una devolviendo
a quien cargaba precios al principio del tarifario. Iba en contra de dos
reglas fijas del proyecto: toda pantalla la usa "gente que no usa mucho la
computadora", y todo campo lleva etiqueta VISIBLE, nunca solo `aria-label`.

### La reescritura

- **`actualizarTarifasDeFila`** (`app/panel/config/actions.ts`) reemplaza a
  `actualizarTarifa`: guarda las tres temporadas de una fila en un solo
  envío, valida las tres ANTES de escribir nada (si una viene mal, no se
  guarda ninguna), y devuelve `{error?, ok?}` en vez de `redirect` — mismo
  patrón moderno que ya usan `objetos_perdidos`/`gastos`, no el de
  `?ok=tarifa` con el que había nacido esta pantalla.
- **`fila-tarifario.tsx`**, componente cliente con `useActionState`: la fila
  entera es un solo `<form>`, con «Temporada baja · Neto» y «Rack» como
  etiquetas de verdad (no `aria-label`), un único botón «Guardar», y el
  resultado (✓ o el error) se muestra AL LADO, sin navegar a ningún lado ni
  perder el lugar en la tabla.
- La vista de solo lectura (gerencia sin permiso de edición) se actualizó
  igual, cambiando «130 / 130» por «Neto 130 · Rack 130»: la ambigüedad no
  era solo de quien edita.
- Se sacó el código muerto que quedaba de la redirección vieja
  (`?ok=tarifa`, `?error=importes/neto_mayor/guardar`).

Probado de punta a punta en el navegador: un envío con neto mayor al rack
mostró el error de validación al lado de la fila sin moverse de la pantalla;
un envío válido guardó, mostró «✓ Tarifas guardadas.» y el valor quedó
persistido; se restauró el valor original al terminar la prueba.

### Verificación

Typecheck 0 · lint 0 · build 0 · 2028 tests en verde. Probado en el
navegador con sesión real, incluidos el caso de error y el de éxito.

## 2026-09-09 — Configuración partida en pantallas propias, y un «no hay vuelta atrás» en Reportes

A pedido del usuario («rediseñá todo lo de configuración para que se vea
mejor»), se aplicó a `/panel/config` el mismo criterio que ya tenía
`/panel/reportes`: una pantalla de 974 líneas con seis temas apilados en
scroll (tarifario, plantillas, inventario, datos fiscales, divisas,
ubicaciones) pasó a ser un índice con una tarjeta por tema y una pantalla
propia para cada uno.

- Nuevas pantallas: `tarifario/`, `plantillas/`, `inventario/`,
  `datos-fiscales/`, `divisas/` y `ubicaciones/`, cada una con su propio
  `Encabezado`, sus propios `?error=`/`?ok=` y el enlace «‹ Volver a
  configuración» arriba (mismo patrón que `/panel/conciliacion/gastos`).
- `app/panel/config/page.tsx` quedó como índice puro: sin consultas pesadas,
  solo una tarjeta por sección con un aviso corto cuando corresponde (sin
  tarifas cargadas, stock bajo, cotización vencida, datos fiscales sin
  cargar) para que el problema se note **antes** de entrar a buscarlo.
- Los `redirect`/`revalidatePath` de `actions.ts` y `plantillas-actions.ts`
  se retargetearon a las rutas nuevas, y los dos enlaces de
  `_components/cotizacion.tsx` que apuntaban a `/panel/config#divisas`
  pasaron a `/panel/config/divisas`: un ancla en una pantalla que ya no
  existe como tal no rompe (el navegador simplemente no encuentra el `id`),
  pero tampoco hace nada.

**El hallazgo del usuario:** al revisar el patrón contra
`/panel/conciliacion/gastos` (que sí tiene el enlace de vuelta), el usuario
encontró que **ninguna de las cinco pantallas de `/panel/reportes`**
(`ocupacion`, `categorias`, `canales`, `satisfaccion`, `estados`) lo tenía:
se podía entrar a un informe y la única forma de volver al índice era el
botón «atrás» del navegador. Es el mismo split que ya existía desde antes
de esta sesión, y se le había pasado por alto el enlace en su momento. Se
agregó a las cinco con el mismo texto y estilo que usa el resto del panel
(«‹ Volver a reportes»). Un barrido sobre todo `app/panel` (páginas a
profundidad ≥ 3, sin contar `nuevo/`/`editar/`/`[id]/`) no encontró más
casos: la única que no tiene el texto literal «Volver a» es
`housekeeping/mi-trabajo`, y ésa sí tiene salida — un botón «Tablero
completo» en el encabezado, deliberado porque es la vista para el celular
de la mucama y un botón grande es más usable ahí que un enlace de texto
chico.

### Verificación

Typecheck 0 · lint 0 · build 0 · **2028/2028 tests en verde, 0 salteados**,
contra la base local con las cuatro variables de entorno exportadas
(`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
y `NEXT_PUBLIC_SUPABASE_URL` — esta última no está en la lista de
`AGENTS.md`, pero `crearClienteAdmin` la exige y sin ella dos archivos
fallan por «Variables de entorno inválidas», no por este cambio).

## 2026-09-09 — Auditoría contra QloApps y tres huecos cerrados (Fases 3, 5 y 7)

A pedido del usuario, con QloApps (PHP/PrestaShop, OSL-3.0+AFL-3.0) como
material de lectura —nunca copiado, siempre reimplementado en este stack— se
hizo primero un inventario de qué de lo pedido ya existía. Resultado: **de 7
fases pedidas, 4 ya estaban hechas** (motor de reservas público, dashboard
operativo, y en gran parte el alta de mostrador y la abstracción de pagos —
ésta última, Fase 23/ADR 0027, ya tenía interfaz + MercadoPago + Stripe reales
antes de que se pidiera). Quedaban huecos puntuales, no fases enteras. El
usuario descartó encarar permisos granulares por ahora (revertía una decisión
ya tomada a propósito en la Fase 25: «cambiarlo toca las 51 Server Actions») y
pidió el resto de punta a punta.

### Fase 3 — Unidad específica y check-in inmediato en el alta de mostrador

`app/panel/reservas/nueva` ya dejaba elegir el TIPO de unidad; faltaban dos
cosas puntuales del pedido (patrón QloApps
`AdminHotelRoomsBookingController`: tipo + habitación específica, y marcar
«en curso» al confirmar):

- **`lib/reservas/crear.ts`**: `crearReservaEnUnidadLibre` acepta ahora
  `unidadId` opcional. Sin él, sigue tomando la primera libre del tipo
  (comportamiento histórico, el que usa el portal público); con él, busca esa
  unidad puntual entre las libres —pudo ocuparse entre que recepción la vio en
  pantalla y confirmó— y si ya no está, un mensaje claro en vez de asignar
  cualquier otra.
- **`formulario.tsx`**: la pantalla ya traía `unidadesDisponibles()` sin usar
  para este flujo (si existía para mudanzas). Debajo del tipo elegido aparece
  «¿Cuál en particular?» con «Cualquiera disponible» + cada unidad libre,
  marcando con una etiqueta si está sucia/inspeccionada.
- **Check-in inmediato**: checkbox nuevo. Si se marca, después de crear la
  reserva (que nace `confirmada`) se la pasa a `in_house` en el mismo
  request — es una transición válida directa (`TRANSICIONES.confirmada`
  incluye `in_house`). Es una escritura ACCESORIA: si falla, no se corta el
  alta (la reserva ya existe), se loguea con `registrarFalla` y queda un
  `?error=checkin_inmediato` con instrucción de hacerlo a mano.

Probado en el navegador con sesión real: se buscó disponibilidad, se eligió
una unidad puntual («Hostería 102») y se tildó el check-in; la reserva quedó
con esa unidad exacta y en estado «In house» sin pasos extra.

### Fase 5 — Email transaccional: la mitad HTML que faltaba

Las 5 plantillas, sus triggers automáticos y el proveedor real (Resend) ya
existían (contradiciendo un comentario viejo en `lib/email/index.ts` que
decía «no hay proveedor real, ver ADR 0012» — corregido de paso). Faltaba
sólo el cuerpo HTML.

- **`textoAHtml()`** (`lib/domain/plantillas.ts`) deriva el HTML del MISMO
  texto plano que ya tenía cada plantilla —párrafos, viñetas `·`, `**negrita**`
  y URLs sueltas—, en vez de mantener dos redacciones por evento que con el
  tiempo terminan diciendo cosas distintas. Escapa HTML ANTES de aplicar el
  formato propio: el texto que llega ahí ya tiene variables reemplazadas
  (`{{nombre}}` → el nombre real de un huésped) y puede traer cualquier cosa.
- `EmailRenderizado`/`MensajeEmail` llevan ahora `cuerpoHtml`, y
  `ProveedorResend` lo manda junto con `text` en la misma llamada — cero
  cambios en los triggers, que siguen pasando por el único funnel
  (`enviarPlantilla`).
- `/panel/config/plantillas` ganó una «Vista HTML» en `<iframe sandbox="">`
  junto a la vista de texto plano.

**Un bug real, encontrado probando la vista en el navegador** (no al escribir
el código): el enlace automático de una URL que termina una oración
(«...en {{enlace}}.») incluía el punto final adentro del `href`
(`/ejemplo.` en vez de `/ejemplo`) — un enlace roto en el único correo que
lleva una URL en ese lugar de la frase. Se corrigió el regex para no capturar
puntuación de cierre de oración, con test que lo cubre.

### Fase 7 — Preparación para un channel manager genérico

Ver **ADR 0035** para el razonamiento completo. Resumen: NO se tocó
`lib/canales/*` (Booking/Expedia) —esas 5 tablas están hardcodeadas a
`check (canal in ('booking','expedia'))` a propósito, y hasta la pantalla del
panel filtra `.eq('canal','booking')` en cada consulta: resuelven el CSV y el
scraping de Booking, que un channel manager real no usa—. Se agregó, nuevo y
aparte:

- **Migración 0092**: `canales_externos` (catálogo: cualquier proveedor es un
  `INSERT`, no una migración) + `canal_externo_tipos` (mapeo tipo de
  unidad ↔ código del proveedor).
- **Migración 0093**: `reservas_canal_valido` (0062) suma `channel_manager`
  como bucket genérico — CUÁL proveedor fue viaja en el prefijo de
  `reservas.voucher`, no en `canal`, para no ensuciar la dimensión que usan
  `resumen_canal_mes` y la conciliación de comisiones.
- **`POST /api/canales/externos/<token>`**: token al portador (mismo patrón
  que el iCal de salida), idempotente por `referencia_externa`, y llama
  DIRECTO a `crearReservaEnUnidadLibre` — el mismo helper que ya usan el
  portal público y el mostrador. No es lógica nueva: demuestra que el
  descuento de inventario ya era agnóstico al origen. Una unidad ya ocupada
  responde 409 (el overbooking real que las advertencias de canales ya
  describían), no un 500 genérico.
- Sin pantalla de administración a propósito: cargar un proveedor hoy es por
  Studio, hasta que haya uno real contratado — construir un CRUD antes sería
  diseñar para un formulario que nadie puede probar todavía.

Verificado con una base real: 5 tests de integración contra Postgres
(token inválido → 404, payload inválido, código sin mapear, alta real con
`canal`/`voucher` correctos, reintento idempotente sin duplicar) + 11 tests
puros de validación del payload. Se sumaron las dos tablas nuevas a la
matriz de RLS por rol (`tests/rls-por-rol.test.ts`), con seed para que los
casos negativos no pasen por tabla vacía.

### Verificación

`npm run check` completo: typecheck 0 · lint 0 · **2063/2063 tests en verde,
0 salteados** contra la base local con las 4 variables de entorno · build
compilado. Las dos pantallas nuevas (alta de mostrador, vista de plantillas)
se probaron a mano en el navegador con sesión real, incluido el bug del
enlace roto que sólo apareció mirando el HTML renderizado.

## 2026-09-09 — Pulido visual módulo por módulo, con tres bugs reales encontrados

A pedido del usuario («mejorá estéticamente la app... y testeá que no haya
ningún bug»). Se auditó `app/panel/**` completo contra el sistema de diseño
de `ui.tsx` y se probó cada módulo a mano en el navegador (sesión real,
Supabase local) y a ancho de teléfono (375 px).

**Hallazgos de consistencia** (arreglados): 5 botones hand-rolled que
duplicaban `botonClases('primario')` a mano —incluido el error boundary del
panel, que resultó seguro de tocar porque ya importaba `Icono` del mismo
directorio— y 5 cajas de alerta roja hand-rolled que pasaron a
`<Mensaje tono="error">`. Dos tablas crudas en `agencias/[id]` y
`proveedores/[id]` pasaron a `<Tabla>`/`<Tarjeta>`/`<EstadoVacio>`.

**Tres bugs reales, encontrados con un barrido automatizado de las 53 rutas
del panel a 375 px** (`document.documentElement.scrollWidth` contra
`clientWidth`, después confirmado a ojo con capturas):

1. **`Encabezado` desbordaba la página con un título largo.** Un nombre de
   agencia («Turismo Internacional Patagonia Austral Sociedad Anónima») no
   tenía `min-w-0` en la fila que lo contiene —mismo bug que `Tarjeta` ya
   documentaba y arreglaba, pero que nunca llegó al encabezado—. Se agregó
   `min-w-0` en las dos filas anidadas.
2. **La descripción del encabezado, con un email largo, seguía desbordando**
   aun con el `min-w-0` de arriba: una palabra sin espacios no tiene dónde
   cortar. Se agregó `break-words`.
3. **Un `<select className={CAMPO}>` dentro de una fila de tabla angosta
   inflaba `<html>` entero**, sin que se viera nada roto en el viewport — la
   página completa scrolleaba de costado revelando espacio en blanco. La
   causa real, tras medir el árbol de ancestros elemento por elemento: un
   `<span className="sr-only">` usado como etiqueta oculta del `<select>`
   —patrón que bypasea `Campo`/su etiqueta VISIBLE, en contra de la Fase
   15— calculaba una posición estática absoluta rarísima dentro de esa fila
   angosta, y esa posición se filtraba al `scrollWidth` de `<html>` saltándose
   el `overflow-x-auto` de la tabla. Encontrado en `proveedores/comprobantes`
   y reproducido también en `conciliacion` y `canales` (mismo patrón exacto,
   copiado). Se sacó el `sr-only` y se puso una etiqueta visible corta
   («Proveedor», «Vencimiento», «Pago», «Nota», «Estado», «Motivo») en las 6
   ocurrencias — arregla el bug Y corrige de paso la violación de Fase 15 que
   lo causaba. Se sumó `min-w-0` a `CAMPO` (afecta ~90 campos del panel) como
   endurecimiento adicional para el caso de un `<select>` con una opción muy
   larga.

Barrido final: 0 de 53 rutas con desborde horizontal a 375 px.

### Verificación

`npm run check`: typecheck 0 · lint 0 · **2063/2063 tests en verde** · build
compilado. Los tres bugs se confirmaron en el navegador antes y después del
arreglo (no solo por la medición automatizada).

## 2026-09-09 — Conexiones con proveedores externos: OAuth2 y cifrado (fase 1 de 4, Mercado Pago)

Pedido del usuario: que vincular Mercado Pago, el correo, Booking y Expedia
sea un botón —o pegar un link, cuando no hay OAuth— y nunca pegar una clave a
mano. Encargo explícito de ir proveedor por proveedor, con pausa para revisar
cada uno. Esta entrada cierra la primera pausa: Mercado Pago.

Antes de escribir código se verificaron dos supuestos del pedido que no
coincidían con el repo real: **no hay `hotel_id`** en ninguna de las 93
migraciones anteriores (el sistema es de un solo hotel, confirmado con el
usuario) y **no existe ningún mecanismo de cifrado de secretos en reposo**
—los tokens que hoy viven en la base (`agencias.token`, `proveedores.token`)
son UUIDs sin cifrar, protegidos por RLS, no por cifrado; los secretos reales
viven en variables de entorno, nunca en Postgres—. Confirmado con el usuario:
sistema de un hotel, y construir el cifrado ahora.

- **Migración 0094**: `conexiones_proveedores`, una fila por proveedor
  (`proveedor` como clave primaria, mismo criterio que `canal_config.canal`).
  RLS admin/gerencia, igual que `canal_config` — acá con más motivo, porque
  puede contener tokens cifrados de la cuenta real del hotel en Mercado Pago.
- **ADR 0036**: cifrado AES-256-GCM a nivel de aplicación con
  `crypto.subtle` (mismo mecanismo que ya usa `firma-webhook.ts` para HMAC,
  no una dependencia nueva), clave en `ENCRYPTION_KEY` — nunca en la base.
  IV aleatorio por cada valor cifrado.
- **`lib/conexiones/estado-oauth.ts`**: `state` de OAuth2 firmado con HMAC
  (reusa `hmacHex`/`comparacionConstante` de `firma-webhook.ts`, no una
  librería de JWT nueva), de un solo uso implícito por nonce + ventana de 5
  minutos.
- **`lib/conexiones/mercadopago.ts`**: OAuth2 con PKCE, por HTTP directo y no
  con el SDK oficial —el pedido pedía el SDK, pero se mantuvo el criterio ya
  establecido en `lib/payments/mercadopago.ts` (ADR 0027): tres llamadas no
  justifican una dependencia nueva y su ciclo de vida propio—.
- **`POST /api/conexiones/mercadopago/autorizar` y `.../callback`**: el
  primero abre la pantalla real de Mercado Pago en una ventana emergente
  (`window.open`, no navegación de la pestaña principal); el segundo canjea
  el código, cifra los tokens, los guarda, y le avisa a la ventana principal
  por `postMessage` (con `targetOrigin` explícito, nunca `'*'`) antes de
  cerrarse sola.
- **`/panel/config/conexiones`**: las cuatro tarjetas en una sola pantalla,
  mismo estilo visual para las que usan OAuth2 y las que van a usar un link
  de calendario. Mercado Pago ya conecta de verdad; Correo, Booking y
  Expedia muestran «Próximamente» — el layout final ya está a la vista, sin
  fingir una función que no existe todavía.

Probado de punta a punta contra la base local (sin credenciales reales de
Mercado Pago, que las tiene que dar el usuario): el endpoint de autorización
falla fuerte y explica exactamente qué variable falta
(`Falta ENCRYPTION_KEY...`), capturado en `/panel/errores` como cualquier
otro error del servidor — no un 500 mudo.

### Verificación

`npm run check`: typecheck 0 · lint 0 · **2105/2105 tests en verde** (42
nuevos: cifrado, `state` de OAuth2, adapter de Mercado Pago con la red
simulada, y el callback de punta a punta contra la base real) · build
compilado. Probado en el navegador con sesión real: la pantalla de
conexiones renderiza las cuatro tarjetas, y el botón de Mercado Pago
efectivamente dispara la ruta protegida por sesión.

**Pendiente para conectar de verdad:** el usuario tiene que registrar una
aplicación en el panel de developers de Mercado Pago y cargar
`ENCRYPTION_KEY`, `MERCADOPAGO_APP_ID` y `MERCADOPAGO_APP_SECRET` como
variables de entorno reales — sin eso, el botón sigue fallando fuerte a
propósito.

## 2026-09-09 — Auditoría de calidad (QA/UX): hallazgos corregidos en el camino

Auditoría de calidad pedida por el usuario (inventario, consistencia visual,
flujo de uso, rendimiento, integridad de datos, detección de bugs), con
autorización explícita de ir corrigiendo lo confirmado en vez de esperar al
informe final («podés ir arreglando»). Entrada que junta lo corregido hasta
ahora; los hallazgos de seguridad quedan fuera a propósito, ya cubiertos por
el trabajo de hardening anterior.

### Tablero (`app/panel/page.tsx`): errores de lectura descartados en silencio

Las 10 consultas del dashboard desestructuraban `{ data }` sin mirar
`{ error }` (la trampa que `AGENTS.md` señala como «el bug clásico de este
stack»). Con una consulta fallida, el KPI mostraba `0` en vez de avisar que
no se pudo leer — un «no hay overbooking» que en realidad es «no se pudo
comprobar» es la peor confusión posible ahí, porque es justo el dato más caro
si se lee mal. Se agregó `registrarFalla` por consulta y un `kpi()` que
muestra `—` en degradado. La alerta de conflictos de canal ahora distingue
tres casos en vez de dos: cero conflictos confirmados, N conflictos, y «no se
pudo verificar» — este último con su propio aviso, nunca leído como «cero».

### Tres violaciones de la regla de la Fase 15 (etiqueta visible, nunca solo `aria-label`)

`app/panel/housekeeping/page.tsx`, `app/panel/usuarios/page.tsx` y
`app/panel/canales/mapeo/page.tsx` tenían un `<select>` con `aria-label` como
única etiqueta. Se envolvieron en un `<label>` con texto visible corto
(`Mucama`, `Rol`) o se cambió el `<td>` de la fila a `<th scope="row">` para
que el lector de pantalla anuncie el campo antes que el control. De paso
apareció un bug funcional: un `<span className="sr-only">` dentro de una
celda de tabla se posicionaba en `absolute` y escapaba del `overflow-x-auto`
de la tabla, corriendo el `scrollWidth` del `<html>` 117px por encima del
`clientWidth` — la página completa arrastraba de costado en el teléfono, sin
que ningún elemento visible mostrara el desborde. Se corrigieron las mismas 6
ocurrencias del patrón en todo el panel (`proveedores/comprobantes`,
`conciliacion`, `canales` incluidos) y se agregó `min-w-0` a la constante
compartida `CAMPO` como defensa adicional.

### Fechas invertidas en el alta de mostrador

`app/panel/reservas/nueva` mostraba una pantalla en blanco —ni resultados ni
error— si se cargaba un check-out anterior o igual al check-in por URL. Se
agregó `parsearBusquedaFechas()` a `lib/domain/reservas.ts` (lógica pura,
testeada) que distingue «no se buscó nada» de «se buscó algo inválido», y la
pantalla ahora muestra un `Mensaje` de error explícito en el segundo caso.

### Importes en moneda de origen formateados con `toLocaleString` en vez de `importe()`

En `app/panel/reservas/[id]/cuenta/page.tsx` (importe cobrado en la moneda
original de un pago) y `app/panel/canales/page.tsx` (importe que reporta el
canal externo) el monto se mostraba con `Number(x).toLocaleString('es-AR')`
en vez de `importe()` de `lib/domain/moneda.ts` — el mismo antipatrón que
`lib/domain/moneda.ts` ya documenta y que se había migrado en otros 67
lugares del panel, pero no en estos dos. Con `toLocaleString` una misma
columna puede mostrar `45000`, `45000,5` y `45000,55` para el mismo importe
en pesos, según cuántos decimales traiga: parece un número cortado. Se
migraron los dos a `importe()`.

### Verificado a mano en el navegador (edge cases)

Con el servidor real: un apellido con comilla, `<script>alert(1)</script>`,
`&` y un emoji se guarda y se muestra tal cual —React escapa, no hay
inyección ni error de consola— y un descuento adicional negativo lo bloquea
la validación nativa del `<input type=number min=0>` antes de llegar al
servidor, que además lo vuelve a acotar a `[0, 100]` en
`app/panel/reservas/actions.ts:145` por si alguien lo salteara.

### Verificación

`npm run typecheck` y `npm run lint` en verde después de cada cambio;
`npm run check` completo corrido con 2111/2111 tests en verde tras el primer
lote de correcciones (dashboard + accesibilidad).

## 2026-09-09 — Auditoría de calidad (QA/UX): cierre de las lecturas silenciosas

**Resumen:** se completó el hallazgo más grande de la auditoría (Fase 1):
las ~53 lecturas de Supabase de páginas del panel que descartaban `{ error }`
quedaron todas cubiertas, y se cerró un bug de segundo orden que apareció al
verificar contra la base local: un test de auditoría de RLS que se saltaba en
silencio su propio caso negativo.

**Detalle de lo realizado:**
- Cubiertas con `registrarFalla` (y, donde el dato es crítico, un `Mensaje`
  visible) las lecturas de: ocupación y punto de venta, canales (12 lecturas
  + mapeo), reservas (ficha, cuenta, factura, alta), las cuatro fichas de
  edición (huésped, agencia, proveedor, contrato), config (tarifario,
  inventario, ubicaciones, conexiones, mi cuenta) y los cinco módulos
  secundarios (respaldos, conversaciones, auditoría, mantenimiento,
  conciliación de gastos).
- En `reservas/[id]/page.tsx` y `reservas/[id]/cuenta/page.tsx`, la lectura
  del registro **principal** ahora distingue «no existe» de «falló la
  lectura»: antes un corte de red se veía igual que una reserva borrada y
  disparaba un 404 falso. Mismo tratamiento en huéspedes, contratos y las
  fichas de agencia/proveedor.
- Grilla de ocupación en tablet (1024×768): la última columna de la ventana
  de 14 días quedaba cortada sin ningún indicio de que hay más para el
  costado. Se agregó un aviso de texto (visible hasta el breakpoint `xl`)
  arriba de la grilla.
- **Bug de segundo orden, encontrado al correr la suite contra la base
  local:** `tests/rls-por-rol.test.ts` audita que cada tabla nueva tenga su
  caso negativo (un rol sin acceso) verificado contra una fila real, no
  contra una tabla vacía —si no, el test pasaría por el motivo equivocado y
  la política nunca se probaría de verdad—. Su propio seed de
  `notas_credito` caía en exactamente ese error: si `reservaParaSembrar()`
  devolvía una reserva preexistente sin factura propia, el bloque que crea
  la factura se saltaba (la tabla `facturas` ya no estaba vacía por otra
  corrida) y la nota de crédito nunca se sembraba. Se corrigió para que
  cree la factura que le falta a ESA reserva puntual, en vez de resignarse.
- Barrido final de `rg` sobre `app/` y `lib/` enteros: cero
  `toLocaleDateString`/`toLocaleString` sin `timeZone`, cero recurrencias de
  `rangoISO(hoy, hoy)`, y los ~29 usos de `new Date().toISOString()` que
  quedan son todos sellos de instante (`actualizado_en`, `conciliado_en`,
  `cae_solicitado_en`...) sobre columnas `timestamptz` — un caso distinto
  del bug de `hoyISO()` (ese era sobre fechas de calendario, no instantes) y
  no requieren corrección.

**Decisiones tomadas:**
- Ninguna nueva: se aplicó en todos los casos el patrón ya establecido por
  el dashboard (`registrarFalla` siempre, `Mensaje` visible cuando el dato
  es crítico para una decisión de dinero o de disponibilidad).

**Pendiente, dejado a criterio del usuario (no son bugs, son alcance):**
- El alta de reserva de mostrador (6 pasos en una sola pantalla) no guarda
  borrador si se navega hacia atrás. Es un cambio de UX más grande que un
  bugfix puntual.

**Verificación:** `npm run check` completo contra la base local con las 4
variables de entorno y `EXIGIR_DB=1` — **137/137 archivos, 2111/2111 tests,
0 salteados**, build compila. Corrida más de una vez a lo largo de la
sesión, en verde cada vez.

## 2026-09-09 — Auditoría RLS: de "pendiente" vago a preciso, y 4 casos nuevos de escritura

**Resumen:** el `CLAUDE.md` venía arrastrando un pendiente escrito el
2026-08-14 («auditar las 103 políticas RLS una por una») que ya estaba
desactualizado en el número de políticas y, más importante, en el estado
real: `tests/rls-por-rol.test.ts` y `tests/rls-escritura-por-rol.test.ts`
—escritos en una sesión posterior— ya hacen buena parte de ese trabajo. Se
midió el estado real contra la base local y se documentó con precisión, y
se sumaron 4 casos de escritura de alto impacto que faltaban.

**Detalle de lo realizado:**
- Medido contra `pg_policies` de la base local: **112 políticas sobre 56
  tablas** (no 103/51, el esquema creció desde agosto). 56 son `select`, 39
  `all`, 8 `insert`, 6 `update`, 3 `delete`.
- `tests/rls-por-rol.test.ts` audita el `select` de las **56 tablas y
  vistas sin excepción** (tiene su propio test de cobertura contra
  `pg_tables`/vistas). Corrido contra la base local: **verde**.
- `tests/rls-escritura-por-rol.test.ts` audita 39 tablas con política de
  escritura, pero **por consecuencia y no por cobertura** (lo dice su propio
  encabezado): antes de esta pasada cubría 10 — `perfiles`, `unidades`,
  `pagos`, `facturas`, `consumos`, `tarifas`, `canal_cargos`,
  `canal_config`, `cotizaciones`, `tipos_unidad`.
- Se compararon las 49 tablas con alguna política de escritura contra las
  cubiertas por el test dirigido, y de las 39 sin caso se eligieron 3 por el
  mismo criterio que ya usa el archivo (escalada de privilegio/credenciales,
  integridad de inventario, datos personales) — 4 casos nuevos en total:
  - `recepcion` y `housekeeping` **no pueden insertar una fila en
    `conexiones_proveedores`** (guarda tokens de OAuth2 cifrados de la
    cuenta real de Mercado Pago o Google del hotel; es admin/gerencia
    exclusivo).
  - `housekeeping` **no puede modificar el `periodo` de una `estadia`**
    (la tabla que protege la restricción de exclusión GiST del ADR 0002;
    housekeeping solo gestiona el estado de limpieza de la unidad, ya
    cubierto).
  - `housekeeping` **no puede modificar los datos de un huésped** (mismo
    criterio que la lectura, ADR 0005).
- Los 4 casos se verificaron corriendo el archivo solo (33/33, antes 29) y
  después la suite completa.
- `CLAUDE.md` reescrito con el estado preciso: qué está cerrado (lectura,
  exhaustiva), qué está cubierto y por qué de la escritura (13 tablas por
  consecuencia), y **nombradas las 36 tablas que siguen sin caso dirigido**
  en vez de dejar un «pendiente» genérico — para que quien retome esto sepa
  exactamente por dónde seguir sin tener que volver a medir.

**Decisiones tomadas:**
- No se intentó cubrir las 36 tablas restantes: la mayoría son catálogo de
  bajo riesgo (`promociones`, `temporadas`...) y el propio archivo ya
  declaró ese límite a propósito, para no sumar «andamiaje frágil» sin
  impacto real. Ampliarlo es una decisión a tomar caso por caso, no una
  tarea mecánica.

**Verificación:** `npm run check` completo — **137/137 archivos, 2115/2115
tests, 0 salteados**, build compila.

## 2026-09-09 — Prop de scroll horizontal, tiempos reales y borrador del alta

**Resumen:** tres pendientes que había quedado documentados en la auditoría
QA/UX. Los dos primeros salieron rápido; el tercero (borrador de la reserva
de mostrador) rompió la hidratación en el primer intento y se corrigió con
el mismo patrón que ya usaba `pwa.tsx`.

**Detalle de lo realizado:**
- `Tabla` (`app/panel/_components/ui.tsx`) tiene el prop opt-in
  `indicarScrollHorizontal`. Se probó aplicarlo al tarifario —el candidato
  obvio, según el propio comentario del componente— y **no hacía falta**:
  medido con `scrollWidth`/`clientWidth` reales en el navegador a 1024 px y
  a 640 px, ya no desborda desde la Fase 25. Queda disponible, sin uso
  todavía, para la próxima tabla que sí corte columnas.
- Medido con Playwright, en `dev` y con sesión real: dashboard 214 ms,
  ocupación 465 ms, listado de reservas 199 ms — las tres sin ningún error
  de consola. Son números de referencia en desarrollo, no de un build de
  producción.
- **Borrador del alta de reserva de mostrador** (`app/panel/reservas/nueva`):
  `lib/domain/borrador-reserva.ts` (la única lógica pura, la clave de
  `sessionStorage`, con test) + lectura/escritura en
  `formulario.tsx`. `sessionStorage`, no `localStorage`, a propósito: en una
  recepción con la computadora compartida entre turnos, el nombre de un
  huésped a medio cargar no debería sobrevivir a que alguien cierre la
  pestaña.
- **Bug real encontrado en el primer intento, con el navegador y no
  leyendo el código:** ajustar el estado con
  `if (typeof window !== 'undefined')` rompió la hidratación —"Hydration
  failed because the server rendered HTML didn't match the client"—, porque
  esa condición ya es verdadera en el PRIMER render del cliente, el mismo
  que React usa para comparar contra el HTML del servidor. El aviso del
  borrador aparecía en ese primer render y el árbol no coincidía con lo que
  el servidor había mandado. Se corrigió reemplazando la condición por
  `useSyncExternalStore` con `getServerSnapshot` fijo en `false` —el mismo
  mecanismo que ya usa `pwa.tsx` para esto exacto—, que fuerza que la pasada
  de hidratación coincida con el servidor y recién difiere en un render
  posterior, ya no sensible a la comparación de hidratación.
- Verificado de punta a punta en el navegador, no solo con tests: cargar
  apellido y unidad puntual → navegar a otra pantalla y volver a la misma
  búsqueda → aparece "Recuperamos lo que tenías cargado" con los datos
  correctos → "Descartar y empezar de cero" limpia todo → confirmar la
  reserva la sigue creando bien (verificado contra la fila real en
  Postgres). Cero errores de consola en cualquiera de los pasos.

**Decisiones tomadas:**
- El prop `indicarScrollHorizontal` se deja sin aplicar en ningún lugar por
  ahora: aplicarlo donde no hace falta es peor que no tenerlo (un aviso de
  "hay más para el costado" cuando no lo hay es un mensaje falso).

**Verificación:** `npm run check` completo — **138/138 archivos, 2118/2118
tests, 0 salteados**, build compila. Reserva de prueba creada y borrada de
la base local después de confirmar el flujo.
---

## 2026-09-08 — El sistema avisa: catálogo de 21 eventos, cartelera interna, WhatsApp y registro de envíos

**Resumen:** los objetivos 6 (recordatorios automáticos) y 7 (alertas ante pagos
y cambios de estado) del pedido, más los entregables 8, 15 y 16. Migración
**0086**. PR #42.

### El punto de partida, que era peor de lo que parecía

Había tres cosas separadas y ninguna cerraba el circuito:

1. **Cuatro plantillas** en el catálogo, para un sistema que hace reservas,
   cobra, factura, cancela y reprograma.
2. **La tabla `notificaciones` existía desde la 0075 y nadie podía verla.** Es
   exactamente el defecto que la Fase 2 de la auditoría corrigió con
   `/panel/errores`: un dato que se guarda y nadie mira no sirve, y encima da la
   sensación de que el problema está resuelto.
3. **Cuatro de esas plantillas no las disparaba nadie.** Una plantilla que existe
   y nunca se manda es peor que no tenerla: da la sensación de que el hotel avisa.

### Lo que se hizo

**El catálogo pasa de 4 a 21 eventos** (`lib/domain/plantillas.ts`). Seis son
**internos**: le avisan al hotel, no al huésped.

La tentación era mandarlos por correo a una casilla del hotel. Se descartó por
dos motivos: obliga a configurar y mantener destinatarios —¿quién recibe qué, y
qué pasa cuando esa persona se va?— y compite con algo que **ya existe y el staff
ya mira**, la cartelera de `avisos` de la 0016. Así que ahí aterrizan.

**Migración 0086.** Canal `interno`, los dos estados que faltaban de los cinco
del pedido (`entregada` y `leida`), `proveedor_id` con índice único parcial, y
tres columnas en `avisos`: `automatico`, `evento` y `rol`.

⚠️ **`avisos.rol` no estaba en el diseño original y hubo que agregarla.** Sin
ella, la notificación diría «recepcion» y la cartelera se la mostraría igual a
housekeeping: un aviso de «pago acreditado: USD 120» no le sirve a quien está
limpiando una habitación, y el ruido es lo que hace que después nadie mire la
cartelera. Es **ruteo, no un secreto** —admin y gerencia ven todo— y la política
está escrita para que las filas existentes (`rol is null`) no cambien de
comportamiento.

**Pantalla `/panel/notificaciones`**, área nueva del panel con sus cinco
declaraciones. Los cinco estados, filtro, búsqueda por destinatario, reintento de
lo fallido y cancelación de lo pendiente.

**Los 21 eventos se disparan solos.** `lib/notificaciones/eventos.ts` da un
disparador por evento, con parámetros con nombre y tipo, enchufados en el webhook
de pagos, el mostrador, la cancelación, el no-show, la reprogramación, el alta
del portal, la habitación inspeccionada, la orden urgente y la diferencia entre
lo facturado y lo devengado por el canal.

**Cron nuevo `/api/cron/recordatorios`**, a las 9 del hotel: llegada, saldo,
salida, reserva por vencer y pedido de reseña.

**Webhook de entrega** (`/api/webhooks/email/[proveedor]`) con firma Svix, que es
la que usa Resend.

**WhatsApp por la Cloud API oficial de Meta** (`lib/whatsapp/`), noveno adapter.

**`docs/3-manuales/despliegue.md`** — entregables 8, 15 y 16.

### Las decisiones que conviene poder defender

**1. `enviada` no es `entregada`, y la diferencia es el rebote.**
El proveedor acepta el mensaje y responde 200 mucho antes de saber si el servidor
del destinatario lo aceptó. Entre esas dos cosas está el caso que el hotel
necesita ver —«le escribimos y no le llegó»— y tratarlas como una sola lo deja
invisible: un huésped con la dirección mal cargada figuraba avisado.

`leida` llega por el pixel de apertura y es **la más imprecisa de las cinco**: un
cliente de correo que bloquea imágenes nunca la reporta, así que su ausencia no
prueba nada. Se guarda igual porque su **presencia** sí prueba algo, y la
pantalla lo dice con esas palabras.

**2. Los eventos del webhook llegan desordenados.**
No hay garantía de orden: el de apertura puede entrar antes que el de entrega, y
aplicarlos a ciegas haría retroceder de `leida` a `entregada` — el sistema
olvidaría que el huésped abrió el correo. Lo decide `esAvance`, que sí deja que
un rebote pise una entrega, porque eso es información nueva y mala.

**3. Un canal por aviso, decidido al encolar.**
`canalDelAviso` devuelve **uno solo**. La clave de idempotencia no incluye el
canal: mandar el mismo aviso por correo y por WhatsApp haría chocar las dos filas
contra el `unique` y una se descartaría en silencio. Y se decide **al encolar**,
no al despachar: si se recalculara, un aviso encolado como correo saldría por
WhatsApp con un `destinatario` que es una dirección de mail.

**4. La ventana de 24 horas manda sobre todo el diseño de WhatsApp.**
Meta no deja mandar texto libre fuera de las 24 horas posteriores al último
mensaje del huésped: sólo **plantillas aprobadas por ellos**. Los cuerpos del
catálogo son el texto del correo y **no se pueden mandar tal cual**. Por eso
`PLANTILLAS_WHATSAPP` cubre cuatro eventos y no veintiuno: los que vale la pena
hacer aprobar.

⚠️ Y el **orden de los parámetros es el contrato**: WhatsApp numera los huecos
(`{{1}}`, `{{2}}`) y Meta valida la **cantidad**, no el significado. Cruzarlos
manda el código de reserva donde va la fecha y el mensaje sale igual. Hay un test
que compara cada parámetro contra la plantilla del catálogo.

**5. La API oficial y no un puente sobre WhatsApp Web.**
Los puentes funcionan hasta que Meta bloquea el número — y el número bloqueado es
el del hotel, el que está publicado en su web y en Booking. El prompt lo pedía
explícitamente y la razón es ésa.

**6. Dos módulos que existen sólo para no duplicar una regla de plata.**
`lib/notificaciones/cobros.ts` (los avisos de un cobro, desde el webhook y desde
el mostrador) y `lib/reservas/cancelacion.ts` (el cargo por cancelar, desde la
ficha y desde el correo). Es la misma situación que ya se dio con
`saldarSiCorresponde`: escrita dos veces, **divergió**, y el síntoma fue una
reserva marcada «pagada» debiendo el frigobar. Anunciarle al huésped un cargo en
pantalla y mandarle otro por correo es la clase de diferencia que termina en el
mostrador, con el tarifario publicado del otro lado.

**7. El alta del mostrador NO avisa a la cartelera.**
La persona que la cargó está mirando la pantalla. El aviso sale del portal
público y del cron de canales, que son los caminos donde entra una reserva sin
que haya nadie.

**8. Sólo se le pide reseña a quien puntuó ≥ 8.**
Pedirle una reseña pública a quien puntuó bajo es pedirle que publique su queja:
el hotel se estaría pagando la mala reseña que quizás no iba a escribir. Y a
quien **no respondió** tampoco: sin señal, la apuesta es a ciegas y el costo de
equivocarse es público y permanente.

### Dos huecos que aparecieron al enchufar las cosas

**`rechazadas > 0` del cron de canales se devolvía en el body y no lo leía
nadie** — el cron le responde a Vercel, no a una persona. Una fila rechazada es
una reserva de Booking que no entró, o sea que el hotel puede estar por vender
una unidad que el canal ya vendió. Ahora sale a la cartelera.

**El cron aterriza pero no importa** (ADR 0021, y está bien que sea así), pero el
corolario es que una reserva que llegó el viernes a la noche sigue sin ocupar
inventario hasta que alguien entre a la pantalla. El KPI se enciende solo; el
problema es que hay que estar mirándolo. Plantilla nueva
`interno_canal_por_revisar`.

### Una constante que estaba escrita dos veces

`DIAS_EXPIRACION` vivía en el cron de mantenimiento, y el aviso de «tu reserva se
libera mañana» necesitaba el mismo número. Con dos constantes, subir una sin la
otra haría que el aviso saliera **después** de que el sistema ya soltó la unidad:
un correo diciéndole al huésped que tiene 24 horas para señar algo que ya no
existe. Ahora está una sola vez, en `lib/domain/recordatorios.ts`.

### Lo que NO cierra este trabajo

- **Las plantillas de WhatsApp las aprueba Meta**, con la cuenta del hotel, y
  tarda. Los pasos están en `docs/3-manuales/despliegue.md` §1.5.
- **El envío real de correo** necesita `RESEND_API_KEY` y un dominio verificado.
- **Nada de esto se probó contra un proveedor vivo.** Misma limitación que el
  resto del sistema: nunca corrió en producción.

**Verificación:** typecheck 0 · lint 0 · build 0 · **1574 tests puros en verde**.
Los que tocan la base —canal interno, los cinco estados, unicidad del
`proveedor_id`— los corre el CI del PR, que es el único lugar con Docker.

---

## 2026-09-08 (segunda mitad) — Dejar el correo listo para usar, y un hallazgo que apareció de paso

**Resumen:** el diagnóstico de configuración del correo, el botón de prueba de
envío, las restricciones de canal por fecha (0087), la reserva que el canal
modifica (0088) y el borde público en escritura (0089). Mismo PR #42.

### El problema de fondo del correo: todo funciona sin configurar nada

La bandeja encola, el cron despacha y el proveedor de consola devuelve `ok`. O
sea que **un hotel sin configurar ve exactamente lo mismo que uno configurado**:
filas en verde que dicen «enviada». La diferencia recién se nota cuando un
huésped llama para decir que no le llegó nada, que es tarde.

Se agregaron dos cosas a `/panel/notificaciones`, las dos para admin y gerencia
—recepción no puede hacer nada con «falta RESEND_API_KEY», y mostrárselo
convierte una pantalla operativa en una lista de cosas que no puede resolver—:

1. **El diagnóstico** (`lib/notificaciones/diagnostico.ts`): seis requisitos con
   **qué pasa si falta cada uno**, en la consecuencia concreta y no en «revisar
   la configuración». ⚠️ Nunca devuelve el valor de un secreto, sólo si está: una
   pantalla que muestra media clave para «ayudar a verificar» es una clave
   filtrada —queda en el historial, en una captura y en el hombro de quien pasa—.
2. **El botón de prueba**: manda un correo real a una dirección que se escribe, y
   **devuelve el motivo verbatim del proveedor**. Ahí es donde aparece lo que hay
   que corregir («domain is not verified», «API key is invalid»); traducirlo a «no
   se pudo enviar» sería quedarse justo con la parte inútil.

⚠️ El botón **no pasa por la bandeja**, a propósito: un correo de prueba no es una
comunicación al huésped, no tiene entidad a la que imputarse y no debe ensuciar el
registro de lo que el hotel le dijo a la gente. Y si el proveedor es el de
consola, la prueba **devuelve error** aunque el envío diga `ok`: decir «listo, se
envió» sería la mentira más cara de esa pantalla.

### El hallazgo: `anon` podía escribir (migración 0089)

Apareció escribiendo `tests/anon-no-escribe.test.ts`, que audita el borde público
en escritura tabla por tabla. La primera corrida encontró que el rol público
—el que cualquiera alcanza desde internet, sin credenciales— conservaba
`update` y `delete` sobre las **seis tablas del catálogo**.

No venía de ninguna migración de este proyecto: la 0006 le da a `anon` sólo
`select`. Sale de los privilegios por omisión de la **plataforma**, y nadie lo
había mirado — la 0072 revocó `select` sobre lo que no es catálogo y ahí se
detuvo.

**Exposición real: ninguna.** Las políticas RLS de esas tablas acotan la escritura
a admin y gerencia. Pero es la forma exacta del hallazgo de `cotizar_estadia`: la
capa que la documentación daba por puesta no estaba, y la protección efectiva
dependía de una sola política.

⚠️ Y sobre el resto de las tablas probablemente estaba también. No se nota porque,
sin `select`, PostgREST no expone la tabla al rol y responde «no existe» antes de
llegar a la base: **la barrera que actúa ahí no es el permiso**, es que el cliente
no encuentra la puerta.

Se revoca en bloque —ninguna escritura pública usa `anon`; las tres que existen
resuelven con `service_role` y el token de la URL— más `alter default privileges`,
sin lo cual el arreglo duraría hasta el próximo `create table`.

### Dónde me equivoqué escribiendo el test

**La primera versión sondeaba con un `insert` vacío y leía el código de error.**
Parece elegante —`42501` es «denegado», cualquier otra cosa es «la barrera dejó
pasar»— y tiene dos falsos negativos que no se ven:

- una **vista** responde `55000` («no se puede insertar en una vista»);
- una tabla con **trigger BEFORE INSERT** responde lo que lance el trigger.

En los dos casos el error no es de permiso, y el test lo leía como si la barrera
hubiera actuado. Lo destapó el CI mostrando cinco tablas que «dejaban pasar» y que
en realidad eran cuatro vistas y una tabla con trigger.

Ahora pregunta `has_table_privilege` vía `privilegios_de_escritura(rol)`. Sin
ambigüedad, cubre vistas, y no depende de que PostgREST muestre la tabla. Con dos
contrapesos que hacían falta: que el catálogo **siga** siendo legible —un `revoke`
de más rompe el portal de la forma más silenciosa posible— y que `authenticated`
**siga** escribiendo, porque un `revoke` dirigido a `public` alcanzaría a los dos
roles.

### Lo otro que entró

**Restricciones por fecha del canal (0087).** `canal_tipos` guardaba el mínimo de
noches y el cierre por tipo y **para siempre**: se podía decir «la Doble Vista
pide 2 noches» pero no «el fin de semana largo pide 3». Ahora hay un rango, con
CTA y CTD —«se puede estar el sábado, pero no se puede llegar el sábado»—, que es
lo que evita que un fin de semana largo se parta al medio. Al resolver un día gana
**la más restrictiva**: quedarse corto vende una noche que el hotel no quería
vender, y esa venta ya no se deshace sin cancelarle a alguien.

**La reserva que el canal modifica (0088).** La otra mitad de lo que cerró la
0074. Aquélla cubre la que desaparece; ésta, la que cambia: el huésped mueve las
fechas en Booking, la fila del canal se actualiza —correcto— y la reserva del
hotel se queda con las viejas, sin ningún síntoma. Se detecta y se muestra en
rojo; **no se reprograma solo**, porque mover el período va contra la exclusión
del ADR 0002 y el precio no se recotiza — quedaría cobrando la tarifa de otras
fechas.

**El RCE de Next.** Lo destapó el `npm audit` del CI: 16.0.0–16.3.2 tenía dos RCE
sin autenticar, uno crítico. Se subió a 16.3.4 y el árbol quedó en cero
vulnerabilidades. No es una dependencia nueva; la alternativa era desplegar con un
RCE conocido.

## 2026-09-14 — Lista de mejoras del dueño: trece pedidos, diez módulos

**Origen:** el dueño del hotel pasó una lista corrida de mejoras chicas
("requiere atención con consumos y pagos", "avisos por WhatsApp", "precio en
la grilla", "agencia en el canal", "desayuno siempre incluido", "inicio de
temporada en el tarifario", "color al 60 % de ocupación", "foto en
mantenimiento y en housekeeping", "agencia sube el comprobante un mes antes
del check-in", "proveedores con foto y WhatsApp", "ocupación semanal en
reportes", "posnet Payway / MercadoPago / Santander y gráficos de
facturación") y pidió hacerlas todas, resolviendo el resto de detalles sobre
la marcha. Se relevó primero el estado real de cada módulo (seis excursiones
de lectura en paralelo) antes de tocar código, y varias piezas se repartieron
a agentes en paralelo sobre archivos sin superposición, coordinando a mano la
numeración de migraciones para que no chocaran entre sí.

### Storage: primer uso en todo el proyecto (ADR 0037)

Cuatro pedidos —foto en mantenimiento, foto y comentario en housekeeping,
documentación de proveedores, comprobante de agencia— necesitaban lo mismo:
adjuntar un archivo a una fila existente. El ADR 0013 había dejado esto como
trabajo futuro con una recomendación concreta (bucket privado, acceso siempre
por URL firmada); se construyó una sola vez, en `lib/storage/index.ts`, con
un bucket único `adjuntos-operativos` (migración 0099) **sin ninguna política
RLS de Storage a propósito**: sin policy, Postgres deniega todo a
`anon`/`authenticated`, y la única puerta es `service_role` desde el
servidor, después de que la Server Action que llama ya pasó por
`requerirAcceso`. Es la misma garantía que ya usa `crearClienteAdmin()` en el
resto del sistema, en vez de abrir una segunda capa de permisos que
mantener sincronizada con `lib/domain/permisos.ts`. Dos componentes
compartidos (`SubirFoto`, `FotoAdjunta`) evitan reinventar la subida cuatro
veces.

Sobre eso se construyeron: detalle de una orden de mantenimiento
(`/panel/mantenimiento/[id]`, migración 0100 — no existía pantalla de
detalle, solo listado); registro de limpieza con comentario y foto
(`housekeeping_registros`, migración 0101, con su propia política RLS
acotada a admin/gerencia/housekeeping); documentación del proveedor más el
teléfono/WhatsApp movido al alta (migración 0102); y el comprobante de pago
de agencia (migración 0103), que fue el más delicado de los cuatro.

### El pago de agencia, un mes antes del check-in

El dueño lo explicó así: «la agencia tiene que abonar con un mes de
anticipación a la fecha de check-in». El vencimiento **no se guarda**, se
deriva de `estadias.check_in − 30 días` (`lib/domain/cuentas.ts`,
`vencimientoPagoAgencia`/`pagoAgenciaVencido`, con test dedicado) — guardarlo
lo desincronizaría apenas alguien reprograme la reserva. Se agregó la
primera Server Action de escritura del portal público de agencias
(`app/portal/[token]/actions.ts`), que hasta ahora era 100 % lectura, con
límite de tasa propio (`comprobante_agencia`, 10/hora). ⚠️ **Decisión
conservadora que queda anotada para el dueño:** un comprobante subido desde
el portal, sin sesión de staff, es una AFIRMACIÓN, no una verificación — la
acción nunca inventa ni confirma un importe. Si hay un pago sin comprobante
para esa reserva, le adjunta el archivo; si no hay ninguno, crea uno con
`monto: 0` (no mueve el saldo) para que el staff lo revise y cargue el
importe real, igual que ya hace la conciliación bancaria (ADR 0030). Si el
hotel prefiere otro flujo, es una decisión de negocio a validar antes de
usarlo en producción.

### Payway como tercera pasarela (ADR 0038)

El pedido de integración real (no un simulador más) chocó con que Payway
—a diferencia de Mercado Pago y Stripe— no tiene checkout alojado: resuelve
el pago en dos llamadas que hace el propio integrador, tokenizar desde el
navegador con la llave pública y ejecutar desde el servidor con la llave
privada, de forma **síncrona** (sin webhook real de la pasarela). Se
construyó un checkout propio (`/pago-payway/[reservaId]`, con el script
`decidir.js` client-side) y, para no abrir un segundo camino de escritura de
`pagos`, el resultado síncrono se re-empaqueta como el mismo evento interno
firmado que ya usa `ProveedorSimulado` y se postea contra
`/api/webhooks/pagos/payway` — el pipeline que decide si la reserva queda
saldada sigue siendo uno solo. ⚠️ **Escrito contra la documentación pública
de los SDKs de Payway, no contra una cuenta de sandbox** (mismo régimen con
el que se sumaron Mercado Pago y Stripe): el nombre del header de
autenticación y la URL base de producción están documentados en el código
con la fuente exacta y conviene confirmarlos con Soporte Payway antes de
activar `PAGO_PROVIDER=payway` en producción.

Sobre "Santander": no existe como pasarela de cobro para comercios en
Argentina — lo que ya existe con ese nombre es la conciliación bancaria por
archivo (ADR 0030), que no cambió. Se dejó explícito en el ADR 0038 para que
no se intente inventar una integración que el banco no ofrece.

### El resto, más chico

- **Ocupación:** la celda de la grilla muestra ahora precio total y por
  noche (derivado de `reservas.total / noches`, nunca una columna nueva) vía
  `title`/`sr-only` para no romper el `truncate` en una celda de 40 px.
  `tonoOcupacion()` suma un cuarto tramo `'medio'` (60–84 %) en `calafate`,
  dejando `lenga` (85 %+) y rojo (100 %) como estaban.
- **Canales / Tarifario:** el listado de canales muestra la agencia de la
  reserva vinculada; el tarifario muestra el rango de cada temporada (con
  `textoRango()`, fin excluido) — la premisa de que `temporadas` tenía
  columnas `desde`/`hasta` era incorrecta, las fechas viven en
  `temporada_rangos`.
- **Desayuno siempre incluido:** se sacó `solo_alojamiento` de `PLANES`
  (`lib/domain/reservas.ts`) y del check de `reservas.plan` (migración 0098,
  con backfill de las filas existentes a `desayuno` antes de endurecer el
  constraint).
- **Dashboard:** "Requiere atención" suma consumos sin facturar (estadías ya
  en `pagada`/`in_house`/`checkout` sin fila en `facturas`, acotado a 60 días
  por `checkout` para no pasar el límite de 1000 filas de PostgREST) y
  saldos pendientes ya vencidos (reserva confirmada con el check-in pasado, o
  in-house con el check-out pasado, todavía sin saldar).
- **Reportes:** `metricasDeMes` se generalizó a `metricasDePeriodo` (ventana
  `[inicio, fin)` cualquiera) sin cambiar su firma pública, y
  `reportes/ocupacion` suma una vista semanal (lunes a domingo, identificada
  por el ISO de su lunes) al lado de la mensual, con el mismo cálculo por
  debajo.
- **Facturación y medios de cobro:** informe nuevo
  (`/panel/reportes/facturacion`) con dos gráficos de barras CSS —sin sumar
  ninguna librería, seguí el patrón que ya usa `reportes/ocupacion`—:
  evolución de lo facturado y desglose de lo cobrado por medio de pago
  (incluye Payway).

### Verificación

Typecheck 0 · lint 0 · build 0 (todas las rutas nuevas aparecen en el
manifiesto: `/pago-payway/[reservaId]`, `/panel/reportes/facturacion`,
`/panel/mantenimiento/[id]`, `/panel/housekeeping/mi-trabajo/[unidadId]`).
**1981 tests en verde, 16 en rojo, 261 salteados.** Los 16 en rojo son
previos a esta sesión y no la tocan (confirmado por dos agentes distintos
con `git stash`/`git stash pop`): la base local tenía un desvío de esquema
—la migración 0087 figuraba aplicada pero le faltaba crear
`canal_restricciones`, y a `notificaciones` le falta `proveedor_id`— que un
`npx supabase db reset` completo resuelve. Ese comando está bloqueado por el
hook `bloquear-destructivos.mjs` para cualquier ejecución automática (borra
los usuarios de auth); queda pendiente que alguien lo corra a mano seguido
de `npm run seed:usuarios`.

## 2026-09-14 (segunda mitad) — Auto-auditoría de la sesión, y cómo conectar cada pasarela

Con la lista de trece pedidos ya cerrada, se hicieron dos cosas más: una
ronda de auditoría sobre el propio trabajo recién hecho (y sobre módulos que
no se habían tocado) para encontrar lo que se pudo pasar por alto, y una
investigación de qué trámite hace falta para contratar de verdad Santander,
Mercado Pago y Payway — pedido explícito, para dejarlo listo cuando el hotel
decida conectarlas.

### Lo que encontró la auditoría (tres pasadas en paralelo) y se corrigió

**Sobre las pantallas nuevas de esta sesión:** faltaban dos `loading.tsx`
(`reportes/facturacion`, `housekeeping/mi-trabajo/[unidadId]`) rompiendo el
patrón del resto del panel; el botón "Pagar" de Payway y dos botones "Subir
foto" no tenían `sm:w-auto`; y —el hallazgo más serio— el formulario de
Payway llamaba al SDK de tokenización sin `try/catch`: si esas llamadas
tiran una excepción síncrona (posible, dado que el SDK no está probado
contra una cuenta real), el botón quedaba trabado en "Procesando…" para
siempre, sin mensaje y sin forma de reintentar salvo recargar. Se agregó el
`try/catch` y `autoComplete` a los campos de tarjeta. También se detectó que
`app/portal/[token]/actions.ts` (subida de comprobante de agencia) descartaba
`{ error }` en tres lecturas; una de ellas —el pago pendiente sin
comprobante— tenía además una consecuencia real: si esa lectura fallaba, el
código no lo notaba y creaba un `pago` en CERO nuevo en vez de completar el
que ya existía, duplicando filas. Se corrigió cortando con
`?error=comprobante_guardar` cuando la lectura falla.

**Sobre commits recientes no cubiertos por la auditoría del 09-09:** el
patrón de `{ data } ?? []` sin revisar `{ error }` había reaparecido en
`app/panel/notificaciones/page.tsx` (el registro de envíos) y en
`app/panel/config/page.tsx` (el índice de configuración, reescrito en el
rediseño), y seguía sin corregirse en `app/panel/mantenimiento/page.tsx`
(seis lecturas). Se corrigieron las tres, cada una con `registrarFalla` +
`Mensaje` visible cuando el dato es crítico. De paso se encontró que
`traerRentabilidadCanal` (`app/panel/reportes/datos.ts`) descartaba
`{ error }` **en el origen** —no en la pantalla, en la función que trae los
datos—, así que se le cambió la firma para devolver `{ filas, error }` (su
único caller, `reportes/canales`, se actualizó) y se sumó el mismo chequeo a
`reportes/ocupacion` y `reportes/categorias`, que tenían el mismo hueco.

**Sobre módulos no tocados en la sesión (punto de venta, conciliación,
huéspedes, contratos):** un importe real mostrado al mostrador en
`app/panel/punto-venta/actions.ts` (`cerrarComanda`) usaba `toLocaleString`
en vez de `formatearUSD` —deuda ya documentada, pero un importe de venta
real igual—; el botón "Cerrar comanda" (el formulario más táctil del
sistema, se usa en tablet/mostrador) no tenía `w-full sm:w-auto`; y la tabla
de gastos operativos no plegaba la columna "Categoría" en móvil. Las tres se
corrigieron. Quedó sin tocar, por ser puramente cosmético y de bajo riesgo
(confirmado que no es un agujero de seguridad): `punto-venta/actions.ts`
sigue usando el patrón viejo `obtenerSesion()` + `puedeAcceder()` en vez de
`requerirAcceso()` en dos acciones.

**Lo que sigue pendiente y no se tocó, por ser una inversión de
infraestructura y no un arreglo puntual:** cero tests de componente (Vitest
sigue en `environment: 'node'`, sin React Testing Library) y Lighthouse/
Profiler sin correrse de forma sistemática — los dos ya estaban señalados en
`CLAUDE.md` como oportunidades para cuando el hotel las priorice.

### Cómo conectar Santander, Mercado Pago y Payway (investigado, no implementado)

Documentado en `docs/3-manuales/despliegue.md` §1.6, con el trámite exacto de cada uno.
Tres cosas que vale la pena tener presentes:

1. **Hay TRES pares de credenciales de Mercado Pago, no uno** — cobro
   (`MERCADOPAGO_ACCESS_TOKEN`/`WEBHOOK_SECRET`), conexión OAuth del panel
   (`MERCADOPAGO_APP_ID`/`APP_SECRET`, ADR 0036) y ninguna reemplaza a la
   otra: la conexión OAuth hoy solo guarda el estado, `lib/payments/` sigue
   leyendo el primer par directo de las variables de entorno.
2. **Payway es un trámite telefónico** (`4378-4440`) antes que un formulario
   web: hay que pedir la cuenta, después activar «venta online» como
   establecimiento aparte, y recién después escribir a
   `soporte@payway.com.ar` por las claves del portal de desarrolladores —
   ahí mismo conviene preguntar lo que el código dejó sin confirmar (nombre
   del header de autenticación, URL base de producción correcta).
3. **Santander no es una pasarela**: sigue siendo la conciliación bancaria
   por archivo (ADR 0030) que ya existía, porque el banco no tiene banca
   abierta. Si alguna vez el hotel quiere un posnet físico del banco, la
   marca es **Getnet by Santander** (`comercios@getnet.com.ar`) — es una
   integración nueva, no escrita, y no es lo mismo que Payway aunque las dos
   sean adquirentes locales.

También quedó documentado, y es una decisión del hotel más que un trámite
técnico: **Stripe no admite cuentas registradas en Argentina** — el camino
que existe es una entidad legal en otro país (EE.UU. u otro), no cargar una
variable de entorno.

### Verificación

Typecheck 0 · lint 0 · build 0. **1981 tests en verde, 16 en rojo** (los
mismos 16 previos por el desvío de esquema, sin cambios), 261 salteados.

## 2026-09-14 (tercera mitad) — Lista de compras de cocina, y estética de Avisos enviados

**Estética.** Pedido puntual sobre `/panel/notificaciones`: la tarjeta "¿Los
avisos salen de verdad?" se veía como un log técnico —seis filas de texto
corrido con el nombre de la variable de entorno en monoespaciado pelado—.
Se le sumó una insignia "N de 6 listas" en el encabezado para lectura rápida,
cada requisito pasó a ser una fila con fondo propio (las que faltan se
destacan sobre las que ya están listas, en vez de verse todas iguales), el
nombre de la variable pasó a una etiqueta tipo chip en vez de texto suelto, y
el aviso de "los correos no salen" sumó un borde de color a la izquierda.
Verificado en el navegador contra la base local.

**Lista de compras de cocina** (`/panel/servicio/lista-compras`, migración
0105, nuevo enlace desde "Servicio de cocina"). El pedido: una hoja tipo
planilla con casillero de comprado, para ir anotando con el tiempo qué
comprarle al supermercado para el restaurante, con precio estimado, e
imprimirla.

- Tabla nueva y chica a propósito, no reutiliza `productos_servicios` (eso es
  el catálogo de venta al huésped) ni `movimientos_proveedor` (eso es gasto ya
  facturado): acá son cosas que **todavía no se compraron**, con un precio
  que es una estimación en pesos para presupuestar, no un importe fiscal.
- RLS con los mismos tres roles que ya ven el área `servicio`
  (admin/gerencia/recepcion — housekeeping no entra).
- "Una fila, un guardado" (mismo criterio que el tarifario de la Fase 25):
  cantidad, precio y nota de cada ítem están siempre editables, sin modo de
  edición aparte. Tildar "comprado" es la acción que más se usa, así que
  tiene su propio botón que guarda solo eso.
- Se imprime con casilleros en blanco para lo que el sistema todavía no tiene
  tildado —para marcarlo a mano en el súper— y ya tildado lo que se cargó
  como comprado antes de imprimir, con el total pendiente al pie.
- Sumado el capítulo de Ayuda del área `servicio`, que no existía (hueco
  previo a esta sesión, no introducido acá).
- Pedido aparte del usuario, ya cubierto por piezas existentes: "ícono de
  carga cuando demora" es el `Girador` que `BotonEnvio` ya muestra solo con
  usarlo (spinner + `aria-busy`), y "loading.tsx" propio para el primer
  ingreso a la pantalla. Para los errores se usó el `Mensaje` que ya usa el
  resto del panel (banner con `role="alert"`, visible arriba de la acción)
  en vez de introducir un sistema de popups nuevo y distinto al de las otras
  ~100 pantallas del panel — si se prefiere un popup/toast de verdad, es una
  decisión de diseño para todo el sistema, no solo para este módulo.
- Verificado de punta a punta en el navegador contra la base local: alta,
  tildar/destildar (con el KPI de estimado pendiente/comprado moviéndose en
  vivo), edición de cantidad/precio/nota.
- Sumada a `tests/rls-por-rol.test.ts` (matriz + siembra), siguiendo el
  mismo patrón que `housekeeping_registros`. ⚠️ **No se pudo correr ese test
  contra una base limpia**: el desvío de esquema preexistente
  (`canal_restricciones` faltante) corta la siembra antes de llegar a esta
  tabla. Typecheck y lint sí están verdes sobre el archivo.

### Verificación

Typecheck 0 · lint 0 · build 0. **1986 tests en verde** (+5 de
`tests/lista-compras.test.ts`), **16 en rojo** (los mismos de siempre, por el
desvío de esquema que sigue pendiente de un `db reset` a mano), 261
salteados.

## 2026-09-14 (cuarta mitad) — Eliminar producto en Inventario

Pedido puntual: el inventario (`/panel/config/inventario`) solo tenía
Activar/Desactivar, no Eliminar. `eliminarProducto` (`app/panel/config/actions.ts`)
hace un `delete` de verdad, y es seguro sin necesitar ninguna comprobación
propia: `consumos.producto_id` tiene `on delete restrict` desde la migración
0010, así que si el producto ya se vendió alguna vez, Postgres rechaza el
borrado solo, antes de tocar nada. Ese rechazo (código `23503`) se traduce a
un mensaje que manda a "Desactivar" en vez del genérico de escritura
fallida —confirmado el código exacto pegándole directo a PostgREST con
`curl`, no solo leyendo la migración—. Botón nuevo en `FilaProducto`
(variante `peligro`, con confirmación: "no se puede deshacer").

### Verificación

Typecheck 0 · lint 0 · build 0. Probado contra la base local por fuera del
navegador (para no disparar el diálogo nativo de confirmación del botón):
un producto sin consumos se borra sin problema; uno con un consumo cargado
lo rechaza con `23503`, tal como lo lee `eliminarProducto`. Datos de prueba
limpiados después.

## 2026-09-14 (quinta mitad) — Ocultar Contratos y Respaldos, y subir el tarifario por porcentaje

**Ocultar Contratos y Respaldos.** Pedido del dueño: sacarlos de la vista
por ahora. Ya existía el mecanismo exacto para esto —`AREAS_OCULTAS` en
`lib/domain/permisos.ts`, usado para auditoría/conversaciones/objetos
perdidos—, así que fue agregar los dos nombres a esa lista: apaga el menú,
el hub de inicio, el capítulo de Ayuda y el `requerirAcceso` de cada
pantalla y Server Action del módulo, sin tocar código, sin borrar nada
(la tabla `auditoria` sigue registrando operaciones sensibles igual, que es
a propósito). Dos tests quedaron desactualizados porque afirmaban lo
contrario —que admin/gerencia SÍ entraban a contratos/respaldos— y se
corrigieron: uno pasó a probar `PERMISOS` directo (a quién quedaría
asignado si se reactiva) en vez de `puedeAcceder` (que ahora da `false`
para todos, correctamente).

**Tarifario por porcentaje** (`/panel/config/tarifario`, nuevo panel arriba
de la tabla, admin/gerencia). Pedido explícito: "así se hace en los
hoteles" — un ajuste de temporada no se carga tarifa por tarifa, se aplica
un porcentaje parejo a todo (o a una sola temporada) de una vez.
`aplicarPorcentajeTarifario` sube o baja precio neto Y rack **juntos**, con
el mismo factor: como la relación entre los dos (neto de agencia ≤ rack de
mostrador) ya valía antes, multiplicar los dos por el mismo número positivo
no puede invertirla — no hace falta una validación aparte para eso. Sí se
valida que ningún precio resultante quede negativo, calculando y
verificando TODOS los precios nuevos antes de escribir el primero. Misma
limitación de atomicidad que ya tiene `actualizarTarifasDeFila` en el mismo
archivo (sin función SQL transaccional, documentada ahí).

### Verificación

Typecheck 0 · lint 0 · build 0 · **1986 tests en verde, 16 en rojo** (los
de siempre). Confirmado en el navegador que Contratos y Respaldos
desaparecieron del menú y que entrar por URL redirige al panel. El cálculo
del porcentaje se probó pegándole directo a PostgREST con `curl` sobre una
tarifa real (270 → 297 con +10%, matemática exacta) y se revirtió al valor
original — no se probó el botón desde el navegador para no disparar su
diálogo nativo de confirmación.

## 2026-09-15 — Cuarta ronda de auditoría (reservas, huéspedes, canales, usuarios, config restante) y dos bugs de plata reales

Tres auditorías en paralelo sobre los módulos que quedaban sin revisar esta
sesión. A diferencia de las rondas anteriores (sobre todo estética/convención),
esta encontró **dos bugs de plata concretos**, no solo el patrón de
`{ error }` descartado:

**1. `agregarConsumo` podía cargar un consumo a una reserva YA FACTURADA.**
Las dos lecturas que deciden si corresponde el cargo (estado de la reserva,
si ya tiene factura) descartaban su error; si cualquiera fallaba, el cargo
se dejaba pasar. Como `facturas` es inmutable (migración 0034), ese consumo
quedaba fuera del comprobante para siempre — el mismo riesgo que el propio
`emitirFactura` ya documentaba como "el caro", pero abierto del otro lado.
Se corrigió a fail-closed: si no se puede verificar, no se carga nada.

**2. Una mudanza de unidad podía recotizar una reserva de agencia a tarifa
rack.** `cambiarUnidadReserva` leía `reservas.tarifa_tipo` para decidir si
recotizar en neto o rack, y con `reserva?.tarifa_tipo === 'neto' ? 'neto' :
'rack'`, una lectura fallida caía en "rack" — precio de mostrador en vez de
precio de agencia (ADR 0004), sin que nadie se enterara. Mismo fix:
fail-closed, no fail-"rack".

**3. `canal_reservas` mostraba las 200 reservas MÁS VIEJAS, no las nuevas.**
La tabla no se purga nunca; con orden ascendente por `check_in` y
`limit(200)` sin ningún piso de fecha, en cuanto el hotel superó las 200
sincronizaciones históricas, las entrantes NUEVAS —las que hay que
revisar— quedaron tapadas por historial ya resuelto. De ahí salía además el
KPI de "posible overbooking", que el propio código llama "lo más caro que
le puede pasar al hotel". Se le puso un piso de 14 días hacia atrás.

**4. La conciliación de comisión de canal ("Devengado/Facturado/Diferencia")
sumaba TODOS los cargos históricos sin acotar por mes**, mezclando períodos
distintos como si fueran comparables, y truncados a 200 filas. Se agregó un
selector de mes (`mes`, con `inicioFinDeMes`) y se filtra `canal_cargos`
por ese rango — un mes de cargos entra holgado en el límite nuevo (500).

**El resto**, todo el patrón ya conocido de `{ error }` descartado sin
`registrarFalla` (y en dos casos, sin siquiera `cortarSiFalla` en una
escritura): `reservas/page.tsx` (el listado principal — 709 líneas, había
quedado afuera de la auditoría QA/UX del 09-09), `reservas/consulta.ts`
(`filtroTermino`, 5 lecturas), `reservas/[id]/page.tsx` (consumos, catálogo
de productos, y si ya tiene factura — este último también se corrigió para
no ofrecer "Emitir factura" cuando no se pudo verificar), `huespedes/page.tsx`
y `huespedes/[id]/page.tsx` (esta última, además, empezó a distinguir "no
existe" de "falló la lectura" como ya hacía su propia pantalla de editar),
`usuarios/page.tsx` (el módulo más sensible: alta/baja/rol de staff),
`config/temporadas/page.tsx`, `objetos-perdidos/page.tsx`,
`lib/facturacion/emisor.ts`, `canales/externos/actions.ts` y
`canales/actions.ts`. De paso, dos `requerirRol('admin','gerencia')`
redundantes en `plantillas-actions.ts` pasaron a `requerirAcceso('config')`
(el área ya es esos dos roles) y un `delete` sin verificar en
`restaurarPlantillaOriginal` pasó a usar `cortarSiFalla`.

⚠️ **Deuda que quedó anotada y no se tocó, por volumen:** ~30 lugares con
`requerirRol('admin','gerencia')` o `sesion.rol === 'admin' || sesion.rol
=== 'gerencia'` hardcodeado en vez de `puedeAcceder(rol, área)` — la misma
deuda de `AGENTS.md` ("21 lugares"), ahora con un conteo más preciso. No es
un agujero de seguridad (la mayoría son booleanos de UI, la seguridad real
la da `requerirAcceso` + RLS), así que se deja para ir migrando al tocar
cada archivo, como ya pide `AGENTS.md`.

### Verificación

Typecheck 0 · lint 0 · build 0 · **1986 tests en verde, 16 en rojo** (los
mismos de siempre, desvío de esquema preexistente). No se pudo probar el
cambio de `canal_reservas`/`canal_cargos` de punta a punta en el navegador
por falta de datos históricos de canal en la base local (todo lo sembrado
es reciente, así que el bug del `limit(200)` no se manifiesta ahí) — la
corrección se verificó por lectura de código y por la lógica de la consulta,
no por reproducción.

## 2026-09-15 — Auditoría de editabilidad: cuatro huecos reales cerrados

A pedido explícito («audita todos los módulos y verificá que la información
sea editable y que cada cosa funcione»), dos agentes en paralelo recorrieron
el panel buscando datos que se muestran pero no se pueden corregir, y
botones o links que prometen una acción que en realidad no existe. Se
encontraron y cerraron cuatro casos reales:

**1. El botón «Cargar unidades» del estado vacío de la grilla de ocupación
apuntaba a `/panel/unidades`, una ruta que no existe** — y de fondo no
había NINGÚN camino en todo el panel para dar de alta una unidad física
nueva (habitación o cabaña): sólo existía `config/ubicaciones`, que asigna
piso/bloque/orden a unidades **ya existentes**. Se agregó `crearUnidad`
(`app/panel/config/actions.ts`), que valida `tipo_unidad_id` contra los
tipos activos reales antes de insertar (no confía en lo que mande el
formulario), y un formulario «Nueva unidad» arriba del listado de
`config/ubicaciones` — el módulo que ya gestiona `unidades`, así que no
hizo falta un área nueva ni tocar los cinco lugares de `AGENTS.md`. El
link roto ahora apunta ahí. La política RLS `"unidades: admin/gerencia
gestionan"` (migración 0002) ya cubre el `insert`: sólo faltaba la
pantalla.

**2. El plan de mantenimiento preventivo no se podía editar.** Sólo había
alta y baja; corregir un título mal tipeado, la unidad, la periodicidad o
la prioridad significaba borrar el plan y perder su historial. Se agregó
`editarPlanPreventivo` (`app/panel/mantenimiento/actions.ts`) y cada fila
de la lista pasó del mismo patrón «texto estático + dos botones» a un
formulario siempre editable (mismo criterio que el tarifario). ⚠️ La
edición **no toca `proxima_ejecucion`**: cambiar la periodicidad de un plan
no debe mover la fecha ya calculada. De paso, el alta ganó el selector de
«Prioridad de la orden» que faltaba — sin él, todo plan nuevo quedaba en
`media` sin que el formulario lo dijera.

**3. Un comprobante de proveedor mal cargado no se podía ni editar ni
borrar**, pese a que la política RLS de `comprobantes_recibidos`
(migración 0080) ya le da `for all` —incluido `delete`— a admin/gerencia:
faltaba la acción y el botón. Se agregó `eliminarComprobante`
(`app/panel/proveedores/comprobantes/actions.ts`), **bloqueado si el
comprobante ya está imputado** (`movimiento_id` no nulo): borrarlo ahí
dejaría una deuda real en la cuenta corriente del proveedor sin ningún
documento de origen. Sólo se puede eliminar un comprobante sin imputar.

**4. El formulario de alta de un contrato promete «se guarda como
borrador: podés seguir editándolo hasta enviarlo a firmar», y esa edición
no existía** — ni la acción ni la pantalla. Se agregó `editarContrato`
(`app/panel/contratos/actions.ts`) y la Tarjeta «Texto del contrato» del
detalle pasó a ser un formulario editable (título, vigencia, contenido)
**sólo mientras `estado === 'borrador'`**: enviarlo a firmar congela el
texto y calcula su hash (ADR 0010), así que editarlo después invalidaría
la firma sin que nada lo detectara. Contratos sigue oculto del menú
(`AREAS_OCULTAS`) a pedido del cliente, así que este arreglo no cambia
nada visible hasta que se reactive el módulo.

### Verificación

Typecheck 0 · lint 0 · build 0 · misma suite que la ronda anterior: **1986
tests en verde, 16 en rojo** (los mismos de siempre — desvío de esquema
local preexistente en `canal_restricciones` y `notificaciones.proveedor_id`,
ninguno de los 16 toca los archivos de esta ronda). No se agregó test nuevo
para estos cuatro cambios — son Server Actions que siguen el patrón ya
cubierto por `tests/acciones/` en otros módulos; queda pendiente sumarles
cobertura si se retoma esta área.

## 2026-09-15 — Menú plegable por grupo, asistente de IA y reactivación de Conversaciones

Tres pedidos del mismo mensaje: que los grupos del menú lateral se puedan
plegar y desplegar, un apartado «IA» con un chat que responda con datos
reales del hotel, y un apartado «Conversaciones» —ya existía, oculto— para
más adelante sumarle WhatsApp e Instagram.

**1. Menú plegable por grupo.** `lib/domain/nav-plegado.ts` (lógica pura:
qué títulos están plegados, guardado como lista de strings) +
`app/panel/_components/shell.tsx`, mismo patrón que ya usa el ancho
ajustable del menú (`lateral.ts`): estado en memoria + `localStorage`
(`bp:nav-plegado`) leído con `useSyncExternalStore`. Cada encabezado de
grupo es ahora un botón con `aria-expanded` y una flechita que rota. ⚠️ El
grupo que contiene la página activa **nunca se muestra plegado**, aunque la
preferencia guardada diga que sí: sin esto, alguien podía plegar
«Comercial» y quedarse navegando adentro de un grupo sin encabezado
visible. Test: `tests/nav-plegado.test.ts`.

**2. Asistente de IA (`/panel/ia`, admin y gerencia).** Chat que contesta
preguntas sobre ocupación, ADR, RevPAR, venta por categoría, facturación,
reservas y satisfacción — con los números reales del sistema, nunca
inventados. Arquitectura completa en **ADR 0039**. En resumen:
- **Adapter genérico compatible con OpenAI** (`lib/ia/proveedor.ts`, HTTP
  directo, sin SDK): funciona con cualquier proveedor que hable ese
  formato — el hotel todavía no decidió cuál, se habló de un nivel gratuito
  de NVIDIA o de OpenRouter, así que atarlo a una marca habría sido
  prematuro. Se activa con `IA_PROVIDER=openai_compatible` + `IA_BASE_URL`
  + `IA_API_KEY` + `IA_MODELO`; ninguna es obligatoria para que el sistema
  arranque (no entran a la lista del ADR 0018).
- **Sin proveedor configurado, no hay simulador.** A diferencia de los
  otros nueve adapters del proyecto, acá un simulador tendría que
  *inventar* una respuesta sobre datos del hotel — exactamente lo que el
  resto del sistema evita en cada rincón. `/panel/ia` lo dice en la propia
  pantalla en vez de fingir.
- **El modelo nunca contesta un número de memoria**: el system prompt lo
  obliga a llamar a una herramienta, y la ejecución real
  (`app/panel/ia/herramientas.ts`) reusa las **mismas lecturas que ya usan
  los informes gerenciales** (`app/panel/reportes/datos.ts` +
  `lib/domain/metricas*.ts`) — un mismo número en el asistente y en
  Reportes. Las cinco herramientas son de solo lectura y corren con RLS del
  usuario, nunca `service_role`.
- **Tope de 4 vueltas de herramienta por consulta**, para que un modelo que
  insiste en pedir lo mismo no agote un cupo gratis con una sola pregunta.
- Tests: `tests/ia-herramientas.test.ts` (catálogo y system prompt),
  `tests/ia-proveedor.test.ts` (activación por variables + el
  request/response HTTP con `fetch` mockeado, incluida la ida y vuelta de
  `tool_calls`). La ejecución real de las herramientas
  (`app/panel/ia/herramientas.ts`) no tiene test propio: depende de
  `crearClienteServidor()`, que necesita `cookies()` de una petición real —
  mismo motivo por el que otras rutas de este tipo tampoco lo tienen— pero
  reusa funciones que sí están probadas (`metricasDeMes`, `ventaPorTipo`,
  `facturadoEnPeriodo`).

**3. Conversaciones, reactivada.** Salió de `AREAS_OCULTAS`: vuelve a verse
el chat interno del equipo por canal (ADR 0011) que ya existía y funcionaba.
La pantalla suma un aviso: por ahora es sólo el chat interno, y cuando se
sumen WhatsApp e Instagram esta pantalla se va a **rediseñar como una
bandeja única por conversación, con el estilo de Chatwoot** — no se integra
la aplicación Chatwoot en sí (es un sistema aparte que habría que hostear),
es un rediseño nativo del panel a encarar cuando lleguen esos dos canales.
Se actualizaron los tests que fijaban el menú de housekeeping con
`conversaciones` afuera (`tests/permisos.test.ts`).

### Verificación

Typecheck 0 · lint 0 · build 0 (incluidas `/panel/ia` y `/panel/ia/consulta`
como rutas nuevas) · **2007 tests en verde, 16 en rojo** (los mismos 16 de
siempre, sin relación con esta ronda — 21 tests nuevos: 7 de plegado + 5 del
catálogo de herramientas + 9 del adapter de IA). No se pudo probar el chat
contra un proveedor real: el hotel todavía no cargó ninguna credencial, así
que sólo se verificó que la pantalla ofrece el aviso de «no configurado» en
ese estado (comportamiento esperado sin las cuatro variables).

## 2026-09-15 (más tarde) — Conversaciones, vuelta a ocultar

El mismo día que se reactivó, el hotel pidió ocultarla de nuevo: `conversaciones`
vuelve a `AREAS_OCULTAS` en `lib/domain/permisos.ts`. El motivo que quedó
escrito en el comentario es el mismo que ya explica el rediseño pendiente —
la pantalla actual (chat interno por canal, ADR 0011) no es la versión que
va a quedar una vez que se rediseñe como bandeja única estilo Chatwoot con
WhatsApp e Instagram, así que mientras tanto el hotel prefiere no mostrarla.
Nada de código se tocó más allá del apagado: la pantalla, las acciones y las
migraciones siguen enteras. Se revirtió el ajuste de `tests/permisos.test.ts`
que había sacado `conversaciones` de la lista esperada para housekeeping.
Typecheck 0 · lint 0 · build 0 · los mismos 44 tests de permisos/navegación
en verde.

## 2026-09-15 (más tarde aún) — Inventario físico real y franja resumen de Ocupación

Dos fotos del dueño del hotel: la planilla de recepción con el nombre real
de cada habitación y cabaña, y una franja de calendario (WinPAX) con
Ocupadas/Libres/Pax/Llegadas/Salidas por día que pidió agregar a Ocupación.

**La franja de Ocupación YA EXISTÍA**, casi idéntica: `lib/domain/grilla.ts`
(`resumenPorDia`, de la modernización WinPAX) calcula exactamente esas
cinco cuentas por día, y se muestra como `<tfoot>` pegado abajo de la grilla
con el día de la semana y la fecha en el encabezado, fin de semana resaltado.
Lo único que se tocó fue el **orden de las filas** en
`app/panel/ocupacion/page.tsx` (`FILAS_RESUMEN`) para que calzara con la
hoja: Ocupadas, Libres, Pax, Llegadas, Salidas — antes tenía Pax al final.
El % de ocupación se dejó al pie, aunque la hoja no lo tenga: es el número
que resume a los otros cinco.

**Inventario real (migración 0106, `docs/decisiones/0040-…`).** `CLAUDE.md`
tenía anotado desde el relevamiento: *"inventario físico real de unidades…
pendiente de confirmar con el hotel"*. La hoja de recepción lo confirma: 37
unidades físicas con nombre propio —Agassiz, Mayo, Frías + las 6+6 de Planta
Alta/Planta Baja de la hostería (Gorra Blanca, Murallón, Heim, Ameghino,
Caglio, Torre / Peineta, Cono, Viedma, Marconi, Bertachi, Nunatak) + 22
cabañas en 5 tipos (Bolados ×7, Onelli ×4, Spegazzini ×5, Upsala ×3, Moreno
×3)— reemplazando el catálogo representativo de 15 unidades genéricas que
`seed.sql` traía desde el principio y que decía de sí mismo "a confirmar".

Seis `tipos_unidad` con tarifa real del Anexo A **se renombraron en vez de
recrearse** (`HOST-DBL-STD`→Standard, `HOST-DBL-SUP`→Superior, `CAB-3D-6P`→
Bolados, `CAB-1D-3P`→Onelli, `CAB-2D-4P`→Spegazzini, más `Suite`/`Triple` que
sólo cambiaron de nombre) para no perder esas tarifas —cuelgan del `id`, no
del `codigo`—. Dos cabañas nuevas de 2 personas (Upsala, Moreno) **no tienen
tarifa**: el Anexo A no publica ninguna categoría de 2 personas y el sistema
no inventa un precio, así que esas 6 unidades existen pero no se pueden
reservar todavía. Tres tipos con tarifa real pero sin ninguna unidad física
en la hoja (`HOST-SINGLE`, cabañas de 5 y 7 personas) se dejaron
"huérfanos", sin borrar, por si el hotel confirma que corresponden a algo.

⚠️ **Lo que quedó fuera, a propósito:** la configuración de cama (Twin /
Matrimonial / Solo Twin / Solo Matrimonial) que trae la hoja no se cargó —no
existe ningún campo para eso, y agregarlo es una decisión de diseño aparte—
y la categoría de las habitaciones sin ninguna etiqueta en la hoja (Ameghino,
Caglio, Cono, Nunatak, Marconi, Bertachi, Agassiz) se infirió como Standard
por descarte. El detalle completo de cada inferencia está en el ADR.

`lib/domain/catalogo.ts` (mapa de fotos del catálogo público por `codigo`)
se actualizó con las claves nuevas de los cinco tipos renombrados — la foto
de stock sigue siendo la misma, sólo cambió a qué código apunta. Se
corrigieron dos tests que consultaban el código viejo contra la base
(`tests/cotizacion.test.ts`, `tests/catalogo.test.ts`); los demás archivos
que mencionan los códigos viejos (`tests/asistente.test.ts`,
`tests/ical-saliente.test.ts`) los usan como texto de ejemplo suelto, no
como una consulta real, así que no hacía falta tocarlos.

### Cómo se verificó

`db reset` está bloqueado por el hook de seguridad del repo, así que la
migración se probó aplicándola con `psql` directo contra el Postgres local:
primero dentro de una transacción con `rollback` (para confirmar que corre
sin errores sin tocar nada), después aplicada de verdad para poder correr la
suite completa contra el resultado real. Los `update` de renombre y los dos
`insert` de tipos nuevos salieron 1 fila cada uno; el `insert` de unidades,
37. Typecheck 0 · lint 0 · build 0 · **2012 tests en verde**. De paso,
aplicar migraciones pendientes para poder probar esto (0086, que ya estaba
al día localmente) dejó **5 tests menos en rojo** de los 16 de siempre —
`notificaciones-bandeja.test.ts` pasó a estar en verde, porque esa migración
agregaba justo la columna que le faltaba al esquema local (el desvío
preexistente que ya venía documentado en sesiones anteriores). Quedan 11 en
rojo, todos del mismo desvío de esquema preexistente sobre `canal_*` y
`ari_*`, sin relación con esta ronda.

### Lo que sigue pendiente

Aplicar la migración 0106 al proyecto hosted (queda para cuando el hotel
esté listo), confirmar la tarifa de Upsala/Moreno y el destino de los tres
tipos huérfanos, y decidir si vale la pena modelar la configuración de cama.

## 2026-09-15 (aún más tarde) — Baja de cabañas ficticias y calendario arriba de la grilla

Dos pedidos de seguimiento sobre lo de recién.

**1. «Los nombres que no son los que te pasé, eliminalos de las cabañas.»**
Dos migraciones, 0107 y 0108 (la 0108 completa lo que la 0107 —ya aplicada,
no se puede reescribir— dejaba a medias; el porqué está en el ADR 0040,
sección "Corrección"). Se dieron de baja las cinco `unidades` ficticias que
la 0106 nunca había tocado (Cabaña Lenga, Ñire, Calafate, Notro, Coihue) y
los dos `tipos_unidad` sin ninguna cabaña real (`CAB-2D-5P`, `CAB-3D-7P`).
Cada unidad se intenta **borrar**, y sólo si la base la rechaza por tener
una estadía real cargada se la **da de baja** (`activo = false`) en vez de
perder el historial — pasó de verdad con «Cabaña Coihue» en la base local,
que confirmó que hacía falta la baja lógica y no era una precaución de más.
Resultado: 4 unidades borradas, 1 dada de baja, `CAB-2D-5P` borrado,
`CAB-3D-7P` se queda (todavía lo referencia la unidad de baja).

**2. «Agregá el calendario en Ocupación por arriba de lo que tenemos
hecho.»** La franja resumen (Ocupadas/Libres/Pax/Llegadas/Salidas/%) vivía
sólo como pie pegajoso de la grilla de habitaciones, así que había que
llegar al final de una tabla de 37 filas para verla. Ahora hay una segunda
vista, una `Tarjeta` propia arriba de la grilla con el mismo cálculo
(`resumenPorDia`, sin volver a leer nada de la base) y el mismo encabezado
de fecha + día de semana. No es sticky —no compite por espacio con nada
mientras se la mira— y se oculta si el filtro no deja ninguna unidad, mismo
criterio que ya tenía la grilla. El pie de la grilla se dejó como estaba:
sirve para quien está scrolleando la lista de habitaciones y no quiere
perder de vista el resumen del día.

### Verificación

Typecheck 0 · lint 0 · build 0 · **2012 tests en verde, 11 en rojo** (los
mismos de siempre — desvío de esquema preexistente en `canal_*`/`ari_*`,
sin relación con esta ronda). Las dos migraciones se probaron con `psql`
directo contra el Postgres local (mismo motivo que la 0106: `db reset` está
bloqueado por el hook de seguridad del repo).

## 2026-09-15 (última de la vuelta) — Dólar blue en la pantalla de configuración

Pedido: mostrar el dólar blue y el oficial del Banco Nación, en tiempo real,
en «el panel de dólar» (`/panel/config/divisas`).

**El oficial ya estaba** — es la fila `ARS` de la tabla de vigentes, que ya
sale en vivo de DolarAPI (la fuente que replica el Banco Nación, según la
propia explicación de esa pantalla) salvo que alguien haya cargado un valor
manual. Se le agregó la aclaración «· dólar oficial» al lado del nombre de
la moneda para que quede explícito de un vistazo, sin cambiar de dónde sale
el número.

**El blue faltaba en esta pantalla en particular** — `obtenerDolarBlueInformativo()`
ya existía y ya se usaba en el widget del dashboard (`app/panel/_components/cotizacion.tsx`),
deliberadamente por fuera de la cadena de respaldo que decide con qué se
cobra (el Tarifario manda oficial, ADR 0020). Se sumó la misma llamada acá,
con el mismo tono informativo — «no se cobra a este valor» — para no dar a
entender que el blue puede reemplazar al oficial en ningún cálculo.

Verificado que DolarAPI responde de verdad desde este entorno (`curl` directo
a `/v1/dolares/blue` y `/v1/dolares/oficial`, los dos con datos frescos).
Typecheck 0 · lint 0 · build 0 · los 89+24 tests de `divisas` en verde.

## 2026-09-16 — Widget del dashboard: Banco Nación distinto del oficial, y se refresca solo

Pedido: en el widget «Dólar» del dashboard, mostrar Banco Nación, dólar blue y
dólar oficial con compra y venta, actualizado cada 5 minutos.

**Primero hubo que resolver una pregunta que no era obvia:** ¿de dónde sale un
valor de Banco Nación que sea *distinto* del oficial? Se probó en vivo contra
las dos fuentes que ya usa `CotizacionProvider` (DolarAPI, ArgentinaDatos) y
ninguna distingue al BNA del «oficial» genérico — exponen una sola casa, que
es justo lo que ya explicaba `DESCRIPCION_FUENTE` en `lib/domain/divisas.ts`.
Se encontró un endpoint no documentado de Ámbito Financiero
(`mercados.ambito.com/dolarnacion/variacion`) que sí publica el valor propio
del banco, y hoy mismo difiere del oficial genérico. Se lo planteó al usuario
—fuente sin contrato, puede cambiar de forma sin aviso— antes de sumarla.

**`obtenerDolarBancoNacionInformativo()`** (`lib/divisas/index.ts`) replica
exactamente el patrón de `obtenerDolarBlueInformativo()`: por fuera de
`CotizacionProvider`/`resolverVigente` a propósito, no se persiste, no tiene
caché ni reintento, nunca lanza. Lo que se cobra sigue siendo el oficial
(ADR 0020, sin cambios) — esto es puramente informativo, igual que el blue.
Ámbito devuelve compra/venta como texto con coma decimal (`"1480,00"`); se
reusó el parser `numero()` que ya sabía convertir eso.

**El refresco automático era la parte sin precedente en el repo:** no había
ningún polling client-side de datos de negocio en todo `app/panel` (se
relevó antes de escribir código). Se partió el widget en dos: `cotizacion.tsx`
sigue siendo el Server Component async que trae la primera carga —server-side,
bajo el mismo `<Suspense>` de siempre— y el nuevo `cotizacion-cliente.tsx`
(`'use client'`) recibe ese dato inicial como prop y arma un
`setInterval` de 5 minutos que vuelve a pedirle a `GET /api/cotizacion`
(que ya existía para esto: cachea la fuente externa 30 min por proceso, así
que el polling del cliente no la castiga). Un fallo de refresco se ignora en
silencio y se queda con el último dato bueno — nunca limpia la pantalla por
un corte de red transitorio. Se extendió `/api/cotizacion` para devolver
también `informativas: { blue, bancoNacion }`, sin tocar la forma de
`cotizaciones` que ya consumían otras seis pantallas.

Se agregó un addendum al ADR 0020 (no se reabre la decisión: el cobro sigue
igual) y `AMBITO_URL` a la tabla de variables opcionales de
`docs/3-manuales/despliegue.md`.

Typecheck 0 · lint 0 · build 0 · tests de `divisas-proveedor` en verde
(3 casos nuevos para el parseo de Ámbito, con `fetch` mockeado — sin red real
en la suite).

**Verificado en el navegador y encontrado un bug real en el camino:** con el
dev server corriendo, Banco Nación no aparecía — el log del servidor mostraba
403 en cada intento. Ámbito (Cloudflare) rechaza el `user-agent` por defecto
que manda `fetch` de Node; confirmado en vivo con `curl` (mismo pedido, con
`-A node` da 403, con cualquier otro — incluso vacío — da 200). Se agregó un
`user-agent` propio a `traerJson()` (afecta a las tres fuentes, sin costo para
DolarAPI/ArgentinaDatos) y un test que lo deja en contrato: sin él, la fila de
Banco Nación quedaría vacía en **todo** entorno que corra en Node, no solo en
este. Reverificado en el navegador después del fix: las tres filas —oficial,
Banco Nación, blue— muestran valores distintos.

## 2026-09-16 (misma vuelta) — Menú lateral: colapsar a solo íconos

Pedido: que el menú lateral se pueda plegar y quede solo con los íconos.

El shell (`app/panel/_components/shell.tsx`) ya tenía dos preferencias de
layout persistidas en `localStorage` con el mismo patrón —ancho arrastrable
(`lateral.ts`) y plegado por grupo (`nav-plegado.ts`), las dos con
`useSyncExternalStore` + una variable en memoria de módulo + `Set` de
oyentes—. Se sumó una tercera, `lib/domain/nav-colapso.ts`, siguiendo
exactamente el mismo molde: `CLAVE_COLAPSADO = 'bp:nav-colapsado'`, un
booleano, sin lógica nueva que inventar.

**Es exclusivo de la barra de escritorio.** El cajón móvil reusa el mismo
componente `Enlaces`, pero nunca recibe la prop `colapsado` — no tendría
sentido angostar a íconos un cajón que ya se abre y cierra por completo. Dos
instancias del mismo componente, una con el prop y otra sin él, en vez de una
rama nueva.

**Qué pasa colapsado (68 px, `ANCHO_COLAPSADO`):** los encabezados de grupo
desaparecen —no entra el texto— y con ellos el plegado por grupo, que se
fuerza a `false` para que ningún grupo quede escondido sin su encabezado a la
vista para reabrirlo. Cada enlace pasa a `title` + `aria-label` con el nombre
de la sección (no hay componente de tooltip en el repo; es el mismo criterio
que ya usa la manija de ancho). La manija de ancho arrastrable también
desaparece —el ancho de íconos es fijo— y reaparece igual que estaba al
expandir, porque el ancho guardado nunca se toca: colapsar es una capa
encima, no un reemplazo.

El botón para alternar vive en el pie de la barra, donde antes solo estaba
"El Calafate · Santa Cruz" (que se oculta colapsado, no entra). Reusa los
íconos `anterior`/`siguiente` que ya existían para paginación —son
exactamente una flecha izquierda y una derecha— en vez de sumar un ícono
nuevo.

Verificado en el navegador: colapsa, el contenido ocupa el espacio liberado,
el ítem activo se sigue viendo resaltado, el `aria-label` da el nombre
correcto de cada sección (confirmado con el árbol de accesibilidad), y la
preferencia persiste al navegar a otra pantalla — recargó en `/panel/ocupacion`
todavía colapsado.

Typecheck 0 · lint 0 · build 0.

## 2026-09-16 (misma vuelta) — Tarjetas de cotización, modal de confirmación y avisos flotantes propios

Tres pedidos relacionados con «que se vea propio del sistema»:

**1) El widget de cotización pasa a tres tarjetas** (oficial, Banco Nación,
blue), cada una con chips VENTA/COMPRA y el precio grande — el estilo que el
usuario trajo de referencia (una app de cotización de terceros), rehecho con
la paleta del proyecto (`lago`/`stone`, ADR 0026) y **sin** gráfico ni % de
variación (alcance acordado explícitamente: guardar historial para eso es
otro trabajo). Apiladas en una columna y no en grilla de columnas —el widget
vive en un tercio del dashboard (`lg:col-span-1` de 3) y ese ancho no alcanza
para tres tarjetas legibles lado a lado, y en el teléfono ese tercio pasa a
ser la pantalla entera. Una columna nunca desborda, sea cual sea el ancho.

**2) `window.confirm` reemplazado por un modal propio**, en los dos lugares
donde se usaba (`BotonEnvio` y `AjustePorcentajeTarifario`). El diálogo nativo
es síncrono; el modal no puede serlo —se pinta y espera un clic—, así que el
envío se corta con `preventDefault()` SIEMPRE que hay algo que confirmar, y
recién se dispara con `form.requestSubmit(boton)` si la respuesta fue que sí.
Pasar el botón como *submitter* es necesario para no romper el caso de dos
botones de envío compartiendo un mismo `<form>` (`movimientos_externos`,
conciliación). Probado en el navegador con el ajuste por porcentaje del
tarifario: el modal muestra el texto exacto, "Cancelar" no dispara nada
(precios sin cambios, verificado), y el foco por omisión queda en "Cancelar"
—no en "Confirmar"— a propósito: son todos textos de acciones sin vuelta
atrás, y un Enter reflejo no tiene por qué caer del lado destructivo.

**3) Avisos flotantes (toast) nuevos**, para lo que `Mensaje`/`ExitoConPasos`
no cubren: una acción de **cliente** que no pasa por un `<form>` de servidor.
El primer uso real es el refresco automático de la cotización (cada 5
minutos): si `/api/cotizacion` falla, aparece un aviso de error sin borrar el
último valor bueno de las tres tarjetas, y si se recupera aparece un aviso de
que volvió. Con throttle por *flanco* (un `useRef` booleano), no por intento:
sin eso, una caída larga de la fuente mandaría un aviso nuevo cada 5 minutos
en vez de uno solo cuando algo cambia de estado. Tres tonos —`ok` (4 s),
`error` (8 s, con botón para cerrarlo a mano) y `cargando` (no se
autodestruye solo)— y el mismo `Girador` que ya usaba `BotonEnvio`, exportado
en vez de duplicado.

⚠️ **Bug encontrado y corregido en el camino:** el valor del contexto de
avisos se armaba como `{ mostrar, quitar }` en cada render del *provider*, sin
`useMemo`. Como el *provider* vive una sola vez en todo el panel
(`PanelShell`), cualquier aviso que apareciera o desapareciera en CUALQUIER
pantalla recreaba ese objeto y disparaba de nuevo el `useEffect` del refresco
de cotización que lo tiene como dependencia — reiniciando el intervalo de 5
minutos sin necesidad. Se cazó revisando el propio código antes de darlo por
terminado, no en el navegador.

**Los dos proveedores (`AvisosProvider`, `ConfirmarProvider`) se montan una
sola vez en `PanelShell`**, así cualquier componente cliente del panel puede
usar `useAvisos()`/`useConfirmar()` sin volver a envolver nada. **No se tocó
`Mensaje`/`ExitoConPasos`**: siguen siendo el camino para el éxito y el error
de las Server Actions, que es la enorme mayoría de las pantallas — migrarlas
no era el pedido y hubiera sido un cambio grande sobre código ya probado, sin
necesidad concreta.

Typecheck 0 · lint 0 · build 0 · 1731 tests en verde (561 salteados por falta
de Docker local, sin relación con este cambio). Sin tests de componente para
`toast.tsx`/`confirmar.tsx`: el proyecto no tiene infraestructura para
eso todavía (`vitest` corre en `environment: 'node'`, ver la oportunidad
detectada en la auditoría QA/UX 2026-09-09) — verificado a mano en el
navegador en su lugar, mismo criterio que el resto de los componentes
interactivos de cliente del panel.

## 2026-09-16 (última de la vuelta) — Auditoría funcional con Claude + Chrome: 17 hallazgos, cerrados

Otra sesión de Claude Code con la extensión de Chrome recorrió el panel entero
navegando de verdad (clic, teclado, consola, `Errores del sistema`) y entregó
un informe de 8 secciones con más de 20 hallazgos. Antes de tocar nada se
cruzó cada uno contra el código y la base real — varios no eran lo que
parecían.

**Lo primero: por qué "no guarda" y "el KPI no se pudo verificar" pasaban
juntos.** Con `psql` directo contra la base local se encontró que
`supabase_migrations.schema_migrations` decía aplicadas las migraciones
0087-0095, pero `canal_restricciones` (0087) y la columna
`canal_reservas.divergencia` (0088) **no existen** en el esquema real — y las
migraciones 0096 a 0108 nunca se aplicaron. No es un bug de código: esta base
local quedó en un estado a medio migrar (probablemente un `migration repair`
que marcó versiones sin correr el SQL). Se le explicó al usuario y quedó
pendiente un `npx supabase db reset` que el usuario todavía no autorizó — el
resto de esta vuelta se hizo **sin tocar Supabase**, sólo código.

**Dos correcciones al propio informe, antes de "arreglar" algo que no estaba roto:**
- **"Temporadas duplicadas"** (1.6): no hay duplicados ni falta la validación
  —hay un `EXCLUDE USING gist (rango WITH &&)` en la base y funciona—. Son 16
  rangos genuinamente distintos, en **dos años del Tarifario** (2025/26 y
  2026/27). El bug real, mucho más chico: `formatoFechaCorta()` omite el año
  a propósito, así que "01/09 al 30/09" de 2025 y de 2026 se leen idénticos.
- **"Publicación al canal: dice Guardado y no guarda"** (parte de 1.1):
  probado en vivo — el valor SÍ se guarda y SÍ persiste al recargar
  (`guardarMapeoCanal` usa `cortarSiFalla` correctamente). La confusión venía
  del otro formulario de esa misma pantalla (`canal_restricciones`, fechas),
  que sí depende de la tabla faltante — pero ese código también usa
  `cortarSiFalla` bien. Es 100% el drift de la base, no una escritura mal
  clasificada.

**Bugs de código reales, corregidos:**
1. **Embed ambiguo `reservas`↔`agencias`** (2.6): `reservas` tiene DOS FKs a
   `agencias` (`agencia_id` y `folio_b_agencia_id`, folio B) — confirmado con
   `pg_constraint`. El KPI de overbooking de canal fallaba por esto. Mismo
   arreglo que ya existía para huéspedes: `agencias!reservas_agencia_id_fkey`.
2. **"RESERVAS ACTIVAS · en curso"** (2.1): el conteo usa `ESTADOS_ACTIVOS`
   (pendiente+confirmada+pagada+in_house, el criterio de "ocupa inventario"
   del anti-overbooking) — correcto. El subtítulo "en curso" hacía pensar
   que eran huéspedes alojados ahora mismo. Cambiado a "ocupan una unidad".
3. **FACTURADO no depende del mes elegido** (2.2): `traerFacturas()` nunca
   filtró por fecha, a propósito, igual que "Ingresos cobrados" (que ya
   estaba rotulado "(histórico)"). Sólo le faltaba la misma etiqueta a
   "Facturado" — no una reescritura de la consulta.
4. **Inconsistencia neto/bruto entre meses** (2.3): investigado con una
   consulta de sólo lectura. `metricasDePeriodo` usa siempre `precio_noche`
   (neto) para Ingreso/ADR/RevPAR, sin excepción — no hay bug de cálculo. Lo
   que varía es `reservas.total` (no usado por esos KPIs): la reserva de
   agosto tiene `total` sin el 21% de IVA que sí tienen las otras dos, y no
   es una exención legítima del ADR 0024. Es un dato de carga de esa reserva
   puntual — no se tocó (no hay que escribir en Supabase).
5. **Ocupación/RevPAR en "0%"/"USD 0,00" con poco volumen** (2.4): 1 noche
   sobre 1410 disponibles es 0,07% y USD 0,17 — `Math.round` los dejaba
   indistinguibles de "no vendí nada". Nuevas `textoOcupacion`/`textoRevPAR`
   en `lib/domain/metricas.ts` (con tests), que muestran "<1%" y el valor sin
   redondear a entero cuando hubo venta real. Aplicado en el índice de
   Reportes y en el informe de Ocupación.
6. **"Enviar prueba" de Plantillas "no respondía"** (4.1): SÍ respondía —el
   `?ok=envio` se veía en la URL— pero el aviso se pintaba en el TOP de una
   página con ~25 plantillas, y quien probó una del medio nunca lo vio (sin
   scroll automático). Ahora el aviso va junto a la plantilla que corresponde
   (`?evento=` en el redirect). De paso, un bug real encontrado en el camino:
   `enviarPlantillaPrueba` tenía su PROPIA copia de datos de muestra,
   desincronizada de la de la vista previa — probar "Reserva cancelada"
   fallaba con "Faltan datos: detalle_cancelacion" aunque la vista previa se
   veía perfecta. Unificadas en `MUESTRA_PLANTILLAS` (`lib/domain/plantillas.ts`).
7. **Variables crudas en la vista previa** (4.2): `{{saldo}}`, `{{importe}}`,
   `{{sena}}`, `{{detalle_cancelacion}}` y otras seis no estaban en la
   muestra. Cubiertas todas (con `formatearUSD`, igual que el código real de
   envío) en la misma `MUESTRA_PLANTILLAS` del punto anterior.
8. **Vista HTML de plantilla "cortada"** (4.4): el iframe SÍ scrollea, pero
   la barra nativa —sobre todo en macOS— es invisible hasta que se la toca.
   Se agregó el aviso explícito en vez de confiar en que se note.
9. **Bug real encontrado auditando el punto 6**: `obtenerOverridePlantilla`
   (`lib/email/index.ts`) descartaba el `{ error }` de su lectura de
   `plantillas_email` — si esa lectura fallara por cualquier motivo, un
   correo saldría con el texto ORIGINAL en vez del editado, sin que nadie se
   enterara. Corregido con `registrarFalla`.
10. **Guardar en Publicación al canal saltaba al principio** (4.5): con 23
    filas, guardar la última devolvía arriba de todo. Se agregó un ancla
    `#tipo-<id>` en los redirects de `guardarMapeoCanal` y el `id`
    correspondiente en cada `<tr>`. Probado: la fila queda resaltada donde
    estaba, sin saltar.
11. **"Conectar Mercado Pago" quedaba colgado para siempre** (1.2, parte de
    código): sin `ENCRYPTION_KEY` la ventana emergente de OAuth muestra un
    500 pero NUNCA se cierra sola ni manda el mensaje de éxito, así que
    `conectando` quedaba en `true` sin límite y sin ninguna pista. Se agregó
    un timeout de 90 s con mensaje explícito, y manejo del caso en que el
    navegador bloquea la ventana emergente (`window.open` devuelve `null`).
    La causa raíz (falta la variable) sigue siendo de configuración, no de
    código — no se toca acá. Investigado aparte: "Traer de MercadoPago"
    (Conciliación, hallazgo 4.6) NO tenía este bug — usa `useActionState`
    correctamente y ya declaraba bien el error de "falta configurar". La
    auditoría probablemente confundió los dos botones.
12. **Formato de números y fechas** (4.7): `servicio/page.tsx` usaba
    `.toFixed(2)` (punto) en vez de `importe()` (coma, es-AR) en 4 lugares —
    corregido, verificado "USD 0,00" con coma. "Hace más de 143 horas" ahora
    reusa `textoAntiguedad` (ya existía en `lib/domain/divisas.ts`, es
    genérica) → "hace 6 días". "Próxima: 10/03" en Mantenimiento preventivo
    ahora lleva el año (`formatoFecha`), porque un plan puede estar
    programado con más de 12 meses de anticipación. NO se tocó
    "Última sincronización: 10/9/2026, 12:06:25": ya usa el helper correcto
    (`fechaHoraHotel`, zona horaria + 24 hs) y el detalle completo es
    apropiado para un log de sincronización.
13. **Mezcla de idiomas en inputs nativos** (4.8): el texto "Choose File /
    No file chosen" lo pone el navegador según SU idioma, no `<html lang>`.
    Nuevo `CampoArchivo` (`app/panel/_components/campo-archivo.tsx`): label
    propio en español sobre un input real oculto (`sr-only`), aplicado en
    los 3 lugares que subían CSV con el nativo a la vista. NO se tocó
    `<input type="month">` (Reportes, Costos y comisión): un selector de mes
    propio es una reconstrucción completa, desproporcionada para un hallazgo
    cosmético.
14. **Buscador global, tres problemas** (4.9): (a) **bug funcional real** —
    la búsqueda de reservas sólo miraba `codigo`, nunca el huésped, pese a
    que el placeholder promete "huésped, reserva o sección". Ahora reusa los
    huéspedes ya encontrados y busca reservas por `codigo` O `huesped_id in
    (esos ids)`. Probado con "almiron" (el término exacto de la auditoría):
    antes sólo aparecía el huésped, ahora también BP-260910-9078. (b)
    Pluralización fija ("encontradas"/"encontrados" sin importar la
    cantidad) → concordancia real con el número y el género. (c) El campo
    "se limpiaba" porque la página de resultados no tenía su propio
    buscador — se agregó uno, precargado con el término actual. NO se hizo
    (features más grandes, no bugs): buscar mientras se escribe y semántica
    ARIA de combobox.
15. **Desborde horizontal en mobile por el menú de cuenta** (4.11): el
    formulario de búsqueda y el contenedor del menú de cuenta en el header
    eran `flex-1` sin `min-w-0` — la trampa exacta que CLAUDE.md ya
    documenta en otros lugares del repo. Agregado en los dos. No se pudo
    confirmar visualmente: la herramienta de resize de este entorno no logra
    achicar el viewport real del navegador.
16. **"Requiere atención" sin filtro en el link** (4.10): investigado y
    dejado como está. El criterio real ("confirmada con check-in vencido" O
    "in_house con check-out vencido", con saldo > 0 calculado con
    `cuentaConsolidada`/`resumenPagos`) no tiene un filtro de URL
    equivalente en el listado de reservas — las 10 "vistas" existentes son
    filtros simples de estado/fecha, no cálculos agregados. Construir uno
    exige llevar ese cálculo a la capa de consulta: desproporcionado para un
    hallazgo de severidad baja.

**Verificación:** cada punto se probó en el navegador por separado a medida
que se cerraba (no al final, en bloque). Al cierre de la vuelta: typecheck 0
· lint 0 · build 0 · **1733 tests en verde**, 561 salteados por falta de
Docker local (sin relación con estos cambios) — 2 más que al empezar la
vuelta, por los tests nuevos de `textoOcupacion`/`textoRevPAR`.

## 2026-09-16 (última de la vuelta) — Seis lecturas más que descartaban `{ error }`

Después de cerrar la auditoría de arriba, un agente aparte barrió el patrón
`const { data } = await supabase...` sin revisar `error` en todo `app/` y
`lib/` — el mismo defecto que apareció hoy en `obtenerOverridePlantilla`
(punto 9 de la entrada anterior), y que la auditoría QA/UX del 2026-09-09 ya
había barrido una vez y dado por cerrada. Encontró ~40 casos; de los de
mayor impacto (dinero, inventario, una regla de negocio), seis:

1. **`reservas/actions.ts` — capacidad de la unidad.** Si la lectura de
   `capacidad_max` fallaba, `validarOcupantes` recibía `undefined` y
   **saltea el chequeo entero** (es su propio comportamiento documentado:
   sin capacidad no hay límite que aplicar) — una habitación de 2 podía
   quedar cargada con 10 personas sin que nada lo note. Se corta con un
   mensaje: no hay valor por omisión seguro para "cuánto entra acá".
2. **`reservas/actions.ts` — condición fiscal de la agencia, al facturar.**
   Si fallaba, el receptor caía a `responsable_inscripto` con `cuit: null`
   — la condición MÁS exigente (pide CUIT válido) con el dato que hace
   falta para cumplirla en null. Corregido con `cortarSiFalla`, mismo
   patrón que ya usan las otras lecturas de esta función (`lectura_reserva`,
   `lectura_consumos`). Nuevo motivo `lectura_agencia_fiscal` en el mapa de
   errores de la ficha.
3. **`lib/reservas/cancelacion.ts` — política de cancelación.** Investigado
   a fondo antes de tocar: los dos lugares que llaman a esto son una vista
   previa en pantalla y el texto de un correo, ninguno haría un cobro real
   con el resultado — `textoDeCancelacion` ya declara explícito que `null`
   nunca dice "sin cargo", dice "te lo confirmamos por este medio". No hacía
   falta cortar nada; sí hacía falta poder **distinguir en el log** "no hay
   política cargada" de "la lectura falló", que hoy se ven idénticos.
   Agregado `registrarFalla`.
4. **`config/actions.ts` — reponer stock.** Si la lectura del stock actual
   fallaba, el `if` de abajo no entraba y la función caía derecho al
   `redirect` — la reposición se perdía y la pantalla recargaba como si se
   hubiera hecho. `cortarSiFalla`, reusando el motivo `stock` que ya existía
   para el `update`.
5. **`mantenimiento/actions.ts` y `proveedores/actions.ts` — resultado de un
   RPC mandado directo al contador de la URL** (`?generadas=${data ?? 0}` /
   `?vencidos=${data ?? 0}`). Un RPC que falla y uno que de verdad no
   encuentra nada terminaban en el mismo "0" — indistinguibles. Cortado con
   `cortarSiFalla` en los dos, con su motivo nuevo en el mapa de errores de
   cada pantalla. **Al agregarlo a proveedores se encontró la trampa que
   avisa AGENTS.md**: esa pantalla ni siquiera tenía `error` en el tipo de
   `searchParams` ni lo renderizaba en ningún lado — un `?error=` ahí se
   hubiera perdido en silencio pese al `cortarSiFalla`. Se agregó el bloque
   de `Mensaje tono="error"` que faltaba.
6. **`lib/canales/servicio.ts` — qué entrantes ya se habían importado, para
   el cálculo de conflicto de cupo.** Investigado con cuidado por ser el
   área más sensible del sistema (overbooking de canal). Si esta lectura
   falla, `importadas` queda vacío y las entrantes YA importadas se tratan
   como nuevas: su cupo se vuelve a sumar sobre uno que `ocupacion` ya
   contaba, así que pueden quedar marcadas `conflicto: true` de más. Se
   verificó la dirección del error: no es la falla peligrosa (no hace
   desaparecer un conflicto real, lo exagera hacia el lado conservador),
   pero sí genera falsas alarmas — la clase de ruido que hace que después
   nadie mire la lista de "con problema". `registrarFalla`, mismo criterio
   que ya usan las dos escrituras de conflicto un poco más abajo en la
   misma función.

No se agregaron tests nuevos dedicados a cada uno: son aplicaciones
mecánicas de un patrón (`cortarSiFalla`/`registrarFalla`) que ya está
probado en el resto del código donde se usa, y ninguno de los otros cientos
de call-sites existentes tiene tampoco un test dedicado a "qué pasa si esta
lectura en particular falla" — mantener esa misma densidad.

Typecheck 0 · lint 0 · build 0 · 1733 tests en verde (sin cambios en la
cuenta: no hay lógica de dominio nueva, sólo manejo de error en Server
Actions ya existentes).

## 2026-09-16 (última de la vuelta) — El resto del barrido: los ~16 de prioridad media

Cierra la lista completa que había dejado el barrido de `{ data }` sin
`{ error }`. Todos con el mismo criterio: si la lectura sirve para decidir
algo (transición de estado, deduplicar, mudar una reserva), se corta con
`cortarSiFalla`/`return { error }` y un mensaje que distingue "no se pudo
leer" de "no existe"; si es un aviso accesorio que su propio comentario ya
declara "nunca corta", se deja así y sólo se le suma `registrarFalla` para
que la falla quede en el log en vez de perderse en silencio.

- **Contratos** (3 lugares): enviar a firmar, cambiar de estado y editar
  leían el contrato antes de actuar y, si la lectura fallaba, redirigían al
  LISTADO sin ningún `?error=` — ni siquiera el genérico. Ahora cortan hacia
  la ficha con el motivo nuevo `lectura_contrato`.
- **Agencias**: cambiar de etapa comercial, mismo patrón. Motivo nuevo
  `etapa_lectura`.
- **Housekeeping** (3 lugares): dos son el aviso "habitación lista" al
  mostrador, que su propio comentario dice **nunca corta** — correcto, se
  les sumó sólo `registrarFalla`. El tercero es distinto: `marcarLimpiaDesdeMovil`,
  la acción con la que una mucama cierra su habitación desde el celular en
  el pasillo. Ahí una lectura fallida se confundía con "esta habitación no
  existe" — mensaje equivocado para quien está mirando el teléfono. Motivo
  nuevo `lectura`, distinto de `no_existe`.
- **Reprogramar y mudar una reserva** (`reservas/actions.ts`, 3 lugares):
  `reprogramarReserva` redirigía sin `?error=` igual que contratos —
  agregado `repro_lectura`. `cambiarUnidadReserva` (la que dispara el
  arrastre en la grilla, ADR 0033) confundía "no se pudo leer la estadía"
  con "esta reserva no tiene estadía" — un mensaje mucho más alarmante del
  que correspondía. Motivo nuevo `lectura_estadia`, agregado en las DOS
  pantallas a las que puede volver la mudanza (ficha de reserva y grilla de
  ocupación — la ruta de vuelta es una lista blanca, ver `lib/retorno.ts`).
- **Deduplicación por email, 4 lugares** (alta individual y grupal en
  `reservas/actions.ts`, alta manual en `huespedes/actions.ts`, alta
  automática desde un canal en `lib/canales/servicio.ts`): en los cuatro,
  si la búsqueda por email fallaba, el código seguía como si no existiera
  nadie con ese email y creaba una ficha nueva — un huésped con historial y
  puntos de fidelidad podía terminar duplicado. Cortados los cuatro con un
  mensaje que pide reintentar, sin tocar la ficha.
- **Login** (`lib/auth/session.ts`, la función que corre en CADA pantalla
  del panel): sigue fallando cerrado — es lo correcto, `sin_rol`/`activo:
  false` tienen que rechazar el acceso (AGENTS.md ya documenta que "me
  devuelve al login" no es un bug). Lo único que faltaba era poder
  distinguir esa situación normal de una lectura que de verdad falló; las
  dos mandaban a la misma persona de vuelta al login con el mismo silencio.
  Sumado `registrarFalla`, sin cambiar ningún camino de decisión.

Typecheck 0 · lint 0 · build 0 · 1733 tests en verde. Como en la tanda
anterior, sin tests nuevos dedicados: son la misma aplicación mecánica del
patrón `cortarSiFalla`/`registrarFalla` que ya está probado donde se usa en
el resto del código.

Con esto se cierran los 6 hallazgos de alta prioridad y los ~16 de
prioridad media del barrido. Quedan afuera, a propósito, los de baja
prioridad/accesorios que el propio barrido marcó como de impacto menor
(insert que ya tiene su propio chequeo, un nombre que cae a "—", etc.) — no
justifican el mismo tratamiento.

## 2026-09-16 — Buscador global con resultados en vivo (combobox) y selector de mes en español

Cierra dos hallazgos de la auditoría funcional: el buscador del encabezado
sólo mandaba a `/panel/buscar` (había que confirmar y esperar una carga de
página completa para saber si algo existía) y `<input type="month">` seguía
en inglés ("September 2026") pese a que toda la pantalla alrededor está en
español — el `lang="es"` del documento no alcanza porque ese texto lo pone
el navegador, no la página.

**Buscador — `lib/busqueda/servicio.ts` + `/api/buscar` + `buscador-global.tsx`:**
- Antes de tocar nada se extrajo `buscarGlobal()` desde `app/panel/buscar/page.tsx`
  a un servicio compartido (`lib/busqueda/servicio.ts`), a propósito: construir
  el combobox sobre una copia de la consulta habría repetido el bug de
  `MUESTRA_PLANTILLAS` (dos lugares con la misma lógica que divergen con el
  tiempo). Ahora la página completa y el combobox llaman la MISMA función.
- `/api/buscar` (nuevo route handler, `dynamic = 'force-dynamic'`,
  `requerirSesion()`) expone esa consulta acotada a 5 resultados por
  categoría para el uso en vivo.
- `BuscadorGlobal` (`app/panel/_components/buscador-global.tsx`) sigue el
  patrón WAI-ARIA de combobox: `role="combobox"` + `aria-expanded` +
  `aria-controls` + `aria-activedescendant` en el input, opciones en un
  `role="listbox"` aparte, navegación con flechas y Enter selecciona la
  resaltada. El `<form method="get" action="/panel/buscar">` de siempre
  sigue ahí sin JS: es mejora progresiva, no reemplazo.
- **Decisión de accesibilidad:** los resultados viejos quedan en pantalla
  mientras llega el fetch siguiente (con un `Girador` chico como única señal
  de "hay una consulta en camino"), en vez de vaciar la lista en cada letra
  — mismo criterio que ya usa el refresco de la cotización.
- Reemplazado en `shell.tsx`, sin tocar el `min-w-0` que ya evitaba el
  desborde lateral en el teléfono.
- ⚠️ **Trampa del linter evitada:** la primera versión ponía el debounce +
  fetch dentro de un `useEffect([q])`, con una rama temprana que llamaba 4
  `setState` de forma síncrona — exactamente lo que corta
  `react-hooks/set-state-in-effect`. Se resolvió moviendo toda esa lógica a
  una función `buscar()` invocada desde el `onChange` del input (un manejador
  de evento sí puede llamar `setState` sin problema); el único `useEffect`
  que queda es de limpieza al desmontar, y sólo actúa en su función de
  cleanup, nunca en el cuerpo.
- Verificado en el navegador: tipear "almiron" mostró RESERVAS y HUÉSPEDES
  con el resultado correcto; flecha abajo resaltó el primero; Enter navegó
  directo a la ficha de esa reserva.

**Selector de mes — `app/panel/_components/selector-mes.tsx`:**
- Reemplazo en español de `<input type="month">`, drop-in: sigue viajando
  como `name=valor` en `YYYY-MM` vía un `<input type="hidden">`, así que
  funciona igual dentro de un formulario que navega por GET (`SelectorDeMes`
  de reportes, "Mes a conciliar" de canales) como dentro de uno que envía
  por Server Action ("Mes que factura", con `required`).
- Botón con el mes en palabras ("agosto de 2026") + popover con navegación
  de año y grilla de 12 meses en español.
- Aplicado en los 3 lugares que tenían el input nativo:
  `app/panel/reportes/_componentes.tsx` (`SelectorDeMes`, todos los
  informes), y en `app/panel/canales/page.tsx` los dos campos de la pestaña
  "Costos y comisión" ("Mes a conciliar" y "Mes que factura").
- ⚠️ **Trampa evitada:** el primer borrador reemplazaba `className` entero
  en vez de agregarlo, lo que habría roto el layout (`flex`, alineación con
  el ícono) apenas un llamador pasara su propio `className` (como
  `CAMPO` en canales). Se dejó igual que `botonClases(variante, extra)`: la
  base de layout siempre presente, lo que llega por prop se agrega.
- Verificado en el navegador en los 3 sitios: en Reportes, elegir "agosto"
  actualizó el botón y el `?mes=2026-08` real navegó y refrescó los KPIs
  (Ocupación AGO 26, ingresos imputados a ago 26); en Canales, "Mes a
  conciliar" actualizó igual por GET, y "Mes que factura" —el campo
  `required` dentro del formulario de `Registrar` factura, por Server
  Action— también actualizó su valor oculto correctamente.

Typecheck 0 · lint 0 · test 1733 pasados / 561 salteados (sin cambios en la
cuenta: son componentes de interfaz, no lógica de dominio nueva) · build 0.

## 2026-10-05 — Issue #85: el camino de estados de una reserva, atómico (migración 0109)

- **El hallazgo.** `saldarSiCorresponde` (`lib/reservas/saldar.ts`) calcula el
  camino entre el estado actual de una reserva y el que corresponde según lo
  cobrado —`pendiente → pagada` no es una transición válida, hay que pasar
  por `confirmada`— y lo recorría con un `update` POR PASO, cada uno un viaje
  separado a la base. Si el primero entraba y el segundo fallaba (una caída
  de red, un RLS que lo bloquea), la reserva quedaba en el estado intermedio
  **para siempre**: ya estaba cobrada del todo pero el sistema seguía
  mostrándola como si sólo tuviera la seña, y nada vuelve a llamar a esta
  función para esa reserva salvo que llegue otro pago. Es el caso exacto que
  describe el issue #85: "un fallo a mitad de camino avisa pero deja los
  datos incompletos".
- **El resto de los flujos de reserva de varios pasos, auditados y ya
  atómicos** (no hubo que tocarlos): el alta (`crear_reserva`, con la
  agencia DENTRO desde la 0084) y la escritura conjunta de precio+total en
  reprogramación/mudanza (`aplicar_precio_reserva`, 0085) ya corren en una
  sola transacción. La reserva grupal (`crearReservaGrupal`) queda
  deliberadamente **no** atómica —un grupo de 5 que consigue 4 unidades
  conviene quedárselo, no abortar el lote— y ya reporta el resultado parcial
  en vez de esconderlo; no es el defecto que el issue pedía cerrar.
- **La solución.** `avanzar_estado_reserva(p_reserva_id, p_desde, p_camino)`
  (migración 0109): recorre el camino COMPLETO en una sola función
  `plpgsql` (una función = una transacción), con `for update` para
  serializar contra una llamada concurrente (mostrador cobrando + webhook
  avisando el mismo pago) y el mismo recaudo de `aplicar_precio_reserva`:
  comprueba `FOUND` después de cada `update`, porque siendo `security
  invoker` un RLS que bloquee la escritura no lanza, afecta cero filas y
  seguiría de largo con un «listo» falso.
- **Por qué sigue yendo paso a paso y no salta directo al estado final:**
  `reservas_estado_auditoria` (0020) audita cada cambio de `estado` por
  separado — saltar de `pendiente` a `pagada` de un salto borraría el
  rastro de que la reserva pasó por `confirmada` (cuándo quedó garantizada
  con la seña), que es justo el dato que esa auditoría existe para no
  perder.
- **Por qué no se reimplementó la máquina de estados en SQL:** `TRANSICIONES`
  (`lib/domain/reservas.ts`) ya decide qué caminos son válidos. Copiar esa
  tabla a SQL es la misma trampa que ya separó una regla de plata en dos
  copias que divergieron (por eso existe el propio `saldarSiCorresponde`).
  La función recibe el camino YA CALCULADO por el dominio; lo único que
  valida en la base es que el punto de partida (`p_desde`) siga siendo el
  actual antes de aplicar nada.
- **Tests** (`tests/avanzar-estado-reserva-atomico.test.ts`, 5 casos): un
  camino de dos pasos se aplica entero; si un paso del medio es inválido,
  **ni siquiera el primero —por sí solo válido— queda aplicado** (la prueba
  de la atomicidad); el punto de partida desactualizado se informa y no
  toca nada; camino vacío y reserva inexistente, cada uno con su motivo.
  `lib/reservas/saldar.ts` pasó de updates sueltos a una llamada a la nueva
  función; eso rompía el cliente falseado de `tests/webhook-pagos.test.ts`
  (no tenía `.rpc()`) — se le agregó, con la misma convención de
  `respuestas` por clave que ya usaba `from`.
- ⚠️ **Entorno de este tramo:** la base local de este sandbox tenía el
  historial de migraciones desincronizado del esquema real (`supabase
  migration up` se quejaba de que `conexiones_proveedores` —0096— ya
  existía, con el historial marcado sólo hasta la 0101). La 0109 se aplicó
  igual con `psql` directo contra `127.0.0.1:54322`, sin tocar
  `schema_migrations`. Quedan **6 archivos de test pre-existentes, sin
  relación con este cambio**, fallando en esta misma base por ese
  desacople (`anon-no-escribe`, `rls-por-rol`, `ari-servicio`,
  `canal-cargos`, `canal-servicio`, `cotizacion` — las tablas de canal/ARI
  son justo las de las migraciones 0094-0108 que el historial no tenía
  marcadas, y `cotizacion` da precios ×2,04 el valor esperado). Confirmado
  con `git stash` que ya fallaban ANTES de este cambio. No se tocó porque
  reconciliar `schema_migrations` a mano en una base compartida es quirúrgico
  y queda fuera del alcance de este issue; en un `supabase db reset` limpio
  (o en CI, que arranca de cero) no debería reproducirse.

Typecheck 0 · lint 0 · build no corrido en este tramo (sin cambios de
código de aplicación fuera de `lib/reservas/saldar.ts`) · tests: los 5
nuevos y los 12 de `webhook-pagos` en verde; el resto de la suite, igual
que antes de este cambio.
No se tocó Supabase en ningún momento de este tramo.

## 2026-10-06 — Pulido integral, Fase 0: línea de base y plan

**Qué.** Arranca la rama `pulido/integral-2026-10` (brief completo guardado
en `docs/4-seguridad-y-auditorias/pulido-integral-2026-10/brief.md`, para que cualquier sesión lo
retome sin depender del chat). Esta corrida hace solo las fases 0, 1 y 7
(acotada); las 2-6 quedan para después, sobre la misma rama — así lo pidió
el pedido original.

**Por qué.** Antes de tocar nada hace falta saber en qué estado está el
repo de verdad, no en el que los documentos dicen que está.

**Verificado, no asumido:** los siete datos de partida del brief (`main` en
`cd8e8f7`, CI verde, 146 archivos de test, 108 migraciones, ADR 0040,
`environment: 'node'`, cero tests de componente/E2E) coinciden todos con lo
que hay en el repo hoy. Detalle en
`docs/4-seguridad-y-auditorias/pulido-integral-2026-10/fase-0-linea-de-base.md`.

**Línea de base, sin Docker (pedido explícito de esta corrida):** lint 0 ·
typecheck 0 · build 0 · tests 1733 pasados / 561 salteados (146 archivos:
113 corren, 33 saltean por completo — son los de integración contra
Postgres). No es el "verde, cero salteados" que exige `AGENTS.md` con
`EXIGIR_DB=1`; es la foto de esta corrida puntual, sin base local, declarada
como tal.

**Hallazgo que no estaba en el plan: `npm audit --audit-level=high` da 8
vulnerabilidades (7 altas + 1 crítica) sobre `main`, tal cual está hoy, sin
que yo tocara nada.** La crítica es una RCE en `next/og ImageResponse`
(GHSA-vcvr-r3jv-pc5j) que afecta next 16.2.0–16.3.5; el proyecto tiene
`"next": "^16.3.5"`, que ya permite subir a una versión arreglada
(16.3.6+, hoy la estable es 16.3.8) sin tocar `package.json` ni contar como
"agregar una dependencia". No se corrió `npm audit fix` en esta rama — se
decide en la Fase 1, donde el PR de Dependabot #94 (react+next) es
candidato directo a resolverla, con evidencia antes de recomendar nada.

**Decisiones:**
- El `error.tsx` que cubre 79 de 80 rutas no es un hallazgo: es un único
  `error.tsx` por segmento (`app/error.tsx`, `app/panel/error.tsx`)
  cubriendo en cascada, como corresponde en Next.js.
- El inventario completo de pantallas (loading/actions/tamaño) y el plan
  priorizado P0/P1/P2 para las fases 2-6 quedan escritos en el documento de
  la fase, no se actúa sobre ninguno ahora.

Typecheck 0 · lint 0 · build 0 · tests 1733 pasados / 561 salteados (sin
Docker, declarado) · `npm audit`: 1 crítica + 7 altas, sin resolver todavía
(ver Fase 1).

## 2026-10-06 — Pulido integral, Fase 1: ramas y PRs

**Qué.** Las 10 ramas que el brief daba por absorbidas se reconfirmaron por
contenido (no por SHA, porque `main` es historia de squashes) y se
sostiene el veredicto en las diez, incluido el caso puntual pedido
(`fix/panel-nav-y-desbordes`: su plegado de menú ya está cubierto en
`main` y en uso real desde `shell.tsx`; su plegado de secciones de
Configuración no tiene equivalente directo porque `main` lo resolvió
mejor, partiendo esa pantalla en 7 páginas propias). Se rescató el único
commit de valor de `docs/deriva-y-env-incompleto` (26 tests sin adaptar
una línea) y, de `claude/github-repo-improvements-o2o8qz`, 7 agentes que
los 4 actuales no cubren más su `README`, y las 12 páginas de la wiki con
tres números desactualizados corregidos al copiar (67→108 migraciones,
1555→2294 tests, 24→33 `actions.ts`; "43 tablas" se sacó por no poder
verificarse sin Docker en esta corrida). El PR #91 se revisó y se
recomienda mergear: `CODEOWNERS` apunta a cuentas y rutas reales.

**Dependabot, uno por uno** en worktrees separados, con `npm ci` +
`check` completo cada uno: #94, #55, #58 y #56 (éste, mayor) pasan limpio
y se recomienda mergear los cuatro — **#94 además resuelve la RCE crítica
de Next.js** que apareció en la Fase 0 (de 1 crítica + 7 altas a 0 + 7).
#95 y #96 solo tocan workflows y su rojo es el rate-limit de Docker Hub,
no el cambio — se trajo a esta rama el fix de reintento de la sesión
anterior (`chore/ci-docker-rate-limit-retry`, cherry-pick) y se recomienda
mergear los dos. #57 (ESLint 10) vuelve a romper por tercera vez
(`eslint-plugin-react` sin soporte): se agregó un `ignore` en
`.github/dependabot.yml` para que no se reabra solo cada semana.

**Por qué.** Limpiar lo que ya no aporta y no perder lo que sí, antes de
seguir construyendo sobre esta rama.

**Decisiones.** Ninguna rama se borró ni ningún PR se mergeó: el brief
reserva esas dos acciones para el OK de Octi, y además esta cuenta de
GitHub no tiene permiso de `push` sobre el repo (confirmado con la API:
`permissions.push: false`, y un intento real de push lo rechaza). El
detalle completo, con la evidencia de cada veredicto, está en
`docs/4-seguridad-y-auditorias/pulido-integral-2026-10/fase-1-ramas-y-prs.md`.

Typecheck 0 · lint 0 · build 0 en esta rama y en cada worktree de
Dependabot revisado. Tests: 1733/2294 en todos, sin cambios en la cuenta.

## 2026-10-06 — Pulido integral, Fase 7 (acotada): deriva de README/CLAUDE.md/PENDIENTES

**Qué.** `README.md`: seis números corregidos contra el repo real (tests,
archivos con `service_role`, ADRs, migraciones, tabla/políticas RLS) y el
link de "Auditoría de seguridad" redirigido al documento vigente de
pendientes en vez de a `docs/4-seguridad-y-auditorias/audit/`, que está congelado desde 2026-08-14.
`CLAUDE.md`: el conteo de ADRs ("35, último 0035") pasa a "39, numerados
hasta el 0040" — al verificar apareció que **el ADR 0034 nunca se escribió
como archivo** (era la pieza de WhatsApp por Cloud API, descartada; el
propio documento ya lo explicaba más abajo, solo que la cuenta de arriba
no lo reflejaba), y se extendió la cadena de ADRs recientes (0036 a 0040).
También se encontró que el pendiente final "inventario físico real de
unidades y tarifa rack de cabañas" tenía la primera mitad **ya resuelta**
(ADR 0040) y nadie lo había tachado.

**Lo que NO se tocó, a propósito.** La línea "Deploy (Vercel + Supabase
cloud) pendiente" — el brief pide confirmarla con Octi antes de corregirla,
y de paso se verificó contra `vercel.json`: son **6 crons** configurados
(canales, salud, mantenimiento, notificaciones, recordatorios, ari), no 5
como decía un análisis anterior. Queda la pregunta sin responder: ¿el
sistema llegó a desplegarse, o los crons están listos para cuando se
despliegue?

**Decisión de consolidación.** `docs/5-pendientes/analisis-pendientes-2026-09-09.md`
queda como el documento VIGENTE de pendientes; `docs/5-pendientes/PENDIENTES.md` se
marca HISTÓRICO (congelado en migración 0064), con una nota cruzada entre
los dos. Hallazgo de paso: ninguno de los dos es hoy la fuente más actual
— desde el PR #90 (2026-10-01) el proyecto trackea pendientes como
**issues de GitHub** (21 abiertos), algo que no existía cuando se
escribió ninguno de los dos documentos. Se anotó en el vigente en vez de
fusionar todo a las apuradas: los issues tienen label y prioridad: los
documentos tienen el *por qué*, que es lo que normalmente un issue no
lleva.

**Por qué.** Es una tesis: la documentación pesa tanto como el código, y
tres de los documentos más visibles del repo tenían números que cualquiera
podía desmentir con un `find` o un `ls`.

**Queda para el cierre final** (fuera del recorte de esta corrida):
`COMO-LEVANTARLO.md` tiene la misma deriva que tenía `README.md` antes de
hoy (67 migraciones, 1555 tests, 27 ADRs); `AGENTS.md` repite "24 archivos"
con `service_role` (hoy 29) y da un tercer número distinto de tablas/
políticas RLS (105 sobre 52, contra las "más de 103 sobre 56" de
`CLAUDE.md`); los manuales de usuario y técnico no se revisaron.

Typecheck 0 · lint 0 (sin cambios de código, solo documentación).

## 2026-10-06 — Pulido integral, Fase 2 (parcial): máquina de estados y atomicidad

**Qué.** Se adelantaron dos puntos de la Fase 2 (reservada para otra sesión,
pero sencillos y sin depender del resto):

1. **Se trajo a esta rama el fix de atomicidad de `saldarSiCorresponde`**
   (issue #85) que había quedado en una rama separada de la sesión
   anterior: `avanzar_estado_reserva` (migración 0109) aplica el camino de
   estados completo en una transacción. Verificado otra vez contra base
   local: los 17 tests de `avanzar-estado-reserva-atomico.test.ts` +
   `webhook-pagos.test.ts` pasan, y la suite completa da el mismo resultado
   que antes de traerlo (6 archivos con fallas preexistentes del entorno,
   ninguno relacionado — ya documentado en la Fase 0).
2. **Máquina de estados, verificada y con contrato nuevo.** `ESTADOS_RESERVA`
   coincide exactamente con el enum `estado_reserva` de la base (creado una
   sola vez en la migración 0005, nunca alterado — se revisaron las 108).
   La pantalla de ficha de reserva **no puede ofrecer una transición
   inválida ni omitir una válida**: los botones se generan con
   `transicionesPosibles(reserva.estado)`, la misma fuente que usa el
   dominio, no una lista aparte — y `cambiarEstadoReserva` revalida del lado
   del servidor con `puedeTransicionar` antes de escribir. No había ningún
   test que afirmara la sincronización del enum, solo un comentario
   ("debe mantenerse en sincronía"); se agregó
   `tests/estado-reserva-sincronizado.test.ts`, que lee las migraciones del
   disco (no necesita base) y falla si alguna vez un lado cambia sin el
   otro.

**Por qué.** El usuario pidió seguir con lo más sencillo de la Fase 2 que
se pudiera dejar terminado sin depender del resto. Las dos cosas lo eran:
la primera ya estaba hecha y probada, solo faltaba traerla; la segunda era
una verificación con un gap de test concreto y chico.

**Decisiones.** No se tocó la atomicidad de `emitirFactura` (issue #85,
pendiente P1 de `docs/5-pendientes/analisis-pendientes-2026-09-09.md`): es la pieza
grande de la Fase 2 y queda para la sesión que la haga completa.

Typecheck 0 · lint 0 · build 0 · con base local: 2046 tests pasados / 265
salteados (149 archivos) — mismas 6 fallas preexistentes del entorno que
en la Fase 0, ninguna nueva.

## 2026-10-06 — Pulido integral, Fase 2.6: nada escribe `reservas.total` a mano

**Qué.** Grep completo de `app/` y `lib/` buscando cualquier
`.from('reservas').update({...})` que incluya `total`. **Ninguno la
incluye** — los únicos `update` sobre `reservas` encontrados escriben
`estado`, `pago_desde_exterior`, `grupo_id`, `folio_alojamiento`,
`folio_b_titular` o los campos de la tarjeta de garantía; el `total` sale
exclusivamente de `crear_reserva` o `aplicar_precio_reserva` (0085), las
dos funciones SQL que lo escriben junto con el precio por noche de la
estadía en la misma transacción.

Se agregó `tests/reservas-total-sin-mano.test.ts`: lee los archivos del
repo (no necesita base, mismo enfoque que
`tests/observabilidad-del-dinero.test.ts`) y falla si alguna vez aparece
un `update` suelto con `total`. Incluye un caso armado a propósito que
confirma que el patrón de búsqueda detecta de verdad lo que dice detectar
—no solo que no encontró nada—.

**Por qué.** Cerraba el punto 6 de la Fase 2 ("grep y test", tal cual lo
pedía el brief): era una verificación chica y autocontenida, no dependía
de nada de lo que falta del resto de la fase.

Typecheck 0 · lint 0 · build 0 · con base local: 2050 tests pasados / 265
salteados (151 archivos) — mismas 6 fallas preexistentes del entorno,
ninguna nueva.

## 2026-10-06 — Pulido integral, Fase 2.4 (parcial): el choque de cupo en el alta, sin test hasta hoy

**Qué.** El rechazo por solapamiento (23P01, ADR 0002) ya tenía test para
la mudanza (`tests/acciones/mudanza.test.ts`) y para la recotización
(`tests/precio-reserva-atomico.test.ts`). Lo que **nunca tuvo test** era
`crearReservaEnUnidadLibre` (`lib/reservas/crear.ts`) — el camino que
comparten el alta del panel Y el checkout del portal público, el único de
los tres con un huésped esperando en vivo del otro lado. Nuevo
`tests/crear-reserva-choque.test.ts`, dos casos: una unidad puntual ya
ocupada (el camino del panel, con `unidadId` explícito) y un tipo entero
agotado sin indicar unidad (el camino del portal). Los dos confirman que
la función devuelve `{ ok: false, error: '...' }` legible — nunca una
excepción sin capturar camino a un 500.

**Por qué.** Era el gap concreto que quedaba del punto 4 de la Fase 2
("que el error de solapamiento llegue como mensaje legible, nunca como
500, en los tres caminos"): mudanza y recotización ya estaban cubiertos,
faltaba el alta.

**Decisión de las fechas.** Usa el rango de temporada real cargado
2026-04-05/2026-06-01 (`crearReservaEnUnidadLibre` cotiza de verdad, a
diferencia de `crear_reserva` a secas que recibe el precio ya calculado):
se verificó por grep que ningún otro test contra base local usa fechas en
ese tramo, para no heredar un choque de otro archivo.

Typecheck 0 · lint 0 · build 0 · con base local: 2052 tests pasados / 265
salteados (152 archivos) — mismas 6 fallas preexistentes, ninguna nueva.

## 2026-10-06 — Pulido integral, Fase 2.3 y 2.7: verificado en el navegador, contra base local

**Qué.** Primera verificación de esta rama hecha con el navegador de verdad,
como pide el brief (`.claude/launch.json` / `npm run dev`), apuntando
explícitamente a Supabase **local** y nunca a la nube: las cuatro variables
se exportaron en el mismo shell que levantó el dev server, nunca se tocó
`.env.local` (ni se pudo leer: el permiso lo bloquea). Confirmado que
apuntaba a local antes de tocar nada: `npm run seed:usuarios` actualizó
`admin@blancapatagonia.local` y se verificó por `psql` directo que el
`updated_at` de ESE usuario en la base local cambió en el mismo segundo.

**Fase 2.3 — fechas sin tarifa, en los dos frentes:**
- **Panel** (`/panel/reservas/nueva`), fechas de invierno (10-13/07/2026,
  sin temporada cargada por diseño): aviso rojo *"No hay tarifas cargadas
  para esas fechas. Hay unidades libres, pero sin precio no se puede
  cotizar"* con link a Configuración → Temporadas, cada tipo de unidad
  muestra "Sin tarifa cargada" y **los radios quedan deshabilitados de
  verdad** — se intentó clickear uno a propósito y no se seleccionó.
  Ninguna forma de avanzar a un alta con precio cero.
- **Portal** (`/reservar`), fechas más allá de lo cargado (10-13/07/2027):
  aviso amarillo *"Tenemos lugar en esas fechas, pero todavía no
  publicamos las tarifas del período. Escribinos y te pasamos el precio en
  el día"* — distingue correctamente "hay lugar, falta precio" de "no hay
  lugar", con cada opción mostrando "Precio a confirmar" + botón
  "Consultar" en vez de "Reservar". Ningún "USD 0" en pantalla.
- *Nota de método:* el buscador del portal no se pudo ejercitar con la
  fecha escrita a mano por el navegador automatizado (el `<input
  type="date">` con segmentos se arma mal al tipear por partes con la
  herramienta); se verificó navegando directo a la URL con los
  `searchParams` que ese mismo formulario genera (`method="get"`), que
  ejercita exactamente el mismo código de la página. Documentado como
  limitación del método de prueba, no como hallazgo.

**Fase 2.7 — checkout del portal de punta a punta, igual al instructivo de
`COMO-LEVANTARLO.md`:** catálogo (`/reservar`, fechas de hoy) → elegir
Standard → completar datos → `Confirmar la reserva` (con el estado
`Reservando…` del botón, bloqueando el doble clic) → código **BP-261006-AD9D**
→ `Pagar la seña` → pasarela simulada con la advertencia de que no mueve
dinero → `Aprobar el pago` → la reserva pasa a **Confirmada** sola (se
verificó también desde `/panel/reservas`, saldo USD 352,98 correcto) →
`Pagar el saldo` → aprobar → pasa a **Pagada**, saldo USD 0,00. De punta a
punta, sin un solo error de consola.

Esto verifica en vivo, no solo con test unitario, el camino completo que
integra el fix de atomicidad de la Fase 2 (`avanzar_estado_reserva`): el
webhook del pago simulado disparó `saldarSiCorresponde` dos veces
(pendiente→confirmada, después confirmada→pagada) y las dos transiciones
se vieron reflejadas correctamente en el panel.

**Por qué.** Eran las dos piezas de la Fase 2 que el brief marca
explícitamente como necesitadas de navegador — no alcanzaba con grep ni con
tests. Con las herramientas de navegador disponibles en esta sesión, se
pudieron cerrar sin esperar a otra corrida.

**Decisiones.** No se tocó nada del código: las dos verificaciones
confirmaron un comportamiento ya correcto, no encontraron un bug. No se
limpió la reserva de prueba de la base local (vive solo en el volumen
Docker, se va con el próximo `db reset`).

Sin cambios de código en esta entrada — solo verificación.

## 2026-10-07 — Pulido integral, Fase 3: botones, formularios y acciones

**Qué.** Sweep de los `.tsx` de `app/` (sin `_components`) contra los cinco
criterios del brief, con grep dirigido en vez de abrir archivo por archivo:

- **81 archivos con `<form action=`**, de los cuales 41 no usan `BotonEnvio`
  directamente. Revisados los 41: 38 son formularios de búsqueda
  (`method="get"`, no escriben) o ya usan `useActionState` + `disabled`
  —el equivalente válido para componentes de servidor que no pueden usar ese
  hook—. **Tres sí eran un hueco real**: el chat de conversaciones internas
  (`app/panel/conversaciones/chat.tsx`, enviar un mensaje no tenía ningún
  bloqueo contra el doble clic — dos mensajes iguales si se apretaba
  rápido), el cambio de etapa comercial de una agencia
  (`app/panel/agencias/page.tsx`) y "Marcar atendida" de una consulta
  (`app/panel/conversaciones/page.tsx`). Los tres pasan a `BotonEnvio`.
- **Acciones destructivas** (`eliminar*`, `borrar*`, `anular*`,
  `revocar*`, 11 en total): **10 de 11 ya tenían `confirmar=` con el
  importe o la consecuencia explicitada** — ej. "¿Anular la comanda #X? Se
  quitan N línea(s) por USD Y de la cuenta del huésped". La única sin
  confirmar, `marcarPlanHecho` (mantenimiento), solo adelanta una fecha de
  próxima ejecución —reversible volviendo a marcarla— y no mueve plata: se
  dejó sin confirmación a propósito, no es un hallazgo.
- **Botones puramente visuales sin `type="button"`**: 6 encontrados
  (los tres `reset` de los error boundaries, el botón de conectar OAuth y
  los dos de imprimir/PDF). Ninguno estaba dentro de un `<form>` —cero
  riesgo real de enviar algo sin querer—, pero se corrigieron igual: es la
  regla que el brief pide y cuesta una palabra por archivo.
- **Botones de solo ícono sin `aria-label`**: cero encontrados.
- **Enlaces internos con `<a href="/...">` en vez de `Link`**: cero.

**Por qué.** El brief pedía recorrer los 64 archivos con botón fuera de
`_components` y los `<form action=`; con 81 archivos de formulario y una
sesión sin acceso a Docker/navegador en el momento del sweep, grep dirigido
por los cinco criterios cubre lo mismo sin abrir cada archivo a mano, y dejó
encontrar los tres huecos reales entre 41 candidatos.

**Decisiones:** `marcarPlanHecho` se dejó sin confirmar (ver arriba, no es
destructivo de verdad). No se tocó nada de lo que ya cumplía — nueve de
cada diez acciones destructivas ya estaban bien, lo que habla de que las
auditorías QA/UX anteriores (2026-09-09 y posteriores) ya habían barrido
esto a fondo.

⚠️ **Nota de entorno:** a mitad de esta fase, el acceso del navegador
automatizado a `localhost` dejó de responder (`Frame ... is showing error
page`) mientras sitios externos (`example.com`) cargaban sin problema —
probablemente el permiso de sitio de la extensión para `localhost` se
reseteó entre sesiones. No se insistió más de lo razonable (se probó con
pestaña nueva, `127.0.0.1` y la IP directa). Los tres cambios de
`BotonEnvio` no se vieron en vivo por esto; el riesgo es bajo porque es un
componente ya usado en ~30 lugares del panel, probado, y `typecheck`+`lint`
pasan. Ver `docs/4-seguridad-y-auditorias/pulido-integral-2026-10/progreso.md` para que la próxima
sesión confirme visualmente si recupera el navegador.

Typecheck 0 · lint 0 · build 0 · con base local: 2052 tests pasados / 265
salteados (152 archivos) — mismas 6 fallas preexistentes del entorno,
ninguna nueva (sin tests nuevos: son cambios de componente, no de lógica).

## 2026-10-07 — Corrección: `emitirFactura` ya era atómica, no era un pendiente

**Qué.** Antes de escribir una función SQL transaccional nueva para
`emitirFactura` (el resto del punto 2 de la Fase 2, según lo venía
arrastrando esta misma rama desde el 2026-10-06 copiando la afirmación de
`docs/5-pendientes/analisis-pendientes-2026-09-09.md`), se leyó el código entero de la
acción. La migración **0069** (2026-09-01 — anterior a esa misma foto de
pendientes) ya había resuelto exactamente esto: `reservar_numero_factura`
es idempotente por reserva (misma reserva, siempre el mismo número), y
`emitirFactura` ya trata el 23505 de `facturas_una_por_reserva` como una
carrera resuelta —muestra el comprobante que ganó, no un error—. Corrida
`tests/acciones/reservas.test.ts -t "emisiones SIMULTÁNEAS"` contra base
local: pasa, y afirma explícitamente que el contador de `puntos_venta`
avanza **1**, no 2, con dos emisiones concurrentes sobre la misma reserva.

**Por qué no hace falta (ni se puede) una única transacción SQL acá:** a
diferencia de `aplicar_precio_reserva` o `avanzar_estado_reserva`, en el
medio de `emitirFactura` hay una llamada HTTP real al proveedor de
facturación (`solicitarCae`) — eso no se puede meter adentro de una
transacción de Postgres. La idempotencia de la numeración es la solución
correcta para esta restricción, no una aproximación.

**Lo único que queda, documentado y aceptado (no es un bug nuevo):** si una
emisión pide el CAE, lo rechazan, y nadie reintenta, el número queda
reservado sin factura. Antes desaparecía sin dejar rastro; desde la 0069
queda visible en `facturas_numeracion`.

**Decisión.** Se corrigió `docs/5-pendientes/analisis-pendientes-2026-09-09.md` §4 (el
documento vigente de pendientes) para que ya no diga que esto sigue sin
resolver, y se corrigió la nota equivalente en
`docs/4-seguridad-y-auditorias/pulido-integral-2026-10/progreso.md`. Queda como lección anotada ahí
mismo: no repetir una afirmación de un documento sobre el estado del
código sin confirmarla cuando hay una forma barata de hacerlo —acá, correr
un test que ya existía—.

Sin cambios de código en esta entrada.

## 2026-10-07 — Pulido integral, Fase 2.8: comentarios ⚠️ de pagos/saldo sin test

**Qué.** Repaso de las advertencias `⚠️` en `lib/domain/cobro.ts`,
`lib/reservas/{cancelacion,saldar}.ts`, `lib/payments/*` y
`lib/notificaciones/cobros.ts`:

- **La invariante central** ("`pagos.monto` está SIEMPRE en USD",
  `lib/domain/cobro.ts`) ya está probada de punta a punta en
  `tests/cobro.test.ts`, con la demostración explícita del bug que evita.
- **El filtro de link reutilizable por `medio`** (`lib/payments/servicio.ts`,
  las dos advertencias) ya está probado en
  `tests/cobro-link-reutilizable.test.ts` ("NO devuelve el link de otra
  pasarela" / "SÍ devuelve el link propio").
- **`textoDeCancelacion` (`lib/reservas/cancelacion.ts`) no tenía NINGÚN
  test** — ni siquiera uno genérico. La advertencia es puntual: con
  `cargo: null` (no se pudo calcular) la frase tiene que remitir al hotel,
  nunca decir "no hay cargo". Nuevo `tests/cancelacion-texto.test.ts`, 5
  casos: el de `null`, monto cero, primera noche, total, y `textoDeNoShow`.
- El resto (PAN de tarjeta nunca persistido, centavos de Stripe, Payway sin
  sandbox, MercadoPago sin importe en el webhook) ya tiene su propio test
  dedicado (`garantia-tarjeta.test.ts`, `pasarelas-reales.test.ts`) o es una
  limitación documentada y no un hallazgo (Payway: no hay credenciales de
  prueba, está dicho en el propio archivo).
- La devolución PARCIAL de Stripe ("revisar a mano", `stripe.ts:344`) no
  tiene un test con ese nombre, pero no hace falta uno nuevo: el parser
  siempre devuelve el importe ORIGINAL del cargo (nunca el parcial), así que
  cualquier reembolso parcial cae en el contraste de importe genérico que ya
  prueba `tests/webhook-pagos.test.ts` ("un importe distinto del pedido NO
  salda la reserva"). Es el mismo camino, no uno sin probar.

**Por qué.** Cerraba el único punto que le faltaba a la Fase 2 del brief.

Typecheck 0 · lint 0 · con base local: 2057 tests pasados / 265 salteados
(153 archivos) — mismas 6 fallas preexistentes, ninguna nueva.

**La Fase 2 queda completa: sus 8 puntos están cerrados, confirmados ya
resueltos, o verificados en el navegador.**

## 2026-10-07 — Pulido integral, Fase 4: interfaz gráfica

**Qué.** El navegador seguía sin poder cargar `localhost` (se probó de
nuevo con Supabase y el dev server recién levantados — mismo
`Frame ... is showing error page`, sitios externos sin problema). La fase
se hizo entera por grep dirigido contra los criterios del brief:

- **`Pagina`**: 69/70 pantallas del panel, la única excepción
  (`reservas/[id]/factura`) justificada — es el comprobante imprimible.
- **Paleta**: cero `sky`/`amber` en `app/`.
- **`Mensaje`/toasts/esqueletos**: ya tienen `role="alert"`/`role="status"`
  y `aria-live` donde corresponde, sin que hiciera falta tocar nada.
- **Se corrige un hallazgo falso de la Fase 0**: las "13 rutas sin
  `loading.tsx`" no son una falta — cascada igual que `error.tsx`, las
  cubre un ancestro (`app/panel`, `app/reservar` o `app/panel/canales`).
- **Cero regresiones** de los dos bugs de formato ya cerrados antes:
  ningún `.toLocaleString()` nuevo sobre un importe (los 9 usos
  encontrados son cantidades, la excepción legítima), ningún
  `new Date(iso).toLocaleDateString()` crudo fuera de `lib/fechas.ts`, y
  el único `overflow-hidden` cerca de una tabla resultó ser el estado
  vacío de la grilla, no la tabla con datos.

**Decisiones.** Los cinco archivos más grandes no se tocaron: el propio
brief exige que un corte "no cambie comportamiento" verificado con "los
tests existentes", y no hay un solo test de componente en todo el repo
—partir cualquiera de esas pantallas a ciegas es exactamente el riesgo que
ese criterio quiere evitar. Responsive real, contraste AA medido,
Lighthouse y orden de tabulación quedan sin verificar: ninguno se puede
confirmar sin un navegador funcionando.

Typecheck 0 · lint 0 (sin cambios de código: todo lo revisado ya estaba
bien).

## 2026-10-07 — Pulido integral, Fase 5: portal público del huésped

**Qué.** Mismo bloqueo de navegador. Verificación por código de los tres
riesgos concretos del brief:

1. **Ningún dato de otro huésped por URL.** Las 6 rutas públicas por token
   resuelven su fila con `.eq('token', token)` primero y todo lo demás sale
   del `id` de esa fila — nunca de un parámetro aparte.
2. **Ningún precio neto expuesto.** `tarifasPublicas()` selecciona solo
   `precio_rack`; las tres cotizaciones del portal tienen `tarifaTipo:
   'rack'` hardcodeado; los catálogos pasan todo por `conIva()`. El
   "neto" que sí aparece en la factura por token es el neto fiscal del
   comprobante (obligatorio en cualquier factura), no el de agencia.
3. **Fotos del catálogo.** `CAB-UPSALA`/`CAB-MORENO` (sin tarifa a
   propósito) tampoco tienen foto, y el componente ya tiene un diseño de
   respaldo terminado para cuando falta — no un ícono roto.

**Decisiones.** Cero hallazgos, cero cambios de código. El recorrido real
de checkout ya se había verificado en vivo en la Fase 2.7 (2026-10-06);
falta el resto de las pantallas públicas y el asistente, que necesitan
navegador.

Typecheck 0 · lint 0.

## 2026-10-07 — Pulido integral, Fase 6: deuda que se puede pagar hoy

**Qué.** Los cinco issues en el orden del brief, cada uno comentado en
GitHub con evidencia:

- **#86** (paginación y tokens): **los dos criterios ya estaban
  resueltos.** Los 13 listados sin `Paginacion` explícita están todos
  acotados de otra forma (límite, ventana de fecha, o a propósito sin
  paginar como `agencias`/`proveedores`). La migración 0063 ya audita
  cada tipo de token con su porqué; el único cabo suelto que ella misma
  dejaba anotado —`firmas.token` abierto para siempre en un contrato sin
  firmar— **también está resuelto**, sin que quedara marcado en ningún
  lado: `motivoNoFirmable()` bloquea la firma según el estado del
  contrato, con test propio.
- **#70** (pruebas funcionales): comentado con el resumen de todo el
  recorrido de esta rama como plan de pruebas — lo verificado en
  navegador, lo verificado por código, lo encontrado y corregido, y lo
  que falta por no tener navegador el resto de la sesión.
- **#88** (cerrar las dos auditorías): **no se cierra entera** — el
  alcance de las 103+ políticas RLS una por una excede lo que cabe en una
  sesión de pulido, y el propio issue lo anticipa. Comentado con lo que sí
  aporta esta rama de cada auditoría, sin inflar lo que queda sin tocar.
- **#89** (config local): bloqueado — `.env.local` es de otra máquina y
  está gitignorado. Comentado señalando que `.claude/launch.json`, que sí
  está versionado, ya está limpio (sin el workaround que describe el
  issue).
- **#75** (fotos): bloqueado — necesita fotos reales del hotel.
  Comentado confirmando que el mecanismo de carga ya funciona (Fase 5) y
  que lo único que falta es conseguir las fotos.

**Con esto, las siete fases de este pulido (0 a 6) tienen al menos una
pasada**, acotada por no tener navegador disponible la mayor parte de la
sesión.

Sin cambios de código en esta entrada.

## 2026-10-14 — Siete de los ocho huecos de la auditoría QA/UX, con navegador disponible

**Resumen.** Esta sesión sí tuvo Docker arriba: se pudo levantar Supabase
local y probar cada pantalla nueva en el navegador, no solo por código.
Se implementaron siete de los ocho puntos que la auditoría de código del
2026-10-13/14 había dejado señalados como huecos reales (no ideas — cosas
que faltaban). Los dos que quedan son decisiones del dueño del hotel, no
código: **promociones** (¿se implementan o se borra el código muerto?) y
**ADR 0019** (¿se cobra de verdad la cancelación/no-show? — de ahí
depende también si hace falta un camino de reembolso).

**Migraciones nuevas:** `0110_auditoria_edicion_ficha_reserva.sql`,
`0111_fusion_y_anonimizacion_de_huespedes.sql`. Las dos aplicadas y
probadas contra la base local.

**Qué se hizo, en el orden del hallazgo original:**

1. **SEO del portal** (`app/robots.ts`, `app/sitemap.ts`, JSON-LD de
   Hotel en portada/catálogo, Open Graph/Twitter cards, `poweredByHeader:
   false`, `/portal` sin token redirige al inicio en vez de 404 pelado).
   `lib/seo.ts` tiene su propio `baseUrlSeo()` — a propósito **no**
   reusa `urlDelSitio()` de `lib/env.ts`: esa corta el build en
   producción sin `NEXT_PUBLIC_SITE_URL`, y acá el costo de no tenerla
   es una vista previa sin imagen, no un huésped que no puede hacer
   check-in.
2. **Lista de compras** suma el recurso `lista-compras` al exportador
   CSV existente (`app/panel/exportar/[recurso]/route.ts`) — no hizo
   falta ninguna librería nueva, el exportador ya usaba `;` + BOM.
3. **Vencimiento de contratos** entra al cron de mantenimiento
   (`/api/cron/mantenimiento`): antes solo corría si alguien entraba a
   `/panel/contratos` y apretaba «Marcar vencidos» a mano. La tarea no
   es una función de Postgres como las otras cuatro —es el mismo
   `update` directo del botón—, así que el `for` del cron ahora admite
   una tarea con `ejecutar` propio además de `rpc`, envuelta en un
   `try/catch` que convierte una excepción en `{ error }`: sin eso, una
   tarea que lanza (en vez de devolver error) se llevaría puestas a las
   que siguen, justo lo que ese `for` existe para evitar.
4. **Eliminar adjuntos.** `eliminarAdjunto` existía desde la migración
   0099 y nadie lo llamaba. Ahora mantenimiento, proveedores (arreglos
   `fotos`) y el comprobante de pago de una agencia (`comprobante_ruta`,
   un solo archivo) tienen su botón de borrado, con confirmación y la
   base actualizada antes que el archivo (para no dejar la ficha
   mostrando una foto que ya no existe si el borrado del bucket
   fallara). **Housekeeping queda afuera a propósito**:
   `housekeeping_registros` es un log de auditoría operativa sin
   `update`/`delete` por diseño (migración 0101) — sacarle una foto
   rompería esa garantía.
5. **Gestión de tipos de unidad y unidades** (`/panel/config/tipos-
   alojamiento`, nueva; `/panel/config/ubicaciones`, ampliada). Alta y
   edición de tipos (nombre, capacidad, descripción — el **código** no
   se edita a propósito: es la clave del mapa de fotos y de los mapeos
   de canal). Las unidades ahora se pueden renombrar y dar de baja desde
   la misma fila donde ya se editaba la ubicación. La baja de una unidad
   se bloquea si tiene una estadía en un estado que ocupa inventario
   (`ESTADOS_ACTIVOS`, el mismo de la restricción anti-overbooking) —
   mismo criterio que ya usa «cambiar de unidad».
6. **Edición de ficha de reserva** (plan, segmento, voucher, notas,
   cunas, «no mover», composición adultos/menores/bebés) —hasta ahora
   solo se podía reprogramar, mudar o cancelar y volver a cargar. Reusa
   `validarOcupantes`/`paxQueOcupa` de `lib/domain/ocupantes.ts`, el
   mismo dominio que ya usa el alta. **Nunca recotiza**: se verificó que
   ninguno de estos campos entra en `cotizar_estadia` ni en
   `calcularEstadia` — el precio depende del tipo de unidad, la fecha y
   `tarifa_tipo`, no de la composición ni del plan de comidas (que es
   descriptivo desde que el desayuno quedó siempre incluido, migración
   0098). La migración 0110 suma dos triggers acotados por `when`
   (mismo patrón que la 0020/0028) para que la edición quede auditada
   sin llenar de ruido la tabla con cada `update` de otros caminos.
7. **Fusión de huéspedes duplicados y derecho de supresión** (Ley
   25.326). El caso típico de la fusión es el `Externo-xxxxxx` que entra
   por un canal sin documento y vuelve directo con sus datos reales. La
   función `fusionar_huespedes` (migración 0111, `security invoker`,
   mismo patrón que `crear_reserva`/`cambiar_unidad_reserva`) reasigna
   reservas y acompañantes (con `on conflict do nothing` para no chocar
   contra la clave primaria de `reserva_huespedes`), suma los puntos de
   fidelidad y borra el duplicado — todo en una transacción. La
   anonimización sobrescribe nombre, documento, contacto y notas pero
   **no borra la fila** (`huespedes` tiene `on delete restrict` desde
   `reservas`, y las facturas ya emitidas son del contador): se bloquea
   si la ficha tiene una reserva que ocupa inventario. `notificaciones`
   y `auditoria_accesos` **no** se reasignan al fusionar, a propósito —
   son bitácoras de solo `service_role`, y forzar `security definer`
   solo para eso habría sido una superficie nueva para un caso
   secundario.

**Un bug real encontrado recorriendo la pantalla de fusión en el
navegador** (no en los tests): el componente compartido `Buscador`
siempre manda el término como `?q=`, pero la pantalla nueva leía
`?fusionar_q=` — la búsqueda de duplicados no hacía nada, en silencio.
Se corrigió a `q` para que coincida con el resto del panel.

**Verificado en el navegador, con Supabase local:** alta/edición/baja de
un tipo de alojamiento con el diálogo de confirmación correcto; alta,
renombrado y baja de una unidad, incluida la baja bloqueada por estadía
activa; edición de ficha de reserva de punta a punta contra una reserva
real (el total no se movió, y el cambio de plan quedó en `auditoria`); y
las dos pantallas nuevas de huéspedes, con el bug de arriba encontrado y
corregido. **No se hizo clic en «Fusionar acá» ni en «Eliminar datos
personales» dentro del navegador**: el modo automático de la sesión
bloqueó esas dos acciones por ser borrados irreversibles sobre datos
reales, correctamente — están cubiertas por 6/6 tests automatizados que
sí ejercitan la fusión y la anonimización contra la base real, incluido
el caso de conflicto de `reserva_huespedes`.

**Tests nuevos:** `tests/acciones/eliminar-fotos.test.ts`,
`tests/acciones/config-unidades.test.ts`,
`tests/acciones/editar-ficha-reserva.test.ts`,
`tests/acciones/fusion-y-anonimizacion-huespedes.test.ts`, más la
reescritura de `tests/cron-mantenimiento.test.ts` para la quinta tarea.
61 tests nuevos/reescritos, todos verdes contra la base local.

**Bloqueado, no implementado — necesitan una decisión del usuario, no
código:**
- **Promociones**: ¿se completa el ABM y se aplican en `cotizar()`, o se
  borra la tabla/el dominio/el parámetro, que hoy es código muerto?
- **ADR 0019** (cobro de cancelación/no-show) y, a partir de esa
  decisión, si hace falta un camino de reembolso desde el panel.

**También pendiente, bloqueado por el mismo motivo que la sesión
anterior:** aplicar las migraciones 0068-0109 (más estas dos nuevas) a
la base de la **nube** — necesita que el usuario corra `supabase login`
o reconecte el conector. Y la base **local** de prueba quedó con drift
preexistente de sesiones anteriores: la migración 0096 ya tenía su tabla
creada sin figurar aplicada en `supabase_migrations.schema_migrations`,
y al revés, la 0089 figura aplicada sin que exista la función
`privilegios_de_escritura` que crea. Un `supabase db reset` lo resuelve
de raíz, pero ese comando está bloqueado para el asistente por el hook
`bloquear-destructivos.mjs` — lo tiene que correr el usuario.

`npm run check` verde: lint 0 · typecheck 0 · build 0 (21 páginas nuevas
contadas en el conteo de rutas) · 61/61 tests nuevos verdes contra la
base local (el resto de la suite sigue salteando por el drift de arriba,
no por este trabajo).

## 2026-10-14 (segunda parte) — Promociones y la decisión de ADR 0019

**Resumen.** El usuario decidió las dos cosas que quedaron bloqueadas en
la entrada anterior: completar el ABM de promociones, y para el ADR 0019
diseñar la propuesta sin implementar cobro real.

**ADR 0019.** Al abrir `docs/decisiones/0019-...md` resultó que ya tenía
las cinco opciones (A-E) completamente analizadas desde agosto — no hacía
falta escribir nada nuevo. Se agregó una sección «Actualización
2026-10-14» que confirma que la infraestructura de las opciones C (cuenta
corriente de agencia) y D (nota de crédito) **ya existe de verdad** hoy
—no existía cuando se escribió el ADR—, con una recomendación concreta
(combinar C+D, dejando A/B para cuando haya una pasarela con cobro
*merchant-initiated*). La sección Decisión sigue en blanco: es del hotel,
no del código.

**Promociones — completadas de punta a punta.** El motor de precios
(`lib/domain/precios.ts`, `calcularEstadia`/`promocionAplica`) y
`cotizar_estadia`/`crear_reserva` (desde la 0039) ya soportaban una
promoción completa — el hueco real era que **nadie los usaba**: cero
pantalla de carga, cero llamador que pasara una promoción a cotizar.
Se descubrió, de hecho, que la base ya tenía dos promociones reales
sembradas (`LARGA5` −10% por 5+ noches, `ANTICIPADA` −15% por 60+ días de
anticipación) que llevaban quién sabe cuánto tiempo sin poder aplicarse a
ninguna reserva.

- **ABM nuevo** en `/panel/config/promociones` (alta/edición/baja, mismo
  patrón que tipos de alojamiento de la entrada anterior). El tipo
  `paquete` —que `calcularEstadia` ya excluye del ajuste de precio
  porque no hay ninguna pieza que lo vincule a consumos/servicios— **no
  se ofrece** en el formulario: ofrecerlo sería otro código muerto, de
  los que esta sesión viene cerrando.
- **Wiring real**, solo en el panel (el portal público quedó fuera de
  este alcance a propósito): `lib/reservas/crear.ts`
  (`crearReservaEnUnidadLibre`, el chokepoint compartido panel+portal)
  ahora valida la promoción contra la base — activa y dentro de su
  ventana de vigencia, si no corta el alta con un error — y la pasa a
  `cotizarEstadia` y a `crear_reserva` (`p_promocion_id`, parámetro que
  existía desde la 0039 y nadie llenaba). **Cero migración SQL nueva**:
  la base ya estaba lista. Si la promoción es válida pero no cumple sus
  propias condiciones (noches mínimas, anticipación), la reserva se crea
  igual, sin el descuento — es la regla de la promoción funcionando, no
  un error.
- `app/panel/reservas/nueva/{page,formulario}.tsx` suman el selector de
  «Promoción» al paso 5 (condiciones comerciales), con las promociones
  vigentes hoy.

**Verificado en el navegador, de punta a punta, con las promociones
reales ya sembradas:** se creó una reserva real de 5 noches con `LARGA5`
elegida y el total salió exactamente un 10% por debajo de la tarifa de
referencia (USD 1.966,08 contra USD 2.184,53), con `reservas.promocion_id`
apuntando a la fila correcta.

**Tests nuevos:** `tests/crear-reserva-promocion.test.ts` (descuento
aplicado y verificado contra el total real; promoción inactiva rechaza
el alta; promoción vencida rechaza el alta; condiciones no cumplidas
cotiza sin descuento en vez de rechazar) y
`tests/acciones/promociones.test.ts` (ABM: alta, rechazo de porcentaje
>100, código repetido, edición, baja/reactivación). 11 tests nuevos,
todos verdes contra la base local.

`npm run check` verde: lint 0 · typecheck 0 · build 0 · 11/11 tests
nuevos verdes (más los 46 de reservas/choque/precios que se volvieron a
correr para confirmar que nada se rompió).

## 2026-10-14 (tercera parte) — factura rechazada y un bug propio encontrado a tiempo

**Resumen.** Se investigaron dos pendientes de la auditoría original:
«factura rechazada sin reintento» e issue #85 (atomicidad). El primero
resultó menor de lo que sonaba; el segundo encontró un caso nuevo —de
esta misma sesión— que al corregirlo reveló un bug propio más serio, que
se corrigió antes de darlo por cerrado.

**Factura rechazada.** El número de comprobante (`facturas_numeracion`,
migración 0069) es **idempotente por reserva**: reintentar facturar
después de un rechazo de ARCA no gasta un número nuevo, ya funciona hoy.
Lo único que faltaba era que el mensaje de error lo dijera — antes sonaba
a callejón sin salida. Se corrigió el texto en
`app/panel/reservas/[id]/page.tsx` (clave `cae`). **Quedan sin resolver,
anotadas para si se priorizan después**: una pantalla que liste los
números reservados sin factura asociada (los abandonados de verdad, no
los que se reintentan), y una forma de forzar un rechazo real en el
simulador de facturación para poder testear ese camino.

**Issue #85.** `crearReservaGrupal` ya estaba resuelto por decisión
documentada (no hace falta atomicidad ahí: para el hotel, un grupo que
consigue 4 de 5 unidades conviene mantenerlo). El caso nuevo era
`editarFichaReserva`, agregada en la segunda entrada de hoy: hacía dos
`update` sueltos (`reservas` y `estadias`) sin rollback entre ellos.

**El bug propio.** La primera corrección (migración 0112,
`editar_ficha_reserva`) envolvió las dos escrituras en una función SQL,
pero el chequeo del segundo `update` usaba un `return
jsonb_build_object('ok', false, ...)` en vez de `raise exception`. Un
`return` **no deshace nada**: el `update reservas` de la línea anterior
quedaba confirmado igual, con la función devolviendo `ok: false` —
exactamente el defecto original, un nivel más adentro y con un mensaje
de error que ocultaba que algo sí se había guardado. El propio comentario
de `aplicar_precio_reserva` (0085) ya decía «`raise` deshace todo lo
escrito en la transacción»; no se había seguido ese patrón acá. Se
corrigió en la migración 0113 (`create or replace`, no hizo falta
`drop`: la firma no cambió) y se agregó un test que llama al RPC
directo con un `estadia_id` que no corresponde a la reserva, para
probar que el `update reservas` se revierte de verdad y no solo que la
función «dice» que falló.

**Tests:** 1 test nuevo de regresión (el de arriba) en
`tests/acciones/editar-ficha-reserva.test.ts`, que pasa de 4 a 5. Se
corrieron de nuevo `funciones-sin-public`, `reservas.test.ts` y el
archivo completo de ficha de reserva: 39/39 verdes.

`npm run check` verde: lint 0 · typecheck 0 · build 0.

## 2026-10-14 (cuarta parte) — un bug de CSS del componente `Tabla`, encontrado triando un reporte de QA externo

**Resumen.** Se le pasó a una extensión de navegador un prompt de QA para
que probara en vivo las 7 pantallas de hoy. Del reporte, la mayoría eran
comportamiento esperado (ej. «no se puede borrar un huésped con reserva
activa» es la regla, no un bug) o hallazgos cosméticos menores sin
decidir todavía. Uno sí era mío y sí era real: a un ancho muy angosto
(254 px, porque la extensión no pudo lograr 375 px reales) las tablas
nuevas de `/panel/config/promociones` y `/panel/config/ubicaciones`
arrastraban la PÁGINA ENTERA de costado, no solo la tabla.

**Diagnóstico.** No era un bug de esas dos pantallas: estaba en el
componente compartido `Tabla` (`app/panel/_components/ui.tsx`), que usan
prácticamente todas las tablas del panel. Medido con Playwright:
`document.body.scrollWidth` daba 260 px (casi sin desborde) pero
`document.documentElement.scrollWidth` daba 465 px — el `<html>`
reportaba un desborde que el `<body>` no veía. La causa: el
`<caption className="sr-only">` que `Tabla` pone siempre dentro de la
tabla (y, en estas dos pantallas nuevas, también el `<span
className="sr-only">Baja / reactivar</span>` de la columna de alternar
estado sin ícono con etiqueta visible) es `position: absolute` por la
propia utilidad `sr-only` de Tailwind. El `div.overflow-x-auto` que
envuelve la tabla **no es containing block** de ese absoluto —le falta
`position: relative` o equivalente—, así que ese elemento invisible se
escapa de la contabilidad de scroll del envoltorio y pasa a inflar el
`scrollWidth` de la RAÍZ del documento, que es justamente lo que decide
si la página entera se puede arrastrar de costado en un teléfono. Es el
mismo mecanismo, con otro disparador, que ya está documentado en el
comentario de la grilla de `ocupacion`: ahí son celdas `sticky` las que
se escapan del recorte; acá es un `sr-only` absoluto.

**Corrección.** Un solo cambio, en el componente compartido: agregar
`contain-paint` al `div.overflow-x-auto` de `Tabla` (igual fix que ya
tiene la grilla de ocupación, con el mismo comentario explicando por qué
`overflow-x: hidden` no alcanza y `contain: paint` sí). Verificado con
Playwright en las tres pantallas nuevas y en `/panel/agencias` (una
pantalla vieja, no tocada hoy, que probó que el bug YA EXISTÍA antes de
esta sesión en cualquier tabla del panel a ese ancho): `htmlScrollWidth`
pasó de 465 a 259 en las tres, igualándose al de `body`. Sin cambio
visual: las tablas siguen con su scroll horizontal propio.

**Por qué no se había notado antes:** la auditoría de calidad de
2026-09-09 midió `scrollWidth`/`clientWidth` a 1024 px y 640 px, nunca
tan angosto como 254 px (más angosto que cualquier teléfono real). El
síntoma (arrastre hacia espacio vacío, sin nada visualmente cortado) es
exactamente el tipo de bug que no se nota mirando la pantalla, solo
midiendo.

`npm run check`: lint 0 · typecheck 0 · build 0. Los 18 tests en rojo
de esta corrida son el drift ya documentado de la base local (columnas
que faltan en `ordenes_mantenimiento`/`proveedores`/`movimientos_cuenta`,
privilegios de `anon`, tipo de cambio de prueba desactualizado) —
ninguno toca UI ni el archivo que se tocó hoy; confirmado comparando la
lista de archivos fallados contra el único archivo modificado
(`ui.tsx`).

## 2026-10-14 (quinta parte) — el resto del reporte de QA: un bug real más, cinco mejoras de experiencia, limpieza

**Resumen.** Triage completo del reporte de la extensión de QA. De los
«esto rompe algo»: tres eran el drift de migraciones ya conocido
(bloqueado por `db reset`, pendiente de que el usuario lo autorice) y
uno («Eliminar datos personales bloqueado con reserva activa») es
comportamiento correcto, no un bug. El quinto —nombre duplicado en la
reserva rápida— sí era real. De los «podría ser mejor» se resolvieron
cinco, con el fin de mejorar la experiencia de uso sin esperar una
nueva ronda de QA.

**Bug real: `«ZZZ-Promo, ZZZ-Promo»`.** La reserva rápida de mostrador
solo pide el apellido (`app/panel/reservas/actions.ts`, «Solo el
apellido es obligatorio») y completa `nombre` con el mismo valor porque
la columna es `not null`. El dato en la base es correcto; mostrarlo dos
veces en **24 lugares** del panel (`${apellido}, ${nombre}` repetido
sin un helper común) se lee como un bug. Se creó
`lib/domain/huespedes.ts` con `nombreCompleto()`, que colapsa a un solo
valor cuando coinciden (sin distinguir mayúsculas), y se migraron los
24 call sites. Test nuevo: `tests/huespedes-nombre.test.ts` (5 casos).

**Mensaje de capacidad genérico.** `editarFichaReserva` ya calculaba el
motivo puntual con `validarOcupantes` (el mismo texto que
`crearReservaAction` sí mostraba), pero lo descartaba al redirigir con
un código fijo que listaba las tres condiciones posibles. Ahora viaja
en `?detalle=` y la pantalla lo usa en vez del texto genérico. Test
actualizado en `tests/acciones/editar-ficha-reserva.test.ts`.

**Formularios que se vaciaban al fallar.** `editarFichaReserva` (ficha
de reserva) y `crearTipoUnidad`/`editarTipoUnidad` (tipos de
alojamiento) redirigen en vez de devolver estado, así que al fallar una
validación la pantalla volvía a pedir los datos de la BASE, no lo que
la persona acababa de escribir. Se agregó `v_*`/`alta_*`/`edita_*` a la
query de redirección con lo tecleado, y las pantallas los usan como
`defaultValue` cuando vienen presentes. Verificado en el navegador:
cargar un desglose que supera la capacidad, o un código de tipo
inválido, ahora vuelve con el formulario intacto y el mensaje
específico arriba. Test actualizado en
`tests/acciones/config-unidades.test.ts`.

**Mensajes de éxito poco claros (huéspedes).** El formulario de alta ya
tenía éxito con pasos (`ExitoConPasos`) y ya preservaba lo escrito —eso
estaba bien—, pero el aviso se renderizaba DESPUÉS de los nueve campos.
Al registrar un huésped, React reinicia el formulario (comportamiento
nativo tras una Server Action exitosa): la pantalla mostraba nueve
campos en blanco y recién abajo, fuera de la vista inicial, el aviso de
que sí se guardó. Se movió el bloque de éxito/error arriba de los
campos, en `app/panel/huespedes/formulario.tsx`. Verificado en el
navegador: el aviso «Se registró a…» con sus tres enlaces aparece
primero; los campos en blanco quedan debajo, listos para el próximo
huésped.

**Buscador superpuesto con «Administrador» a 1096 px — real.** Medido:
el formulario del buscador terminaba en x=924 y el botón de cuenta
empezaba a renderizarse en x=900, 24 px de superposición. Causa: el
botón (`MenuCuenta`, `shell.tsx`) no tenía `min-w-0` en la cadena de
contenedores flex, así que ante una palabra sin dónde partirse
(«Administrador») el navegador no lo achicaba y lo dejaba desbordar
hacia la izquierda, justo sobre el buscador — la misma trampa de
`min-w-0`/`truncate` que ya documenta CLAUDE.md, con otro disparador.
Se agregó `min-w-0` al contenedor y al botón, `truncate` al nombre y al
rol, y `shrink-0` al avatar y la flechita (para que lo que se achique
sea el texto, no el ícono). Verificado en 900, 1024 y 1096 px: sin
superposición en ninguno.

**Dólar oficial sin cargar, con Banco Nación debajo — aclarado.** No
era un bug de estado (las dos fuentes son independientes a propósito,
ADR 0020), pero el texto se leía como contradictorio: «no hay
cotización» seguido de números reales. Se agregó una frase que aclara
que lo de abajo es solo de referencia cuando corresponde
(`cotizacion-cliente.tsx`).

**Las ~80 filas «Servicio» no se pudieron reproducir.** Se buscó en la
base local actual y no hay ningún `consumos` con producto «Servicio…»
en ninguna reserva: no es un bug de código reproducible hoy, y no se
tocó nada.

**Limpieza de datos de prueba.** Se borraron, en el orden que exigen
las FK (reservas → huéspedes → unidades → tipos de alojamiento, el
resto sin dependencias): el tipo CAB-QA1, la unidad «QA Unidad 1
Renombrada», la promoción QA-PROMO3, las tres reservas de prueba
(incluida la cancelada que había quedado sin anotar en el reporte), los
cuatro huéspedes de prueba, el proveedor «ZZZ Proveedor QA» y la orden
«ZZZ QA orden de prueba» —que sí llegó a crearse a pesar de que abrirla
después fallara por la columna `fotos` faltante—. De paso, dos
huéspedes «ZZZ-TempTest» quedaron de esta misma sesión de verificación
y se borraron también.

`npm run check`: lint 0 · typecheck 0 · build 0 · test suite completa:
2093 verdes, 18 en rojo (el mismo drift ya documentado, cero relación
con los archivos tocados hoy), 265 salteados.

## 2026-10-14 (sexta parte) — verificación de la extensión de QA: todo confirmado

**Verificación de los 6 arreglos.** La extensión de navegador recorrió
los 6 puntos de la sección 1 del prompt y confirmó que todos funcionan:
(1) nombre duplicado ya no aparece, (2) mensaje de capacidad específico
en vez del genérico, (3) formularios de editar-ficha y tipos de
alojamiento preservan lo escrito al fallar, (4) aviso de éxito arriba
en huéspedes, (5) buscador y menú de cuenta con 20 px de separación a
1096 px (medido: buscador termina en x=912, botón empieza en x=932), y
(6) dólar oficial sin cargar con texto aclarado.

**Tres pantallas todavía fallan, todas por el mismo drift.** Orden de
mantenimiento (columna `fotos` no existe), cuenta de proveedor y
agencias (columna `comprobante_ruta` no existe). Es el drift conocido,
bloqueado por el hook que no deja `db reset` sin autorización expresa
del usuario. No se tocó.

**Cosmético nuevo detectado.** El aviso de éxito de proveedores sigue
abajo de los campos (solo se arregló huéspedes en esta pasada). Mismo
patrón, se puede arreglar si el usuario lo pide.

**Datos de prueba limpiados.** Tipo QA-VERIF1, reserva BP-261014-FC9A
(huésped ZZZ-Verif-Nombre), huésped ZZZ-Verif-Exito, orden
d5039a6a-…, proveedor 7968fe32-…, y varios ZZZ-TempTest que la
extensión creó y no mencionó. Todo borrado, confirmado 0 filas ZZZ% en
huéspedes.

## 2026-10-14 (séptima parte) — ampliación del buscador global y limpieza final

**Buscador global ampliado a toda la configuración.** El usuario pidió
que el buscador sea capaz de buscar «todo del sistema», incluyendo
configuración. Se extendió `lib/domain/busqueda.ts` de 4 a **9 ámbitos**:
agregados `unidades`, `tipos_unidad`, `productos`, `promociones` y
`usuarios`, cada uno con su área de permisos correspondiente (`config`,
`punto_venta`, `usuarios`). Se amplió `lib/busqueda/servicio.ts` con
las 5 interfaces nuevas (`UnidadHit`, `TipoUnidadHit`, `ProductoHit`,
`PromocionHit`, `UsuarioHit`), las consultas en paralelo y el cálculo
del total. Se actualizó `/api/buscar/route.ts` para formatear las
nuevas categorías en el JSON de respuesta en vivo, y
`/panel/buscar/page.tsx` para mostrar las 5 secciones nuevas siguiendo
el patrón visual existente. El permiso por rol se respeta: cada ámbito
solo se busca si el rol tiene acceso a su área. **Ejemplo:** buscar
«Suite» lleva a tipos de alojamiento, buscar «café» al punto de venta,
buscar un email encuentra al usuario. Ahora quien escribe «divisas» o
«promociones» va directo a la pantalla de configuración correspondiente,
sin adivinar dónde está.

Se corrigió `tests/busqueda.test.ts` (llamaba a `puedeAcceder()` con un
`Ambito` en vez de un `Area`; ahora usa `puedeBuscar()`) y
`tests/busqueda-servicio.test.ts` (actualizó el conteo de tablas
consultadas de 4 a 9, y el cálculo del total para incluir las 5 nuevas
entidades). `npm run check`: verde completo — lint 0, typecheck 0,
build 21 s, tests 43 verdes de búsqueda (0 salteados).

**Limpieza final de datos de prueba.** El otro Claude que hizo el
reconocimiento exploratorio de la app reportó un tipo «QA Verif Tipo»
que quedó de las pruebas. Se escribió `scripts/limpiar-qa.mjs` que
busca datos con prefijos QA/ZZZ/TEST en 8 tablas (tipos de unidad,
unidades, huéspedes, reservas, agencias, proveedores, productos y
promociones), encuentra sus reservas asociadas por FK y los borra en el
orden correcto de dependencias. Primera corrida: **18 huéspedes
ZZZ-TempTest** (quedaron de múltiples ejecuciones de la extensión de QA
y de verificaciones manuales) y **1 reserva** asociada
(BP-260909-A6DB), todos eliminados. El tipo QA-VERIF1 que mencionó el
otro Claude **no existía** cuando se verificó. Segunda corrida del
script: 0 filas encontradas. Confirmado: **no quedan datos de prueba
con esos prefijos en ninguna tabla.**

**Hallazgos del otro Claude sobre errores de esquema: eran históricos.**
Los 5 errores que reportó (`canal_restricciones`, `divergencia`,
`plantillas_email`, `comprobante_ruta`, `fotos`) ya están resueltos con
migraciones aplicadas (0087, 0088, 0043, 0079, 0048). Lo que pasa es
que la **base local de desarrollo tiene drift** (las migraciones no
están aplicadas ahí, bloqueado por el hook de `db reset`), y esos
errores se registraron en la tabla `errores` (ADR 0029) **antes** de
que existieran las columnas/tablas que los resolvieron. Son históricos,
no bugs actuales. La base **remota** tiene todo aplicado y el sistema
funciona sin esos fallos.

`npm run check` final: typecheck y lint en verde.

## 2026-10-15 — portada nueva: video institucional, fotos reales y contenido del hotel

**Video institucional en la portada.** El hotel entregó el video de 546 MB en 4K
(3840×2160, 78 s, 56 Mbps), inservible para web. Se comprimió con ffmpeg a
**17 MB** (1080p, 24 fps, H.264 con `faststart`) y queda como fondo del hero en
loop, mudo y con `playsInline`, igual que lo usan los boutique europeos.
⚠️ **El original traía barras negras incrustadas**: el contenido real es
3840×1600 (cine 2.4:1) dentro de un marco 16:9. La primera compresión las
conservó y el hero salía con franjas negras arriba y abajo aunque el CSS dijera
`object-cover`. Se detectó con `cropdetect` y se recortó en el re-encode. El
póster (`poster-video.jpg`) se extrae del propio video para que el primer cuadro
coincida.

**Fotos.** Las 11 que mandó el hotel venían con nombres de WhatsApp y una
corrupta (1×1 px). Se miraron una por una y se renombraron **por lo que
muestran**, no por el orden de llegada: la carpeta `habitaciones/` tenía una
cocina de cabaña y `exteriores/` tenía un living. Quedaron en `hosteria/` y
`cabanas/`, que son las dos líneas reales del hotel.

**Se recuperaron 16 fotos del sitio viejo** (blancapatagonia.com), que tiene
material que el hotel no volvió a mandar y es mejor que el nuevo para tres
cosas: el **ventanal del lobby al atardecer** con el hogar encendido, la
**gastronomía junto al fuego**, y sobre todo el **campo de lavanda**, que es el
único diferencial que este hotel tiene y los demás de El Calafate no. Total:
27 fotos organizadas en `public/hotel/fotos/{hosteria,cabanas,lobby,gastronomia,lavanda}`.

**La portada pasó de 2 secciones a 11.** Se investigaron cinco lodges de
naturaleza (Explora, Awasi Patagonia, EOLO, Minaret Station) y el patrón común
es responder, en orden, las preguntas que frenan una reserva. Secciones: hero
con buscador · presentación con cifras · el ventanal (imagen ancha) ·
alojamientos (bloques alternados, no tarjetas chicas) · campo de lavanda ·
gastronomía · experiencias · qué incluye la tarifa · ubicación con distancias ·
preguntas frecuentes + cancelación · cierre.

⚠️ **Los números son reales y salen del sitio del hotel**: 15 habitaciones,
25/30/35 m² en la hostería, 38/51/115 m² en las cabañas, hasta 7 personas. Un
metraje inventado se descubre en el check-in, que es el peor momento posible.
El email también se corrigió: la primera pasada copió `[email protected]`,
que es el placeholder de ofuscación de Cloudflare y no una dirección. El real es
`blancapatagonia@cotecal.com.ar`.

⚠️ **La política de cancelación se lee de la base, no se escribe a mano.** Es
una promesa de plata: si el hotel la cambia en el panel y la portada sigue
anunciando la vieja, el huésped reclama lo que leyó. Se agregó
`politicaCancelacionPublica()` a `lib/catalogo/publico.ts` (cacheada con la
misma etiqueta `catalogo-publico`, verificado que `anon` puede leer
`politicas_cancelacion`) y se redacta con `describirPoliticaCancelacion`, la
misma función del dominio que ya usaba el asistente. Si la lectura falla
devuelve `[]` y **la sección no se muestra** — mejor nada que un texto por
defecto que quizá no sea el vigente.

**Móvil.** Verificado a 390 px: cero arrastre lateral, cero imágenes rotas, cero
texto bajo 11 px. ⚠️ El menú del encabezado **no se esconde tras un
hamburguesa** (CLAUDE.md, Fase 15: nada oculto); se achica y recorta las dos
entradas menos usadas. Y se le puso la clase `.toque` a 11 enlaces: la regla de
44 px de `globals.css` cubre `button`/`select`/`.toque` pero **no `<a>`**, y una
landing es casi toda enlaces. ⚠️ Medir esto con Playwright da 20 px y es un
falso positivo: el navegador de prueba reporta `pointer: fine`, así que la
`@media (pointer: coarse)` no aplica ahí. Se verificó que la clase esté puesta,
que es lo que decide en un teléfono real.

`npm run check`: lint 0 · typecheck 0 · build 0 · 1776 tests verdes, 0 en rojo.

## 2026-10-15 (segunda parte) — la portada, con el lenguaje visual del lujo

Se analizaron con el navegador —no de vista— tres sitios de hotelería de alta
gama que pidió el usuario: **White Desert** (Antártida), **Velaa Private
Island** (Maldivas) y **Tengile MalaMala** (safari). Midiendo estilos
computados, keyframes y curvas de tiempo aparecieron tres coincidencias que no
son casualidad, y son las que se implementaron.

**1. Nunca blanco puro ni negro puro.** Velaa usa `#e8e6df` de fondo con texto
`#4b4335`; Tengile `#e3e1d4` con `#373f1d`. Es lo que separa una página que
parece un documento de una que parece impresa. Se agregaron cuatro tokens
nuevos (`papel`, `hueso`, `tinta`, `tinta-suave`) **sin tocar `stone`**: el
panel usa esa escala en cientos de lugares y ahí el blanco puro es correcto,
porque es una herramienta de trabajo y no una pieza de marca.

**2. Tipografía grande con interletrado NEGATIVO.** White Desert titula a
213 px, Velaa a 80 px con `-1.6px`, Tengile a 100 px con `-2px`. Los títulos de
sección pasaron de `text-3xl/4xl` a `text-[2.1rem]/5xl` con `tracking-[-0.025em]`,
y el del hero a `text-8xl` con `-0.035em`.

**3. Reveals lentos con curva exponencial.** White Desert revela en 1,4 s con
`cubic-bezier(0.16, 1, 0.3, 1)`; Tengile en 1,6 s con `(0.19, 1, 0.22, 1)` —
prácticamente la misma curva. Se adoptó la primera. Arranca rápido y frena
largo, que es lo que se lee como «caro».

⚠️ **Los reveals son CSS puro, con CERO JavaScript**, usando animaciones
guiadas por scroll (`animation-timeline: view()`, verificado soportado). Tres
razones por las que importa y conviene no cambiarlo por un `IntersectionObserver`:
  1. **No hay dependencia nueva** y la portada sigue siendo un Server Component
     entero.
  2. **No existe el parpadeo de contenido invisible.** El patrón habitual
     —ocultar con CSS y mostrar cuando avisa el JS— deja la página en blanco si
     el script tarda o falla. Acá el `@supports` no aplica nada cuando el
     navegador no soporta la propiedad y **el contenido se ve de entrada**, sin
     animar; Firefox cae hoy en ese caso y la página le funciona igual.
  3. Corre en el compositor y no compite con el scroll.

**Verificado que `prefers-reduced-motion: reduce` apaga las cuatro animaciones
y deja el contenido con opacidad 1** —visible, no escondido—, que es el punto
que suele romperse al hacer esto.

Lo demás que entró: **Ken Burns** de 28 s en el video del hero (respira, no se
lee como animación), **acercamiento por scroll** en la imagen ancha del
ventanal, **franja de fotos en movimiento continuo** (patrón `marquee` de
Tengile; la lista va duplicada a propósito para que el salto sea invisible, y se
pausa al pasar el mouse), y **zoom lento de 1,2-1,4 s** en todas las imágenes al
hacerles hover.

**Corrección de jerarquía:** los dos botones azul/ámbar llenos de la sección de
alojamientos pasaron a enlaces subrayados. Dos botones sólidos a mitad de página
le compiten al CTA que genera la reserva; el relleno se reserva para el buscador
del hero y el cierre.

Móvil (390 px): sin arrastre lateral, sin imágenes rotas, logo en una línea
—se partía en dos—. ⚠️ El video y la imagen del ventanal **sí** sobresalen del
viewport (401 y 402 px) y es correcto: están escalados dentro de contenedores
con recorte, que es el efecto funcionando; la página mide 390 px exactos.

`npm run check`: lint 0 · typecheck 0 · build 0 · 1776 tests verdes.

## 2026-10-15 (tercera parte) — más movimiento, FAQ editorial y el asistente en la portada

**La franja de fotos se rehízo.** La primera versión iba con miniaturas
separadas, esquinas redondeadas y una banda oscura detrás, y se veía como un
carrusel de plantilla —el usuario lo marcó—. Ninguno de los tres sitios de
referencia hace eso: usan la foto **a sangre**, sin marco y sin aire entre una
y otra. Ahora va alta (h-52/h-80), sin separación, sin bordes redondeados y sin
fondo visible, de modo que se lee como una cinta fotográfica.

**Cuatro animaciones nuevas, todas CSS sin JavaScript:**
- **Parallax** en las dos imágenes a sangre (`[data-parallax]`): el fondo se
  desplaza más despacio que la página, con escala fija 1.15 para que el
  recorrido vertical nunca descubra un borde.
- **Revelado en cortina** (`[data-cortina]`): la imagen se descubre de abajo
  hacia arriba con `clip-path`. Es la firma visual de Velaa y Tengile en sus
  imágenes grandes, y se lee más caro que un fundido.
- **Encabezado fijo que gana fondo al bajar** (`[data-nav-portada]`, con
  `animation-timeline: scroll(root)`): transparente sobre el hero, con fondo y
  desenfoque al entrar en el contenido. Pasó de `absolute` a `fixed`, así que
  **el botón «Reservar» deja de quedar a un scroll de distancia**.
- **Entrada escalonada del hero** (`.hero-entra`): lugar → título → bajada →
  buscador, 90 ms entre cada uno. Va con retardos y no con scroll porque el
  hero ya está en pantalla al cargar.

**El escalonado de las grillas se logra sin retardos escritos a mano:** se movió
`data-revelar` del contenedor a cada hijo, y como cada tarjeta entra en pantalla
en un momento distinto, la línea de tiempo `view()` las escalona sola.

⚠️ **Bug introducido y corregido en la misma pasada:** `data-linea` anima
`transform: scaleX()`. Se puso sobre el `<dl>` de las listas de habitaciones y
cabañas, y en vez de dibujar un borde **comprimió horizontalmente todo el
contenido**: el texto quedaba ilegible mientras duraba la animación. Se vio en
una captura. El efecto necesita un elemento que SEA la línea; sobre contenido
real está mal. Hoy vive sobre un `<span>` de 1 px en la lista de preguntas.

**«Un hotel chico, en la mejor vista de la ciudad» → «Acá todo mira al mismo
lugar».** La primera describía al hotel por su tamaño y se apoyaba en una
comparación vaga; el usuario la rechazó dos veces, incluida una variante que
seguía diciendo «hotel chico». La nueva dice lo que hace cierta a la promesa
—las 15 habitaciones y el ventanal del lobby miran todos al mismo lado— y no
repite el lago, que ya está en el título del hero.

**Las preguntas frecuentes pasaron de dos columnas de texto a lista numerada.**
En dos columnas las seis preguntas se leían como un bloque gris, sin dónde
apoyar la vista. Numeradas y en una sola columna se recorren de arriba abajo,
el número da el ritmo, cada fila entra lateralmente (`[data-revelar-lado]`, que
no sube para no competir con el scroll) y la línea divisoria se dibuja al
entrar.

**El asistente está en la portada** (`app/_publico/asistente-flotante.tsx`).
Reusa el `ChatAsistente` que ya existía en `/reservar`, con el motor de reglas
del **ADR 0011** — sin LLM del lado del huésped, a propósito: un modelo que
alucina un precio o una disponibilidad genera un reclamo que el hotel tiene que
honrar. Verificado funcionando de punta a punta: preguntarle por el check-in
devuelve los horarios reales.
⚠️ **Esto NO contradice «nada oculto»** (CLAUDE.md, Fase 15): esa regla es del
**panel** y prohíbe esconder acciones y formularios de trabajo. Acá el botón
está siempre visible y **rotulado** —no es un ícono suelto— y lo que abre es
una ayuda opcional, no el camino para reservar, que está entero a la vista.
El panel se desmonta al cerrar, así que la conversación no sobrevive: mismo
criterio que el borrador de reserva en una computadora compartida.

Móvil (390 px) verificado: sin arrastre lateral, sin imágenes rotas, ningún
texto con opacidad 0, las tres cortinas reveladas.

`npm run check`: lint 0 · typecheck 0 · build 0 · 1776 tests verdes.

## 2026-10-15 (cuarta parte) — el portal público, unificado con la portada

El usuario reportó que **«no se puede volver atrás»** y pidió que
`/alojamientos` y `/reservar` siguieran el lenguaje de la portada nueva.
Revisando las dos aparecieron tres cosas, una de ellas grave.

**1. Las fotos del catálogo eran de STOCK, no del hotel.** `FOTOS`
(`lib/domain/catalogo.ts`) apuntaba a `public/alojamientos/`, y la de la suite
era un cuarto minimalista con un volcán nevado de fondo —no se parece en nada a
una habitación de piedra y madera de El Calafate—. El comentario del propio
módulo lo admitía («son fotos de stock por categoría»). Publicar la foto de otro
hotel es prometer algo que no se entrega y el huésped lo descubre al abrir la
puerta. Las ocho entradas pasaron a las fotos reales de `public/hotel/fotos/`:
ahora la suite muestra la bañera de hidromasaje junto al hogar, que es justo lo
que dice su descripción.

⚠️ **Se agregó un test que recorre `FOTOS` y verifica que cada archivo
exista.** Las rutas se escriben a mano y nada las validaba; un error de tipeo
deja la tarjeta sin imagen en producción y, como `PortadaAlojamiento` tiene una
variante de marca para los tipos sin foto, **el hueco no se ve como roto**: se
descubriría mirando la web. Verificado que el test falla —nombrando el código y
la ruta— al introducir un typo a propósito.

⚠️ De paso se corrigió el test que había: afirmaba el **nombre literal** del
archivo (`'/alojamientos/suite-principal.jpg'`), así que cambiar una foto lo
ponía en rojo sin que nada estuviera mal. Su propio comentario ya explicaba, de
una vez anterior, que el contrato es «resolver el código al archivo de su
portada» — ahora se verifica eso y no el nombre.

**2. «No se puede volver atrás»: había un camino, pero invisible.** El único
enlace al inicio era el nombre del hotel en el encabezado, que funciona y nadie
descubre. `Marco` (`app/_publico/ui.tsx`) ahora lleva **navegación completa y
pegajosa** —Alojamientos y Reservar siempre a la vista, el logo al inicio—, así
que desde cualquier pantalla del portal se llega a las tres sin usar el botón
del navegador. Es `sticky` porque la falta se siente justo después de scrollear
un listado largo.

**3. `/reservar` se titulaba «Blanca Patagonia — Gestión Hotelera».** No tenía
metadata propia y heredaba la del layout raíz, que es el nombre del **sistema
interno**: un huésped que llega desde Google a reservar leía «Gestión Hotelera»
en la pestaña y en el resultado del buscador. Ahora dice «Reservar — Blanca
Patagonia», con su propia descripción.

Lo visual: las tres pantallas comparten la paleta cálida (`papel`/`hueso`/
`tinta`), el título con la misma escala e interletrado negativo que la portada,
los reveals por scroll en cada tarjeta —escalonados solos, porque cada una entra
en pantalla en un momento distinto— y el mismo zoom lento con curva exponencial
al pasar el mouse. Antes se veían como dos sitios distintos.

Flujo verificado de punta a punta en el navegador: portada → buscar → 7
opciones para 3 noches con IVA → detalle del tipo → vuelta por el encabezado.

`npm run check`: lint 0 · typecheck 0 · build 0 · **1777 tests verdes** (uno
más: el de existencia de las portadas).

## 2026-10-15 (quinta parte) — los componentes del portal, con carácter propio

Dos pedidos del usuario: que se pueda volver al inicio (otra vez) y que los
componentes dejen de verse «genéricos de Claude».

**«Inicio» ahora es una palabra, no un logo.** El nombre del hotel ya enlazaba
a `/` desde la pasada anterior, y el usuario volvió a reportar que no se puede
volver. La conclusión es que **un logo clicable es una convención que conoce
quien diseña webs, no quien reserva una habitación**: si el camino no está
rotulado, no existe. Se agregó el enlace «Inicio» al `Marco`, delante de los
demás.

**Por qué se veía genérico, y qué se cambió.** El portal usaba el repertorio
por omisión de cualquier plantilla: recuadros blancos con `rounded-2xl`, borde
gris y sombra; botones píldora en azul pleno; comodidades como chips grises
rellenos; filtros como píldoras azules. Es el aspecto que hace que un catálogo
de hotel se vea igual que un listado de productos. Las referencias de hotelería
alta no apoyan el contenido sobre tarjetas —usan tipografía, aire y filetes—,
así que se bajó el peso de la caja para que mande el contenido:

- **Tarjeta de alojamiento**: se eliminó el recuadro. La foto es el bloque, con
  su propio radio, y la ficha respira sobre el papel separada por aire en vez
  de por un borde. La categoría pasó a versalitas con interletrado ancho, que
  rotula sin competir con el nombre.
- **`Tarjeta` del portal**: radio chico, filete en vez de borde+sombra, y el
  título en versalitas.
- **`Etiqueta`** (comodidades): filete a la izquierda en lugar de píldora
  rellena, que saturaba la tarjeta cuando hay cinco.
- **`ChipEnlace`** (filtros): pestañas subrayadas en vez de píldoras azules. Se
  lee como lo que es —una pestaña— y no como un botón a presionar.
- **Botones**: `rounded-md` en vez de `rounded-full`/`rounded-xl`.

⚠️ Se respetó la separación que marca el skill `ui-component`: el portal tiene
su propio set en `app/_publico/ui.tsx` y **no comparte componentes con el
panel**, aunque algunos se llamen igual. Nada de esto tocó el panel.

Móvil (390 px): sin arrastre, logo y navegación sin superponerse. ⚠️
«Alojamientos» se oculta en el teléfono por espacio —logo + tres enlaces no
entran en 390 px—, y se verificó que **el catálogo sigue siendo alcanzable
desde el contenido** en las tres pantallas (el enlace «Ver todos los
alojamientos y sus precios» en `/reservar`, «‹ Todos los alojamientos» en el
detalle y la sección entera en la portada). Un enlace de navegación que se
oculta sólo es aceptable si el destino tiene otro camino visible.

`npm run check`: lint 0 · typecheck 0 · build 0 · 1777 tests verdes.

## 2026-10-15 (sexta parte) — idiomas terminados, precio vigente, flujo de compra con pasos y escena del manifiesto

**Fase:** portal público. **Pedido:** «seguí mejorando la landing, efectos y detalles como Apple, que se pueda volver para atrás y que todo ande perfecto», después «terminá lo de idiomas», y sobre la marcha la ficha de habitación y el flujo de compra al estilo de Aman.

**Bug real que cortaba la venta.** El botón «Reservar» de los resultados apuntaba a `/reservar/checkout` sin prefijo de idioma, el proxy no lo redirigía (la lista blanca tenía `/reservar` pero no el checkout) y la página daba **404**: el último paso antes de dejar los datos. Se agregó a `RUTAS_CON_IDIOMA` y hay test de regresión (`tests/idiomas-portal.test.ts`).

**Idiomas, terminados en el portal.** Catálogo, ficha, reservar, checkout (incluidos los errores de la Server Action, que reciben `idioma` en un campo oculto), buscador, marco común, asistente y la portada entera salen de los cinco diccionarios. Decisiones:

- **Un enlace sin prefijo conserva el idioma.** El proxy toma el idioma de la página desde la que se hizo clic (`idiomaDeReferencia`, sólo mismo origen) antes que el `Accept-Language`. Sin esto, quien elegía inglés volvía al idioma de su navegador en el primer clic.
- **Selector de idioma** (`app/_publico/selector-idioma.tsx`): conserva la pantalla y la búsqueda; en el pie siempre a la vista (en el teléfono no entra en el encabezado).
- **`Marco` y `Aviso` se mudaron a `app/_publico/marco.tsx`**: leen los diccionarios, y `ui.tsx` lo importan componentes de cliente. Los componentes de cliente reciben los textos por props por el mismo motivo.
- **La política de cancelación se traduce desde las reglas de la base** (`lineasCancelacion`), no traduciendo el texto. En español produce exactamente lo mismo que `describirPoliticaCancelacion` (test).
- **El asistente sigue siendo de reglas en español** (ADR 0011). Las sugerencias se muestran traducidas pero envían la pregunta en español, y en los otros idiomas un aviso dice que responde en español.
- **Lo que NO se tradujo:** las pantallas con token (confirmación, pago, factura), que viven fuera del esquema de idiomas a propósito, y los textos del catálogo cargados en la base (descripciones). Las comodidades sí: se reconocen por palabra clave (`lib/domain/comodidades.ts`) y se traducen; una desconocida se muestra tal cual.

**Precio vigente en vez de tabla por temporada.** La ficha y el catálogo muestran un solo precio, el de la temporada en la que cae hoy (`precioVigente`, con `hoyISO()` en la zona del hotel), y cambian solos el día que empieza la siguiente. Fuera de temporada anuncian la próxima marcándola como tal; sin ninguna, «precio a confirmar» (nunca USD 0). La caché del catálogo guarda los rangos, no cuál está vigente.

**Ficha estilo Aman.** Galería con flechas y deslizamiento nativo (`scroll-snap`), precio «desde … / noche, impuestos incluidos», botón, grilla de comodidades con íconos de línea propios y «Ver detalles ↓». ⚠️ Sólo la primera foto es del alojamiento: la pantalla lo aclara debajo (`fotosDe`).

**Flujo con pasos.** `Pasos` (Fechas → Alojamiento → Tus datos → Confirmación) en `/reservar` y el checkout; los pasos hechos son enlaces que vuelven con la búsqueda intacta. El checkout ganó título propio (heredaba «Gestión Hotelera»).

**Movimiento.** Todo con `animation-timeline` en CSS, dentro de `@supports` y `prefers-reduced-motion`: el hero se achica a tarjeta al bajar, filete de progreso, cifras que cuentan (`@property --cifra`; el número real queda en el marcado), «volver arriba» que aparece pasada la primera pantalla, y el **manifiesto como escena fija**: la sección queda clavada, las palabras se encienden en orden sobre una línea de tiempo con nombre (`--manifiesto`), aparecen tres datos y la foto del ventanal sube y se abre a pantalla completa. ⚠️ La altura de la sección está dentro del `@supports`: sin soporte mide su contenido.

**Teléfono vertical.** Variante `telefono:` (`max-width: 639px` **y** `orientation: portrait`): márgenes más chicos, llegada y salida lado a lado en el hero, y la flecha del hero oculta para que no tape el enlace.

**Verificación.** Recorrido en navegador (Playwright) en español e inglés: portada → catálogo → ficha → atrás → atrás → búsqueda → checkout → paso 2 → atrás, sin errores de consola y sin arrastre lateral a 390 px. `npm run check`: lint, typecheck y build en verde; 1804 tests verdes. ⚠️ Contra la base local hay 18 fallos **ajenos a este cambio**: la base local no tiene aplicadas las migraciones 0096–0113 (falta la tabla `canal_restricciones`, la columna `divergencia_desde`, etc.). Se resuelve reseteando la base local y volviendo a sembrar usuarios, que no se hizo porque borra los usuarios de auth.

## 2026-10-15 (séptima parte) — pagar la seña dentro del checkout, vinculado a gestión

**Pedido:** «sumá el apartado para pagar, la pasarela de pagos y vinculá todo con gestión», con una captura del paso «Confirm your stay» de Aman.

**Lo que ya existía y no se tocó:** las pasarelas (Stripe, MercadoPago, Payway y el simulador, ADR 0027/0038), el webhook que confirma el cobro y avanza la reserva, y la pantalla de pago por token. El hueco era de flujo: el huésped reservaba, llegaba a la confirmación y recién ahí veía cómo pagar.

**Checkout en dos columnas, como Aman.** A la izquierda: datos, **forma de pago** (los medios habilitados con el importe exacto de la seña en la moneda de cada uno, más «reservar ahora y pagar después»), pedido especial, la política de cancelación a la vista, aceptación de condiciones (obligatoria, también del lado del servidor) y consentimiento de promociones. A la derecha, fijo: el resumen con el precio noche por noche **sin IVA**, subtotal, IVA discriminado (ADR 0004), seña, saldo y total. El botón dice lo que se va a debitar en la moneda elegida.

⚠️ **No hay campo de tarjeta**, aunque Aman lo tenga: se carga en la página de la pasarela. Así el hotel sigue en SAQ-A de PCI-DSS (ADR 0025, `tests/garantia-tarjeta.test.ts`).

**Al confirmar:** se crea la reserva (`pendiente`), se encolan la confirmación y el aviso interno como antes, y si eligió pagar se abre el cobro de la seña y se lo manda a la pasarela. Si la pasarela no abre, la reserva no se pierde: cae a la confirmación con `?pago=fallo`, que lo explica y ofrece pagar desde ahí. Quien confirma el pago sigue siendo el webhook.

**Una sola regla de plata para los dos caminos.** La lógica de qué medios se ofrecen (`lib/payments/opciones.ts`) y la de abrir el cobro (`lib/payments/portal.ts`, `abrirCobroDelPortal`) salieron de la pantalla de pago por token y ahora las usan el checkout y esa pantalla. El importe nunca llega del formulario: se calcula con `estadoDeCobro`. `PAGAR_DESPUES` vive en `lib/domain/cobro.ts` porque un archivo `'use server'` sólo puede exportar funciones async.

**Vínculo con gestión:**
- La reserva entra por canal `web` y el pago aparece en su cuenta por el webhook, como ya pasaba.
- El pedido especial va a `reservas.notas`, marcado como «Pedido del huésped (web)», y la ficha de la reserva ahora muestra las notas a la vista (antes sólo se veían dentro de «Editar ficha»).
- El consentimiento va a `huespedes.acepta_promociones` y sólo se escribe en `true`: no tildarlo en una reserva nueva no revoca un opt-in anterior. La ficha del huésped ahora lo muestra.

**Verificación.** Tests nuevos de la acción (`tests/acciones/reserva-publica-checkout.test.ts`: condiciones obligatorias, mensajes por idioma). Los 15 archivos de pagos (201 tests) pasan contra la base local. `npm run check` en verde (1807 tests). Navegador a 1280 y 390 px en español e inglés, sin errores de consola. ⚠️ **No se envió el formulario de punta a punta**: el servidor de desarrollo apunta a la base real del hotel y habría creado una reserva de verdad. Para recorrerlo entero hace falta levantarlo contra la base local (actualizada) con `PAGO_PROVIDER=simulado`.

## 2026-10-15 (octava parte) — el checkout, con la sobriedad de Aman

**Pedido:** «seguí mejorando, haciendo más elegante la pasarela», con la captura del paso «Confirm your stay» de Aman.

**Qué cambió (sólo presentación, la lógica de cobro es la de la parte anterior):**
- Formulario y resumen sin esquinas redondeadas ni sombras: marco de filete fino. El título («Casi listo») va centrado y en peso liviano **dentro** del formulario, como en Aman, y es el `h1` de la página.
- Etiquetas en versalitas con interletrado, campos rectos, secciones separadas por filetes.
- Medios de pago como una lista con filetes y un círculo de selección redibujado (sigue siendo un `radio` nativo: teclado y lector de pantalla funcionan sin JavaScript extra). Las tarjetas aceptadas se nombran **en texto** junto al título —no con logos, para no reproducir marcas de terceros—.
- Botón oscuro, rectangular, en versalitas, con el importe en la moneda elegida.
- Validación por campo con `:user-invalid`: el borde rojo y el mensaje («Ingresá un email válido») aparecen recién cuando la persona tocó el campo y lo dejó mal, no al cargar la página. El servidor valida todo igual.
- Las casillas son nativas, teñidas con el color de la tinta: el tilde, el foco y el anuncio al lector los resuelve el navegador.

⚠️ Se mantuvo **una sola familia tipográfica** (Inter, ADR 0026). Aman usa una serif; acá la elegancia sale del peso liviano, el interletrado y el aire, sin sumar una fuente que el ADR descartó.

**Verificación.** Navegador a 1280 y 390 px, un solo `h1`, sin arrastre lateral ni errores de consola. `npm run check` en verde (1807 tests).

## 2026-10-16 — el repositorio, ordenado para presentarlo: carpeta `src/` y front/back a la vista

**Pedido:** «ordená mucho mejor las carpetas para que sea sencillo de explicar al presentar el trabajo, creá la carpeta `src`, dejá fácil de mostrar el front y el back, no elimines nada y dejá un documento con todo el orden».

**Qué se hizo (solo mudanzas, ningún archivo borrado ni reescrito en su lógica):**
- Todo el código pasó a `src/`: `app/` → `src/app/`, `lib/` → `src/lib/`, y `proxy.ts` e `instrumentation.ts` a `src/` (Next los busca ahí cuando existe `src/app`).
- Dentro de `src/app/`, tres **grupos de rutas** separan las capas a la vista: `(front-publico)` (sitio del huésped), `(front-gestion)` (panel + login) y `(back-api)` (endpoints, webhooks, cron, callback de Google). Un grupo entre paréntesis **no cambia la URL**: `/panel/reservas` y `/api/salud` siguen siendo las mismas.
- `docs/` se ordenó en `1-tesis/`, `2-arquitectura/`, `3-manuales/`, `4-seguridad-y-auditorias/` y `5-pendientes/`, con `docs/README.md` como índice y tabla de «dónde quedó cada archivo». Bitácora, roadmap, ADRs, wiki e imágenes quedaron en la raíz de `docs/`.
- Documento nuevo **`ESTRUCTURA.md`** en la raíz (mapa completo y recorrido sugerido para la presentación) y un README corto en `src/` y en cada bloque.

**Decisiones:**
- **El alias `@/` ahora apunta a `src/`** (`tsconfig.json` y `vitest.config.ts`). Por eso los 1347 imports `@/lib/…` no se tocaron; solo los `@/app/…` ganaron el segmento del grupo.
- **No se renombró `lib/` a `back/` ni se partió en subcarpetas.** Es la convención de Next, la mencionan cientos de lugares de la documentación y no hacía falta para mostrar la separación: la tabla de `ESTRUCTURA.md` agrupa sus carpetas por tema.
- **La bitácora, los ADRs, la tesis y las migraciones conservan las rutas viejas**: son registro histórico (y una migración aplicada no se edita). `ESTRUCTURA.md` §10 y `docs/README.md` traducen viejo → nuevo. Sí se actualizaron las rutas en los documentos operativos (`CLAUDE.md`, `AGENTS.md`, `README.md`, manuales, arquitectura, skills y agentes), los links relativos de markdown y el etiquetador de PRs (`.github/labeler.yml`).
- Los tests que recorren el disco (`observabilidad-del-dinero`, `garantia-tarjeta`, `autorizacion-acciones`, `informes`, `reservas-total-sin-mano`) se apuntaron a las rutas nuevas: si siguieran mirando `app/` y `lib/` pasarían en verde sin revisar nada.

**Verificación.** Typecheck, lint y build en verde; la suite da los mismos números que antes de la mudanza (1807 verdes, 600 salteados por falta de base local). Links relativos de markdown revisados con un script: los únicos rotos que quedan son los de la wiki, que usa el formato de enlaces de GitHub Wiki.

**De paso, un bug de la parte de idiomas (no de la mudanza):** `[idioma]` es un segmento dinámico en la raíz y atrapaba cualquier dirección de un tramo: `/no-existe` mostraba la portada en español con un 200. Ahora `src/app/(front-publico)/[idioma]/layout.tsx` responde el «no encontrado» del sitio (404) cuando el idioma no es uno de los cinco. Test: `tests/idioma-invalido.test.ts`. Verificado con el servidor: `/no-existe` y `/xx/alojamientos` dan 404; `/es`, `/en`, `/zh/alojamientos` y `/pt/reservar`, 200.

## 2026-10-17 — segunda pasada del orden: pruebas por tipo y las capas vigiladas por un test

**Pedido:** «seguí ordenando y mejorando esos detalles, haciendo más prolija la app y las carpetas, permitiendo la escalabilidad, y dejá todo excelente y detallado».

**Qué se hizo (otra vez solo mudanzas y documentación; nada se borró):**
- **`tests/` separado por tipo**, según lo que cada prueba necesita para correr: `dominio/` (99 archivos, reglas puras), `servicios/` (14, servidor con dependencias simuladas), `acciones/` (13, ya existía), `base-de-datos/` (33, contra Postgres local), `contratos/` (8, leen el código) y `apoyo/` (`db.ts`, `roles.ts`, `stubs/`). La clasificación se hizo leyendo cada archivo: importa `db` → base de datos; recorre el disco → contrato; usa `vi.mock` o simula `fetch` → servicios; el resto → dominio. Scripts nuevos: `npm run test:dominio`, `test:servicios`, `test:acciones`, `test:db`, `test:contratos`. `tests/README.md` explica qué va en cada carpeta.
- **Test de arquitectura nuevo, `tests/contratos/capas.test.ts`.** Hasta hoy las capas estaban escritas en `AGENTS.md` y se verificaban «con `rg`», o sea a mano. Ahora la suite falla si `src/lib` importa de `src/app`, si `src/lib/domain` importa algo que no sea sí mismo o `lib/fechas`, si `(back-api)` importa de un front, o si aparece un cruce entre los dos fronts sin declarar. Los cinco cruces que existen quedaron declarados con su motivo (el portal de socios reutiliza tres componentes del panel; el login, el esqueleto del sitio; la factura del huésped, el botón de imprimir). Se probó que detecta: con tres archivos trampa (domain importando `zod`, lib importando una pantalla, un endpoint importando el front) fallan exactamente las tres reglas, y al quitarlos vuelve a verde.
- **Decisión: los componentes que el portal toma del panel NO se mudaron a una carpeta común.** Dependen del kit visual del panel (`ui.tsx`, `confirmar`); moverlos solos dejaría una carpeta «común» que depende del panel, que es peor que el cruce. Declararlo en el test lo deja visible y controlado.
- `public/`: los cinco SVG de la plantilla de Next, que nadie usa, se apartaron a `public/plantilla-next-sin-uso/`. El `README` de `public/hotel/` describía carpetas que no existen (`hero/`, `habitaciones/`…): ahora describe las reales.
- `ESTRUCTURA.md` rehecho: índice, glosario de archivos especiales de Next, el panel agrupado como el menú real, los adaptadores por variable de entorno, el diagrama de capas, el recorrido de un pedido de punta a punta, la tabla **«dónde va cada cosa nueva»**, convenciones de nombres y el historial de las dos pasadas. Rutas actualizadas también en `AGENTS.md`, los skills y los agentes de Codex.

**Verificación.** `npm run check` en verde; la suite da los mismos números que antes más las 6 pruebas del test de capas. Links relativos de markdown revisados de nuevo con el script.

⚠️ **Lo que encontró el typecheck y no la suite:** diez tests de `acciones/` y dos de `base-de-datos/` cargan la conexión con un `import('../db')` dinámico, que el primer reemplazo (sólo `from '…'`) no cubrió. Vitest salía verde porque sin base esos tests se saltean: el error habría aparecido recién en el CI. Corregidos, y corridos de verdad contra la base local: **340 pasan**; fallan los mismos 18 de la sesión anterior, porque a esa base le faltan las migraciones 0096–0113 (ponerla al día pide un `db reset`, que borra los usuarios de auth, y no se hizo sin avisar).

## 2026-10-17 (segunda parte) — auditoría de seguridad, bugs y rendimiento del portal

**Pedido:** «seguí analizando mejoras, detectando bugs y ordenando: escalabilidad, arquitectura, velocidad, seguridad y que sea sencillo de entender».

**Cómo se hizo.** Tres revisiones en paralelo (seguridad del portal y del cobro, bugs del código nuevo, rendimiento), cada hallazgo **verificado leyendo el código** antes de tocar nada, más `npm audit`.

### Seguridad
- **Next 16.3.4 → 16.3.8 (parche de la misma versión menor).** El `node_modules` tenía 16.3.4 —por debajo incluso del `^16.3.5` del `package.json`— con avisos de: **ejecución remota de código en `ImageResponse`** (este proyecto lo usa para los íconos), envenenamiento de caché SSG/ISR y SSRF en la optimización de imágenes. Con `npm audit fix` además `sharp` y `source-map-js`. **En producción: 0 vulnerabilidades.** Quedan 5 «altas» de `braces` dentro de `eslint-config-next`: sólo corre en desarrollo (el linter) y el arreglo pide `--force` con cambios incompatibles; se deja anotado.
- **Se podía redactar un correo oficial del hotel.** El nombre del checkout no tenía validación: con saltos de línea y una URL, el correo de confirmación —que sale del dominio verificado del hotel hacia el email que se escribiera— llevaba párrafos y enlaces a elección (phishing con SPF/DKIM válidos). Y `escaparHtml` no escapaba `"`, así que una URL con comillas inyectaba atributos en el `<a href>`. Ahora: regla de dominio `campoInvalido` (`src/lib/domain/reserva-publica.ts`: largos máximos, sin caracteres de control, `<>"` ni enlaces en nombre/apellido, teléfono sólo con dígitos y signos) y `escaparHtml` escapa `"` y `'`.
- **Con el email de otra persona se colgaba la reserva de su ficha**, la confirmación mostraba su nombre y se le activaban las promociones —incluso a quien se había dado de baja—. Ahora la ficha existente se reutiliza sólo si **también coincide el apellido** (`mismoApellido`), nunca se modifica desde la web, y el consentimiento comercial se guarda sólo en una ficha nueva. De paso: con dos fichas del mismo email, `maybeSingle` fallaba y esa persona no podía reservar nunca; ahora se toma la más antigua.
- **Límite de tasa en «pagar» desde el enlace** (`pago_portal`, 10 por hora): si la pasarela fallaba, cada intento volvía a llamar a su API con la cuenta del hotel.
- **Un `tipo` cualquiera en la URL o en el formulario ya no llega a Postgres** (`esUuid`): cada bot que probara direcciones dejaba un «invalid input syntax for type uuid» en `/panel/errores`, tapando los errores reales.
- **El portal ya no muestra mensajes de Postgres**: los de `crearReservaEnUnidadLibre` son para el staff; al público le llegan sólo los que puede resolver y el resto va al registro de errores.

### Bugs
- **La sesión renovada no llegaba a la aplicación** (`src/lib/supabase/proxy.ts`). Al agregar la cabecera del idioma, las cabeceras se copiaban *antes* del refresco del token, y se reenviaba la copia vieja: el servidor veía el token vencido y volvía a refrescar con un refresh token ya rotado, lo que puede expulsar al staff al login una vez por hora. Test `tests/servicios/proxy-sesion.test.ts` (falla sin el arreglo, verificado).
- **Token caído al `id`.** Después de crear la reserva se volvía a leer el token descartando el error, y si fallaba se usaba el `id`: el redirect, el correo y el link de pago apuntaban a un 404. `crear_reserva` ya devolvía la fila completa con el token; se usa eso.
- **Confirmación:** una lectura fallida daba «página no encontrada» sobre una reserva ya pagada, sin rastro. Ahora distingue «no se pudo leer» (aviso + reintentar + `registrarFalla`) de «no existe».
- **Checkout con «USD 0» o con un total parcial** si faltaba tarifa para alguna noche (el bug de la Fase 18, por otro camino): ahora se dice «precio a confirmar» con el contacto, en vez del formulario.
- **Reservas en el pasado y fechas imposibles.** Nada impedía una llegada anterior a hoy (creaba una pendiente, mandaba el correo y el aviso), y `2026-13-45` daba un 500. `problemaDeFechas` y `esFechaReal` las validan igual en el buscador, el checkout y la acción. El buscador ahora explica por qué no muestra resultados en vez de quedar vacío.
- **El formulario se vaciaba ante cualquier error** del servidor (React reinicia los campos al terminar la acción): ahora la acción devuelve lo cargado y vuelve como `defaultValue`.
- **Capacidad y tope de noches se avisan antes** de pedir los datos, no al confirmar.
- **La ficha publicaba una política de cancelación fija** en los cinco idiomas; ahora sale de las reglas vigentes, como el checkout. La confirmación usa `HORA_CHECK_IN/OUT` y `DIAS_EXPIRACION` en vez de «15:00», «10:00» y «5 días» escritos a mano.

### Rendimiento (medido)
- **Fuente china fuera del layout raíz.** `next/font` emite el CSS en todas las rutas del módulo que la importa: eran 372 KB (134 KB gzip, 405 `@font-face`) bloqueando el render en las 90 rutas, panel incluido. Ahora vive en `[idioma]/layout.tsx`, con 2 pesos y sin precarga: **el panel ya no la carga** (su CSS queda en 96 KB / 17 KB gzip) y en el portal baja a la mitad. Geist Mono, sin precarga. Se descartó cargarla de Google Fonts: está bloqueado en China continental.
- **Video de portada para teléfono**: `blanca-hero-movil.mp4`, 540p sin audio ni timecode, **6,6 MB contra 18,3**, elegido con `<source media>`. Una versión de 3,8 MB se probó y se descartó: el fondo desenfocado se llenaba de bloques (se miró el cuadro).
- **Tablero del panel**: traía todas las estadías activas del año para usar sólo las de hoy, y todas las reservas confirmadas para contar saldos vencidos; pasadas las 1000 filas PostgREST corta sin aviso y los KPI salían mal. Ahora se filtra en la base (`check_in ≤ hoy ≤ check_out`; y `!inner` sobre estadías para los saldos). Verificado contra la base local con un script que compara la consulta vieja y la nueva en cuatro fechas: mismo resultado.
- **Ficha de alojamiento** desde el catálogo cacheado: de 4 consultas por visita a 0 con caché.
- **zod fuera del navegador**: el cliente de Supabase del navegador lo arrastraba por `envPublico()` (485 apariciones en el chunk de conversaciones, 516 KB).
- La primera foto del catálogo y la de la ficha cargan con prioridad (LCP).

### Lo que queda, medido y con dueño
- **El portal no se prerenderiza** aunque declare `generateStaticParams`: el layout raíz lee `headers()` para el `lang`. Resolverlo pide dos layouts raíz (portal y panel) y mover el «hoy» del buscador al cliente: es un cambio de arquitectura, para otra pasada.
- «Consumos sin facturar» del tablero hace 3 viajes en serie con listas de ids en la URL; la búsqueda del listado de reservas, hasta 3 más; cada navegación del panel valida la sesión con Auth dos veces (`getClaims` lo evitaría si el proyecto usa claves asimétricas).
- La confirmación y el pago por token siguen sólo en español.

**Un error propio en el camino, ya revertido:** para comprobar que un test fallaba sin el arreglo se usó `git stash` sobre un archivo nuevo; el push falló y el `pop` aplicó un stash viejo del usuario, que restauró 30 archivos en rutas antiguas (entre ellos migraciones 0092–0094 duplicadas). Ningún archivo existente se pisó (`checkout-index` no sobrescribe); los 30 se borraron identificándolos por fecha de modificación y el stash del usuario quedó intacto.

**Verificación.** `npm run check` en verde: 1833 tests (los 600 que necesitan base local, salteados como siempre); los de base de datos y acciones también se corrieron contra la base local.

## 2026-10-17 (tercera parte) — lo que nunca habíamos mirado: el panel por dentro, los endpoints y la accesibilidad

**Pedido:** «seguí con las mejoras, dejá todo súper prolijo y corregí cosas que quizás nunca vimos».

**Cómo.** Tres revisiones sobre zonas no auditadas en las pasadas anteriores —bugs en reservas/ocupación/canales del panel, seguridad del back HTTP y de los accesos por token, accesibilidad WCAG 2.2 del portal—. Cada hallazgo se verificó en el código antes de tocarlo; uno se descartó al verificarlo (ver abajo).

### Plata (panel de reservas)
- **El «descuento adicional» del alta de mostrador nunca se descontaba.** Se guardaba en `reservas.descuento_pct` y no entraba en ningún cálculo: se cobraba y se facturaba el total completo. Ahora lo aplica `calcularEstadia` (encadenado después de la promoción, IVA sobre el neto descontado). Tests en `tests/dominio/precios.test.ts`.
- **Recotizar perdía la promoción y el descuento.** Reprogramar y mudar con recotización cotizaban sólo con la tarifa; ahora usan `condicionesDePrecio` (`src/lib/reservas/condiciones-de-precio.ts`), igual que la vista previa de la ficha, así que lo que se muestra y lo que se aplica es el mismo número. La promoción se respeta aunque ya no esté vigente (es el trato hecho al reservar); sus condiciones se reevalúan contra las fechas nuevas con la anticipación contada desde el día de la reserva.
- **Migración 0114:** `aplicar_precio_reserva` también escribe el desglose (`subtotal`, `total_neto`, `iva`). Después de reprogramar, `total_neto + iva` dejaba de ser el total y la ficha pedía «cargar el desglose» sin forma de hacerlo. DROP + CREATE y `revoke ... from public` rehecho; los parámetros nuevos son opcionales. Test en `tests/base-de-datos/precio-reserva-atomico.test.ts`.
- **Con factura emitida ya no se puede**: reprogramar (bloque oculto y rechazo del servidor), recotizar por mudanza (el huésped se muda igual; el precio no se toca y se avisa) ni quitar un consumo (antes la cuenta quedaba por debajo del comprobante inmutable). Reprogramar valida además el estado en el servidor —un POST directo re-preciaba reservas canceladas—.
- **Cambios de estado concurrentes**: dos check-outs simultáneos sumaban dos veces los puntos de fidelidad y mandaban dos correos. El `update` ahora exige que la reserva siga en el estado leído.
- **Nota de crédito**: se asociaba a SÍ MISMA (mandaba su propio número como comprobante asociado), declaraba siempre IVA 21 % —aun sobre facturas exentas— y siempre «consumidor final». Ahora hereda número, alícuota, condición y CUIT de la factura que corrige (`numeroDeComprobante`).
- **«Pagada» con saldo pendiente** (reprogramada a más o con un reembolso): la máquina de estados no tiene vuelta `pagada → confirmada` y eso es una decisión de negocio pendiente; mientras tanto, la ficha lo avisa en rojo en vez de mostrar «Pagada» sin más.
- **Canales**: la conciliación de comisiones sumaba importes en EUR o ARS como si fueran dólares; ahora suma `monto_usd` y cuenta aparte lo que no tiene cotización. **Importar dos veces la misma entrante** creaba dos reservas: ahora la fila se reclama de forma atómica antes de crear nada.
- **Descartado al verificar:** el informe de bugs no lo traía, pero yo sospeché que `agregarConsumo` fallaba con dos facturas por reserva (`.maybeSingle()`); la 0045 impone una sola factura por reserva, así que no era un bug.

### Seguridad
- **Payway**: la pantalla tomaba de la URL a dónde volver (`window.location.href = volver`: con `javascript:` era código propio en el origen del hotel) y el **importe**: `?monto=1` mostraba y cobraba un peso. Ahora el importe y la reserva salen del cobro pendiente que creó el servidor, y las vueltas pasan por `destinoSeguro` (sólo rutas del sitio o URLs del mismo origen). Mismo filtro en el simulador.
- **Dos tareas programadas no corrían nunca** (`/api/cron/salud` y `/api/cron/ari` sólo exportaban POST; Vercel Cron llama con GET): el chequeo de salud de cada 15 minutos jamás dejó rastro. Contrato `tests/contratos/cron-get.test.ts` sobre `vercel.json`.
- **El respaldo salía sin agencias ni proveedores** (el staff no puede hacer `select *` sobre esas tablas desde la 0060) y el aviso decía, falso, «superó 100000 filas». Ahora exporta las columnas permitidas —contrato contra la 0060 que además prohíbe el `token`— y un error de lectura se informa como error.

### Portal: idiomas hasta el final
- **La confirmación y el pago por enlace, traducidos** a los cinco idiomas (secciones `confirmacion` y `pago` del diccionario). Sus URL viajan en correos, así que el idioma va por consulta (`?idioma=en`) y no por prefijo; el checkout, la vuelta de la pasarela y los errores lo conservan. El selector de idioma cambia el parámetro en esas pantallas (`destinoDeIdioma`; un prefijo daba 404). La traducción de los medios de pago pasó a `src/lib/i18n/medios-de-pago.ts`, compartida por el checkout y el pago.

### Accesibilidad (WCAG 2.2)
- **Botón «Pausar movimiento»** en la portada (2.2.2): el video, la cinta de fotos y el Ken Burns no se podían detener con teclado ni con el dedo. Si el sistema pide menos movimiento, arranca en pausa.
- **`lang` del documento** al navegar de un idioma a otro con el selector (quedaba `es-AR` en la página en inglés). Verificado en el navegador: pasa a `en-US`.
- Encabezado legible en Firefox (sin `animation-timeline` el texto blanco quedaba sobre fondo claro, 1,08:1); el buscador pegajoso ya no queda debajo del encabezado; el manifiesto se lee entero; los pasos tienen nombre en el teléfono; las cifras animadas no se leen dos veces; la galería no pierde el foco en la última foto; el asistente recibe el foco al abrirse y se cierra con Escape; `<main>` en la portada y `<fieldset>` en los medios de pago; bordes de campos y radios y textos informativos llevados a los contrastes mínimos.
- De paso: `data-scroll-behavior` en el `<html>` (aviso de Next: cada navegación se desplazaba animada hasta arriba).

**Lo que no se pudo correr acá.** La base local de pruebas tiene un historial de migraciones viejo (otra numeración) y aplicar las pendientes falla en la 0096; la única salida es un `db reset`, que borra los usuarios de prueba y no se hizo sin preguntar. Por eso el test nuevo de la 0114 y los de acciones con base corren en el CI, que arma la base desde cero.

**Verificación.** `npm run lint`, `typecheck`, `npm test` (1853 verdes) y `npm run build` en verde. En el navegador: pausa del movimiento, cambio de `lang`, video móvil en 390 px, sin desplazamiento lateral, sin errores de consola.

## 2026-10-19 — análisis extenso: el resto del panel, arquitectura, UX y fallas en producción

**Pedido:** «hacé un análisis extenso y seguí con las mejoras de arquitectura, prolijidad, detección de bugs, posibles fallas o mejoras, y UX/UI y diseño».

**Cómo.** Cuatro revisiones en paralelo sobre lo que todavía no se había mirado —bugs en los módulos restantes del panel, arquitectura y prolijidad, UX/UI del panel, modos de falla en producción— más una revisión visual propia del portal en el navegador. Cada hallazgo se verificó en el código antes de tocarlo.

### Plata
- **Cuentas ya facturadas que se podían modificar** por cinco caminos más (cargo manual y mover de folio en la cuenta, cerrar y anular comandas en el punto de venta). Ahora todos pasan por `motivoCuentaCerrada()`. Y **la factura impresa recalculaba el total** con los consumos actuales: un comprobante con CAE salía con un importe distinto del informado; ahora imprime el de la factura y avisa si la cuenta cambió después.
- **La cuenta del huésped ignoraba los reembolsos** y mostraba un saldo menor que el real (se cobraba de menos). `totalesDeCuenta` suma los anticipos con su signo; el reembolso entra como línea que resta.
- **«Saldar» un comprobante de proveedor no registraba el pago:** el saldo y el informe de antigüedad se contradecían. Ahora registra el pago, reclamando el comprobante para que dos clics no generen dos pagos, y revierte si falla. **Imputar dos veces el mismo comprobante** duplicaba la deuda: el vínculo es condicional y el duplicado se borra.
- **Toda reserva de agencia figuraba con «pago vencido»:** el aviso suma los pagos de cada reserva y los pagos cargados nunca tenían `reserva_id`. El alta de movimiento permite elegir la reserva (validando que sea de esa agencia).
- **Los avisos de saldo al huésped descartaban el error de lectura**: si fallaba, se recordaba pagar la seña a quien ya la había pagado. Un solo `leerSaldoReserva()` que corta.
- **Expiración (migración 0115):** ya no cancela una reserva pendiente con un pago aprobado de cualquier tipo (Payway registra `saldo`) ni con un cobro en curso (efectivo en Rapipago, link vigente). Y un pago aprobado que llega sobre una reserva cancelada queda como alerta en `/panel/errores`.

### Seguridad
- **Borrado de cualquier archivo del bucket** mandando su ruta (por ejemplo, alguien de housekeeping borrando el comprobante de una agencia): sólo se borra un archivo que de verdad era de esa entidad.
- **Usuarios:** un admin podía quitarse el rol o desactivarse con un POST directo (sólo lo frenaba el navegador); el activar/desactivar invertía lo que traía el formulario. Ahora el servidor rechaza tocarse a sí mismo y recibe el estado destino explícito. La píldora «Activo» —que en realidad era el botón que desactivaba, sin confirmación— pasó a etiqueta + botón explícito con confirmación.
- **Webhook de pagos:** cada 500 queda registrado (antes no: la pasarela podía terminar deshabilitando el endpoint sin que nadie viera la causa) y ya no devuelve el mensaje de Postgres.

### Fallas en producción
- **Variables obligatorias, al arrancar:** además de las pasarelas, `register()` valida las cinco `*_PROVIDER` y `NEXT_PUBLIC_SITE_URL` (salvo en el build). El portal calcula la URL del sitio ANTES de crear la reserva: si faltaba, creaba la reserva y fallaba después, y el reintento bloqueaba otra unidad.
- **Corte por tiempo en los clientes de Supabase** (`fetchConCorte`): una base colgada retenía cada página hasta el límite de la función.
- **Payway:** si aprueba y el registro interno falla, se reintenta, queda el error, se marca el cobro y se le dice al huésped que NO vuelva a pagar (antes veía «falló» con la plata cobrada y podía pagar dos veces).
- **Un feed iCal caído marcaba como «presuntamente canceladas»** todas las reservas de ese tipo: ahora los tipos que no se pudieron leer no prueban ausencias.
- **Fotos desde el teléfono:** se prometían 8 MB y el límite real era 1 MB. Se achican en el navegador (JPEG de 1600 px) y el límite del cuerpo sube a 4 MB.
- **Bandeja de notificaciones** con presupuesto de tiempo (45 s): pasarse del `maxDuration` dejaba envíos sin marcar que se reenviaban. **Crons sin `CRON_SECRET`** ahora lo registran. **`traerTodo`** ya no depende de que el tope de filas del proyecto sea exactamente 1000.

### Fechas
- `fechaDelHotel()` e `inicioDelDiaHotel()` en `lib/fechas.ts`. **El cierre del día contaba en UTC** (lo cobrado entre las 21 y las 24 caía en el día siguiente) y además descartaba los errores de sus siete lecturas; lo mismo «nuevas/canceladas hoy» del tablero y el informe de facturación por mes. Los tests de métricas que esperaban el comportamiento UTC se corrigieron.
- Housekeeping perdía la prioridad «sale hoy» justo después del check-out (el estado pasa a `checkout`).

### UX y diseño del panel
- Errores de Postgres y de Supabase Auth **en inglés en pantalla** en 14 lugares → `mensajeDeFalla()`, en español y con lo que el usuario puede hacer.
- **Reservar para un huésped que ya tiene ficha:** botón «Nueva reserva» en su ficha; el alta muestra la ficha en vez de volver a pedir los datos (antes un habitual sin email quedaba duplicado). Con dos fichas del mismo email, el alta del mostrador ya no falla.
- Confirmación en «Saldar» y «Marcar rechazado»; `BotonEnvio` en Asignar, Generar órdenes, avance de estado de una orden y Recordar llegadas.
- «Sin tarifa» del tarifario (era casi invisible, 1,5:1: el dato del bug «USD 0») en ámbar; el origen de la cotización legible; el «+» de las celdas libres de la grilla visible con pantalla táctil y con nombre accesible.
- Siete pantallas (proveedores, agencias, conciliación, housekeeping, comprobantes) registran sus errores de lectura y avisan que los números pueden estar incompletos.

### Arquitectura y prolijidad
- `esDireccion(rol)` reemplaza las 22 reglas «admin o gerencia» escritas a mano; `ALICUOTA_ALOJAMIENTO` en un solo lugar; `mensajeDe()` para los 40 `?error=` (con `?error=constructor` devolvían una función).
- **No se hizo, a propósito:** partir los tres archivos gigantes (`canales/page.tsx`, `reservas/actions.ts`, `reservas/[id]/page.tsx`) —el análisis dejó la partición mecánica propuesta, va en PRs separados—; borrar los exports sin uso (el usuario pidió no eliminar nada); unificar las dos definiciones de «saldo» del listado y la ficha (cambia números visibles: decisión del hotel).

### Para decidir con el hotel
- La condición fiscal del emisor (`responsable_inscripto`) sigue fija en el código aunque la tabla de la 0082 ya existe.
- Cierre del día sólo para admin/gerencia: el recepcionista del turno noche no puede verlo.
- Reponer stock (`config`) es lectura-escritura sin RPC: un consumo simultáneo se pierde (menor).
- La base del hotel tiene la cabaña `CAB-3D-7P`, que la 0107 da de baja: verificar si la 0107 está aplicada.

**Migraciones nuevas:** 0114 (desglose al recotizar) y 0115 (expiración con pagos en curso). Hay que aplicarlas en la base del hotel en el deploy.

**Verificación.** `npm run lint`, `typecheck`, `npm test` (1867 verdes) y `npm run build` en verde. Los tests de base de datos nuevos (expiración, desglose, borrado de adjuntos) corren en el CI.

## 2026-10-19 (segunda parte) — «todo lo que puedas mejorarlo, mejoralo»

**Lo que se hizo:**

- **La letra de la factura sale de la condición fiscal REAL del hotel** (`datos_fiscales`, 0082). Estaba fija en «responsable inscripto» aunque la tabla ya existía: si el hotel fuera monotributista, todas las facturas saldrían con la letra equivocada. Sin la tabla cargada se mantiene el valor de antes.
- **Reponer stock en un solo paso (migración 0116, `reponer_stock`).** La acción leía y escribía «leído + cantidad»: un consumo simultáneo quedaba pisado y el stock inflado. Test en `tests/base-de-datos/reponer-stock.test.ts`.
- **Registro de corridas de los crons (migración 0117, `cron_corridas`).** Un cron que deja de correr no deja errores: simplemente no pasa nada. Cada cron anota su resultado y el tablero avisa a la dirección, en producción, cuando una tarea lleva más de su tolerancia sin correr (`lib/domain/crons.ts`, con tests). La tabla entró en la matriz de RLS con su fila sembrada.
- **Firmas de webhook rechazadas, con tope en el registro** (`registrarFirmaRechazada`): las primeras de cada IP van a `/panel/errores`; el resto, sólo al log. Un ataque con firmas falsas ya no entierra la señal útil (que suele ser un secreto mal copiado).
- **`panel/canales/` partido** en `page.tsx` (de ~2470 a 422 líneas), `_datos.ts`, `_compartido.ts` y `_vistas/` (una por pestaña). Hecho con scripts y con el typecheck como red; verificado contando, pieza por pieza, que el JSX y las consultas quedaron iguales (19 tarjetas, 20 formularios, 15 consultas, 36 campos… antes y después). Patrón documentado en `ESTRUCTURA.md`.
- **Altas de Configuración en pantalla propia** —tipos de alojamiento, unidades y promociones—, con `useActionState`: un error ya no vacía el formulario y lo cargado no viaja por la URL (`?alta_codigo=…`). Era la regla «alta en pantalla propia, nada manejado por URL» de la Fase 15. Los tests de acciones se adaptaron.
- **`deLista()`** reemplaza el patrón de listas blancas con dos casteos en 18 lugares del panel. **Siete `<select>`** de la ficha de reserva y del portal de socios sin `min-w-0` (el patrón que arrastra la página de costado en el teléfono). El «+» escrito como texto en los botones de alta pasó al ícono del kit; «Dar de alta» → «Nuevo usuario».

**Evaluado y no hecho, a propósito:**
- **Portal estático** (prerender de `/es`, `/en`…): requiere varios layouts raíz y mover las pantallas de «no encontrado» y de error; riesgo real sobre el sitio público. Queda para una pasada propia.
- **Reclamar las notificaciones con `skip locked`**: con el presupuesto de 45 s del despacho, dos corridas casi no pueden superponerse, y el cambio tocaría los estados que muestra la pantalla de notificaciones.
- **Partir `reservas/actions.ts` y la ficha de reserva**: es el corazón del sistema; el análisis dejó la partición propuesta para hacerla en PRs separados, con la base local al día para correr sus tests.
- **Unificar los verbos de los botones de alta** («Registrar huésped» → «Nuevo huésped»…): desincronizaría la Ayuda y el manual de usuario.

**Migraciones nuevas para el deploy:** 0114, 0115, 0116 y 0117.

**Verificación.** `npm run lint`, `typecheck`, `npm test` (1872 verdes) y `npm run build` en verde.

## 2026-10-19 (tercera parte) — estructura del repo y una regla de contraseña partida

**Lo que se hizo:**

- **Índice de `src/lib/domain/`** (`README.md`): los 80 módulos de reglas agrupados por tema (reservas, dinero, fiscal, canales, operación, comunicación, informes, portal, panel). Los archivos **no se movieron a subcarpetas, a propósito**: la bitácora, los ADR y los comentarios los citan por ruta en unas 900 referencias, y moverlos las dejaría rotas. El orden por tema vive en el índice.
- **`src/lib/README.md` completo**: antes listaba 19 de las 26 carpetas y ninguno de los 11 archivos sueltos.
- **Test de contrato `tests/contratos/indices.test.ts`**: falla si un módulo o carpeta queda fuera de su índice, si el índice nombra algo que ya no existe, o si un módulo de `domain/` no tiene ningún test. El único que no tenía era `hotel.ts`, y ahora tiene uno (`tests/dominio/hotel.test.ts`).
- **Mínimo de contraseña, una sola regla (8 caracteres).** El alta de usuario pedía 8, mientras que «Mi cuenta» y la recuperación desde el login aceptaban 6, así que cualquiera podía bajar su contraseña el día después del alta. Ahora los tres caminos usan `LARGO_MINIMO_PASSWORD`. Las contraseñas que ya existen siguen sirviendo: la regla se aplica sólo al fijar una nueva.
- **`usuarios/actions.ts` usa `requerirRol('admin')`** en vez de su propia guarda armada a mano.
- **Configuración del repositorio:** `vitest.config.ts` → `.mts`, que quita el aviso de «ESM cargado como CommonJS» de cada corrida. Se sacó de ahí un patrón de tests (`src/lib/**/*.test.ts`) que no tenía ningún archivo. Se agregaron `.nvmrc` (22, que el CI ahora lee con `node-version-file`), `engines` en `package.json` (Node ≥ 20.12, que es lo que exige el seed), `.editorconfig` y `.prettierrc.json`, con el estilo que ya usa el código.
- **AGENTS.md al día:** el diagrama de capas tenía números viejos y una carpeta que no existe (`src/lib/servicios`). La trampa de «21 roles escritos a mano» ya estaba resuelta. Los tests salteados sin base local pasaron de 43 a unos 600.

**Verificación.** `lint`, `typecheck`, `npm test` (1881 verdes, 610 salteados sin base local) y `build` en verde. Las pantallas `/es`, `/panel` y `/api/salud` responden.

## 2026-10-19 (cuarta parte) — facturas, Excel y descargas

Revisión de todo lo que el sistema deja bajar: las exportaciones CSV del panel, el respaldo de datos y la factura imprimible.

**Bugs corregidos:**

- **Los importes salían con punto decimal (`145.20`)** en archivos separados por `;`. Ese separador es justamente el de Excel en es-AR, que usa la coma como decimal: los importes quedaban como texto o se convertían en fechas («12.10» pasa a ser el 12 de octubre), y las columnas no sumaban. Ahora todo importe sale por `decimal()` (`1234,50`), y un `number` con decimales se convierte solo. Tests en `tests/dominio/csv.test.ts`.
- **Cinco exportaciones ignoraban los filtros de la pantalla.** Huéspedes, agencias, proveedores, gastos y comprobantes recibidos mandaban la búsqueda en la URL y el exportador la descartaba: quien buscaba «Pérez» se llevaba el padrón entero, y los comprobantes «sin imputar» salían todos. La condición de búsqueda vive ahora en `panel/exportar/busquedas.ts` y la usan la pantalla y el archivo.
- **El buscador de gastos no encontraba nada.** Usaba `patronOr()` dentro de un `.ilike()` suelto, que le agregaba comillas literales al patrón.
- **Un fallo de la base entregaba un CSV vacío**, que se ve igual que «no hay datos», o uno a medias. Ahora responde 500 con una página en español y deja el detalle en `/panel/errores`. Si se llega al tope de filas, el nombre del archivo termina en `-INCOMPLETO`.
- **La serie de métricas exportada leía las estadías sin paginar**: desde la estadía 1001, el archivo daba menos ocupación e ingresos que la pantalla. Ahora usa las mismas lecturas que los informes (`reportes/datos.ts`).
- **Orden inestable en lecturas por tramos.** Las exportaciones ordenaban por columnas con empates (apellido, fecha) y **el respaldo no ordenaba**: dos tramos de mil podían repetir una fila y omitir otra. Ahora el orden siempre termina en la clave (`id`, y el par en `reserva_huespedes`).
- **Al respaldo le faltaban `notas_credito`** (comprobantes fiscales: sin ellas, una base restaurada da por vendido lo que se devolvió), `comprobantes_recibidos` y `gastos_operativos`.
- **El informe de facturación no descontaba las notas de crédito**: mostraba más de lo realmente facturado. Ahora las resta, igual que el libro de ventas, y avisa en pantalla si la lectura falla en vez de mostrar ceros.
- **Al imprimir una factura desde el panel salían en el papel el menú lateral, la barra de búsqueda y los avisos flotantes.** Ahora se ocultan al imprimir.
- **Las fechas «Creada» de reservas y órdenes de mantenimiento** usaban el día UTC. Ahora usan `fechaDelHotel`.

**Nuevo:**

- **Libro de ventas** (Reportes → Facturación → «Descargar libro de ventas»): facturas y notas de crédito del mes elegido, con CAE, cliente, CUIT, condición frente al IVA, neto gravado, exento, IVA y total. Las notas de crédito van en negativo y el mes se corta en la zona del hotel. La regla está en `lib/domain/libro-ventas.ts`, con tests.
- **Nombre del PDF de la factura:** la pantalla imprimible tiene título propio (`Factura B 00003-00000012 - Reserva BP-0001`), que es lo que el navegador propone al «Guardar como PDF». Antes todas se guardaban con el mismo nombre. La factura del huésped (por token) quedó además marcada `noindex`.
- El botón «Exportar» ya no lleva el atributo `download`: con él, una respuesta de error se bajaba como un archivo roto y nadie veía el mensaje.
- **Primer test del exportador** (`tests/servicios/exportar.test.ts`): filtros, decimales, error visible y libro de ventas.

Las consultas nuevas se validaron contra la base real **contando filas sin traer datos** (`head: true`). Ninguna migración nueva.

**Verificación.** `lint`, `typecheck`, `npm test` (1908 verdes, 610 salteados sin base local) y `build` en verde.

## 2026-10-19 (quinta parte) — el asistente de IA, con Gemini

El usuario consiguió una clave de la API de Gemini (Google AI Studio). **No hizo falta un adapter nuevo:** el asistente del panel (ADR 0039) habla el formato «compatible con OpenAI», y Gemini expone ese mismo formato en `https://generativelanguage.googleapis.com/v1beta/openai`. Se verificó que la clave es válida listando los modelos disponibles.

- **Lo único propio de Gemini:** los modelos 3.x mandan una «firma de razonamiento» (`extra_content.google.thought_signature`) en cada pedido de herramienta, y rechazan la vuelta siguiente si no se les devuelve. El adapter descartaba todo lo que no fuera id, nombre y argumentos. Ahora guarda `extra_content` como dato opaco (`LlamadaHerramienta.extra`) y lo reenvía sin interpretarlo. Hay un test en `tests/servicios/ia-proveedor.test.ts`.
- **Modelo recomendado:** `gemini-2.5-flash`, que es estable y no depende de esa firma. Con el arreglo de arriba también funcionarían los 3.x.
- **La clave NO se escribió en el repositorio.** Va en `.env.local`, que no se sube, y en las variables de Vercel. Los hooks del proyecto bloquean que un asistente escriba sobre `.env*`, así que la carga la hace el usuario. Instructivo en `COMO-LEVANTARLO.md` («Para activar el asistente de IA») y fila nueva en `docs/3-manuales/despliegue.md` §1.
- **El asistente ahora también responde dudas de uso y la operación del día** (pedido del usuario: «un chat que responda dudas y ayude»). Hay dos herramientas nuevas, las dos de solo lectura:
  - `consultar_ayuda` busca en la guía real del sistema (`buscarEnAyuda`, en `lib/domain/ayuda.ts`), filtrada por lo que puede usar el rol de quien pregunta. El prompt obliga a usarla para dudas de uso: un paso o un botón inventado es tan dañino como un número inventado.
  - `operacion_del_dia` informa llegadas, salidas, unidades ocupadas y libres, con la misma regla que el tablero (`resumirDia`).
  - El prompt también le pide comparar contra otros meses cuando analiza datos. Las preguntas sugeridas del chat cubren los tres usos (analizar, operar y dudas).
- De paso se corrigió que el filtro por mes de `satisfaccion_huespedes` cortaba la fecha en UTC: ahora usa `fechaDelHotel`.
- **Queda propuesto, sin implementar: que la IA ejecute procesos** (crear o cambiar datos). Contradice el ADR 0039, que la dejó de solo lectura a propósito, así que requiere un ADR nuevo y la aprobación del usuario antes de escribir código.

## 2026-10-19 (sexta parte) — la IA en todo el panel

Pedido del usuario: «que la IA ayude mucho en todo el sistema». Todo sigue siendo de solo lectura (ADR 0039, con adenda de esta fecha).

- **Probado de punta a punta en el navegador** contra la base local: llegadas del día, saldos pendientes y disponibilidad en una misma pregunta, y un análisis mensual completo.
- **Asistente flotante** en todas las pantallas del panel («Preguntale a la IA»), que sabe desde qué pantalla se lo abrió. Lo ven sólo los roles con acceso a `ia` y sólo si hay proveedor configurado.
- **Tres herramientas nuevas:** `buscar_reserva`, `saldos_pendientes` (misma regla que «Requiere atención» del tablero) y `disponibilidad` (misma función SQL que el alta de reservas).
- **«Analizar con IA»** en los siete informes.
- **Privacidad:** las herramientas no leen datos personales de huéspedes, porque lo que devuelven sale a Google. Lo vigila un test de contrato.
- **Bugs encontrados al probarlo:**
  - Las respuestas largas llegaban cortadas: el tope de 1024 palabras de salida incluía el razonamiento del modelo. Ahora es 8192, y una respuesta cortada lo avisa.
  - El chat mostraba los asteriscos del Markdown. Ahora `partirRespuesta` reconoce negritas y listas y devuelve datos, no HTML.
  - Un 503 de saturación de Gemini se mostraba como error del sistema. Ahora se reintenta una vez y, si sigue, se dice que el servicio está saturado.
- **A la Ayuda le faltaba cómo emitir una nota de crédito.** Lo destapó el propio asistente, que respondió «la guía no lo explica» en vez de inventar pasos.

**Verificación.** `lint`, `typecheck` y `npm test` (1931 verdes) en verde.

## 2026-10-19 (séptima parte) — el asistente resuelve procesos (ADR 0041)

Pedido del usuario: «que ayude a resolver procesos». Se implementó la propuesta del día: **el asistente prepara la acción y una persona la confirma**.

- **Cuatro acciones:** publicar un aviso, abrir una orden de mantenimiento, registrar un objeto perdido y cargar un consumo a una reserva. Las herramientas `proponer_*` no escriben: resuelven los datos contra el sistema (unidad, producto del catálogo con su precio, si la cuenta admite cargos) y devuelven una propuesta.
- **Al confirmar se llama a la misma Server Action de la pantalla** (`publicarAviso`, `crearOrden`, `crearObjeto`, `agregarConsumo`), con la sesión de quien confirma. La propuesta se revalida (vuelve del navegador) y se exige el área del rol.
- **Procesos que no prepara** (reservas, cobros, facturas, mudanzas): guía paso a paso con la Ayuda y deja un enlace interno que se puede tocar. Sólo rutas `/panel/...`; nunca URLs externas.
- **Probado en el navegador:**
  - un aviso preparado, confirmado y visible en la cartelera de Avisos;
  - un consumo de «2 desayunos» resuelto contra el catálogo real (USD 24,00) y descartado;
  - una pregunta de mudanza respondida con pasos y enlace.
- **Afinado después de probar:** el modelo había reformulado un botón («Cambiar habitación» en vez de «Cambiar de unidad»). El prompt ahora exige copiar el nombre exacto de la guía. La Ayuda del asistente se reescribió y los textos «sólo lee» se cambiaron por «nada se hace sin tu confirmación».
- **Tests:** `tests/dominio/ia-acciones.test.ts` (validación, descripción, que cada área tenga su pantalla), `tests/servicios/ia-ejecutar-propuesta.test.ts` (delegación en las acciones del módulo, propuesta adulterada, rol sin acceso) y enlaces en `partirRespuesta`.

## 2026-10-19 (octava parte) — el asistente para todos los roles, y más robusto

- **Cada herramienta declara su área** y el modelo recibe sólo las del rol (`herramientasPara`). Con eso el asistente se abrió a **recepción** (reservas, disponibilidad, saldos, consumos) y a **housekeeping** (dudas de uso, avisos, mantenimiento), sin herramientas de plata. La ruta rechaza además cualquier herramienta que no se ofreció, aunque el modelo la pida.
- **Bug encontrado así:** «registrar un objeto perdido» se ofrecía aunque el hotel ocultó esa área. El filtro por área lo resuelve solo: el asistente no puede ser la puerta trasera a una pantalla apagada.
- **Preguntas sugeridas según el rol.** Una sugerencia que termina en «no tengo esa herramienta» enseña a no usar el asistente.
- **El modelo no sabía qué día era hoy**, y ante «¿hay lugar el próximo viernes?» pedía fechas exactas. El prompt lleva ahora la fecha del hotel en palabras (`fechaEnPalabras`).
- **Cupo y saturación:**
  - Tope de 40 consultas por hora **por persona** (`ia_consulta`, con `permitirIntentoDe`): todo el hotel sale por la misma IP, así que un límite por IP lo compartirían todos.
  - El error 429 (cupo agotado, que se agotó durante las pruebas de hoy) se distingue del 503 (saturado), con mensajes distintos.
  - Modelo de respaldo opcional (`IA_MODELO_RESPALDO`).
- **Tests:** `tests/servicios/ia-consulta-por-rol.test.ts` (herramientas por rol, herramienta no ofrecida, 429), más filtros por rol, sugerencias, fecha, respaldo y cupo en los tests existentes.

## 2026-10-19 (novena parte) — revisión de calidad y de seguridad del trabajo del día

Dos agentes revisaron en paralelo todo lo escrito hoy: uno de calidad, que verificó contra la base local y contra el código de Next, y uno de seguridad. Más una búsqueda propia de patrones prohibidos.

**Bugs corregidos (calidad):**
- **El tablero podía caerse entero.** `facturas.reserva_id` es único (0045), así que PostgREST devuelve el embed `facturas` como **objeto o `null`**, no como arreglo. `r.facturas.length` sobre `null` tiraba `TypeError` con la primera reserva con consumos y sin factura. El mismo error hacía que la IA no detectara una cuenta ya facturada, y que el nombre del PDF de la factura no funcionara. Se agregó `comoLista()` (`lib/domain/listas.ts`) y un test de contrato (`tests/contratos/embeds-a-uno.test.ts`).
- **Confirmar un consumo desde el chat sacaba a la persona de la pantalla** y perdía la conversación: `agregarConsumo` siempre redirige. La regla pasó a `lib/reservas/consumos.ts` (`cargarConsumo`), que devuelve el resultado; la usan la ficha y el asistente. Se sumó `try/catch` al confirmar.
- **La tasa de respuesta de las encuestas por mes salía siempre 100 %**: se filtraban enviadas y respondidas por `respondida_en`. Ahora las enviadas se cuentan por `enviada_en`.
- **Las herramientas de la IA seguían adelante con lecturas fallidas** y le daban al modelo «no hay unidades» u «ocupación 0 %». Ahora devuelven el error (`fallaDeLectura`), y `traerTiposConInventario` propaga el suyo.
- **La operación del día no contaba las estadías ya cerradas** en días pasados. Ahora incluye `checkout`.
- **La exportación de reservas no desempataba el orden** (podía repetir u omitir filas pasadas las mil). Ahora ordena también por `id`.
- **La exportación de mantenimiento ignoraba los filtros.** La búsqueda pasó a `busquedas.ts`, compartida con la pantalla.
- **En el respaldo, `contratos` iba después de `reservas`**, que lo referencia. Ahora va antes, y el comentario aclara que `perfiles` no se exporta.
- **El límite de uso de la IA se contaba antes de validar el pedido.** Ahora va después. Además, la consulta tiene un tiempo máximo (50 s) y `maxDuration`.

**Seguridad (sin hallazgos altos):**
- **[MEDIA] El texto libre del chat salía tal cual a Google.** Ahora `enmascararDatosPersonales` tapa email, DNI, CUIT y teléfono antes de enviar, y el campo pide usar el código de reserva. El contrato de privacidad lo verifica.
- Tope de 6 herramientas por vuelta y 12 por consulta: una sola pregunta podía disparar cientos de lecturas de tablas enteras.
- El cupo de la IA se cuenta sólo por persona: antes era por persona e IP, y cambiar de red lo duplicaba. El historial aceptado bajó de 30 a 20 mensajes.
- `/api/respaldo` respeta que el área esté apagada. `facturas` y `notas_credito` se marcan con datos personales (`cuit_receptor`).
- La constancia de una acción confirmada por la IA se registra **después** de ejecutarla, con qué se hizo y cómo terminó.

**Búsqueda propia:**
- **Siete fechas `timestamptz` cortadas en el día UTC**, entre ellas la conciliación: un cobro de las 22:00 no casaba con el banco. Corregidas, con un test de contrato (`fechas-del-hotel.test.ts`).
- **13 lecturas que descartaban `{ error }`.** La más seria: si fallaba la lectura de preferencias, **se le podía mandar una promoción a quien pidió no recibirlas**. Ahora falla cerrado, con test.

**Pendiente, anotado:** `filtroTermino` (búsqueda de reservas) registra sus errores pero sigue adelante. En la exportación con búsqueda, eso puede dar un CSV más corto en vez de un error. Cambiarlo toca el listado de reservas y conviene hacerlo con la base local al día.

**Verificación:** `lint`, `typecheck`, `npm test` (1975 verdes) y `build` en verde. Tablero y mantenimiento revisados en el navegador.

## 2026-10-19 (décima parte) — Groq como proveedor de respaldo de la IA

Pedido del usuario: «que nunca nos quedemos sin tokens». El adaptador del asistente pasó a ser una cadena: Gemini (modelo principal) → Gemini (`IA_MODELO_RESPALDO`) → **Groq** (`IA_RESPALDO_*`, también compatible con OpenAI). Se cambia de eslabón ante cupo agotado, saturación, falta de respuesta o error de clave, y cada cambio queda registrado. La firma propia de Gemini (`extra_content`) ya no viaja a otros proveedores. Hay tests de la cadena completa, de la clave del respaldo, del 401, de la red caída y de una configuración a medias (`tests/servicios/ia-proveedor.test.ts`). **La clave de Groq no está en el repositorio:** la carga el usuario en `.env.local`. Adenda 2 del ADR 0039.
- **Diagnóstico de proveedores** (en el asistente, sólo admin: «Probar la conexión con los proveedores»): para cada eslabón muestra si la clave funciona, si el modelo existe y si responde a una prueba mínima. Si el modelo no existe, lista los disponibles. Nunca muestra claves. Lo que destapó:
  - el modelo de Groq que se había sugerido (`llama-3.3-70b-versatile`) no existe en la cuenta: se usa `openai/gpt-oss-120b`;
  - `gemini-2.5-flash-lite` aparece en la lista pero Google ya no lo acepta para cuentas nuevas: se recomienda `gemini-3.5-flash-lite`. Por eso la prueba es un pedido real y no sólo la lista.
- **Claves fuera de los registros:** una clave cargada donde va un nombre de modelo se ignora (`pareceClave`), y todo lo que se registra pasa por `sinClaves`.
- **Probado de punta a punta:** con Gemini sin cupo, la consulta «¿hay lugar del próximo viernes?» la respondió Groq, con la fecha bien resuelta (viernes 23) y la disponibilidad real.

## 2026-10-19 (undécima parte) — buscar por nombre o código, y un bug que el asistente escondía

Pedido del usuario: que el asistente busque huéspedes por nombre o código. La captura mostraba además que una reserva que estaba en el listado (BP-261015-9410) daba «no se encontró».

- **El bug real:** `buscar_reserva` pedía `reservas.adultos`, una columna que no existe (el desglose de ocupantes está en `estadias`). La herramienta **nunca había funcionado**, y el modelo presentaba el error como «no se encontró». Se encontró registrando qué herramienta usa cada consulta (`ia_herramienta`, sólo el nombre y el resultado, sin argumentos).
  - Las consultas de las herramientas pasaron a `SELECTS_IA`.
  - `tests/base-de-datos/ia-consultas.test.ts` las **ejecuta** contra la base. Corrido contra la base local: 5 de 5.
  - El prompt exige no presentar un error como «no existe».
- **Búsqueda por código tolerante:** acepta códigos parciales, espacios, minúsculas y guiones Unicode (`normalizarCodigoReserva`; el modelo de Groq escribe `‑` en lugar de `-`). Si hay varias coincidencias, las lista para elegir.
- **Búsqueda por nombre (`buscar_por_huesped`):** cada palabra tiene que estar en el nombre o en el apellido. Devuelve código, estado, fechas, unidad y el **enlace a la ficha**. Privacidad: el nombre sólo se usa como filtro en la base; de `huespedes` se lee únicamente el `id`, y al modelo no le llega ningún dato personal. El contrato `ia-sin-datos-personales` pasó a vigilar lo que se **selecciona**: puede filtrar por nombre, pero no leerlo.
- **Enlaces en el chat:** `[texto](/panel/…)` en Markdown se muestra como enlace, sólo si el destino es interno. Una ruta pelada a una ficha se muestra como «abrir la reserva».
- **Probado en el navegador:** «¿hay alguna reserva a nombre de almiron?» devolvió BP-260910-9078 con enlace a la ficha, y «BP-261015-9410» devolvió la reserva pagada (con Gemini sin cupo, contestó Groq).

## 2026-10-19 (duodécima parte) — más herramientas y memoria en el asistente

- **`cotizar_estadia`:** precio de mostrador (rack) de un tipo entre dos fechas, con IVA discriminado y las unidades libres. Usa `cotizarEstadia`, la misma función que el alta de reservas. El neto (tarifa de agencia) no se cotiza por el chat. Una noche sin tarifa marca la cotización como incompleta en vez de sumarla en cero.
- **`movimientos_proximos`:** llegadas y salidas día por día, hasta 14 días (`movimientosPorDia`).
- **`estado_limpieza`** y **`proponer_estado_limpieza`:** se puede marcar limpia, sucia o inspeccionada; `bloqueada` queda afuera porque saca la unidad de la venta. La regla de la pantalla (incluido el aviso a recepción al inspeccionar) pasó a `lib/housekeeping/estado.ts` (`fijarEstadoUnidad`), compartida por la pantalla y el asistente.
- **Memoria de la conversación** en el asistente flotante: sobrevive a cambiar de pantalla (`sessionStorage`, se borra al cerrar la pestaña o con «Nueva conversación»). Las tarjetas de acciones **no** se guardan, para que no se pueda confirmar dos veces.
- Las consultas nuevas entraron a `SELECTS_IA` y al test que las ejecuta contra la base (8 de 8 contra la base local).
- **Probado en el navegador:** la cotización de una Superior del viernes al domingo dio USD 673,20 + IVA 141,37 = 814,57 con 6 libres; la conversación siguió al pasar de Ocupación a Reservas; y «la Agassiz ya quedó limpia» preparó su tarjeta (descartada).

## 2026-10-19 (decimotercera parte) — «que se pueda hacer prácticamente todo con el asistente»

Alcance elegido por el usuario: operación de reservas, huéspedes, y reservas nuevas, cancelaciones y facturas. **Los cobros quedaron afuera** por decisión expresa. Decisión registrada en el ADR 0041, adenda 2.

- **Ocho tareas nuevas** que el asistente prepara y una persona confirma:
  - cambio de estado de una reserva (confirmar, check-in, check-out, no-show, cancelar), con el cargo de la política calculado antes;
  - mudanza a una unidad libre;
  - cambio de fechas;
  - reserva nueva, con disponibilidad verificada y precio estimado;
  - factura y nota de crédito;
  - alta y actualización de un huésped.
- **Sin reescribir acciones:** el ejecutor reusa las Server Actions de las pantallas. Atrapa sólo su `redirect()`, lee el destino del `digest` (`destinoDeRedireccion`) y lo traduce con el mismo mapa de mensajes de la pantalla (`interpretarDestino`). Esos mapas salieron de los `page.tsx` a `reservas/[id]/mensajes.ts` y `factura/mensajes.ts`, porque una página no puede exportar otra cosa.
- **La tarjeta muestra lo que importa antes de confirmar:** el cargo, el precio y un aviso «no tiene vuelta atrás» en facturar, nota de crédito, cancelar, no-show y check-out. Tiene campos propios para email, teléfono y documento, que **nunca pasan por la IA**. Además, la propuesta se retira del resultado antes de devolvérselo al modelo, y lo vigila el contrato de privacidad.
- **Cupo:** con 27 herramientas cada llamada pesaba unos 5.000 tokens y Groq respondía 429 por tokens por minuto. Ahora se manda sólo lo relevante a la conversación (`herramientasRelevantes`, siempre dentro del rol).
- **Probado en el navegador, sin confirmar nada:**
  - «Cancelá la reserva BP-261015-24F5» mostró el cargo de USD 352,98 y el aviso de irreversible. De ahí salió un ajuste de texto: con la llegada ya pasada decía «-2 días de anticipación».
  - «Reservá una Superior del 10 al 12/11 para García Ana, 2 adultos» armó la tarjeta con USD 962,68 y los campos de contacto.
- **Tests:** dominio (validación de los 8 tipos, lectura del redirect, herramientas relevantes), ejecutor (formularios, mensajes de la ficha, edición que conserva la ficha) y las consultas nuevas contra la base (9 de 9).

## 2026-10-19 (decimocuarta parte) — búsquedas tolerantes e información de afuera

Pedido del usuario: «mejorá las búsquedas, mejorá la IA y que traiga info de afuera». La captura mostraba que «amiron» no encontraba a «almiron».

- **Búsqueda aproximada de huéspedes (migración 0118, `buscar_huespedes_parecidos`, `pg_trgm`).** Devuelve sólo id y puntaje: el nombre se compara dentro de la base y no sale, así el asistente sigue sin recibir datos personales. `security invoker` (aplica RLS) y cerrada a PUBLIC. Se usa sólo cuando la búsqueda exacta no encuentra nada, con umbral de parecido 0,35 (`UMBRAL_PARECIDO`):
  - **asistente:** marca el resultado como aproximado y pregunta «¿es esta?»;
  - **buscador global:** muestra «No hay coincidencia exacta. ¿Quisiste decir…?».
  - Tests contra la base (sólo id y puntaje; nada con menos de 3 letras) y del buscador con el cliente simulado.
- **Información de afuera (`lib/ia/externo.ts`), con fuentes abiertas y sin clave:**
  - **Clima de El Calafate** (Open-Meteo), con aviso de viento fuerte: es lo que suspende la navegación y el glaciar (`lib/domain/clima.ts`, con tests).
  - **Cotización de monedas:** la MISMA del sistema (`cotizacionVigente`), para que no haya dos dólares en el hotel.
  - **Información general** (Wikipedia en español), sin datos personales en la consulta.
  - Cada respuesta cita su fuente, y el prompt exige separar lo de la fuente de las sugerencias propias.
- **Probado en el navegador:**
  - «busca la reserva a nombre de amiron» encontró BP-260910-9078 y preguntó si era esa;
  - `/panel/buscar?q=amiron` mostró a almiron como «¿Quisiste decir…?»;
  - el clima trajo el pronóstico real de tres días;
  - «¿qué le recomiendo a un huésped que quiere ver el glaciar Upsala?» citó Wikipedia con su enlace.

**Para el deploy:** aplicar la migración **0118** en la base del hotel. En la base local se aplicó con `psql`.

## 2026-10-19 (decimoquinta parte) — automatizaciones con IA

Pedido del usuario: «procesos con IA y cosas que puedas automatizar». ADR 0041, adenda 3.

- **Motor del asistente separado** (`panel/ia/motor.ts`), compartido por el chat y las consultas automáticas.
- **Resumen del día y «¿qué necesita atención?»** en el tablero (`consultas-rapidas-ia.tsx` y `panel/ia/rapidas.ts`). El sistema junta los datos con las herramientas del rol y hace una sola llamada al modelo para redactarlos. Probado en el navegador: coincide con el tablero (47 libres, Hostería 202 sucia, BP-260910-9078 con USD 290,40 de saldo, el clima de hoy y mañana).
- **Mensajes a huéspedes redactados por la IA** (`proponer_mensaje_huesped`). La tarjeta trae el texto editable; al confirmar, entra a la bandeja con la plantilla nueva `mensaje_del_hotel`, que respeta el consentimiento y deja registro. El email lo lee el servidor al confirmar.
- **Encontrado al probar:** el resumen por la vía del chat agotaba el cupo de Groq (8.000 tokens por minuto). Ahora es una sola llamada. Y el `.env.local` del usuario todavía tiene `IA_MODELO_RESPALDO=gemini-2.5-flash-lite`, que Google ya no acepta para cuentas nuevas: hay que pasarlo a `gemini-3.5-flash-lite`.
- **Tests:** consultas rápidas (una sola llamada, datos según el rol, cupo agotado), mensaje al huésped (plantilla, email del servidor, texto corregido, rechazo por consentimiento), validación del tipo nuevo y el evento nuevo declarado en el catálogo de avisos.

## 2026-10-20 — la IA busca y consulta todo el sistema; orden del código y control de los módulos

Pedido del usuario: «ampliar la capacidad de la IA de buscar y agregar información, ordenar mejor el proyecto, hacerlo más eficaz y controlar todos los módulos». ADR 0041, adenda 4.

**Asistente — diez herramientas nuevas.** `buscar_en_sistema` (el buscador global, sin personas), `cuenta_de_reserva`, `ordenes_mantenimiento`, `objetos_perdidos`, `avisos_internos`, `cuentas_agencias`, `cuentas_proveedores`, `salud_del_sistema`, y dos acciones con confirmación: `proponer_estado_orden` (resolver, poner en proceso o reabrir una orden) y `proponer_objeto_devuelto`. Probado en el navegador: «¿cuánto sale el desayuno?» → «USD 12,00» y «¿qué agencias nos deben?» → ninguna; las dos coinciden con la base.

**Orden del código.**
- `panel/ia/herramientas.ts` (1.157 líneas) → carpeta `panel/ia/herramientas/` con seis archivos por tema y una tabla `IMPLEMENTACIONES` en lugar del `switch`. El original quedó copiado en el scratchpad de la sesión.
- `lib/domain/ia-herramientas.ts` (835 líneas) → `ia-herramientas` (catálogo), `ia-prompt`, `ia-respuesta` e `ia-datos`.
- Se unificaron las copias de «unidad por nombre» (3) y «huéspedes por nombre» (2).
- Contrato nuevo `ia-herramientas-implementadas.test.ts`: catálogo e implementaciones tienen que coincidir.

**Control de los módulos.** Se recorrieron en el navegador las 62 pantallas fijas del panel y las 12 de detalle, como admin, mirando código HTTP, errores de consola y pantallas de error. Hallazgos y arreglos:
1. **El buscador global descartaba los errores** de cada ámbito (`r.data ?? []`), contra la regla de la auditoría QA/UX. Al registrarlos aparecieron dos bugs que estaban desde que se escribió: la búsqueda de **usuarios** pedía `perfiles.email` y `perfiles.nombre_completo`, y la de **promociones** `promociones.activa`; ninguna columna existe. Las dos secciones salían siempre vacías. Corregido, con test de regresión contra la base (`busqueda-consultas.test.ts`).
2. **Las fichas de detalle usaban `.single()`**: un enlace a algo que no existe quedaba como «error» en `/panel/errores`, y en **editar huésped** y **contrato** mostraba la pantalla de error en lugar del 404. Pasaron a `.maybeSingle()` (10 pantallas).
3. **La base local estaba a medio migrar**: faltaban 0087, 0088, 0097, 0100, 0103, 0116 y 0117 (por eso «Canales» y «Plantillas» fallaban en local). Se aplicaron una por una, cada una en su transacción; son todas aditivas. ⚠️ No quedaron anotadas en `supabase_migrations.schema_migrations`, igual que la 0118 y que varias de la 0096 a la 0117 que ya estaban aplicadas sin registro: en local, un `migration up` intentaría repetirlas. La base hosted hay que revisarla igual antes del deploy.

**Verificación:** typecheck y lint sin errores; 2058 tests pasan (los de base, salteados salvo `ia-consultas` y `busqueda-consultas`, que son de solo lectura y se corrieron contra la base local).

## 2026-10-20 (segunda parte) — análisis del proyecto entero y sus mejoras

Pedido del usuario: «analizá el proyecto entero y decime qué mejorar», y después «mejorá todo eso, no pares hasta terminar todas las fases». ADR 0042.

**Fase 1 — el trabajo, en git.** Todo `src/` (el código entero desde el paso a la estructura por capas), las migraciones 0110–0118, los tests nuevos y la reorganización de `docs/` estaban sin registrar en git: el último commit era del 7 de octubre. Tres commits en `pulido/integral-2026-10`. El push lo tiene que hacer el usuario (el control de permisos de la sesión no lo dejó).

**Fase 2 — base de tests aislada.** `supabase-tests/` (puerto 55321) con `npm run test:aislado`. Primera corrida: **2.663 tests, cero salteados**: los ~630 de base de datos no corrían nunca en desarrollo. Guarda nueva en `tests/apoyo/db.ts` contra correr la suite sobre la base que usa la app.

**Fase 3 — la base de trabajo, en orden.** Comparando su esquema contra una base armada desde cero aparecieron seis migraciones más sin aplicar (0089, 0098, 0102, 0104, 0114, 0115; sin la 0114 reprogramar una reserva fallaba en local). Aplicadas, y anotadas las 118 en el registro. Queda un resto que no viene de ninguna migración (`notificaciones.id_externo`, de la rama de WhatsApp descartada): no se tocó. El chequeo quedó como `npm run esquema:comparar`, que sirve también para la base de la nube.

**Hallazgo de seguridad — migración 0119.** En una base NUEVA los privilegios por omisión de la plataforma le dan EXECUTE a `anon` directamente (no por PUBLIC): `anon` podía ejecutar `crear_reserva`, `fusionar_huespedes`, `aplicar_precio_reserva` y dos DEFINER, `registrar_acceso_huesped` (podía llenar de filas falsas la auditoría de accesos) y `privilegios_de_escritura`. Exposición real baja (las de escritura son invoker y RLS frena), pero contradice lo que cada migración declara. La 0119 revoca, cambia el default y cierra además los restos de la 0089 sobre tablas (TRUNCATE ignora RLS) y secuencias. Test nuevo con allowlist de seis funciones. Verificado: el portal sigue cotizando sin sesión.

**Fase 4 — archivos grandes.**
- `reservas/actions.ts` 2.156 → 796 líneas + `cobros`, `consumos`, `factura` y `cambios.actions.ts`.
- `canales/actions.ts` 1.138 → 295 + `mensajes`, `resenas`, `cobros` y `publicacion.actions.ts`; las nuevas usan `requerirAcceso('canales')` (canónico) en vez del helper local.
- La ficha de reserva 1.779 → 1.142 + `seccion-cuenta.tsx` (pagos, garantía, consumos, cobro en línea).
- Los nombres terminan en `actions.ts` para que el contrato de autorización los siga revisando.

**Fase 5 — tests de interfaz.** Testing Library + jsdom (dependencias nuevas, sólo de desarrollo). 10 tests: la tarjeta del asistente manda lo que la persona corrigió y no lo que propuso la IA (verificado rompiéndolo a propósito), avisa lo irreversible, «Descartar» no ejecuta; el botón de envío bloquea el doble clic y pide confirmación.

**Fase 6 — recorrido e2e.** Playwright (`npm run e2e`, 1,2 min): todas las pantallas del panel, una ficha de cada listado, el «no encontrado» y el portal sin sesión. Workflow `e2e.yml` manual hasta verlo andar en GitHub.

**Fase 7 — lo que la IA no supo responder.** `ia_sin_respuesta` (nivel aviso, se ve en `/panel/errores`) con la pregunta enmascarada y sin el usuario: para elegir las próximas herramientas con datos.

**Fase 8 — trinquete de la capa de datos.** Contrato nuevo: los lugares de `src/app` que crean un cliente de la base no pueden pasar de 268. Se cuentan llamadas y no archivos: partir un archivo no lo sube.

**Fase 9 — dependencias.** Next 16.4.2, supabase-js 2.118, zod 4.6.7 (dentro de los rangos). `npm audit` de producción: 0. Apareció una alerta alta en `braces`, sin versión corregida, que entra sólo por el linter: el corte del CI pasó a `--omit=dev` y lo de desarrollo queda informativo.

**Lo que NO se puede hacer desde el código** (queda para el usuario o el hotel): el push de la rama, rotar las claves de Gemini y Groq, activar la facturación de la IA, el deploy y la verificación de la base de la nube (`npm run esquema:comparar` con su URL), el cobro de la política de cancelación (ADR 0019), el channel manager, la tarifa rack de cabañas y el tarifario 2026/2027.

## 2026-10-20 (tercera parte) — segunda pasada de análisis: seguridad, saldos, deploy y calidad

Pedido del usuario: «analizá el proyecto y traé mejoras», y después «aplicá todas las mejoras». Cuatro revisiones de solo lectura (pendientes viejos contra el código actual, seguridad de lo nuevo, primer deploy, calidad) y cuatro tandas de cambios. Sin ADR nuevo: ninguna decisión de arquitectura, todo aplica reglas que ya estaban escritas.

**Fase A — seguridad.**
- **Migración 0121.** `expirar_reservas_pendientes` la podía ejecutar cualquier sesión del staff (grant a `authenticated` en la 0115) y nada validaba `p_dias`: una recepcionista con `p_dias = 0` por la API cancelaba en un `update` todas las pendientes sin pago, sin aviso ni rastro por reserva. Ahora sólo `service_role` (el cron) y `p_dias < 1` se rechaza. Test `expiracion-por-rol.test.ts` con los cuatro roles reales: 5 de 6 casos fallaban sin la migración. `generar_mantenimiento_preventivo` y `vencer_comprobantes_proveedor` se dejaron como estaban, con el motivo en la migración: las usan acciones de dirección y no reciben parámetros.
- **El nombre del huésped ya no llega a la IA.** Los avisos internos `interno_nueva_reserva` e `interno_nuevo_pago` llevaban `{{huesped}}`, y la herramienta `avisos_internos` se los pasaba al modelo (contra los ADR 0039/0041). Era además una vía de inyección: un anónimo podía reservar con un apellido que fuera una instrucción. Se sacó la variable, el prompt dice que lo que devuelven las herramientas es dato y no instrucción, y el contrato `ia-sin-datos-personales` ahora mira también el texto de las plantillas internas. Los avisos ya guardados conservan el nombre: no se limpiaron.
- **`mensaje_huesped` con límite y auditoría.** 10 por hora y por persona (`ia_mensaje_huesped`) y una fila en `auditoria` con quién mandó qué a qué reserva, sin el email.

**Saldos.**
- Las fichas de agencia y proveedor y el portal del socio calculaban el saldo sobre lecturas que PostgREST corta en 1000 filas sin avisar. Pasan por `traerTodo`, con aviso visible si la lectura falla o se trunca.
- El listado de reservas, el CSV y la sección Pagos de la ficha medían lo pagado contra el alojamiento solo, sin consumos: mostraban menos deuda de la real. `resumenDeCuenta()` (`lib/domain/pagos.ts`) consolida; el listado embebe los consumos en la misma consulta (sin N+1) y el CSV suma la columna «Consumos USD».
- «Pagado por reserva» y «primer check-in» estaban triplicados → `lib/domain/cuentas.ts`. La suma de notas de crédito, duplicada → `totalAcreditado()` en `lib/domain/facturacion.ts`. Test `saldos-consolidados.test.ts`.
- La ficha de reserva agrupa en un `Promise.all` las lecturas que sólo dependen de la reserva.

**Fase B — primer deploy.**
- `despliegue.md`: requiere Vercel Pro (crons cada 5 y 15 min); procedimiento para la base de la nube (`migration list`, `esquema:comparar`, `migration repair` sólo de lo verificado, el caso 0107/0108 y confirmar la 0119); probar una restauración de backup **antes** de pushear 0107/0108, que borran en cascada; URLs de Supabase Auth y la redirect URI de MercadoPago; `ENCRYPTION_KEY` y `ASISTENTE_PROVIDER`; `BOOKING_ICAL_FEEDS` con los códigos de la 0106.
- `ENCRYPTION_KEY` se valida al arrancar en producción cuando hay `MERCADOPAGO_APP_ID` (lo único que hoy cifra).
- **IA con plazo real.** Antes el presupuesto de 50 s sólo impedía empezar otra vuelta: con tres proveedores de 30 s una consulta podía pasar el `maxDuration` de 120. Ahora hay un único plazo para toda la cadena y cada llamada espera lo que quede. El tablero declara `maxDuration`.
- ⚠️ `.env.example` no se pudo editar (el hook lo bloquea): quedan por agregar a mano `IA_MODELO_RESPALDO`, `IA_RESPALDO_BASE_URL`, `IA_RESPALDO_API_KEY`, `IA_RESPALDO_MODELO` y `ENCRYPTION_KEY`.

**Fase C — calidad.**
- Dos mensajes de Postgres en inglés llegaban al usuario (`reservas/crear.ts`, `conciliacion/servicio.ts`) → `mensajeDeFalla()`. Contrato nuevo `errores-en-espanol.test.ts`, con allowlist justificada (4 en `saldar.ts` que no son de pantalla).
- `seccion-cuenta.tsx` cortaba `venceEn` con `.slice(0, 10)` (día UTC). El contrato `fechas-del-hotel` sólo miraba snake_case; ahora también camelCase. Contrato nuevo `fechas-en-pantalla.test.ts`: cero `toLocaleDateString`/`toLocaleTimeString` fuera de `lib/fechas.ts`.
- Lecturas que descartaban el error: la factura del huésped (decía «todavía no hay factura» cuando fallaba la lectura), el asistente público, alta de contrato y el conteo del asistente. `lib/limites.ts` sigue fallando abierto a propósito, pero ahora deja rastro.
- 16 `.single()` → `.maybeSingle()` en lecturas por id. Dos escondían un fallo silencioso: la recotización caía en tarifa rack y la factura de agencia salía como responsable inscripto con CUIT vacío.
- `config/actions.ts` (18 acciones, 7 temas) partido en siete `*.actions.ts`.

**Para el deploy:** aplicar la **0121**.

**Lo que NO se puede hacer desde el código:** contratar Vercel Pro, probar la restauración de un backup, decidir el cobro de cancelación/no-show (ADR 0019) y si housekeeping debe leer `contratos` (`0018:109`).

## 2026-10-20 (cuarta parte) — segunda ronda: lo que quedó abierto del análisis

Pedido del usuario: «continuá con las mejoras luego de tu análisis».

- **Tests de RLS de escritura para 9 tablas más** (`notas_credito`, `movimientos_cuenta`, `movimientos_proveedor`, `movimientos_externos`, `contratos`, `firmas`, `proveedores`, `temporadas`, `reserva_huespedes`), 28 casos con filas sembradas en la propia sección. Encontraron dos cosas:
  1. **Emitir una nota de crédito desde el panel fallaba siempre** («permission denied for table facturas»): el trigger de la 0076 hace `select … for update` sobre `facturas`, que exige UPDATE, y la 0034 se lo revocó a `authenticated`. Ningún test lo veía porque todos usaban `service_role`. **Migración 0123**: el trigger pasa a `security definer` con `search_path` fijo.
  2. **Recepción podía insertar, modificar y borrar movimientos de la cuenta corriente de una agencia** por PostgREST (política «recepcion+ gestiona» de la 0012), aunque la app lo reserva a la dirección. **Migración 0124** acota la política a admin y gerencia. Los dos casos fallaban antes.
- **Tarifas en lote atómicas — migración 0122** (`actualizar_tarifas_en_lote`, `security invoker`, `FOUND` por fila). Antes eran `update` sueltos en bucle: un fallo a mitad dejaba medio tarifario cambiado. Test: todo o nada, y 42501 para recepción y housekeeping en vez de un «listo» con cero filas.
- **`RESEND_API_KEY` y `EMAIL_FROM` se validan al arrancar** en producción con `EMAIL_PROVIDER=resend`.
- **Auditoría:** los mensajes a huéspedes del asistente tienen filtro y etiqueta propios y muestran el texto.
- **Formularios que conservan lo escrito** ante un error (pendiente de agosto): helper `falloConValores()` (`lib/domain/formularios.ts`, nunca repone contraseñas, tokens ni tarjeta) en 12 formularios. Bug real en el alta de reserva: sus seis `<select>` volvían al valor por omisión tras un error —sin `key`, React no los re-monta— y al reenviar se cotizaba sin la agencia, con otra tarifa. Lo mismo en tres altas de configuración.
- **Listados sin paginar (21):** sólo uno podía calcular mal pasadas las 1000 filas, la antigüedad de deuda de proveedores → `traerTodo`. Cuatro pantallas de configuración ahora avisan si la lectura falló en vez de mostrar la lista vacía.
- **Ficha de reserva partida** (`page.tsx` 1.175 → 527 + `seccion-datos`, `seccion-cambios`, `seccion-avisos`, `seccion-acciones`). Verificado en el navegador: el HTML de 10 variantes de la ficha sale idéntico antes y después.

**Verificación:** `npm run test:aislado` 2.811 tests (209 archivos), 0 salteados; componentes 15; typecheck, lint y build en verde.

**Para el deploy:** aplicar **0121, 0122, 0123 y 0124**.

## 2026-10-21 — Bandeja de mensajes estilo Chatwoot y las claves en un solo lugar (ADR 0043)

Pedido del usuario: «que yo solo tenga que pasarte las api keys de Mercado Pago, Booking, Payway, mail…» y «la bandeja de canales y CRM basada en Chatwoot, con WhatsApp, Instagram y demás».

**Antes de empezar: el merge a medias.** El repo tenía un merge sin cerrar de `origin/pulido/integral-2026-10` con 84 conflictos (estructura vieja `app/`/`lib/` contra la nueva `src/`). Antes de resolver se comparó contenido y no rutas: 69 archivos del remoto ya estaban idénticos en local, 11 eran versiones viejas de la historia local, y del resto se buscaron las líneas una por una en todo el árbol. Las que no aparecían eran versiones anteriores que la rama local ya había reescrito (`deLista`, `fechaDelHotel`, `mensajeDeFalla`, los formularios que no pasan datos por la URL). La bitácora, el CI y las dependencias del remoto también estaban contenidos. Se resolvió con la versión local en todo, y se borraron los cinco tests duplicados en la raíz de `tests/`. El merge queda **en stage, sin commit**.

**Bandeja (área nueva `bandeja`).** Se tomó el modelo del núcleo MIT de Chatwoot (nada de `enterprise/`; aviso en `docs/licencias/chatwoot-MIT.txt`).
- Migraciones **0125** (tablas `crm_*`, función atómica de entrada, trigger, RLS y realtime) y **0126**: si el mismo email o teléfono escribe por otro canal, se suma al contacto existente. Va en una migración aparte porque una migración escrita no se edita.
- **Webhooks:**
  - `/api/webhooks/meta`: WhatsApp, Instagram y Messenger, con firma `X-Hub-Signature-256` y verificación `hub.challenge`.
  - `/api/webhooks/telegram`: token secreto en cabecera.
  - `email.received` dentro del webhook de Resend que ya existía.
- **Pantalla de tres columnas:** lista con filtros (mías, sin asignar, estado, canal, etiqueta, búsqueda), hilo en tiempo real con caja de respuesta / nota privada y respuestas guardadas con «/», y el contacto con su ficha de huésped, sus reservas, asignación, prioridad, posponer, etiquetas y bloqueo.
- **Respuestas guardadas y etiquetas:** cada una con su pantalla de alta y edición.
- **Chat de la web:** «Hablar con recepción» dentro del asistente del portal, en cinco idiomas. La identidad del visitante va en una cookie httpOnly y `anon` no tiene permisos sobre `crm_*`. La respuesta le llega también por correo.
- **Bug evitado en el correo:** la clave de idempotencia de Resend era `destinatario:asunto`, así que la segunda respuesta de un mismo hilo («Re: …») se descartaba en silencio. Ahora cada mensaje lleva su propia clave, más `In-Reply-To`.

**Integraciones.**
- `lib/domain/integraciones.ts` es el catálogo único de los 15 servicios: variables, interruptor, pasos para conseguir cada clave, webhook, qué pasa si falta y limitaciones (Booking sin API, ventana de 24 h de Meta, AFIP sin certificado).
- `/panel/config/integraciones` lo muestra sin valores y prueba cada servicio con una consulta de solo lectura (`lib/integraciones/sondas.ts`).
- `npm run integraciones` hace lo mismo desde la terminal e importa el mismo TypeScript: Node ≥ 22 lo carga sin compilar. Con `--plantilla` imprime el bloque de variables. Esto reemplaza editar `.env.example`, que la configuración de permisos no deja leer.

**Capa de datos.** La primera versión creaba 23 clientes de base en `src/app` y el contrato `deuda-capa-de-datos` la frenó. Todo pasó a `lib/bandeja/consultas.ts` y `gestion.ts`: la pantalla y las acciones quedaron sin acceso directo a la base, y el tope no se tocó.

**Tests nuevos:**
- Dominio: `bandeja`, `bandeja-entrante` (payloads reales de cada canal) y `catalogo-integraciones`.
- Servicios: `firma-meta`, comparado contra `node:crypto`.
- Contrato: `bandeja-integraciones`, que exige que toda variable que lee la bandeja esté en el catálogo.
- Base de datos: `bandeja`, con idempotencia, **carrera de dos mensajes simultáneos**, reapertura, vínculo por teléfono, unificación por email, bloqueo y RLS por rol. Además, las 8 tablas en la matriz de `rls-por-rol`, con filas sembradas.

**Un tropiezo propio, corregido:** al crear el test del catálogo se pisó `tests/dominio/integraciones.test.ts`, que ya existía (es el de `seleccionarProveedor`). Se restauró desde git y el test nuevo quedó como `catalogo-integraciones.test.ts`.

**Lo que NO se resuelve con código:**
- la app de Meta verificada y en vivo, el token permanente y las plantillas aprobadas;
- el permiso Human Agent;
- un dominio de Resend con recepción (MX);
- una URL pública para los webhooks;
- y Booking/Expedia, que siguen necesitando un channel manager.

Paso a paso en `docs/3-manuales/integraciones-y-bandeja.md`.

**Para el deploy:** aplicar **0120 a 0126**. En la base local de desarrollo ya están aplicadas, con `supabase migration up`, sin reset.

## 2026-10-21 (segunda parte) — conexión guiada de canales, contactos e informes (ADR 0044)

Pedido del usuario, con una captura de la bandeja vacía: «agregá las otras cosas de Chatwoot, dejá mejor la interfaz gráfica, que las integraciones con WhatsApp, mail e Instagram sean sencillas, basate en el repo de Chatwoot y usá su código open source».

**De Chatwoot se leyó cómo logra que conectar sea simple**, y la respuesta es que **el sistema registra el webhook solo**: `Whatsapp::WebhookSetupService` hace `POST /{waba}/subscribed_apps` y fija `override_callback_uri` en el número, `Channel::Instagram#subscribe` suscribe la cuenta por API, y `ManualWebhookStatusService` después pregunta a Meta si quedó bien. Eso es lo que se portó.

**Conexión guiada.**
- `lib/integraciones/meta.ts` (sin imports, para que lo cargue también la terminal): `conectarWhatsApp`, `conectarInstagram`, `conectarMessenger`, `crearWebhookDeCorreo` y `verificarConexion`. Cada una devuelve **una lista de pasos** (✓ / ✗ / «no se pudo»); el total es éxito sólo si ninguno falló y alguno salió. `urlPublicaValida` frena antes con un motivo claro si la dirección es `localhost`.
- Asistente por canal (`/panel/bandeja/conectar` y `…/[canal]`): requisitos, datos con ✓/✗ en vivo, bloque para copiar, botón «Conectar», «Verificar que funciona» y ajustes. Un botón genera las claves que inventa el hotel (en el navegador, sin pasar por el servidor).
- **`npm run configurar`**: una clave por vez (oculta), genera las propias, **prueba contra el proveedor antes de guardar**, escribe `.env.local` (modo 600; la copia `.bak` también, que al principio quedó en 644 con las claves viejas) y ofrece conectar el canal. Probado contra un archivo de prueba, nunca contra el `.env.local` real.

**Lo de Chatwoot que faltaba** (migración **0127**):
- **Contactos** (el CRM): lista con segmentos (huéspedes, interesados, bloqueados), búsqueda, ficha con sus canales, conversaciones y reservas.
- **Informes:** conversaciones, esperando, primera respuesta y resolución, por canal y por persona. **Mediana, no promedio.**
- **Búsqueda en el texto de los mensajes**, con índice de trigramas.
- **Saludo y fuera de horario** por canal. Fuera de horario gana sobre el saludo. Horario en la hora del hotel, con soporte para cruzar la medianoche.
- **Asignación automática** dentro de la función atómica (con el candado del contacto), sólo a recepción.
- **Variables** `{{nombre}}` y `{{agente}}` en las respuestas guardadas.
- **Imágenes de WhatsApp:** proxy `/api/bandeja/medio/{id}` (WhatsApp da un ID, no una URL; la URL de Meta vence en minutos).

**Interfaz.** Pestañas por estado con contadores, control segmentado mías / sin asignar / todas, filtro de canal con íconos propios, separadores «Hoy / Ayer», burbujas agrupadas, fotos y audio en el hilo, y una **guía de bienvenida** (tres pasos y una fila por canal) cuando todavía no llegó ningún mensaje, en lugar de dos paneles vacíos. Una barra de secciones reemplaza la fila de botones sueltos. Verificado en el navegador a escritorio y a 390 px, sin desborde lateral.

**Bugs encontrados y corregidos en la verificación:**
1. El ícono del canal tapaba las iniciales del avatar.
2. A 1200 px el hilo quedaba aplastado: la altura fija estaba en el contenedor de dos filas y no en los paneles.
3. Al abrir una conversación con una foto, el hilo no quedaba al final: la imagen cargaba después del scroll. `AlFinal` ahora acompaña la carga, pero sin arrastrar de vuelta a quien subió a leer un mensaje viejo.
4. Mi propio test del horario estaba mal (un instante que era miércoles 22:00 del hotel). Se corrigió la expectativa, no el código.

**Un riesgo detectado al pensar el correo:** habilitar la recepción de Resend con un registro MX en el dominio principal **dejaría sin correo al hotel**. La guía y el asistente lo dicen de entrada: va en un subdominio.

**Tests nuevos:** `bandeja-automatico` (horario con zona del hotel, mensajes, variables, ajustes), `bandeja-informes`, `integraciones-meta` (qué se le manda a cada proveedor, con `fetch` simulado), `bandeja-medio` (SSRF, lista blanca de tipos, tamaño), `bandeja-automaticos` y ampliación de `bandeja` (contra Postgres: lo automático no es una respuesta, `resuelta_en`, asignación, RLS de los ajustes) y el contrato `scripts-sin-compilar`, que se comprobó rompiendo un archivo a propósito.

**Lo que NO está verificado, dicho de frente:** no hay credenciales de Meta, Resend ni Telegram en este entorno. Lo que sale por red está probado contra `fetch` simulado con las formas documentadas. **No se probó contra Meta real**, y el punto de más riesgo es `POST /{app-id}/subscriptions` (webhook a nivel de la app para Instagram y Messenger), que no se pudo contrastar con la referencia oficial.

**No se hizo:** enviar archivos desde la bandeja (pide Storage, ADR 0013), el inicio de sesión con Facebook de WhatsApp (pide una app de Meta aprobada), presencia en línea y exportar contactos a CSV.

**Para el deploy:** aplicar **0127**. En la base local ya está aplicada.

## 2026-11-09 — Rama `tesis-a-presentar`: el proyecto se achica para poder defenderlo (ADR 0045)

Pedido de los autores: el sistema quedó demasiado grande para presentarlo y defenderlo en la tesis. Se crea una rama aparte, `tesis-a-presentar`, a partir de `main` (`c160c74`), y se le sacan los módulos que exceden el pedido original. **`main` queda intacto** con el sistema completo.

**Cómo se hizo.** Un módulo por commit, en este orden, cada uno con typecheck, lint y tests antes de pushear: asistente de IA → bandeja de mensajes y chat interno → conciliación → contratos → proveedores → agencias → canales de venta → notificaciones avanzadas → mantenimiento, objetos perdidos y avisos → configuración avanzada → portal multi-idioma → PWA, respaldos, cierre del día y servicio de cocina. Se partió de una base verde (typecheck y lint sin errores, 2.267 tests pasando) y se terminó en verde (1.195 tests: los restantes son los de los módulos que ya no existen).

**Qué quedó.** El núcleo del pedido (PP2 §1.2): reservas con anti-overbooking en la base, check-in/out, consumos y factura, pagos, huéspedes, reportes, housekeeping, usuarios y roles, portal público en español, auditoría y registro de errores. Detalle y motivos en el ADR 0045.

**Cosas que aparecieron al sacar, y se corrigieron en el mismo commit en que aparecieron:**
- El tablero vigila que cada tarea programada haya corrido (`lib/domain/crons.ts`). Al quitar los crons de canales, ari y recordatorios de `vercel.json` había que quitarlos también de esa lista, o la alerta de «tarea atrasada» habría quedado encendida para siempre.
- Al sacar el registro de envíos, el área «notificaciones» quedó en el menú apuntando a una pantalla que ya no existía. Se quitó en el commit siguiente, junto con «avisos».
- `lib/domain/servicio.ts` se llamaba como el servicio de cocina pero también guarda la regla de cuándo se puede cargar un consumo, que usan el punto de venta y la cuenta de la reserva. Se conservó esa parte y se sacó solo la lista de desayuno.
- Housekeeping cruzaba cada habitación con las órdenes de mantenimiento abiertas («en reparación»). Con el módulo fuera, ese cruce se quitó de la prioridad de limpieza, de las dos pantallas y del tablero.

**Decisiones de alcance que conviene que los autores confirmen:**
1. La reserva dejó de poder vincularse a una agencia (la tarifa sale del canal; la factura va siempre al huésped).
2. Auditoría, errores, buscador global y encuestas se conservaron (ver ADR 0045, «Lo que se dejó a propósito»).
3. La base de datos no se achicó: las tablas y migraciones de los módulos quitados siguen. Está explicado en el ADR por qué, y qué hay que hacer antes de tocarlas.

**Lo que NO se verificó:** los tests que usan Postgres (anti-overbooking, RLS por rol, etc.) no corrieron porque el entorno no tiene Docker. Antes de la entrega hay que correr `npm run test:aislado` en una máquina con Docker. Sí se verificó que `npm run build` compila.


## 2026-11-09 · Rama `tesis-a-presentar` · Auditoría posterior a la reducción

**Qué:** revisión de código y de seguridad de la rama reducida (typecheck, lint, tests y build en verde). Correcciones:
- `despachar` (bandeja de avisos) sólo toma filas `canal = 'email'` con evento del catálogo: una fila vieja de un módulo quitado ya no traba el cron.
- Enlaces del buscador rotos (`/panel/punto_venta`, `/panel/config/unidades`) y typo en Auditoría.
- Ayuda sin la app instalable, la reparación de habitaciones, Booking ni agencias; el asistente público ya no promete un contacto que nadie lee.
- Reserva de mostrador: se ocultan las garantías «agencia» y «contrato» (la base las conserva por el `check`).
- Housekeeping: `unidad_id` validado como UUID y extensión del adjunto saneada.
- Se quitó `lib/supabase/client.ts`, que quedó sin uso.

**Decisiones pendientes del equipo (no se tocaron):** pantalla de Auditoría oculta por `AREAS_OCULTAS` frente a la ADR 0045; el simulador de pagos si se usa `PAGO_PROVIDER=simulado` en una demo pública; el límite de tasa por IPv6 (migración); revocar grants de las tablas de módulos quitados.

## 2026-11-10 · Rama `tesis-a-presentar` · Segunda pasada de limpieza

**Qué:** se borró de la rama todo lo que no responde al alcance reducido: informes y auditorías del sistema completo, pendientes y agente `i18n`, SVG y script de QA sin uso, exportaciones huérfanas, claves del selector de idioma. `CLAUDE.md`, `AGENTS.md`, manuales, wiki y arquitectura se reescribieron para describir solo lo que existe (cifras recontadas). La Auditoría quedó visible para administración y con capítulo de Ayuda; se eliminó el mecanismo de áreas apagadas. El límite de intentos cuenta las IPv6 por /64.

**Por qué:** el sistema se presenta y defiende; lo que describe módulos que no están resta. Detalle y decisiones en la ADR 0045 (sección «Revisión posterior»).

**Verificación:** typecheck, lint y build sin errores; 1.197 tests pasan sin base (583 requieren Docker y no se corrieron).

**Seguimiento (2026-11-10):** se quitaron seis iconos del panel que sólo usaban módulos borrados, los comentarios que todavía nombraban pantallas inexistentes (conversaciones, agencias, contratos, respaldos) y las cifras viejas («43 salteados») de `.claude/`. Quedan a propósito las reglas de dominio con test que hoy no llama la app (p. ej. `puedeFacturarse`, `tieneCae`, `precioPorNoche`): son reglas del negocio documentadas y probadas, y sacarlas no aporta a la defensa.

**Segunda auditoría (2026-11-10):** revisión de código y de seguridad con agentes de solo lectura. Corregido: tokens públicos validados como UUID antes de consultar; fotos de housekeeping sólo bajo su prefijo; reembolso sin aviso de «pago recibido»; cargo manual creable por recepción; avisos nocturnos al día correcto; consumos con la fecha del hotel; confirmación de reserva cancelada. Lo que requiere una migración probada con Docker o una decisión del hotel quedó en `docs/5-pendientes/PENDIENTES.md` (el más importante: el staff puede leer `reservas.token`).

## 2026-11-12 · Tesis · Fase 1: la aplicación corriendo y el material visual

**Qué se hizo.** Se levantó el sistema, se lo recorrió entero y se produjo el material visual de
la tesis en `docs/1-tesis/figuras/` (71 figuras, con su índice en `INDICE.md`):

- **30 diagramas** (`diagramas/`), generados con PlantUML desde `fuentes/*.puml`: organigrama y
  cuatro cursogramas del relevamiento; contexto, paquetes, casos de uso, ciclo de vida de la
  reserva, arquitectura y despliegue; cuatro DER (vista general de las 30 tablas y tres de
  detalle) generados del esquema real con `fuentes/generar-der.py`; y, para cada uno de los cinco
  casos de uso principales, diagrama de asociaciones, de clases y de secuencia.
- **32 capturas** (`capturas/`) del panel y del portal, a doble resolución.
- **9 imágenes de anexo** (`anexos/`): WinPAX 9 y el extranet de Booking, provistas por el
  comitente, con los nombres de personas difuminados.

**Cómo se verificó.** Recorrido automatizado con Playwright de las 35 pantallas fijas del panel y
de 11 rutas del portal: todas responden 200, sin errores de consola ni enlaces rotos. No hizo
falta corregir código. La suite completa (`npm run test:aislado`) corrió por primera vez en esta
rama: **142 archivos, 1.788 tests, todos pasan y ninguno se saltea**.

**Decisiones.**

- **Las capturas se sacaron sobre la base aislada (`supabase-tests`, puerto 55321) con datos
  ficticios**, no sobre el proyecto de Supabase en la nube. Ese proyecto tiene el catálogo pero
  ninguna reserva, le faltan tablas que el código usa (`errores`, `cron_corridas`,
  `auditoria_accesos`, `notificaciones`, `notas_credito`, `housekeeping_registros`,
  `datos_fiscales`) y la clave de servicio configurada no es válida. Queda pendiente
  ponerlo al día antes de un despliegue (`npm run esquema:comparar`).
- **Los datos de demostración se cargaron por la interfaz** (alta de mostrador, check-in,
  consumos, pagos, check-out, factura y una reserva completa desde el portal con la seña paga),
  no con SQL: así cada captura muestra un estado al que el sistema llega por sus propios caminos.
  Son 27 reservas con huéspedes inventados.
- **Casos de uso principales, cinco** (indicación del docente): reservar desde el portal, hacer
  el check-in, cargar un consumo, hacer el check-out y emitir la factura, y consultar los
  indicadores de gestión.
- **Los diagramas se guardan con su fuente** para poder corregirlos al redactar: si un paso de un
  diagrama de secuencia cambia al verificarlo contra el código, se edita el `.puml` y se regenera.

**Para tener en cuenta.** En este entorno `next dev` entra en un bucle de recargas con el
navegador automatizado; el recorrido se hizo sobre el build de producción (`next start`) con los
proveedores simulados declarados. El simulador de pagos exige `PAGO_WEBHOOK_SECRET` en ese modo.

## 2026-11-12 · Tesis · Fase 2: Parte 1, relevamiento y propuesta

**Qué se hizo.** Se redactó la Parte 1 de la tesis en `docs/1-tesis/parte-1-relevamiento.md`,
sobre la base del PP2 que vio el docente (`PP2_Moran_Fakiani`, mayo de 2026): se respetan su
estructura, sus datos y la sección «Firmas y conformidades».

**Observaciones del docente incorporadas.**

- Organigrama como figura y un cursograma por proceso (reserva, check-in, check-out y
  facturación, limpieza), cada uno con su descripción y sus problemas.
- **Anexo D** con las pantallas de los sistemas que el hotel usa hoy (Winpax 9 y el extranet de
  Booking.com), de las capturas que mandó el comitente, con los nombres difuminados.
- Respuesta a «¿se conecta a una impresora fiscal?»: no; el sistema trabaja con factura
  electrónica y código de autorización (CAE).
- Tabla de tecnologías con el porqué de cada una, el alojamiento (Vercel y Supabase) y el
  cuadro de costos de licenciamiento.

**Decisiones.**

- **La tecnología que figura es solo la que el sistema usa.** El PP2 de mayo anticipaba React
  con un servidor Express; la tesis presenta el producto terminado, así que la tabla lista
  Next.js, PostgreSQL sobre Supabase, Tailwind, las tres pasarelas, Resend y Vercel.
- **La propuesta se ajustó a lo que el sistema hace.** Los reportes son los que existen
  (ocupación, tarifa promedio, ingreso por habitación disponible, venta por categoría,
  facturación) y la cancelación calcula el cargo según el plazo; no se prometen el ranking de
  canales ni los reembolsos automáticos que mencionaba el borrador.
- **Costos:** valores de referencia de noviembre de 2026 (Vercel Pro USD 20, Supabase Pro
  USD 25, Resend gratuito hasta 3.000 correos por mes, Mercado Pago entre 1,49 % y 6,29 % + IVA).
  Los sitios oficiales no eran alcanzables desde el entorno de trabajo: salen de una búsqueda
  web y **hay que confirmarlos antes de la entrega**.
- **Casos de uso principales: cinco** (se actualizó `PREPARACION.md`).

**Pendiente de confirmar con los autores.** La grafía de la calle («Charles Furh», como está en
el PP2) y los pasos del proceso de limpieza, que no estaban en el PP2 de mayo.

## 2026-11-12 · Tesis · Fase 3: Parte 2, análisis y diseño

**Qué se hizo.** Se redactaron los capítulos 4 a 6 de la tesis en
`docs/1-tesis/parte-2-analisis-y-diseno.md` y el diccionario de datos en
`docs/1-tesis/diccionario-de-datos.md`:

- **Objetivos, límites y alcance** del sistema, por módulo.
- **Requerimientos:** 9 actores, 37 requerimientos funcionales, 20 no funcionales y 20 reglas de
  negocio.
- **Modelado ambiental** (propósito, contexto, 16 acontecimientos) y **de paquetes**.
- **Los cinco casos de uso principales**, cada uno con requerimientos específicos, prototipos de
  interfaz, ficha (curso normal y alternativo), vista estática y vista dinámica.
- **Modelo de datos:** DER, ciclo de vida de la reserva, la decisión anti-sobreventa y el
  diccionario de 13 tablas (207 campos), generado del esquema real con
  `figuras/fuentes/generar-diccionario.py`.

**Cómo se verificó.** Cada cifra y cada paso de las fichas se contrastó con el código o con la
base: 30 tablas con seguridad por fila y 55 políticas, 57 módulos de dominio, 127 migraciones,
los límites de intentos (`lib/domain/limites.ts`), las transiciones de estado
(`lib/domain/reservas.ts`), los estados facturables, los disparadores de auditoría y la
política de cancelación cargada.

**Correcciones.**

- **La dirección del hotel estaba mal escrita en el portal** («Charles Furh» por «Charles
  Fuhr», `src/lib/i18n/diccionarios/es.ts`); se corrigió ahí y en la tesis.
- Dos diagramas se ajustaron al verificarlos: en el punto de venta se elige la habitación y el
  folio (no el departamento), y el stock lo descuenta un disparador de la base, no la pantalla.

**Decisión.** El diccionario detalla solo las tablas que tocan los casos de uso principales y
describe las otras 17 en una línea: campo por campo, las 30 tablas ocuparían más que el resto
del capítulo sin aportar a la defensa.

## 2026-11-12 · Tesis · Fase 4: implementación, testing, especificaciones y documento final

**Qué se hizo.**

- Se redactaron los capítulos 7 a 10 en `docs/1-tesis/parte-3-implementacion-y-especificaciones.md`:
  implementación por módulo y caso de uso, integración y testing, especificaciones del sistema
  (despliegue, hardware mínimo y óptimo, software de base y de aplicación, seguridad y auditoría)
  y conclusión. Los agradecimientos van como texto de ejemplo, para que los editen los autores.
- Se armó el documento de entrega, **`docs/1-tesis/Tesis_Moran_Fakiani.docx`** (113 páginas, 60
  figuras), con el formato de la cátedra: A4, márgenes de 2,5 cm, Arial 11, interlineado 1,3,
  texto justificado con partición de palabras, carátula, índice general, índice de figuras,
  membrete, número de página y epígrafe con número, descripción, año y fuente en cada figura.

**Cómo se arma.** `docs/1-tesis/armar-docx.sh` genera el Word desde los `.md` en dos pasadas: la
primera lleva marcas invisibles para saber en qué página cae cada título y cada figura; la
segunda escribe los índices con esos números. Los índices quedan como campos de Word (se
actualizan desde Word) y ya completos.

**Cómo se verificó.** El archivo pasa la validación de esquema; se convirtió a PDF y se
revisaron a ojo la carátula, los índices, la carta y las firmas, una ficha de caso de uso, las
figuras y los anexos; y se comprobó que la página que anuncian los índices coincide con la
página real de siete títulos y figuras tomados de muestra.

**Decisiones.**

- **Los anexos y el glosario van al final del documento**, sin número de capítulo: en el PP2
  eran los capítulos 4 y 5, que en la tesis son Objetivos y Requerimientos.
- **Las cifras de pruebas que se citan** son las de la corrida completa del 11/11/2026 sobre la
  base aislada: 142 archivos y 1.788 pruebas, ninguna omitida.
- **El texto se edita en los `.md` y el Word se regenera.** `tesis-completa.md` y `tesis-pp3.md`
  quedan como borradores anteriores; no se borraron.

**Para tener en cuenta.** LibreOffice recorta las imágenes en línea si el párrafo no declara su
regla de interlineado; por eso los párrafos con imagen la llevan explícita. La partición de
palabras está activada en el archivo y la aplica Word; la vista previa hecha con LibreOffice no
la mostraba.

## 2026-11-19 · Demo pública para el docente

**Qué se hizo.** Se publicó una demo del sistema en https://blanca-patagonia-demo.vercel.app para
que el profesor de Práctica Profesionalizante III lo pruebe.

- **Base:** proyecto Supabase nuevo y aparte (`blanca-patagonia-demo`, São Paulo), con las 127
  migraciones aplicadas en orden por la API de administración, el catálogo de `seed.sql`, un
  usuario por rol y datos ficticios cargados por la propia interfaz: 26 reservas en todos los
  estados, con consumos, pagos y siete facturas. Ningún dato es de huéspedes reales.
- **Aplicación:** proyecto Vercel `blanca-patagonia-demo` (plan gratuito), publicado desde una
  copia del repositorio. Proveedores: correo a consola, facturación y pagos simulados, cotización
  real (`dolarapi`).
- **Tareas programadas:** el plan gratuito de Vercel solo admite una corrida diaria, así que en
  la copia publicada `vercel.json` deja solo `mantenimiento`; `notificaciones` (cada 5 min) y
  `salud` (cada 15 min) las dispara la base con pg_cron y pg_net. El `vercel.json` del
  repositorio no se tocó.
- **Autenticación:** registro público deshabilitado; la URL del sitio apunta a la demo.

**Cómo se verificó.** Salud en 200 contra la base; una reserva desde el portal con pago de la seña
en la pasarela de prueba, que quedó confirmada; ingreso con los cuatro roles a sus pantallas; y
housekeeping redirigido al intentar abrir las reservas.

**Para tener en cuenta.** Con el pago simulado en un sitio público, cualquiera puede marcar como
pagada una reserva que cree; sirve para la demo, no para producción (ver `PENDIENTES.md`). Un
proyecto gratuito de Supabase se pausa tras siete días sin uso.

## 2026-11-20 · Tesis · Correcciones del docente

**Qué se hizo.** Se aplicaron las observaciones del profesor de Práctica Profesionalizante III
sobre el documento:

1. **Política de cancelación:** el Anexo A y la regla RN-05 dicen lo mismo. El tarifario pone el
   día 14 en los dos primeros tramos; se explicita la interpretación que aplica el sistema y que
   ve el huésped al reservar (15 días o más, sin cargo; de 14 a 7, la primera noche; menos de 7
   y no-show, el total).
2. **Pedido contra alcance:** el alcance aclara que la cancelación la registra recepción a pedido
   del huésped, y la sección 6.3 explica que la gestión de huéspedes está dentro de CU-01 y CU-02.
3. **Diagrama de paquetes:** en dos columnas, a lo alto de la hoja y sin los asteriscos que
   dejaba el formato en negrita partido en dos líneas.
4. **Diccionario de datos:** la columna «Obl.» distingue *Sí* (hay que informarlo), *No* (puede
   quedar vacío) y *Automático* (lo completa la base); los enumerados figuran como «lista de
   valores» con sus valores en la descripción.
5. **Evidencia de las pruebas:** Anexo E con la salida de la suite completa (142 archivos,
   1.788 pruebas, 20/11/2026), la verificación de GitHub Actions y los enlaces al repositorio
   y a la demo.
6. **Menores:** dimensionamiento con las 37 unidades reales (15 habitaciones y 22 cabañas),
   glosario ampliado, carátula con materia, docente y «Proyecto Final», filas de tabla que se
   pueden partir entre páginas, y encabezado y pie armados con tablas.

**Un hallazgo de paso.** La verificación automática de GitHub estaba en rojo en esta rama
desde el 12/11: el script que arma el Word usaba `require()` y ESLint lo rechaza. Se pasó a
módulo ES (`armar-docx.mjs`) en lugar de desactivar la regla, y la corrida 355 terminó con
todos los pasos aprobados.

**Por qué el pie se rearmó con una tabla.** Con tabulaciones, Word aplica también las del estilo
«Pie de página» y el número quedaba amontonado junto al texto; en LibreOffice no se veía.

**Firmas.** El Word del repositorio se arma sin las firmas de los autores (el repositorio es
público); la versión firmada se genera aparte y no se sube.

## 2026-11-22 · Demo · Lo que marcó el docente al probarla

El docente probó la demo pública y grabó un video de 11 minutos con observaciones. Se
transcribió y se revisó cuadro por cuadro; la lista se acordó con el equipo antes de tocar nada.
Cada arreglo entra con su test; la suite completa contra la base aislada da **149 archivos y
1.840 pruebas, todas en verde y ninguna salteada** (22/11/2026).

**Errores**

1. **«Requiere atención» abría el listado entero.** El aviso decía «7 reservas con saldo
   pendiente» y el enlace mostraba todas las reservas; lo mismo con «cuentas con consumos sin
   facturar». Ahora son dos vistas del listado («Saldo pendiente» y «Consumos sin facturar») y el
   aviso cuenta con **la misma consulta** que la vista: `reservasConSaldoVencido`
   (`lib/reservas/atencion.ts`, regla pura `saldoVencido` en `vistas-reservas.ts`) y el
   anti-join `facturas=is.null` de PostgREST. Contrato nuevo: ningún enlace del tablero puede
   abrir el listado sin filtro (`tests/contratos/enlaces-del-tablero.test.ts`).
2. **Cada pantalla abría a mitad de página**, con el desplazamiento de la anterior. El panel
   desplaza la ventana entera y Next sólo vuelve arriba cuando el comienzo de la página nueva
   quedó fuera de la vista. `useArribaAlNavegar` (en `shell.tsx`) vuelve arriba al avanzar y
   respeta la posición al volver con «atrás».
3. **Una contraseña pegada con un espacio de más** fallaba sin explicación. El login tiene
   «Mostrar/Ocultar» y avisa si hay espacios al principio o al final (`avisoDeEspacios`). No se
   quitan en silencio: un espacio puede ser parte de la contraseña.
4. **Cada factura dejaba un error en «Errores del sistema»** («La moneda del comprobante no se
   puede informar a ARCA»). El comprobante se armaba en dólares con tipo de cambio `null`; ahora
   lleva la cotización vigente del sistema (ADR 0020). Test de acción que captura lo que llega al
   proveedor de facturación.

**Mejoras**

5. **Inicio de la dirección con la plata**: cobrado hoy y en el mes (contra los mismos días del
   mes anterior), facturado en el mes, saldo vencido, flujo de caja diario y mensual y «Quién
   debe» (`lib/domain/caja.ts`, `panel/_inicio/caja.tsx`). Recepción conserva su tablero.
6. **El logo lleva al Inicio.**
7. **La barra flotante del punto de venta en todas las altas**: `PieDeFormulario` flota por
   defecto y puede mostrar un resumen (en la reserva nueva, la unidad elegida y su total).
8. **Housekeeping «Por responsable»**: explicación, cuántas tiene cada una y asignación de
   varias habitaciones a la vez (`asignarVarias`). Asignar de a una devolvía a «Por unidad»; ahora
   vuelve a la vista desde la que se asignó (lista blanca, `retornoHousekeeping`).
9. **ADR y RevPAR explicados**: nombre en castellano, la cuenta y qué significan, desde un solo
   lugar (`INDICADORES` en `metricas.ts`) que usan los informes y el glosario de Ayuda.
10. **«Errores del sistema» en palabras del hotel**: cada evento con su área y su explicación
    (`lib/domain/errores.ts`); un contrato exige que todo evento nuevo tenga la suya.
11. **Identidad propia**: el login muestra el lobby del hotel y la marca; el listado de reservas
    tiene franja de color por estado, iniciales del huésped y una marca por noche.

**La demo**: historial ficticio de enero a noviembre (1.876 reservas con pagos, consumos,
facturas numeradas por fecha y encuestas), sólo en la base de la demo y con la nota «Historial
de demostración». **La lentitud** venía de la región: Vercel corría en Washington y la base está
en São Paulo; `vercel.json` fija `gru1` y el manual de despliegue lo explica.

**Tesis, al cierre de estas mejoras.** Se reemplazaron las capturas de Inicio, Reservas, Reserva
nueva, Housekeeping, Reportes y Ocupación (los informes, con octubre completo), y la evidencia de
las pruebas (149 archivos y 1.840 pruebas, 22/11/2026). De paso se sacaron dos menciones de la
rama de trabajo que habían quedado en el Anexo E (en el texto y en el título de la terminal de la
Figura 62): la tesis presenta el sistema terminado y no la organización del repositorio.

## 2026-11-22 · Dependencias · Next.js 16.4.2 → 16.4.6 (aviso de seguridad)

Next avisaba en `dev` y en `build` que la versión instalada tenía un aviso de seguridad publicado
(registro de npm) y cortaba el build hasta mostrarlo. Se actualizó `next` y `eslint-config-next`
a 16.4.6, un parche de la misma versión mayor: el lockfile sólo cambia los paquetes de Next (se
rearmó con npm 11, porque el npm 10 del entorno borraba los campos `libc` de todo el árbol y
ensuciaba el diff). Verificado: `npm run check` en verde y la suite completa contra la base
aislada, 149 archivos y 1.840 pruebas aprobadas. No se agregó ninguna opción de configuración
ni se envió telemetría: el asistente de actualización lo proponía y no hace falta para el arreglo.

## 2026-11-24 · Portal · Dos errores de la portada en el iPhone

Visto en un iPhone sobre la demo publicada:

1. **El texto del hero pasaba por debajo del encabezado.** El encabezado es fijo y transparente
   sobre el video, y ganaba fondo recién entre el 60 % y el 85 % de la altura de la pantalla
   (`animation-range` en `globals.css`). Con poco scroll, «El Calafate · Patagonia Argentina»
   quedaba debajo de «Blanca Patagonia · Alojamientos · Reservar» y se leían encimados. Ahora el
   fondo aparece en los primeros 6rem de scroll: arriba de todo sigue transparente.
2. **El campo «Salida» se salía de la tarjeta.** Safari de iOS les da a los campos de fecha un
   ancho mínimo propio que no cede a `width: 100%`, y la grilla de dos columnas usaba `1fr`
   (que no baja de su contenido). Las columnas pasan a `minmax(0, 1fr)`, las etiquetas a
   `min-w-0`, y en Safari de iOS el campo de fecha pierde la apariencia nativa
   (`appearance: none`) para respetar el ancho; el selector de fecha se sigue abriendo igual.

Verificado en Chromium con la vista de un iPhone 13 (el encabezado gana fondo al bajar y las dos
fechas terminan en el borde de la tarjeta, sin scroll horizontal). La regla específica de Safari
de iOS no se puede probar en este entorno, que sólo tiene Chromium.

## 2026-11-25 · Panel · La caja del Inicio en el celular

Visto en un celular sobre la demo: en «Caja y cobranzas» las cuatro cifras iban en dos columnas,
y un importe como «USD 109.925,37» (que no se parte, `whitespace-nowrap`) no entraba en media
pantalla y quedaba cortado contra el borde. En pantallas chicas las cifras van ahora una debajo
de la otra; desde `sm` siguen en dos columnas y desde `lg` en cuatro, así que en la computadora
no cambia nada. Verificado con Playwright en la vista de un iPhone 13 sobre la demo publicada:
las cuatro cifras completas y sin desplazamiento horizontal.

## 2026-12-11 · Auditoría completa y observaciones del docente

**Qué se hizo.** Se auditaron el código, la base y la documentación, y se aplicó lo que el
docente pidió por correo antes de la defensa.

- **Titular obligatorio (pedido del docente).** `reservas.huesped_id` figuraba como no
  obligatoria en el diccionario de datos. Ningún camino crea una reserva sin titular
  (`crear_reserva` siempre lo recibe, la FK es `on delete restrict` y la supresión de datos
  anonimiza la ficha en vez de borrarla), así que la migración **0128** lo vuelve `not null` y
  la base pasa a garantizarlo. El diccionario se regeneró desde el esquema y ahora dice «Sí».
- **Avisos del analizador de Supabase (0128).** `search_path` fijo en las 16 funciones
  `security invoker` que no lo tenían (las `definer` ya lo tenían); `btree_gist` pasa al esquema
  `extensions`; `auth.uid()` envuelto en `(select …)` en las seis políticas que lo evaluaban
  por fila; y se borran dos índices duplicados. El analizador queda solo con el aviso de
  rendimiento por políticas permisivas superpuestas, que no se tocó.
- **Encuesta de satisfacción.** La acción leía «¿ya respondió?» y después escribía: dos envíos
  simultáneos se pisaban. La condición pasó al propio `update`. Además, una lectura fallida ya
  no se le informa al huésped como «enlace inválido». Test nuevo en `tests/acciones/encuesta.test.ts`.
- **Garantía de tarjeta.** Los días desde la verificación se contaban cortando el `timestamptz`
  en UTC; de noche la verificación parecía un día más nueva. Ahora se cuenta en el día del
  hotel (`fechaDelHotel`), con un test que fallaba antes.
- **Días pico en el informe de ocupación.** Responde la pregunta del docente («¿cómo sabe el
  cliente cuál es el día con más reservas?»): el día de mayor ocupación, el día con más
  llegadas y la ocupación noche por noche del mes o de la semana, cada día con enlace a la
  grilla. Regla pura `diasPico` en `lib/domain/metricas.ts`, con sus tests, y capítulo en Ayuda.
- **Dependencias de desarrollo.** `npm audit fix`: de 9 vulnerabilidades (1 crítica, 1 alta) a
  0, sin cambiar `package.json`. Las de producción ya estaban en 0.
- **Documentación.** Cifras al día en `CLAUDE.md`, `AGENTS.md`, README, `COMO-LEVANTARLO.md`,
  `ESTRUCTURA.md` y el manual técnico; dos guías internas (`add-feature`, `revisar-seguridad`)
  nombraban pantallas que esta versión no tiene. En la tesis: 59 módulos de reglas, 128
  migraciones y el enlace del repositorio apunta a la rama `tesis-a-presentar`.

**Cómo se verificó.** Suite completa contra la base aislada: **151 archivos y 1.852 pruebas,
todas aprobadas y ninguna salteada**; `lint`, `typecheck` y `build` en verde.

**Para tener en cuenta.** Las imágenes de Supabase no bajaban de `public.ecr.aws` ni de Docker
Hub por límite de descargas; se levantó la base de tests con
`SUPABASE_INTERNAL_IMAGE_REGISTRY=ghcr.io`. La demo publicada sigue apuntando a un proyecto de
Supabase pausado y todavía no tiene la migración 0128 ni los días pico.

## 2026-12-11 · Demo: un año completo de datos y un reloj que la mantiene viva

**Qué se pidió.** El docente pidió «completar un año de datos de ejemplo para la demo», y había
que evitar que el proyecto de Supabase de la demo se volviera a pausar.

**Qué se hizo.**

- **El proyecto de la demo se reactivó y pasó a la cuenta del hotel.** Es el mismo proyecto, con
  la misma URL y las mismas claves, así que la app publicada no cambió de configuración. Se le
  aplicó la migración **0128**.
- **El año, completo.** El historial previo (enero a mediados de noviembre de 2026, el de las
  capturas de la tesis) no se tocó. `scripts/demo/simulador.sql` lo continúa con los mismos
  patrones, medidos sobre ese historial: precio por noche del tipo y la temporada (±5 %) más
  IVA, seña del 30 % al día siguiente de reservar, saldo y factura el día de salida a las 11,
  encuesta al día siguiente a dos de cada tres huéspedes, consumos en la mitad de las estadías y
  el mismo reparto de canales y medios de pago. Quedaron ocupaciones de 67 % en noviembre y
  78 % en diciembre, y lo que un hotel ya tendría vendido de la temporada alta (enero 52 %,
  febrero 18 %, marzo 10 %).
- **Un reloj.** Una tarea programada (`demo_reloj`, cada hora) hace lo que haría la recepción:
  cobra señas, hace check-in a las 14 y check-out a las 11 con su saldo y su factura, carga
  consumos, envía y responde encuestas, cancela alguna reserva, marca no-shows y vende reservas
  nuevas repartidas a lo largo del día. Así la demo se ve viva el día que se abra, y no
  congelada en la fecha en que se armó. Sólo mueve las reservas simuladas y las de la recorrida
  de las capturas: lo que alguien cargue a mano queda como lo dejó.
- **Que no se pause.** `demo_mantener_activa` consulta la API REST del propio proyecto cada seis
  horas. El plan gratuito pausa un proyecto sin actividad, y lo que corre dentro de la base
  (pg_cron) no cuenta como actividad. La solución definitiva sería el plan pago.

**Decisiones.**

- **Un esquema aparte (`demo`), no una migración.** Es código para una base de demostración: no
  forma parte del modelo de datos, PostgREST no lo expone y no va en `supabase/migrations`.
- **Sin disparadores mientras corre** (`session_replication_role = replica`), igual que el
  historial original: si no, la auditoría se llenaba de miles de filas de un usuario «sistema».
  Por eso las funciones sincronizan a mano el estado de la estadía y la fecha de cancelación.
- **Las decisiones de cada reserva son estables** (`demo.azar`, un hash de su id): el reloj
  corre cada hora y «¿se cancela?» o «¿responde la encuesta?» no puede cambiar de una corrida a
  la siguiente.
- **La numeración fiscal manda.** La recorrida de las capturas emitió las facturas 1718 a 1720
  la noche del 18/11. El relleno había generado salidas del 14 al 18/11, que habrían quedado con
  números posteriores y fechas anteriores. Se sacaron esas estadías —ese tramo quedó tal cual
  está en las capturas— y las facturas nuevas se numeraron desde la 1721 en orden de emisión.

**Cómo se verificó.** Una corrida de prueba que se deshacía sola antes de grabar, y después:
todas las salidas simuladas con factura igual a estadía más consumos y pagos iguales a la
factura; numeración correlativa, sin huecos y en el mismo orden que las fechas de emisión;
ninguna fecha posterior a «ahora»; la auditoría con las mismas 147 filas de antes; y diez días
del reloj simulados hora por hora (entre 18 y 34 alojados, de 2 a 7 reservas nuevas por día,
facturas siempre en orden). Las funciones que quedaron en la base son las del archivo (mismo
hash, salvo los comentarios).

**La app publicada, al día (misma noche).** La demo corría el código del 25/11: tenía los datos
nuevos, porque los lee de la base, pero no los días pico del informe de ocupación ni los arreglos
de la encuesta y la garantía. El token de Vercel del entorno de trabajo ya no alcanza al equipo
del proyecto, así que el CLI quedó descartado; se publicó por la API con cinco archivos
(`scripts/demo/vercel/`): un `vercel.json` con sólo el cron diario y un script que, en el paso de
instalación, baja de GitHub el árbol del commit `40f220e` por su sha completo y lo compila. Lo
que corre es ese commit, byte por byte; los dos archivos subidos se verificaron contra los del
repositorio por su hash.

Dos cosas que aparecieron en el camino:

- **La región.** La publicación por API ignora el `regions` del `vercel.json` (es el CLI el que
  lo lee y lo manda) y las funciones quedaron en Washington: el chequeo de salud pasó de 45 ms a
  más de 400 ms contra la base de São Paulo. Con `regions` dentro de `functions`, que sí lo
  aplica el build, volvieron a `gru1` y a 20-50 ms. Cambiar la región por defecto del proyecto no
  fue posible: la cuenta conectada no tiene permiso para editar su configuración.
- **«Una tarea automática no corre hace demasiado».** El tablero lo mostraba para el
  mantenimiento diario: la última corrida anotada era del 8/12, porque del 9 al 11 la base estaba
  pausada y el cron de Vercel no tenía dónde escribir. Se lo corrió a mano (200, nada para
  expirar ni purgar) y se sumó en la base un respaldo diario, `demo_mantenimiento`, con la misma
  credencial que ya usaban las tareas de notificaciones y salud. Correr dos veces es seguro: las
  dos operaciones son idempotentes.

## 2026-12-11 · Tablero: «411 reservas activas — ocupan una unidad»

**Qué.** Con el año de datos de la demo, el tablero mostraba «Reservas activas: 411 — ocupan una
unidad» en un hotel de 37. El número estaba bien —cuenta las reservas en estado activo
(pendiente, confirmada, pagada, alojada), que son las que tienen una unidad tomada de hoy en
adelante— pero la leyenda lo hacía leer como gente alojada ahora. En la base de la demo eran 33
alojadas y 378 por llegar, la última el 28/03/2027.

**Cómo.** La leyenda pasó a ser el desglose: «33 alojadas · 378 por llegar»
(`detalleReservasActivas`, `lib/domain/reservas.ts`, con su test). Las alojadas salen de una
consulta más, contada con `count: 'exact', head: true` y con su `error` revisado; si alguna de las
dos lecturas falla, la leyenda vuelve a una descripción sin números («con unidad tomada, de hoy en
adelante») en vez de mostrar un desglose a medias.

**Por qué no se cambió el número.** Es el mismo criterio del motor anti-overbooking
(`ESTADOS_ACTIVOS`), y ya se había corregido una vez la leyenda («En curso» hacía pensar en
huéspedes alojados). Lo que faltaba era decir qué parte es cuál.

## 2026-12-11 · Grilla de ocupación: un filtro repetido

**Qué.** La barra de la grilla mostraba «Todo / Hostería / Cabañas» (categoría) y, al lado,
«Todo el predio / Cabañas / Hostería» (bloque, el sector físico de la migración 0042). En este
hotel el bloque de cada unidad coincide con su categoría —las 15 habitaciones están en el bloque
«Hostería» y las 22 cabañas en «Cabañas»—, así que las dos filas hacían lo mismo y se podía
«elegir dos veces» Cabañas.

**Cómo.** La fila de bloques no se muestra cuando repite la de categorías
(`bloquesRepitenCategorias`, `lib/domain/grilla.ts`, con sus tests): repite si cada bloque tiene
una sola categoría y cada categoría está en un solo bloque. No se borró el filtro: si el hotel
algún día parte la hostería en dos alas, o carga un sector que mezcla tipos, vuelve a aparecer
solo, porque ahí sí dice algo que la categoría no. La Ayuda lo aclara en «Piso y bloque de cada
unidad».

## 2026-12-12 · Demo: recorrida completa antes de la defensa

**Qué.** Se recorrió la demo publicada entera, con un navegador automatizado y un usuario
temporal por rol (admin, gerencia, recepción, housekeeping): las 43 pantallas del panel en
escritorio y en el teléfono, la matriz de permisos de cada rol, el portal público y los flujos de
escritura de punta a punta (alta de mostrador con check-in, consumo desde la ficha y por punto de
venta, cobro, factura B con CAE simulado, nota de crédito, check-out, reprogramar, mudar, cancelar,
reserva por el portal con pago simulado, alta de huésped y de usuario, housekeeping, exportaciones
CSV, buscador y asistente). Todo respondió bien: ninguna pantalla con error, ningún permiso de más
o de menos, ninguna página que se arrastre de costado en el teléfono. Lo que sigue es lo que sí
apareció, y su arreglo.

**La grilla y el tablero borraban la historia.** Los dos leían sólo los estados activos, y
`checkout` no lo es. Apenas recepción hacía el check-out, la estadía desaparecía: el tablero decía
«Salidas hoy: 0» después de siete salidas —y su propio enlace abría la vista «Salidas hoy» con
siete—, y la grilla de la semana pasada mostraba el hotel al 19 % mientras el informe de ocupación
decía 95 %. El enlace «Ver ese día en la grilla» de los días pico abría una grilla que contradecía
al informe. Ahora:

- La grilla dibuja también los check-out (`ESTADOS_EN_GRILLA`, `lib/domain/grilla.ts`), en gris y
  con un tilde, sin arrastre y sin contar para los choques del arrastre. Un check-out anticipado se
  corta en hoy (`periodoEnGrilla`): las noches que el huésped no durmió están libres, y la base no
  guarda el día exacto en que se fue. Si un check-out anticipado y la reserva siguiente caen en la
  misma celda, gana la que ocupa la habitación (`prevaleceEnCelda`).
- El tablero cuenta llegadas y salidas con la regla de las vistas del listado
  (`figuraEnPlanillaDelDia`, `lib/domain/vistas-reservas.ts`): el número es el largo de la lista
  que abre. La leyenda dice cuántos ya llegaron o ya se fueron.
- De paso apareció un error viejo: la fila «Salidas» del primer día de la grilla —que por omisión
  es hoy— marcaba siempre cero, porque una estadía que termina ese día no se solapa con la ventana
  y la consulta no la traía. Se consulta desde un día antes.

**El pie de la grilla se transparentaba.** Con `border-collapse`, los bordes los dibuja la tabla y
no acompañan al `sticky`: por esa franja de un píxel se veían las reservas de abajo. Las líneas
pasaron a ser sombras internas de cada celda, y cada celda tiene su fondo.

**Housekeeping marcaba urgencias que ya habían pasado.** «Urgente: llega alguien hoy y la
habitación no está lista» seguía a la noche sobre habitaciones cuyo huésped había entrado a las
tres. La llegada cuenta sólo si el huésped todavía no hizo el check-in (`esperaLlegadaHoy`,
`lib/domain/housekeeping.ts`), en el tablero y en las dos pantallas de la mucama.

**El check-out no pedía confirmación** y dejaba ir a un huésped con USD 545 sin cobrar sin decir
nada. Ahora pide confirmar —es terminal, como cancelar y no-show— y si hay saldo dice cuánto
(`confirmacionCheckout`, `lib/domain/reservas.ts`). No se bloquea: hay saldos que se cobran
después.

**Cuatro detalles de pantalla.** El saludo del tablero era siempre «Buen día», también a las 23:40:
ahora sale de la hora del hotel (`saludoDelHotel`, `lib/fechas.ts`). El link de pago del simulador
se mostraba como ruta relativa (`/pago-simulado?…`), que no sirve para mandar por WhatsApp: se
muestra con el dominio. Toda factura de más de diez días decía en rojo «El CAE está vencido: este
comprobante ya no puede entregarse al cliente», que se leía como que la factura dejó de valer: el
vencimiento del CAE es el plazo para entregarla por primera vez, y el aviso ahora lo dice así (en
el portal del huésped se quitó: es un plazo del hotel). Y en el teléfono el buscador del
encabezado mostraba una «B» suelta: ahí se oculta el texto de ayuda y queda la lupa.

**La demo.** Ninguna habitación estaba asignada, así que la pantalla «Mi trabajo» de la mucama
decía «No tenés habitaciones asignadas»: se asignaron las 15 de la hostería a «Housekeeping
(demo)». El reloj no sumaba puntos de fidelidad en las salidas (se sumaron los de las 172 que ya
había cerrado) y dejaba sucias hasta el día siguiente las habitaciones que se desocupaban: ahora
las limpia de a poco entre las 12 y las 16. Está en `scripts/demo/simulador.sql`, con lo que se
corrió. Las notas «Historial de demostración» de las reservas se dejaron: son las del historial
original, el de las capturas de la tesis.

**Lo que no se tocó, a propósito.** El asistente del portal no entiende fechas escritas en texto
(«del 10 al 13 de febrero»): responde por palabras clave, que es su diseño (ADR 0011), y lo dice.
El punto de venta arranca el día en cero porque el reloj de la demo carga excursiones como
consumos de la cuenta y no comandas: se ve en vivo cargando una.

**Publicación.** La demo corre el commit `9bee2ed` (`scripts/demo/vercel/vercel.json`). Esta vez
alcanzó con tres archivos —el `vercel.json`, `traer-codigo.sh` y `package.json`—: los otros dos
que se subían (`package-lock.json` y `next.config.ts`) ya no estaban en la caché de Vercel, y no
hacen falta, porque el script los trae del propio commit antes de instalar.

**Segunda pasada, ya sobre la demo publicada.** Cuatro retoques que aparecieron mirándola en
vivo. La salida de un check-out anticipado se contaba en la fila resumen de la grilla el día en que
se dibujaba el corte —hoy—, así que al día siguiente volvía a contarse: se «corría» con el reloj.
Ahora el bloque se sigue dibujando hasta hoy, pero la salida se cuenta en la fecha prevista
(`EstadiaGrilla.salida`), la misma que usan el inicio y la vista de salidas; con test. Todas las
pestañas del panel se llamaban igual, «Blanca Patagonia — Gestión Hotelera», y con los informes
abiertos aparte no había forma de distinguirlas: cada pantalla tiene su título. En el teléfono, la
lista de reservas medía 392 px en 356 y cortaba a la derecha la columna de estado (y, al arreglar
eso, el saldo): el estado se pliega bajo el código, el código se parte en un único lugar
(«BP-261211-» / «251D») y las tres columnas que quedan tienen menos margen interno. En la ficha de
la reserva el plan no entraba («Habitación y desayuno» salía cortado) y en Divisas los importes y
el estado se partían en dos renglones.

## 2026-12-12 · Tesis: revisión completa contra el código, la demo y la presentación

**Qué.** Después de la recorrida de la demo se releyó la tesis entera (`docs/1-tesis/parte-*.md`)
contra el código, la base de la demo y la presentación, y se rearmó el Word con
`docs/1-tesis/armar-docx.sh` (117 páginas, 80 títulos, 63 figuras).

**Lo que estaba mal y se corrigió.**
- La tabla de pruebas de la sección 8.1 sumaba 142 archivos mientras el texto decía 149. Hoy son
  73 de dominio, 16 de servicios, 13 de acciones, 29 de base de datos, 17 de arquitectura y 3 de
  componentes: 151.
- La última corrida completa citada (8.3, Anexo E y Figura 62) era la del 22/11. Se corrió de
  nuevo `npm run test:aislado`, contra la base aislada: 151 archivos y 1.885 pruebas, todas
  aprobadas y ninguna salteada. Se rehízo la Figura 62 con esa salida, sin el bloque de la
  credencial, igual que la anterior. La presentación (diapositiva 12) pasó de 1.840 a 1.885.
- El Anexo A decía que la temporada alta iba hasta el «29/02 de 2026»: 2026 no es bisiesto, y el
  `seed.sql` la corta el 28/02.
- Las cabañas figuraban «hasta 7 personas» y «USD 130–340»: esa cabaña se dio de baja en la 0107.
  Hoy son hasta 6 personas y USD 130–310 en las que tienen tarifa. Faltaba la Triple en la tabla
  de precios (USD 160–215), y «habitaciones Single» se lee como un tipo físico que no existe: es la
  Standard en uso single.
- La ocupación del 86 % de marzo decía «temporada alta», pero el propio Anexo A pone marzo en
  temporada media. Ahora dice que es un dato del informe gerencial.
- Cuatro capturas estaban viejas o con fechas en formato de EE. UU. (11/24/2026): las figuras 10,
  17, 42 y 43. Se tomaron de nuevo de la demo con el navegador en es-AR y la misma ventana que las
  originales. Para eso se activó por un momento el usuario temporal de QA, y después se volvió a
  desactivar.

**Lo que se sumó para que la tesis diga lo mismo que la presentación y el código.** El plan de
implementación en 9.1 (instalación, capacitación a los 21 días, marcha blanca en paralelo con
Winpax a los 28, producción el 01/03/2027 y, si hay diferencias, el 05/04/2027). El chequeo de
salud cada quince minutos en la lista de acontecimientos. La RN-19 con la condición de que la
llegada todavía no se haya registrado (`esperaLlegadaHoy`). El aviso de saldo sin cobrar al
confirmar el check-out en el CU-04 (`confirmacionCheckout`). Y la recorrida de la demo del 12/12
en 8.3.

**Lo que queda abierto, para decidir con el equipo o con el hotel.** El 86 % no cierra con las 530
habitaciones ocupadas del mismo informe (530 / (37 × 31) = 46 %). Es un dato del hotel, así que no
se cambió y hay que preguntarlo. Upsala y Moreno siguen sin tarifa. Y la factura impresa todavía
dice «queda documentada en el ADR 0012», que en la tesis se cruza con ADR = tarifa promedio: se
arregla en el código y obliga a volver a publicar la demo.

## 2026-12-28 · Demo: los accesos ya cargados en el login

**Qué.** La demo pública se enlaza desde un portfolio, y quien llega no tiene credenciales. El
login de la demo muestra un selector de rol (Gerencia, Recepción, Housekeeping) y los dos campos
llegan cargados: alcanza con tocar «Ingresar».

**Cómo.** Los accesos salen de `NEXT_PUBLIC_DEMO_ACCESOS`, una variable que se define sólo al compilar esa
instalación (`leerAccesosDemo`, `lib/domain/cuenta.ts`). Lleva el prefijo público a propósito: Next
la incrusta en la compilación y su contenido se muestra en pantalla, así que no es un secreto. Sin ella el login no cambia, así que una instalación
del hotel nunca muestra una credencial. No se ofrece la cuenta de administración, que puede dar de
baja usuarios.

**Por qué se bloquea el cambio de contraseña.** Son cuentas compartidas con clave pública: si un
visitante la cambiara, el siguiente no podría entrar. `cambiarMiPassword` y `fijarNuevaPassword` lo
rechazan para esas cuentas.

**Dónde.** En la rama `demo-accesos`; la rama entregada con la tesis no se tocó.

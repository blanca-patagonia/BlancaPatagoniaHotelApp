#!/usr/bin/env bash
# Publicación de la DEMO en Vercel: trae el código EXACTO de un commit de GitHub.
#
# La demo es un proyecto de Vercel sin repositorio vinculado (blanca-patagonia-demo). En lugar de
# subirle los archivos uno por uno, se publica con cinco —este script y el vercel.json de esta
# carpeta, más package.json, package-lock.json y next.config.ts para que Vercel reconozca el
# proyecto— y el paso de instalación baja el commit indicado desde GitHub (el repositorio es
# público) y lo extiende sobre el directorio del build. Así lo que corre en la demo es, byte por
# byte, el árbol de ese commit, y el commit queda escrito en el vercel.json de la publicación.
#
# Se excluye el vercel.json del repositorio: el del sistema declara los crons de 5 y 15 minutos,
# que el plan Hobby de Vercel rechaza, y el de la demo deja sólo el diario (las notificaciones y
# la salud los dispara pg_cron desde la base de la demo). Tampoco se traen tests/, e2e/, docs/ ni
# supabase-tests/, que no forman parte de la aplicación.
#
# ⚠️ La región va en `functions`, no sólo en `regions`. Una publicación por API (sin el CLI)
# ignora el `regions` de arriba —es el CLI el que lo lee y lo manda— y las funciones quedaban en
# Washington (iad1), a 120 ms de la base de São Paulo en cada consulta. El `regions` por función
# sí lo aplica el build.
#
# Además se sube `construir.sh`, que no está en el repositorio: define NEXT_PUBLIC_DEMO_ACCESOS (los
# accesos que el login de la demo muestra cargados, ver docs/3-manuales/despliegue.md §1.3) y corre
# `npm run build`.
#
# Uso (lo invoca Vercel, desde el installCommand de vercel.json):
#   COMMIT=<sha completo> bash traer-codigo.sh && npm install
set -euo pipefail

: "${COMMIT:?Falta COMMIT: el sha completo del commit a publicar}"
if [[ ! "$COMMIT" =~ ^[0-9a-f]{40}$ ]]; then
  echo "COMMIT tiene que ser un sha completo de 40 caracteres (un nombre de rama cambia solo)" >&2
  exit 1
fi

curl -fsSL "https://codeload.github.com/blanca-patagonia/BlancaPatagoniaHotelApp/tar.gz/${COMMIT}" \
  | tar xz --strip-components=1 \
      --exclude='*/vercel.json' \
      --exclude='*/tests' \
      --exclude='*/e2e' \
      --exclude='*/docs' \
      --exclude='*/supabase-tests'

echo "Código del commit ${COMMIT} listo para instalar y compilar"

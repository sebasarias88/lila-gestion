# Lila Gestión

Sistema de ventas, inventario, caja y facturación electrónica para Lila Store (Armenia y Quimbaya).

> Esta versión es el **demo**: funciona sin servidor, con datos de prueba guardados en el navegador (localStorage). La estructura de pantallas, hooks y caché es la misma que tendrá el sistema real con Supabase.

## Arrancar (sistema real, base de datos local)

```bash
pnpm install
pnpm db:migrate:local   # crea las tablas en la base D1 local (.wrangler/)
pnpm dev                # http://localhost:5173
```

La primera vez pide crear el usuario de la dueña (correo, contraseña y PIN).
Después cada equipo se abre con ese correo y contraseña, y cada persona entra con su PIN.

Para el demo público (datos en el navegador, sin base de datos): `pnpm dev:demo`.

## Publicar el sistema real en la cuenta de Cloudflare de Lila

```bash
pnpm wrangler logout                     # si estabas con otra cuenta
pnpm wrangler login                      # entra con la cuenta de Lila
pnpm wrangler d1 create lila-gestion     # copia el database_id que imprime
# pega ese id en wrangler.jsonc → d1_databases → database_id
pnpm db:migrate                          # crea las tablas en Cloudflare
pnpm run deploy                          # publica en https://lila-gestion.<subdominio>.workers.dev
```

Opcional: `pnpm wrangler secret put TELEGRAM_BOT_TOKEN` para las alertas.
La facturación queda en modo de prueba (`DIAN_MODE = "simulated"` en wrangler.jsonc) hasta conectar el proveedor.

## Publicar el demo público

```bash
pnpm run deploy:demo                     # https://lila-gestion-demo.<subdominio>.workers.dev
```

## Base de datos

- `migrations/` tiene las tablas. Cada cambio de tablas es un archivo nuevo (`0002_…sql`); nunca se edita uno ya aplicado.
- Cada registro guarda su JSON completo en `data` (mismos tipos de `src/lib/types.ts`) y columnas para filtrar (`at`, `branch`, `status`, `ref`).
- El inventario vive en la tabla `stock` y solo cambia con `qty = qty + ?`, así dos ventas al tiempo nunca se pisan.
- Copias: D1 guarda el historial y se puede volver a cualquier momento de los últimos días (`wrangler d1 time-travel`).

## Stack

- React 19 + Vite + TypeScript
- Tailwind CSS 4
- TanStack Router (rutas con `createHashHistory` para que el demo funcione en cualquier hosting estático)
- TanStack Query (caché, mutaciones e invalidación)
- Zustand (sesión y carrito persistidos)

## Estructura

```
worker/               API en Cloudflare Workers (asistente IA y Telegram)
  assistant/manual.ts Manual del sistema por rol: la única fuente del asistente
src/
  features/assistant  Chat de ayuda
  features/notifications  Alertas: vista previa tipo Telegram y envío real
  lib/
    types.ts          Modelo de datos (productos, ventas, traslados, cartera…)
    mock/seed.ts      Datos de prueba
    mock/db.ts        "Backend" del demo. En el sistema real se reemplaza por Supabase
    queries.ts        Hooks de TanStack Query y llaves de caché (qk)
    online.ts         Estado de conexión y sincronización al volver el internet
    pricing.ts        Precios por lista (detal / distribuidor) y recargos
    session.ts        Usuario actual y carrito
  components/         UI reutilizable (Button con loading, Select propio, Modal, Skeleton…)
  pages/              Una pantalla por módulo
```

## Cómo funciona el modo sin internet (offline)

1. **Local-first**: una venta se guarda primero en el equipo (venta, inventario y caja). No depende del internet.
2. **Documento DIAN en cola**: si no hay conexión, el tiquete o la factura queda en estado `pendiente`.
3. **`onlineManager` de TanStack Query** detecta cuando vuelve la conexión (`src/lib/online.ts`) y llama a `api.syncPending()`, que envía los documentos pendientes.
4. **ID generado en el equipo** (`crypto.randomUUID()`) para cada venta: si un envío se reintenta, nunca se duplica.

En el demo hay un botón "En línea / Sin internet" en la barra superior para simularlo.

En el sistema real se suma:

- Persistencia de la caché de TanStack Query en IndexedDB (`persistQueryClient`), para que el catálogo cargue sin red.
- Cola de ventas pendientes en IndexedDB (Dexie) en lugar de localStorage.
- Service worker (PWA) para que la app abra sin internet.

## Facturación electrónica (sistema real)

El sistema no habla directo con la DIAN: envía la venta a un **proveedor tecnológico** por API. El proveedor arma el XML UBL 2.1, lo firma, lo valida con la DIAN y devuelve el CUFE, el QR y el PDF. Las devoluciones generan **nota crédito**; nunca se borra un documento.

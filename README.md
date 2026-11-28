# Lila Gestión

Sistema de ventas, inventario, caja y facturación electrónica para Lila Store (Armenia y Quimbaya).

> Esta versión es el **demo**: funciona sin servidor, con datos de prueba guardados en el navegador (localStorage). La estructura de pantallas, hooks y caché es la misma que tendrá el sistema real con Supabase.

## Arrancar

```bash
pnpm install
pnpm dev
```

Usuarios del demo: **Diana** (dueña, PIN `1234`), **Valentina** (vendedora Armenia) y **Camila** (vendedora Quimbaya).

## Desplegar el demo en Cloudflare (link para la clienta)

```bash
pnpm wrangler login          # una sola vez
pnpm run deploy              # build + wrangler deploy → https://lila-gestion-demo.<tu-cuenta>.workers.dev
```

- El **asistente de IA** (botón Ayuda) usa Cloudflare Workers AI: gratis hasta 10.000 neuronas al día (unos cientos de preguntas). Solo responde de verdad desplegado; en local (`pnpm dev`) responde un texto de prueba porque `.dev.vars` tiene `ASSISTANT_FAKE=on`.
- **Telegram (opcional)**: crea el bot con @BotFather y guarda el token con `pnpm wrangler secret put TELEGRAM_BOT_TOKEN`. Luego en el demo: Configuración → Notificaciones → Buscar chats → Conectar.
- El manual que usa el asistente está en `worker/assistant/manual.ts`. Si cambia una pantalla o un botón, hay que actualizarlo.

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

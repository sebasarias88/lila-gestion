/** WhatsApp message that goes with a quote. The owner can change it in Configuración → Cotizaciones. */
export const DEFAULT_QUOTE_MESSAGE = `¡Hola, {cliente}! 💜

Te compartimos la cotización *{numero}* de {tienda}:

{productos}

*Total: {total}*
Válida hasta el {vigencia}.

Si quieres confirmar tu pedido o tienes alguna pregunta, respóndenos por aquí. ¡Será un gusto atenderte! ✨`

export type QuoteMessageData = { cliente: string; numero: string; total: string; vigencia: string; productos: string; tienda: string }

export const quoteMessageFields: { key: keyof QuoteMessageData; label: string }[] = [
  { key: 'cliente', label: 'Nombre del cliente' },
  { key: 'numero', label: 'Número de la cotización' },
  { key: 'productos', label: 'Lista de productos' },
  { key: 'total', label: 'Total' },
  { key: 'vigencia', label: 'Fecha de vigencia' },
  { key: 'tienda', label: 'Nombre de la tienda' },
]

export const fillQuoteMessage = (template: string | undefined, data: QuoteMessageData) =>
  (template?.trim() ? template : DEFAULT_QUOTE_MESSAGE).replace(/\{(\w+)\}/g, (all, key: string) => (key in data ? data[key as keyof QuoteMessageData] : all))

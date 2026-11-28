import toast from 'react-hot-toast'

const embedded = () => {
  try {
    return window.self !== window.top
  } catch {
    return true
  }
}

/** Opens WhatsApp or any external page. A real link click works where window.open is blocked. */
export function openExternal(url: string) {
  const a = document.createElement('a')
  a.href = url
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** Prints the 80 mm ticket or the quote. Inside the shared demo viewer printing is disabled. */
export function printPage() {
  if (embedded()) {
    toast('En el sistema instalado imprime directo en la impresora de 80 mm y abre el cajón.', { icon: '🖨️' })
    return
  }
  window.print()
}

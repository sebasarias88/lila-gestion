import { useEffect, useRef, useState } from 'react'
import { Camera, Loader2, X } from 'lucide-react'
import { Button } from './ui'

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> }

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'itf', 'codabar', 'qr_code'] as const

/**
 * Phone camera as a barcode reader. Chrome on Android reads codes natively; on iPhone (no native
 * reader) the same reader comes as WebAssembly the first time it is used.
 */
async function createDetector(): Promise<Detector> {
  const Native = (globalThis as { BarcodeDetector?: new (o: { formats: string[] }) => Detector & {} }).BarcodeDetector
  if (Native) {
    try {
      return new Native({ formats: [...FORMATS] })
    } catch {
      /* unsupported formats on this device: fall back */
    }
  }
  const { BarcodeDetector } = await import('barcode-detector/ponyfill')
  return new BarcodeDetector({ formats: [...FORMATS] }) as unknown as Detector
}

export function CameraScanner({ open, onClose, onCode, title = 'Escanear código de barras' }: { open: boolean; onClose: () => void; onCode: (code: string) => void; title?: string }) {
  const video = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<'starting' | 'scanning' | 'error'>('starting')
  const [error, setError] = useState('')
  // Callbacks change on every render of the parent; the camera must not restart for that.
  const handlers = useRef({ onClose, onCode })
  useEffect(() => {
    handlers.current = { onClose, onCode }
  })

  useEffect(() => {
    if (!open) return
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let stopped = false
    setState('starting')
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no deja usar la cámara. Abre el sistema en Chrome o Safari.')
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
        if (stopped) return
        const el = video.current!
        el.srcObject = stream
        await el.play()
        const detector = await createDetector()
        setState('scanning')
        const tick = async () => {
          if (stopped) return
          try {
            if (el.readyState >= 2) {
              const found = await detector.detect(el)
              const code = found.find(f => f.rawValue?.trim())?.rawValue.trim()
              if (code) {
                navigator.vibrate?.(80)
                stopped = true
                handlers.current.onCode(code)
                handlers.current.onClose()
                return
              }
            }
          } catch {
            /* frame not ready */
          }
          timer = setTimeout(tick, 180)
        }
        tick()
      } catch (e) {
        const msg =
          (e as Error).name === 'NotAllowedError'
            ? 'No hay permiso para usar la cámara. Actívalo en el candado de la barra de direcciones y vuelve a intentar.'
            : (e as Error).message || 'No se pudo abrir la cámara'
        setError(msg)
        setState('error')
      }
    })()
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      stream?.getTracks().forEach(t => t.stop())
    }
  }, [open])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black">
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <span className="font-bold">{title}</span>
        <button onClick={onClose} className="rounded-lg p-2 hover:bg-white/10 cursor-pointer" aria-label="Cerrar">
          <X className="size-6" />
        </button>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover" />
        {state === 'scanning' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-40 w-[80%] max-w-md rounded-2xl border-4 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
              <div className="mx-4 mt-[4.5rem] h-0.5 animate-pulse bg-red-500" />
            </div>
          </div>
        )}
        {state === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white">
            <Loader2 className="size-8 animate-spin" />
            Abriendo la cámara…
          </div>
        )}
        {state === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center text-white">
            <p className="max-w-sm">{error}</p>
            <Button variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
          </div>
        )}
      </div>
      <p className="px-4 py-4 text-center text-sm text-white/80">Apunta al código de barras del producto. Se lee solo.</p>
    </div>
  )
}

/** Small camera button that opens the scanner. */
export function ScanButton({ onCode, className, label }: { onCode: (code: string) => void; className?: string; label?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" variant="secondary" className={className} icon={<Camera className="size-4" />} onClick={() => setOpen(true)} title="Escanear con la cámara">
        {label}
      </Button>
      <CameraScanner open={open} onClose={() => setOpen(false)} onCode={onCode} />
    </>
  )
}

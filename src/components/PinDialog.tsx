import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Button, Input, Modal } from './ui'
import { auth, mode, staticData } from '@/lib/backend'

/** Sensitive actions (void, returns, discounts, adjustments) need the owner's PIN. */
export function PinDialog({ open, onClose, onApproved, action }: { open: boolean; onClose: () => void; onApproved: (ownerId: string) => void; action: string }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const owner = staticData.users.find(u => u.role === 'owner')!
  const submit = async () => {
    if (mode === 'demo') {
      if (pin === owner.pin) {
        setPin('')
        setError('')
        onApproved(owner.id)
      } else setError('PIN incorrecto. El intento queda registrado en auditoría.')
      return
    }
    // Real system: the server checks the PIN and authorizes this device for a few minutes.
    setBusy(true)
    try {
      const { ownerId } = await auth.approve(pin)
      setPin('')
      setError('')
      onApproved(ownerId)
    } catch (err) {
      setError((err as Error).message)
      setPin('')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Autorización de la dueña"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={busy} disabled={pin.length < 4}>
            Autorizar
          </Button>
        </>
      }
    >
      <div className="mb-4 flex items-start gap-3 rounded-2xl bg-lila-50 p-3 text-sm">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-lila-600" />
        <div>
          <div className="font-bold">{action}</div>
          <div className="text-ink-soft">
            Esta acción requiere el PIN de {owner?.name ?? 'la dueña'}.{mode === 'demo' && ' En el demo el PIN es 1234.'}
          </div>
        </div>
      </div>
      <Input
        label="PIN"
        type="password"
        inputMode="numeric"
        autoFocus
        maxLength={6}
        value={pin}
        onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
        onKeyDown={e => e.key === 'Enter' && submit()}
        className="text-center text-2xl tracking-[0.5em]"
      />
      {error && <p className="mt-2 text-sm font-semibold text-bad">{error}</p>}
    </Modal>
  )
}

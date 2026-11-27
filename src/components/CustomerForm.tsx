import { useState } from 'react'
import toast from 'react-hot-toast'
import { Button, Input, Modal, Select } from './ui'
import { api } from '@/lib/mock/db'
import { qk, useAction } from '@/lib/queries'
import { nitCheckDigit } from '@/lib/format'
import type { Customer } from '@/lib/types'

const empty: Omit<Customer, 'id'> = { name: '', docType: 'CC', docNumber: '', email: '', phone: '', city: 'Armenia', address: '', kind: 'detal', reminderEveryDays: 0 }

/** Collects exactly what the DIAN needs to invoice a person or a company (NIT with check digit). */
export function CustomerForm({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated?: (c: Customer) => void }) {
  const [c, setC] = useState(empty)
  const create = useAction(api.createCustomer, [qk.customers])
  const dv = c.docType === 'NIT' && c.docNumber.length >= 6 ? nitCheckDigit(c.docNumber) : null
  const set = <K extends keyof typeof c>(k: K, v: (typeof c)[K]) => setC(prev => ({ ...prev, [k]: v }))
  const valid = c.name.trim().length > 2 && c.docNumber.length >= 5 && /\S+@\S+\.\S+/.test(c.email)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nuevo cliente"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={!valid}
            loading={create.isPending}
            onClick={async () => {
              const created = await create.mutateAsync(c)
              toast.success('Cliente creado')
              setC(empty)
              onCreated?.(created)
              onClose()
            }}
          >
            Guardar cliente
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Nombre o razón social" value={c.name} onChange={e => set('name', e.target.value)} className="sm:col-span-2" autoFocus />
        <Select
          label="Tipo de documento"
          value={c.docType}
          onChange={v => set('docType', v)}
          options={[
            { value: 'CC', label: 'Cédula de ciudadanía' },
            { value: 'NIT', label: 'NIT' },
            { value: 'CE', label: 'Cédula de extranjería' },
            { value: 'PP', label: 'Pasaporte' },
          ]}
        />
        <Input
          label="Número"
          inputMode="numeric"
          value={c.docNumber}
          onChange={e => set('docNumber', e.target.value.replace(/\D/g, ''))}
          hint={dv !== null ? `Dígito de verificación calculado: ${dv} → ${c.docNumber}-${dv}` : undefined}
        />
        <Input label="Correo (para enviar la factura)" type="email" value={c.email} onChange={e => set('email', e.target.value)} />
        <Input label="Celular / WhatsApp" inputMode="tel" value={c.phone} onChange={e => set('phone', e.target.value.replace(/\D/g, ''))} />
        <Input label="Ciudad" value={c.city} onChange={e => set('city', e.target.value)} />
        <Input label="Dirección" value={c.address} onChange={e => set('address', e.target.value)} />
        <Select
          label="Tipo de cliente"
          value={c.kind}
          onChange={v => set('kind', v)}
          options={[
            { value: 'detal', label: 'Detal' },
            { value: 'mayorista', label: 'Mayorista / distribuidor' },
          ]}
        />
        <Select
          label="Recordatorio de fiados por WhatsApp"
          value={String(c.reminderEveryDays) as '0' | '5' | '7' | '15'}
          onChange={v => set('reminderEveryDays', Number(v))}
          options={[
            { value: '0', label: 'Sin recordatorio' },
            { value: '5', label: 'Cada 5 días' },
            { value: '7', label: 'Cada 7 días' },
            { value: '15', label: 'Cada 15 días' },
          ]}
        />
      </div>
    </Modal>
  )
}

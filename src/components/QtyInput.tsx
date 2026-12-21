import { useState } from 'react'

/**
 * Whole-number quantity field. The person can clear it and type freely; the value is
 * limited to [min, max] only when the field loses focus, and focusing selects the
 * current number so typing replaces it.
 */
export function QtyInput({ value, onChange, min = 0, max, className }: { value: number; onChange: (n: number) => void; min?: number; max?: number; className?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min, Math.floor(n)))
  return (
    <input
      type="text"
      inputMode="numeric"
      value={draft ?? String(value)}
      onFocus={e => {
        setDraft(String(value))
        e.target.select()
      }}
      onChange={e => {
        const text = e.target.value.replace(/\D/g, '')
        setDraft(text)
        if (text !== '') onChange(clamp(Number(text)))
      }}
      onBlur={() => {
        onChange(clamp(draft ? Number(draft) : min))
        setDraft(null)
      }}
      className={className}
    />
  )
}

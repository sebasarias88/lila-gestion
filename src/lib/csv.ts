import toast from 'react-hot-toast'

/** Builds a CSV that Excel opens correctly in Spanish (semicolons + BOM) and downloads it. */
export function downloadCsv(filename: string, header: string[], rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const s = String(v)
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const text = '﻿' + [header, ...rows].map(r => r.map(cell).join(';')).join('\r\n')
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast.success(`${filename} descargado. Se abre en Excel.`)
  } catch {
    toast.error('Este navegador no permite descargar desde el demo')
  }
}

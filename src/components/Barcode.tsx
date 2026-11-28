/**
 * EAN-13 barcode drawn as SVG (no library). Readable by any USB barcode reader.
 * Codes that are not 13 digits fall back to a plain text label.
 */
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111']
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100']
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']

/** Sets the last digit to the correct EAN-13 check digit. */
export function withCheckDigit(code: string) {
  const d = code.slice(0, 12).split('').map(Number)
  const sum = d.reduce((a, n, i) => a + n * (i % 2 ? 3 : 1), 0)
  return code.slice(0, 12) + ((10 - (sum % 10)) % 10)
}

function bits(code: string) {
  const d = code.split('').map(Number)
  const parity = PARITY.at(d[0])!
  let out = '101'
  for (let i = 1; i <= 6; i++) out += (parity.at(i - 1) === 'L' ? L : G).at(d[i])
  out += '01010'
  for (let i = 7; i <= 12; i++) out += R.at(d[i])
  return out + '101'
}

export function Barcode({ code, height = 48 }: { code: string; height?: number }) {
  if (!/^\d{13}$/.test(code)) return <div className="font-mono text-xs">{code}</div>
  const valid = withCheckDigit(code)
  const b = bits(valid)
  const guard = (i: number) => i < 3 || (i >= 45 && i < 50) || i >= 92
  return (
    <svg viewBox={`0 0 ${b.length + 18} ${height + 17}`} className="w-full" role="img" aria-label={`Código ${valid}`}>
      <rect width="100%" height="100%" fill="#fff" />
      {b.split('').map((bit, i) =>
        bit === '1' ? <rect key={i} x={i + 9} y={0} width={1} height={guard(i) ? height + 6 : height} fill="#000" /> : null,
      )}
      <text x={(b.length + 18) / 2} y={height + 15} textAnchor="middle" fontSize="8" fontFamily="monospace" fill="#000">
        {valid}
      </text>
    </svg>
  )
}

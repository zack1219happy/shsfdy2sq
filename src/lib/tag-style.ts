import type { CSSProperties } from 'react'

export function tagStyle(value: string | null | undefined): CSSProperties | undefined {
  if (!value) return undefined
  const parts = value.split(';').map(part => part.trim()).filter(Boolean)
  const color = parts.length === 1 && !parts[0].includes(':')
    ? parts[0]
    : parts.map(part => /^background(?:-image)?\s*:\s*(.+)$/i.exec(part)?.[1]).filter(Boolean).pop()
  if (!color || /[;{}]/.test(color)) return undefined
  if (/^(linear|radial)-gradient\(/i.test(color)) return { background: color, color: '#fff', border: 'none' }
  return { color, border: `1px solid ${color}` }
}

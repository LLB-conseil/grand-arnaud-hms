// Dates manipulées au format ISO 'AAAA-MM-JJ' (jours calendaires, sans fuseau)

export function todayISO(): string {
  const d = new Date()
  return toISO(d)
}

export function toISO(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseISO(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(s: string, n: number): string {
  const d = parseISO(s)
  d.setDate(d.getDate() + n)
  return toISO(d)
}

export function diffDays(from: string, to: string): number {
  return Math.round((parseISO(to).getTime() - parseISO(from).getTime()) / 86_400_000)
}

export function daysBetween(from: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(from, i))
}

const dateFmt = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })
const shortFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' })
const longFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const monthFmt = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })

export const fmtDate = (s?: string | null) => (s ? dateFmt.format(parseISO(s.slice(0, 10))) : '—')
export const fmtDayShort = (s: string) => shortFmt.format(parseISO(s))
export const fmtDayLong = (s: string) => longFmt.format(parseISO(s))
export const fmtMonth = (s: string) => monthFmt.format(parseISO(s))
export const isWeekend = (s: string) => [0, 6].includes(parseISO(s).getDay())

const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
export const fmtEur = (n?: number | null) => (n === null || n === undefined ? '—' : eur.format(Number(n)))
export const fmtPct = (n?: number | null) =>
  n === null || n === undefined ? '—' : `${(Number(n) * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`

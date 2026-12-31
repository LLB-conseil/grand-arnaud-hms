// Numéros d'entreprise et annuaire officiel des entreprises (service public, sans compte)
const digits = (s?: string | null) => String(s ?? '').replace(/\D/g, '')

export function validSiret(s?: string | null): boolean {
  const d = digits(s)
  if (d.length !== 9 && d.length !== 14) return false
  const luhn = [...d].reverse().reduce((t, c, i) => { const n = Number(c) * (i % 2 ? 2 : 1); return t + (n > 9 ? n - 9 : n) }, 0) % 10 === 0
  if (luhn) return d.length === 9 || validSiret(d.slice(0, 9))
  return d.length === 14 && d.startsWith('356000000') && [...d].reduce((t, c) => t + Number(c), 0) % 5 === 0
}
export const frVat = (s?: string | null) => { const n = digits(s).slice(0, 9); return n.length === 9 ? `FR${String((12 + 3 * (Number(n) % 97)) % 97).padStart(2, '0')}${n}` : '' }

export interface Found { name: string; siren: string; siret: string; address: string; postal: string; city: string; active: boolean; seat: boolean }

interface Etab { siret?: string; adresse?: string; code_postal?: string; libelle_commune?: string; etat_administratif?: string }
interface Result { siren: string; nom_complet?: string; nom_raison_sociale?: string; etat_administratif?: string; siege?: Etab; matching_etablissements?: Etab[] }

const title = (s: string) => s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()).replace(/\b(De|Du|Des|La|Le|Les|Sur|Et|En|Aux?)\b/g, (w, _x, i: number) => (i ? w.toLowerCase() : w)).replace(/(?<=\s)([LD])(?=['’])/g, (w) => w.toLowerCase())

/** L'annuaire donne « 90 AVENUE THIERS 33100 BORDEAUX » : on sépare la rue du code postal et de la ville. */
export function toFound(r: Result): Found[] {
  const seen = new Set<string>()
  return [r.siege, ...(r.matching_etablissements ?? [])].filter((e): e is Etab => !!e?.siret && !seen.has(e.siret) && !!seen.add(e.siret)).map((e) => {
    const full = String(e.adresse ?? ''), cut = e.code_postal ? full.lastIndexOf(` ${e.code_postal} `) : -1
    return { name: r.nom_raison_sociale || r.nom_complet || '', siren: r.siren, siret: e.siret!, address: title(cut > 0 ? full.slice(0, cut) : full), postal: e.code_postal ?? '', city: title(e.libelle_commune ?? ''),
      active: (e.etat_administratif ?? 'A') === 'A' && (r.etat_administratif ?? 'A') === 'A', seat: e.siret === r.siege?.siret }
  })
}

export async function searchCompanies(q: string): Promise<Found[]> {
  const res = await fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(q.trim())}&per_page=8`)
  if (!res.ok) throw new Error(String(res.status))
  const j = await res.json() as { results?: Result[] }
  return (j.results ?? []).flatMap(toFound).sort((a, b) => Number(b.active) - Number(a.active)).slice(0, 12)
}

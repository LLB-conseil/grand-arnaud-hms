import { NavLink } from 'react-router-dom'
import { ArrowBigLeft, ArrowBigRight } from 'lucide-react'
import { envoiText, receptionText, useChannelBoard, type LightColor } from '../lib/channels'

const DARK: Record<LightColor, string> = { vert: 'fill-emerald-500 text-emerald-300', orange: 'fill-amber-400 text-amber-200', rouge: 'fill-rose-500 text-rose-200' }

/** Les deux flèches en bas du menu : réception (gauche) et envoi (droite). Un clic ouvre l'écran concerné. */
export function ChannelArrows({ onNavigate }: { onNavigate?: () => void }) {
  const { data, error } = useChannelBoard()
  if (error || !data) return null
  const left = data.reception, right = data.envoi
  const prices = right.to_price ?? 0
  const cls = 'flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-or-light'
  return (
    <div className="flex items-stretch gap-1 border-t border-white/10 px-3 py-2 text-xs text-ivoire/80">
      <NavLink to="/canaux" onClick={onNavigate} className={cls} title={`Réception : ${receptionText(left)}`} aria-label={`Réception des sites, voyant ${left.color} : ${receptionText(left)}`}>
        <ArrowBigLeft size={22} className={DARK[left.color]} /><span className="tabular-nums">{left.pending + left.rejected}</span>
      </NavLink>
      <NavLink to={prices > 0 && !right.to_close && !right.to_open ? '/revenue?onglet=grille' : '/canaux'} onClick={onNavigate} className={cls} title={`Envoi : ${envoiText(right)}`} aria-label={`Envoi vers les sites, voyant ${right.color} : ${envoiText(right)}`}>
        <span className="tabular-nums">{right.to_close + right.to_open + prices}</span><ArrowBigRight size={22} className={DARK[right.color]} />
      </NavLink>
    </div>
  )
}

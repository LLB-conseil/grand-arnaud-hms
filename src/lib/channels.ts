import { useEffect } from 'react'
import { supabase } from './supabase'
import { must, useData } from './useData'

export type LightColor = 'vert' | 'orange' | 'rouge'
export interface ChannelAction {
  channel_id: string; channel_name: string; action: 'fermer' | 'rouvrir'; desired: number
  from_date: string; to_date: string; nights: number; why: string | null
}
export interface ChannelCheck {
  channel_id: string; channel_name: string; units_for_sale: number; whole_property: boolean; last_check: string | null; stale: boolean
}
export interface ChannelBoard {
  reception: { color: LightColor; pending: number; rejected: number; late: number; stale: number }
  envoi: { color: LightColor; to_close: number; to_open: number; to_price?: number }
  actions: ChannelAction[]
  checks: ChannelCheck[]
}

/** Voyants et actions des canaux de vente, recalculés dès qu'une chambre ou un message change. */
export function useChannelBoard() {
  const d = useData<ChannelBoard>(
    async () => must(await supabase.rpc('channel_board')) as unknown as ChannelBoard, [],
    ['room_allocations', 'channel_messages', 'channel_night_status', 'channel_checks'])
  // Prix modifiés ou reportés dans cet onglet : un seul rafraîchissement, même pour des centaines de nuits
  useEffect(() => {
    const f = () => void d.reload()
    window.addEventListener(RATES_CHANGED, f)
    return () => window.removeEventListener(RATES_CHANGED, f)
  }, [d.reload])
  return d
}

export const RATES_CHANGED = 'gah:tarifs'

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

export function receptionText(r: ChannelBoard['reception']): string {
  const parts = [
    r.rejected > 0 && plural(r.rejected, 'réservation rejetée', 'réservations rejetées'),
    r.pending > 0 && plural(r.pending, 'réservation à intégrer', 'réservations à intégrer'),
    r.stale > 0 && plural(r.stale, 'site à contrôler', 'sites à contrôler'),
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : 'Rien à intégrer'
}

export function envoiText(e: ChannelBoard['envoi']): string {
  const parts = [
    e.to_close > 0 && plural(e.to_close, 'période à fermer', 'périodes à fermer'),
    e.to_open > 0 && plural(e.to_open, 'période à rouvrir', 'périodes à rouvrir'),
    (e.to_price ?? 0) > 0 && plural(e.to_price!, 'prix à reporter', 'prix à reporter'),
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : 'Dates et prix à jour sur les sites'
}

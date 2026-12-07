import { useData, must } from './useData'
import { supabase, type Tables } from './supabase'

export interface RefData {
  rooms: Tables<'rooms'>[]
  roomTypes: Tables<'room_types'>[]
  channels: Tables<'reservation_channels'>[]
  ratePlans: Tables<'rate_plans'>[]
  paymentMethods: Tables<'payment_methods'>[]
}

/** Données de référence (chambres, canaux, plans tarifaires…), lues sous la RLS de l'utilisateur. */
export function useRefData() {
  return useData<RefData>(async () => {
    const [rooms, roomTypes, channels, ratePlans, paymentMethods] = await Promise.all([
      supabase.from('rooms').select('*').eq('active', true).order('sort_order'),
      supabase.from('room_types').select('*').eq('active', true).order('sort_order'),
      supabase.from('reservation_channels').select('*').eq('active', true).order('name'),
      supabase.from('rate_plans').select('*').eq('active', true).order('name'),
      supabase.from('payment_methods').select('*').eq('active', true).order('name'),
    ])
    return {
      rooms: must(rooms), roomTypes: must(roomTypes), channels: must(channels),
      ratePlans: ratePlans.error ? [] : (ratePlans.data ?? []),
      paymentMethods: paymentMethods.error ? [] : (paymentMethods.data ?? []),
    }
  }, [])
}

export const roomLabel = (r?: Pick<Tables<'rooms'>, 'name' | 'number'> | null) => (r ? r.name || r.number : '—')
export const guestName = (g?: { first_name?: string | null; last_name?: string | null } | null) =>
  g ? [g.first_name, g.last_name].filter(Boolean).join(' ') : '—'

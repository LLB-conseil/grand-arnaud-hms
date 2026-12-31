import type { Enums } from './supabase'

export const ACTIVITY_LABEL: Record<Enums<'revenue_activity'>, string> = { hebergement: 'Hébergement', mariage: 'Mariage', seminaire: 'Séminaire', evenement_prive: 'Événement privé', autre: 'Autre' }

/** Réduit une photo (1 600 px, JPEG) avant l'envoi : le devis reste léger. */
export async function shrinkPhoto(file: File, max = 1600): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const k = Math.min(1, max / Math.max(img.width, img.height))
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  const g = c.getContext('2d'); if (!g) throw new Error('Image illisible')
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
  for (const q of [0.82, 0.7, 0.55]) {
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', q))
    if (b && (b.size < 330_000 || q === 0.55)) return b
  }
  throw new Error('Image illisible')
}

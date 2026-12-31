import { supabase } from './supabase'
import { fmtDate, fmtEur } from './format'

export type MailKind = 'devis' | 'relance'

/** Appel de la fonction serveur « send-quote » ; renvoie son message d'erreur tel quel. */
export async function callSendQuote<T>(payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('send-quote', { body: payload })
  if (error) {
    let msg = "Le service d'envoi ne répond pas. Regardez l'historique des e-mails du devis avant de recommencer."
    try { const c = (error as { context?: Response }).context; const j = c && typeof c.json === 'function' ? await c.json() : null; if (j?.error) msg = j.error } catch { /* réponse non JSON */ }
    throw new Error(msg)
  }
  return data as T
}

export interface MailFacts {
  number: string | null; title: string | null; total_ttc: number; valid_until: string | null; deposit_pct: number; sent_at: string | null
  event: { title: string; start_at: string } | null; contact: string; signature: string[]; link: boolean
}

/** Texte proposé, toujours modifiable avant l'envoi. */
export function mailTemplate(kind: MailKind, f: MailFacts): { subject: string; body: string } {
  const what = f.event ? `pour votre événement du ${fmtDate(f.event.start_at)}` : f.title ? `« ${f.title} »` : ''
  const ref = f.number ? `Devis ${f.number}` : 'Votre devis'
  const hello = `Bonjour${f.contact && f.contact !== '—' ? ` ${f.contact}` : ''},`
  const sign = ['Bien cordialement,', '', ...f.signature].join('\n')
  if (kind === 'relance') return {
    subject: `${ref} – Château Grand Arnaud`,
    body: [hello, `Je me permets de revenir vers vous au sujet du devis ${f.number ?? ''} ${what}${f.sent_at ? `, envoyé le ${fmtDate(f.sent_at)}` : ''}. Vous le trouverez de nouveau en pièce jointe.`.replace(/ +/g, ' '),
      'Avez-vous eu le temps d\'en prendre connaissance ? Je peux l\'ajuster si votre projet a évolué, ou en parler avec vous par téléphone.', sign].join('\n\n'),
  }
  const deposit = Number(f.deposit_pct) > 0 ? Math.round(Number(f.total_ttc) * Number(f.deposit_pct)) / 100 : 0
  return {
    subject: `${ref} – Château Grand Arnaud`,
    body: [hello, `Merci de l'intérêt que vous portez au Château Grand Arnaud. Vous trouverez en pièce jointe notre devis ${what}, d'un montant de ${fmtEur(f.total_ttc)} TTC.`.replace(/ +,/g, ','),
      `${f.link ? 'Pour confirmer, vous pouvez l\'accepter en ligne avec le bouton ci-dessous, ou nous le retourner daté et signé' : 'Pour confirmer, il vous suffit de nous retourner le devis daté et signé'}, avec la mention « Bon pour accord »${deposit ? `. Un acompte de ${fmtEur(deposit)} sera demandé à la signature` : ''}.${f.valid_until ? ` Cette proposition est valable jusqu'au ${fmtDate(f.valid_until)}.` : ''}`,
      'Je reste à votre disposition pour toute question ou pour organiser une visite.', sign].join('\n\n'),
  }
}

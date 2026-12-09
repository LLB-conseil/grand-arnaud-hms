// Traduit les erreurs renvoyées par Supabase en messages compréhensibles par l'équipe.
// Les règles métier (conflits, documents figés, droits) sont appliquées par la base :
// l'interface se contente d'afficher leur explication.

interface PgError { message?: string; hint?: string; code?: string; details?: string }

export function humanError(err: unknown): string {
  if (!err) return 'Erreur inconnue'
  const e = err as PgError
  const msg = e.message ?? String(err)
  if (e.hint === 'CONFLIT_CHAMBRE' || /Conflit : la chambre/.test(msg)) return msg.replace(/^.*?Conflit/, 'Conflit')
  if (e.hint === 'CONFLIT_ESPACE') return msg
  if (e.hint === 'DOCUMENT_FIGE') return msg
  if (e.hint === 'TROP_PERCU' || e.hint === 'VERSION_PERIMEE') return msg
  if (e.hint === 'JOUR_CLOTURE' || e.hint === 'CLOTURE_BLOQUEE' || e.hint === 'DEJA_CLOTUREE') return msg
  if (e.code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return "Action non autorisée pour votre profil. Demandez à l'administrateur de vérifier vos droits."
  }
  if (e.code === '23P01') return 'Conflit : ce créneau ou ces dates chevauchent une occupation déjà confirmée.'
  if (e.code === '23505') return 'Cet enregistrement existe déjà (doublon).'
  if (e.code === '23503') return 'Cet élément est utilisé ailleurs et ne peut pas être supprimé.'
  if (e.code === '23514') return `Valeur refusée par une règle de contrôle${e.details ? ` : ${e.details}` : ''}.`
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Connexion impossible au serveur. Vérifiez votre accès internet.'
  if (/Invalid login credentials/i.test(msg)) return 'Email ou mot de passe incorrect.'
  return msg
}

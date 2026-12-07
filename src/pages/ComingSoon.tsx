import type { NavItem } from '../components/Layout'
import { PageHeader } from '../components/ui'

const PHASE: Record<string, { phase: string; ready: string }> = {
  '/rooming-lists': { phase: 'Phase 2 (suite)', ready: 'Tables groups, rooming_lists et réservations de groupe prêtes dans la base.' },
  '/mariages': { phase: 'Phase 3', ready: 'Dossiers, checklist mariage (13 étapes), espaces et échéancier prêts dans la base.' },
  '/seminaires': { phase: 'Phase 3', ready: 'Dossiers séminaires, formats et calcul depuis le catalogue prêts dans la base.' },
  '/crm': { phase: 'Phase 3', ready: 'Contacts, entreprises, pipeline en 11 étapes et alertes de relance prêts dans la base.' },
  '/devis-factures': { phase: 'Phase 3', ready: 'Devis versionnés, factures, avoirs, numérotation légale prêts et testés dans la base.' },
  '/planning-salles': { phase: 'Phase 3', ready: 'Réservation des espaces avec montage/démontage et anti-conflit prête dans la base.' },
  '/fiches-fonction': { phase: 'Phase 3', ready: 'Génération versionnée des fiches de fonction prête dans la base.' },
  '/revenue': { phase: 'Phase 5', ready: 'Moteur de recommandation, pickup et indicateurs prêts dans la base.' },
  '/factures-fournisseurs': { phase: 'Phase 4', ready: 'Dépôt, validation humaine et détection de doublons prêts dans la base.' },
  '/compte-exploitation': { phase: 'Phase 4', ready: "Vue du compte d'exploitation mensuel prête dans la base." },
  '/rapports': { phase: 'Phase 6', ready: 'Indicateurs TO, ADR, RevPAR et par canal prêts dans la base.' },
}

export default function ComingSoon({ item }: { item: NavItem }) {
  const info = PHASE[item.to]
  return (
    <>
      <PageHeader title={item.label} subtitle={info?.phase ? `Écran prévu en ${info.phase}` : undefined} />
      <div className="card max-w-2xl p-6 text-sm leading-relaxed">
        <p>L'écran de ce module n'est pas encore livré.</p>
        {info && <p className="mt-2 text-nuit/70">{info.ready}</p>}
      </div>
    </>
  )
}

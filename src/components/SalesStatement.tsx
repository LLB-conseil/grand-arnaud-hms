import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { must, useData } from '../lib/useData'
import { addDays, fmtDate, fmtEur, todayISO } from '../lib/format'
import { downloadCsv } from '../lib/finance'
import { Button, Empty, ErrorBox, Loading, Modal } from './ui'

interface Data { ventes: { jour: string; client: string; taux: number; factures: number; ht: number; tva: number }[]; encaissements: { jour: string; mode: string; nombre: number; ttc: number }[] }

/** Ventes qui ne passent pas par la facture électronique (particuliers, clients étrangers) : à déclarer par la plateforme à partir de septembre 2027. */
export default function SalesStatement({ onClose }: { onClose: () => void }) {
  const [month, setMonth] = useState(todayISO().slice(0, 7))
  const from = `${month}-01`, [y, m] = month.split('-').map(Number), to = addDays(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1)
  const d = useData(async () => must(await supabase.rpc('ereporting', { p_from: from, p_to: to })) as unknown as Data, [month])
  const x = d.data
  const sum = (l: number[]) => Math.round(l.reduce((t, n) => t + Number(n), 0) * 100) / 100
  const who = (c: string) => (c === 'etranger' ? 'Société étrangère' : 'Particulier')
  const csv = () => x && downloadCsv(`releve-ventes-${month}.csv`, [['Ventes hors facture électronique', fmtDate(from), fmtDate(to)], ['Jour', 'Client', 'TVA %', 'Factures', 'HT', 'TVA'], ...x.ventes.map((v) => [v.jour, who(v.client), Number(v.taux), v.factures, Number(v.ht), Number(v.tva)]),
    [], ['Encaissements'], ['Jour', 'Mode', 'Nombre', 'Montant TTC'], ...x.encaissements.map((e) => [e.jour, e.mode, e.nombre, Number(e.ttc)])])
  const th = 'px-2 py-1 text-left', td = 'px-2 py-1'
  return (
    <Modal open wide onClose={onClose} title="Relevé des ventes aux particuliers" footer={<><Button variant="secondary" onClick={onClose}>Fermer</Button><Button disabled={!x || (!x.ventes.length && !x.encaissements.length)} onClick={csv}>Télécharger pour Excel</Button></>}>
      <p className="mb-3 text-sm text-nuit/70">Les factures des particuliers et des sociétés étrangères ne passent pas par la plateforme. Leurs totaux par jour devront être transmis à l'administration à partir du 1er septembre 2027.</p>
      <input className="input mb-3 w-auto" type="month" aria-label="Mois" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      <ErrorBox message={d.error} />
      {d.loading && !x ? <Loading /> : x && (
        <div className="space-y-5 text-sm">
          <div><h3 className="mb-1 font-semibold">Ventes facturées · {fmtEur(sum(x.ventes.map((v) => v.ht)))} HT, {fmtEur(sum(x.ventes.map((v) => v.tva)))} de TVA</h3>
            {x.ventes.length === 0 ? <Empty>Aucune vente ce mois-ci.</Empty> : <table className="w-full"><thead className="text-xs uppercase text-nuit/55"><tr><th className={th}>Jour</th><th className={th}>Client</th><th className={th}>TVA</th><th className={th}>Factures</th><th className={`${th} text-right`}>HT</th><th className={`${th} text-right`}>TVA</th></tr></thead>
              <tbody className="divide-y divide-beige-200">{x.ventes.map((v, i) => <tr key={i}><td className={td}>{fmtDate(v.jour)}</td><td className={td}>{who(v.client)}</td><td className={td}>{Number(v.taux).toLocaleString('fr-FR')} %</td><td className={td}>{v.factures}</td><td className={`${td} text-right`}>{fmtEur(v.ht)}</td><td className={`${td} text-right`}>{fmtEur(v.tva)}</td></tr>)}</tbody></table>}</div>
          <div><h3 className="mb-1 font-semibold">Encaissements · {fmtEur(sum(x.encaissements.map((e) => e.ttc)))}</h3>
            {x.encaissements.length === 0 ? <Empty>Aucun encaissement ce mois-ci.</Empty> : <table className="w-full"><tbody className="divide-y divide-beige-200">{x.encaissements.map((e, i) => <tr key={i}><td className={td}>{fmtDate(e.jour)}</td><td className={td}>{e.mode}</td><td className={td}>{e.nombre}</td><td className={`${td} text-right`}>{fmtEur(e.ttc)}</td></tr>)}</tbody></table>}</div>
        </div>
      )}
    </Modal>
  )
}

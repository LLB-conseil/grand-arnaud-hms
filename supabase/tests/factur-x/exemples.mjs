import * as lib from '../../../node_modules/pdf-lib/cjs/index.js'
import fk from '../../../node_modules/@pdf-lib/fontkit/dist/fontkit.umd.js'
import fs from 'fs'
import { invoicePdf, invoiceXml, isElectronic } from './inv.mjs'
const P='../../../public/fonts/facture-', A={lib:lib.default??lib,fontkit:fk,regular:fs.readFileSync(P+'Regular.ttf'),bold:fs.readFileSync(P+'Bold.ttf')}
const seller={raison_sociale:'GRAND ARNAUD',siret:'94914472900025',tva:'FR72949144729',adresse:'17 Chemin de Vignac',cp:'33360',ville:'Carignan-de-Bordeaux',pays:'FR',debits:false,mentions:'GRAND ARNAUD, SAS au capital de 10 000 € · Siège social : 90 avenue Thiers, 33100 Bordeaux · RCS Bordeaux 949 144 729'}
const co={type:'societe',nom:'Société Exemple & Fils',siret:'89854440800013',tva:'FR35898544408',adresse:'1 rue du Test',cp:'33000',ville:'Bordeaux',pays:'FR'}
const brand={name:'Château Grand Arnaud',phone:'05 54 07 33 88',email:'contact@chateau-grand-arnaud.com'}
const L=(label,quantity,unit_price_ht,vat_rate,o={})=>({label,quantity,unit_price_ht,vat_rate,discount_pct:0,...o,line_ht:o.line_ht??Math.round(quantity*unit_price_ht*(1-(o.discount_pct??0)/100)*100)/100})
const tot=(items)=>{const m={};for(const i of items){const g=m[i.vat_rate]??={ht:0,ttc:0};if(i.line_ttc!=null)g.ttc+=i.line_ttc;else g.ht+=i.line_ht}
 const r=n=>Math.round(n*100+(n<0?-1e-6:1e-6))/100;const vb=Object.entries(m).map(([rate,g])=>{rate=+rate;const b=r(g.ttc/(1+rate/100));return{rate,base_ht:r(g.ht+b),vat:r(r(g.ht*rate/100)+(g.ttc-b))}});const ht=r(vb.reduce((t,v)=>t+v.base_ht,0)),v=r(vb.reduce((t,x)=>t+x.vat,0));return{vat_breakdown:vb,total_ht:ht,total_vat:v,total_ttc:r(ht+v)}}
const mk=(number,kind,items,o={})=>({brand,seller,buyer:o.buyer??co,inv:{number,kind,issue_date:'2027-01-15',due_date:'2027-02-14',...tot(items),payment_terms:o.terms,notes:o.notes},items,context:o.context,origin:o.origin})
const sem=[L('Journée d’étude – location de la Grande Salle',1,2400,20,{service_date:'2027-01-12'}),L('Déjeuner au château',24,57.5,10,{service_date:'2027-01-12'}),L('Forfait boisson « crémant & softs »',24,12.9,20,{discount_pct:10})]
const ttc=(label,q,p,vat,o={})=>({...L(label,q,Math.round(p/(1+vat/100)*1e4)/1e4,vat,o),line_ttc:q*p})
const resa=[ttc('Hébergement – Suite – Panache – 3 nuits du 10/01/2027 au 13/01/2027',3,185,10),ttc('Dîner (part 1/2)',1,45.5,10),ttc('Dîner (part 2/2)',1,45.5,10),ttc('Champagne',1,61,20),{...L('Taxe de séjour',6,1.65,0,{nature:'taxe_sejour'})}]
const fin=[...sem,L('Déduction acompte FGA-2026-00003',1,-720,20,{source_invoice_id:'x'}),L('Déduction acompte FGA-2026-00003',1,-414,10,{source_invoice_id:'x'})]
const D={seminaire:mk('FGA-2027-00001','facture',sem,{context:'Séminaire Société Exemple · 12/01/2027 09:00 · dossier EVT-2027-00001',terms:'Virement à 30 jours'}),sejour:mk('FGA-2027-00002','facture',resa,{context:'Séjour RES-2027-00012 du 10/01/2027 au 13/01/2027'}),acompte:mk('FGA-2026-00003','acompte',[L('Acompte 30 % – devis DGA-2026-00009 (TVA 20 %)',1,720,20),L('Acompte 30 % – devis DGA-2026-00009 (TVA 10 %)',1,414,10)]),
 finale:mk('FGA-2027-00004','finale',fin,{origin:[{number:'FGA-2026-00003',issue_date:'2026-12-20'}]}),avoir:mk('AGA-2027-00001','avoir',sem.map(i=>({...i,quantity:-i.quantity,line_ht:-i.line_ht})),{origin:[{number:'FGA-2027-00001',issue_date:'2027-01-15'}],notes:'Avoir'}),
 arrondi:mk('FGA-2027-00008','facture',Array.from({length:5},(_,i)=>ttc(`Boisson ${i+1}`,1,10.05,10,{service_date:'2027-01-12'}))),arrondi_plus:mk('FGA-2027-00009','facture',Array.from({length:7},(_,i)=>ttc(`Café ${i+1}`,1,3.07,20,{service_date:'2027-01-12'}))),
 avoir_arrondi:mk('AGA-2027-00002','avoir',Array.from({length:5},(_,i)=>{const t=ttc(`Boisson ${i+1}`,1,10.05,10,{service_date:'2027-01-12'});return{...t,quantity:-1,line_ht:-t.line_ht,line_ttc:-t.line_ttc}}),{origin:[{number:'FGA-2027-00008',issue_date:'2027-01-15'}]}),
 debits:{...mk('FGA-2027-00005','facture',sem),seller:{...seller,debits:true}},
 particulier:mk('FGA-2027-00006','facture',resa,{buyer:{nom:'Zoë Łukasiewicz-Őry 漢',adresse:'3 allée des Tests',cp:'33000',ville:'Bordeaux'}}),
 longue:mk('FGA-2027-00007','facture',Array.from({length:48},(_,i)=>L(`Prestation ${i+1} : un libellé volontairement long pour vérifier le retour à la ligne et le saut de page`,i+1,12.34,i%2?10:20)))}
for(const[k,d]of Object.entries(D)){fs.writeFileSync(`out/${k}.pdf`,await invoicePdf(A,d));if(isElectronic(d))fs.writeFileSync(`out/${k}.xml`,invoiceXml(d));console.log(k,isElectronic(d),d.inv.total_ttc)}

# GRAND ARNAUD – HOTEL MANAGEMENT SYSTEM · Interface (phase 2, première livraison)

React 18 + TypeScript + Tailwind CSS + Vite, connectée au projet Supabase **grand-arnaud-hms** (Paris).

## Démarrer en local
```bash
npm install
npm run dev        # http://localhost:5173
```
Le fichier `.env` contient l'URL et la clé **publique** du projet (sans danger dans un navigateur : toute la sécurité est appliquée par la base, RLS).
Ne jamais y mettre la clé `service_role`.

## Mettre en ligne (Netlify, Vercel ou Bolt)
- Commande de build : `npm run build` · dossier publié : `dist`
- Variables d'environnement : `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (valeurs de `.env.example`)
- `netlify.toml` gère déjà la navigation (SPA), les en-têtes de sécurité et l'exclusion des moteurs de recherche.
- Dans Supabase > Authentication > URL Configuration, ajouter l'adresse du site (pour les emails de réinitialisation de mot de passe).

## Modules livrés
| Module | Contenu |
|---|---|
| Connexion | Email + mot de passe, mot de passe oublié, journalisation des connexions |
| Menu | 18 modules du cahier des charges, filtrés selon les droits du rôle ; les modules non livrés l'indiquent |
| Tableau de bord | Arrivées, départs, présents, disponibles ce soir, occupées, à nettoyer, prêtes, bloquées, à confirmer, acomptes manquants, annulations, CA hébergement, TO, ADR, RevPAR ; vue jour / semaine / mois ; alertes |
| Planning chambres | Une ligne par suite, une colonne par nuit, couleurs par statut, hors service hachuré, clic sur une case = nouvelle réservation, clic sur une barre = ouverture, temps réel |
| Réservations | Liste filtrable (à venir, en cours, passées, statut, recherche nom / email / téléphone / n° RES), fiche complète : client existant ou nouveau, dates, suite libre / occupée, canal, plan tarifaire, prix, acompte, option, horaires, demandes, annulation avec motif, arrivée, départ, duplication, règlements et solde |
| Clients | Recherche, fiche, historique des séjours, préférences, échanges, commentaires internes (droit spécifique, consultation journalisée) |
| Ménage | Écran mobile sans aucune donnée client, priorités d'arrivée, Commencer / Terminé / Contrôler, checklist, signalement à la maintenance, temps réel |
| Maintenance | Tickets, priorités, statuts, blocage de la suite à la vente, coûts, commentaires |
| Paramètres | Suites (fiche complète), établissement et mentions de facturation, canaux et commissions |

Les règles métier (double réservation, chambre hors service, droits) sont appliquées par la base : l'interface affiche leurs messages en français.

-- =====================================================================
-- Migration 0009 : paramétrage initial du Château Grand Arnaud
-- Uniquement des informations connues ou des structures vides.
-- AUCUN nom de chambre, capacité de salle ou tarif n'est inventé :
-- ils sont saisis par l'administrateur (écran Paramètres > Assistant).
-- =====================================================================
set search_path = public, extensions;

do $$
declare est uuid;
begin
  insert into public.establishments (name, city, postal_code, country, timezone)
  values ('Château Grand Arnaud', 'Carignan-de-Bordeaux', '33360', 'FR', 'Europe/Paris')
  returning id into est;

  insert into public.settings (establishment_id, key, value, description) values
    (est, 'capacite_chambres_attendue', '9', 'Nombre de chambres à paramétrer'),
    (est, 'onboarding', '{"chambres":false,"types_chambres":false,"salles":false,"tarifs":false,"catalogue":false,"mentions_legales":false}', 'Étapes de configuration restant à compléter'),
    (est, 'cal', '{"definition":null,"frequence":null}', 'Passage de CAL : définition et fréquence à renseigner par l''établissement'),
    (est, 'conservation_donnees', '{"clients_inactifs_annees":3,"prospects_inactifs_annees":3,"audit_annees":3,"ia_jours":90,"factures_annees":10}',
          'Durées de conservation (à valider avec le conseil RGPD / expert-comptable)');

  insert into public.reservation_channels (establishment_id, code, name, is_ota) values
    (est, 'direct', 'Réservation directe (site)', false),
    (est, 'telephone', 'Téléphone', false),
    (est, 'email', 'Email', false),
    (est, 'airbnb', 'Airbnb', true),
    (est, 'booking', 'Booking.com', true),
    (est, 'autre', 'Autres plateformes', true);
  -- commissions : à renseigner (taux contractuels non communiqués)

  insert into public.payment_methods (establishment_id, code, name) values
    (est, 'carte', 'Carte bancaire (via prestataire de paiement)'),
    (est, 'virement', 'Virement'),
    (est, 'especes', 'Espèces'),
    (est, 'cheque', 'Chèque'),
    (est, 'plateforme', 'Encaissé par la plateforme (OTA)'),
    (est, 'autre', 'Autre');

  -- Structures de plans tarifaires (sans prix)
  insert into public.rate_plans (establishment_id, code, name, kind) values
    (est, 'FLEX', 'Tarif flexible', 'flexible'),
    (est, 'NR', 'Tarif non remboursable', 'non_remboursable'),
    (est, 'DIRECT', 'Tarif direct', 'direct'),
    (est, 'OTA', 'Tarif OTA', 'ota'),
    (est, 'GROUPE', 'Tarif groupe', 'groupe'),
    (est, 'ENTREPRISE', 'Tarif entreprise', 'entreprise'),
    (est, 'PROMO', 'Tarif promotionnel', 'promotionnel');

  insert into public.event_types (establishment_id, code, name, activity, default_checklist) values
    (est, 'MARIAGE', 'Mariage', 'mariage', '[
      {"label":"Visite du domaine","kind":"visite","offset_days":-300,"role":"commercial"},
      {"label":"Contrat signé et acompte reçu","kind":"tache","offset_days":-270,"role":"commercial"},
      {"label":"Rendez-vous préparatoire n°1","kind":"rendez_vous","offset_days":-120,"role":"commercial"},
      {"label":"Dégustation","kind":"degustation","offset_days":-90,"role":"commercial"},
      {"label":"Rendez-vous final : déroulé, plan de table, prestataires","kind":"rendez_vous","offset_days":-30,"role":"commercial"},
      {"label":"Rooming list définitive","kind":"tache","offset_days":-21,"role":"reception"},
      {"label":"Solde encaissé","kind":"tache","offset_days":-30,"role":"finance"},
      {"label":"Fiche de fonction diffusée aux équipes","kind":"tache","offset_days":-7,"role":"direction"},
      {"label":"Installation","kind":"installation","offset_days":-1,"role":"technique"},
      {"label":"Jour J","kind":"jour_j","offset_days":0,"role":"direction"},
      {"label":"Démontage","kind":"demontage","offset_days":1,"role":"technique"},
      {"label":"Remise en état des espaces","kind":"remise_en_etat","offset_days":2,"role":"housekeeping"},
      {"label":"Facture finale","kind":"tache","offset_days":3,"role":"finance"}]'),
    (est, 'SEM_JE', 'Journée d''étude', 'seminaire', '[
      {"label":"Confirmation du nombre de participants","kind":"tache","offset_days":-7,"role":"commercial"},
      {"label":"Fiche de fonction diffusée","kind":"tache","offset_days":-3,"role":"commercial"},
      {"label":"Mise en place salle et matériel","kind":"installation","offset_days":0,"role":"technique"},
      {"label":"Facture finale","kind":"tache","offset_days":2,"role":"finance"}]'),
    (est, 'SEM_RES', 'Séminaire résidentiel', 'seminaire', '[
      {"label":"Rooming list reçue","kind":"tache","offset_days":-14,"role":"reception"},
      {"label":"Confirmation des effectifs et menus","kind":"tache","offset_days":-7,"role":"commercial"},
      {"label":"Fiche de fonction diffusée","kind":"tache","offset_days":-3,"role":"commercial"},
      {"label":"Mise en place salles et matériel","kind":"installation","offset_days":0,"role":"technique"},
      {"label":"Facture finale","kind":"tache","offset_days":2,"role":"finance"}]'),
    (est, 'SEM_DEMI', 'Demi-journée', 'seminaire', '[]'),
    (est, 'REUNION', 'Réunion', 'seminaire', '[]'),
    (est, 'TEAM', 'Team building', 'seminaire', '[]'),
    (est, 'EVT_PRO', 'Événement professionnel', 'seminaire', '[]'),
    (est, 'PRIVATISATION', 'Privatisation', 'evenement_prive', '[]'),
    (est, 'EVT_PRIVE', 'Événement privé', 'evenement_prive', '[]');

  insert into public.catalog_categories (establishment_id, code, name, revenue_nature, sort_order) values
    (est, 'HEB', 'Hébergement', 'hebergement', 1),
    (est, 'SALLE', 'Location des salles', 'location_espace', 2),
    (est, 'PRIV', 'Privatisation', 'privatisation', 3),
    (est, 'REST', 'Restauration', 'restauration', 4),
    (est, 'PDJ', 'Petit-déjeuner', 'petit_dejeuner', 5),
    (est, 'PAUSE', 'Pauses café', 'restauration', 6),
    (est, 'DEJ', 'Déjeuner', 'restauration', 7),
    (est, 'DIN', 'Dîner', 'restauration', 8),
    (est, 'BOIS', 'Boissons', 'boissons', 9),
    (est, 'AV', 'Matériel audiovisuel', 'materiel', 10),
    (est, 'MOB', 'Mobilier', 'materiel', 11),
    (est, 'ACT', 'Activités', 'activite', 12),
    (est, 'COMP', 'Prestations complémentaires', 'prestation', 13),
    (est, 'FRAIS', 'Frais divers', 'frais', 14),
    (est, 'TAXE', 'Taxe de séjour', 'taxe_sejour', 15);

  insert into public.price_lists (establishment_id, code, name, priority) values
    (est, 'standard', 'Tarif standard', 0),
    (est, 'mariage', 'Mariage', 10), (est, 'seminaire', 'Séminaire', 10),
    (est, 'pro', 'Client professionnel', 5), (est, 'particulier', 'Client particulier', 5),
    (est, 'haute_saison', 'Haute saison', 20), (est, 'basse_saison', 'Basse saison', 20),
    (est, 'weekend', 'Week-end', 15), (est, 'semaine', 'Semaine', 15);

  insert into public.expense_categories (establishment_id, code, name, behavior, sort_order) values
    (est, 'PDJ', 'Petit-déjeuner', 'variable', 1),
    (est, 'REST', 'Restauration', 'variable', 2),
    (est, 'BOIS', 'Boissons', 'variable', 3),
    (est, 'ENTR', 'Produits d''entretien', 'variable', 4),
    (est, 'FOUR', 'Fournitures', 'variable', 5),
    (est, 'LINGE', 'Linge', 'variable', 6),
    (est, 'BLANCH', 'Blanchisserie', 'variable', 7),
    (est, 'SST', 'Sous-traitance', 'variable', 8),
    (est, 'MAINT', 'Maintenance', 'fixe', 9),
    (est, 'ELEC', 'Électricité', 'fixe', 10),
    (est, 'EAU', 'Eau', 'fixe', 11),
    (est, 'CHAUF', 'Chauffage', 'fixe', 12),
    (est, 'COM', 'Communication', 'fixe', 13),
    (est, 'MKT', 'Marketing', 'fixe', 14),
    (est, 'OTA', 'Commissions OTA', 'variable', 15),
    (est, 'PRESTA', 'Prestataires événementiels', 'variable', 16),
    (est, 'PERSEXT', 'Personnel externe', 'variable', 17),
    (est, 'DIVERS', 'Achats divers', 'variable', 18);
  -- le caractère fixe/variable est une proposition par défaut, modifiable dans Paramètres

  -- Objectifs 2027 communiqués (version « objectif », non validés, non répartis par mois)
  insert into public.budgets (establishment_id, year, version, line_kind, line_code, label, annual_amount_ht, reference_previous_year, notes) values
    (est, 2027, 'objectif', 'revenu', 'total', 'Objectif global de chiffre d''affaires', 450000, null,
       'Les objectifs détaillés ci-dessous totalisent 269 300 € : 180 700 € restent à affecter dans le budget 2027 validé.'),
    (est, 2027, 'objectif', 'revenu', 'hebergement', 'Hébergement', 110000, 95300, 'Référence 2026 : réalisé communiqué'),
    (est, 2027, 'objectif', 'revenu', 'petit_dejeuner', 'Petit-déjeuner', 15000, 10560, 'Base 2026 communiquée'),
    (est, 2027, 'objectif', 'revenu', 'boissons', 'Alcool / boissons', 30000, 24000, 'Base 2026 communiquée'),
    (est, 2027, 'objectif', 'revenu', 'evenementiel_pro', 'CA événementiel professionnel', 66300, null, 'Référence de travail – à affiner'),
    (est, 2027, 'objectif', 'revenu', 'evenementiel_prive', 'CA événementiel privé', 48000, null, 'Référence de travail – à affiner');

  insert into public.automation_settings (establishment_id, code, label, enabled, params) values
    (est, 'devis_sans_reponse', 'Alerte devis sans réponse', true, '{"jours":7}'),
    (est, 'relance_commerciale', 'Alertes de relance commerciale', true, '{}'),
    (est, 'options_expiration', 'Options et dates de libération', true, '{}'),
    (est, 'rappel_paiements', 'Rappels d''acomptes et de soldes', true, '{}'),
    (est, 'preparation_evenements', 'Fiches de fonction et tâches avant événement', true, '{"jours":14}'),
    (est, 'alerte_menage', 'Alertes ménage (arrivées)', true, '{}'),
    (est, 'alerte_maintenance', 'Alertes maintenance', true, '{}'),
    (est, 'anomalies_financieres', 'Dépassements budgétaires et échéances fournisseurs', true, '{}'),
    (est, 'revenue_management', 'Photo du carnet et recommandations tarifaires', true, '{"horizon_jours":120}');
end $$;

-- Attribution du premier administrateur : à exécuter UNE fois dans l'éditeur SQL Supabase
-- (rôle postgres), après création du compte dans Authentication :
--   select public.bootstrap_admin('adresse@chateau-grand-arnaud.fr');
create or replace function public.bootstrap_admin(p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'Compte introuvable : créez-le d''abord dans Authentication'; end if;
  insert into public.profiles (id, email) values (uid, p_email) on conflict (id) do nothing;
  update public.profiles set default_establishment_id = (select id from public.establishments order by created_at limit 1) where id = uid;
  insert into public.user_roles (user_id, role) values (uid, 'admin') on conflict do nothing;
end $$;
revoke execute on function public.bootstrap_admin(text) from public, anon, authenticated;

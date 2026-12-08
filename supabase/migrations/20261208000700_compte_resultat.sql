-- 2700 – Compte de résultat budgétaire (budget, atterrissage, réalisé) dans le classeur importé
alter table public.budget_details drop constraint if exists budget_details_version_check;
alter table public.budget_details add constraint budget_details_version_check check (version in ('budget', 'portefeuille', 'realise', 'complement', 'cdr'));
-- une même ligne peut figurer dans plusieurs colonnes (réalisé, budget, atterrissage) : la colonne est dans « section »
drop index if exists public.budget_details_uq;
create unique index budget_details_uq on public.budget_details (establishment_id, year, version, section, line, coalesce(month, 0));

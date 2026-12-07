#!/usr/bin/env bash
# Recrée une base locale de test, applique toutes les migrations puis les scénarios métier.
set -euo pipefail
DB=${DB:-gah_test}; PSQL="psql -h ${PGHOST:-/tmp} -p ${PGPORT:-5433} -U ${PGUSER:-postgres}"
cd "$(dirname "$0")/.."
$PSQL -q -c "drop database if exists $DB;" -c "create database $DB;"
$PSQL -q -v ON_ERROR_STOP=1 -d $DB -f tests/00_supabase_stub.sql
for f in migrations/*.sql; do $PSQL -q -v ON_ERROR_STOP=1 -d $DB -f "$f" > /dev/null; done
$PSQL -q -v ON_ERROR_STOP=1 -d $DB -f tests/01_scenarios_metier.sql 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //'

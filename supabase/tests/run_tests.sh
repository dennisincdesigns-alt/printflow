#!/bin/bash
# Runs on a scratch PostgreSQL server (needs superuser via `su postgres`).
set -e
cd "$(dirname "$0")/.."
PSQL() { su postgres -c "psql -v ON_ERROR_STOP=1 -d $1 -f $2" 2>&1; }

echo "=== 1. Fresh install: all migrations"
./tests/load.sh printflow_test >/dev/null
PSQL printflow_test tests/workflow_test.sql
PSQL printflow_test tests/ui_paths_test.sql
PSQL printflow_test tests/branding_test.sql
PSQL printflow_test tests/inventory_test.sql

echo "=== 2. Upgrade: v1 database with live data, then 0006 + 0007"
su postgres -c "dropdb --if-exists printflow_upgrade && createdb printflow_upgrade"
for f in tests/supabase_shim.sql migrations/2026113*.sql; do su postgres -c "psql -q -v ON_ERROR_STOP=1 -d printflow_upgrade -f $f" >/dev/null 2>&1 || { echo "FAILED $f"; exit 1; }; done
PSQL printflow_upgrade tests/legacy_v1_workflow.sql
# a Signage item already in production before the update
su postgres -c "psql -q -d printflow_upgrade -c \"select 1\"" >/dev/null
PSQL printflow_upgrade tests/legacy_signage.sql
for f in migrations/20261203*.sql migrations/20261209*.sql; do PSQL printflow_upgrade $f; done
PSQL printflow_upgrade migrations/20261203000008_billboards_signage.sql
PSQL printflow_upgrade tests/upgrade_check.sql
PSQL printflow_upgrade tests/branding_test.sql
PSQL printflow_upgrade tests/inventory_test.sql

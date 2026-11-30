#!/bin/bash
# Recreate a scratch database and apply the shim + all migrations.
set -e
DB=${1:-printflow_test}
su postgres -c "dropdb --if-exists $DB && createdb $DB"
for f in tests/supabase_shim.sql migrations/*.sql; do
  su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB -f $f" || { echo "FAILED in $f"; exit 1; }
done
echo "loaded OK"

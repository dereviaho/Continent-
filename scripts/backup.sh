#!/usr/bin/env bash
# Резервна копія бази (додатково до щоденних бекапів Supabase).
# Використання: SUPABASE_DB_URL="postgresql://postgres:...@db.<ref>.supabase.co:5432/postgres" npm run backup
set -euo pipefail
: "${SUPABASE_DB_URL:?Вкажіть SUPABASE_DB_URL (Supabase → Project Settings → Database → Connection string)}"
mkdir -p backups
FILE="backups/continent-$(date +%Y%m%d-%H%M%S).dump"
pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --no-privileges --schema=public --file "$FILE"
echo "Збережено: $FILE (відновлення: pg_restore --clean --no-owner -d \"\$SUPABASE_DB_URL\" $FILE)"

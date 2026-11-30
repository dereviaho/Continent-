#!/usr/bin/env bash
# Збирає всі міграції в один файл для вставки в Supabase → SQL Editor (без CLI)
set -euo pipefail
OUT=supabase/all-in-one.sql
{ echo "-- CONTINENT CONTROL: повна схема бази. Виконайте один раз у Supabase → SQL Editor."; for f in supabase/migrations/*.sql; do echo; echo "-- ===== $f ====="; cat "$f"; done; } > "$OUT"
echo "$OUT"

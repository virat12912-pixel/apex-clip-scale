#!/usr/bin/env python3
"""Prove a backup-database export restores: download the newest JSON
backup from the private `backups` bucket, load every table's rows into
a scratch `backup_restore_test` schema (one jsonb row per exported
row), compare per-table row counts against the live tables, then drop
the scratch schema. Never touches live tables.

Usage: python3 scripts/verify-backup-restore.py
The service key is fetched in-process only (Management API) and never
printed. Requires ~/workspace/custom-connectors/custom.supabase/bin/sb_mgmt.py
and /tmp/sql.py (the Management API SQL endpoint helper).
"""
import json
import os
import subprocess
import sys
import urllib.request

REF = "ycvgjzbfsatzymqxbdpr"
BASE = f"https://{REF}.supabase.co"
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def mgmt(*args):
    r = subprocess.run(
        [sys.executable,
         os.path.expanduser("~/workspace/custom-connectors/custom.supabase/bin/sb_mgmt.py"),
         *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(f"sb_mgmt failed: {r.stderr.strip()[:300]}")
    return r.stdout


def get_service_key():
    out = json.loads(mgmt("GET", f"/v1/projects/{REF}/api-keys"))
    for k in out:
        if k.get("name") == "service_role":
            return k["api_key"]
    raise SystemExit("service_role key not found")


def sql(q):
    r = subprocess.run(["python3", "/tmp/sql.py"], input=q,
                       capture_output=True, text=True)
    try:
        return json.loads(r.stdout)
    except json.JSONDecodeError:
        raise SystemExit(f"SQL call failed: {r.stdout[:300]} {r.stderr[:300]}")


def storage(method, path, key, data=None):
    req = urllib.request.Request(
        f"{BASE}/storage/v1{path}", method=method,
        data=json.dumps(data).encode() if data is not None else None,
        headers={"apikey": key, "Authorization": f"Bearer {key}",
                 "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def main():
    key = get_service_key()
    status, body = storage("POST", "/object/list/backups", key,
                           {"prefix": "", "limit": 100,
                            "sortBy": {"column": "created_at", "order": "desc"}})
    if status != 200:
        raise SystemExit(f"list backups failed: {status} {body[:200]}")
    objects = json.loads(body)
    if not objects:
        raise SystemExit("no backups in the bucket")
    newest = objects[0]["name"]
    print(f"newest backup: {newest}")
    status, payload = storage("GET", f"/object/backups/{newest}", key)
    if status != 200:
        raise SystemExit(f"download failed: {status} {payload[:200]}")
    backup = json.loads(payload)
    tables = backup["tables"]
    print(f"exported_at: {backup['exported_at']}, tables: {len(tables)}, "
          f"rows: {sum(len(v) for v in tables.values())}")
    # Baseline is the run row recorded at export time, NOT a fresh live
    # count: the live DB keeps changing (other workstreams create test
    # rows), so live-vs-backup would fail on rows created after the
    # export. The proof is restored == exported == recorded-at-export.
    runs = sql("select tables, row_total from public.database_backups "
               f"where storage_path='{newest}' order by started_at desc limit 1;")
    if not runs:
        raise SystemExit("no database_backups run row for this backup")
    recorded = runs[0]["tables"]
    print(f"run row row_total: {runs[0]['row_total']}")

    sql("drop schema if exists backup_restore_test cascade; "
        "create schema backup_restore_test;")
    failures = []
    try:
        for name, rows in tables.items():
            sql(f'create table backup_restore_test."{name}" (data jsonb);')
            # Batch the inserts: one giant query string exceeds the OS
            # argument limit when passed as a CLI --data arg (submissions
            # alone is ~150KB; OSError: Argument list too long).
            for i in range(0, len(rows), 20):
                blob = json.dumps(rows[i:i + 20]).replace("'", "''")
                sql(f'insert into backup_restore_test."{name}" (data) '
                    f"select jsonb_array_elements('{blob}'::jsonb);")
            live = recorded.get(name)
            restored = sql(
                f'select count(*) as c from backup_restore_test."{name}";')[0]["c"]
            ok = restored == len(rows) and live == len(rows)
            print(f"{name}: recorded={live} restored={restored} "
                  f"exported={len(rows)} {'PASS' if ok else 'FAIL'}")
            if not ok:
                failures.append(name)
    finally:
        sql("drop schema if exists backup_restore_test cascade;")
    print("scratch schema dropped")
    if failures:
        raise SystemExit(f"RESTORE PROOF FAILED for: {', '.join(failures)}")
    print("RESTORE PROOF PASSED: every table's restored row count matches "
          "the count recorded at export time")


if __name__ == "__main__":
    main()

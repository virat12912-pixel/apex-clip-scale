#!/usr/bin/env python3
"""Restore original verification_code values for social_accounts on the TARGET
(ycvgjzbfsatzymqxbdpr) from the SOURCE (okkdpeoykzkunkqiback), and insert the
Dec 2-3 rows that the Dec 1 snapshot missed (n3onclipxz x2, luterly, tiktok).
The Dec 1 data_fixed.sql INSERT omitted verification_code, so the target
generated fresh random codes for every row; this restores the source codes so
the verify flow checks the same code Ramon already put in bios.
Uses the Management API SQL endpoint on both projects via the stored
credential (surrogate). Never prints secrets.
"""
import json
import sys
import urllib.error
import urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import dynamic_credential_entry

SOURCE = "okkdpeoykzkunkqiback"
TARGET = "ycvgjzbfsatzymqxbdpr"
ENTRY = dynamic_credential_entry("custom.supabase")
SURROGATE = str(ENTRY["surrogate"]).strip()

MAPPING = json.load(open("/home/hatch/workspace/apex-site-fix/recreate_id_mapping.json"))
OLD_TO_NEW = {v["old_id"]: v["new_id"] for v in MAPPING.values()}


def mgmt_sql(ref, query):
    body = json.dumps({"query": query}).encode()
    req = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{ref}/database/query",
        data=body, method="POST",
    )
    req.add_header("Authorization", f"Bearer {SURROGATE}")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            d = json.loads(resp.read())
            return d if isinstance(d, list) else d.get("data", d)
    except urllib.error.HTTPError as e:
        print(f"SQL on {ref} FAILED HTTP {e.code}: {e.read().decode()[:300]}")
        raise


def esc(s):
    return "'" + str(s).replace("'", "''") + "'"


def main():
    cols = "id, user_id, platform, username, verification_code, verified, verified_at, created_at, updated_at, profile_url"
    src = mgmt_sql(SOURCE, f"SELECT {cols} FROM public.social_accounts ORDER BY username, verification_code;")
    tgt = mgmt_sql(TARGET, f"SELECT {cols} FROM public.social_accounts ORDER BY username, verification_code;")
    print(f"source rows: {len(src)}, target rows: {len(tgt)}")
    # Index target rows by (platform, username, user_id)
    tgt_by_key = {}
    for r in tgt:
        tgt_by_key[(r["platform"], r["username"], r["user_id"])] = r
    updates, inserts, skipped = 0, 0, 0
    statements = []
    for s in src:
        new_uid = OLD_TO_NEW.get(s["user_id"])
        if not new_uid:
            print(f"  SKIP (no id mapping for user {s['user_id'][:8]}): {s['platform']} {s['username']}")
            skipped += 1
            continue
        key = (s["platform"], s["username"], new_uid)
        t = tgt_by_key.get(key)
        if t is None:
            # Missing row: insert with the source id and original code.
            va = f"'{s['verified_at']}'" if s["verified_at"] else "NULL"
            pu = esc(s["profile_url"]) if s["profile_url"] else "NULL"
            statements.append(
                "INSERT INTO public.social_accounts (id, user_id, platform, username, profile_url, "
                "verification_code, verified, verified_at, created_at, updated_at) VALUES ("
                f"{esc(s['id'])}, {esc(new_uid)}, {esc(s['platform'])}, {esc(s['username'])}, {pu}, "
                f"{esc(s['verification_code'])}, {'true' if s['verified'] else 'false'}, {va}, "
                f"'{s['created_at']}', '{s['updated_at']}');"
            )
            print(f"  INSERT: {s['platform']} {s['username']} code={s['verification_code']} verified={s['verified']}")
            inserts += 1
        elif t["verification_code"] != s["verification_code"]:
            statements.append(
                f"UPDATE public.social_accounts SET verification_code = {esc(s['verification_code'])} "
                f"WHERE id = {esc(t['id'])};"
            )
            print(f"  UPDATE code: {s['platform']} {s['username']} {t['verification_code']} -> {s['verification_code']}")
            updates += 1
        else:
            skipped += 1
    if not statements:
        print("Nothing to change.")
        return 0
    sql = "\n".join(statements)
    res = mgmt_sql(TARGET, sql)
    print(f"Applied: {inserts} inserts, {updates} code updates, {skipped} already correct.")
    # Verify
    after = mgmt_sql(TARGET, "SELECT count(*) AS n FROM public.social_accounts;")
    print("target social_accounts count now:", after[0]["n"] if after else "?")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

import os
#!/usr/bin/env python3
"""Recreate the Amplify backend on fresh Supabase project ycvgjzbfsatzymqxbdpr.
Migrates PUBLIC schema + data from data_fixed.sql (Dec 1 snapshot), WITHOUT auth.*.
Recreates all 24 auth users via Admin API (fresh GoTrue ids), remaps public
rows by email, applies F16/F17 fixup + F24 wallet backfill, grants admin to Ramon.
Uses the stored Management API credential via surrogate (never prints secrets).
Usage: python3 recreate_migrate.py
"""
import json
import re
import sys
import urllib.error
import urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import dynamic_credential_entry

TARGET = "ycvgjzbfsatzymqxbdpr"
TEMP_PASSWORD = os.environ.get("TEMP_PASSWORD", "")  # set via env; never hardcode
SCHEMA_PATH = "/home/hatch/workspace/apex-audit/okkdpeoyk-upload/schema.sql"
DATA_PATH = "/home/hatch/workspace/apex-audit/okkdpeoyk-upload/data_fixed.sql"
REPO_ACCOUNTING = "/home/hatch/workspace/apex-site-fix/supabase/pending-migrations/20261108020000_atomic_accounting.sql"

ENTRY = dynamic_credential_entry("custom.supabase")
SURROGATE = str(ENTRY["surrogate"]).strip()
MGMT = "https://api.supabase.com"


def mgmt(method, path, data=None):
    """Call the Management API. Returns (status, parsed_json_or_text)."""
    url = MGMT + path
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=body, method=method.upper())
    req.add_header("Authorization", f"Bearer {SURROGATE}")
    req.add_header("Accept", "application/json")
    if body:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            raw = resp.read().decode("utf-8", "replace")
            try:
                return resp.status, json.loads(raw)
            except Exception:
                return resp.status, raw
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:
        return 0, str(e)


def mgmt_query(sql):
    """Run SQL on the TARGET via the Management API SQL endpoint."""
    return mgmt("POST", f"/v1/projects/{TARGET}/database/query", {"query": sql})


def query_ok(status, out):
    """True if a Management API SQL response indicates success."""
    if not (200 <= status < 300):
        return False, str(out)[:400]
    if isinstance(out, list):
        return True, ""
    if isinstance(out, dict) and "message" in out:
        return False, str(out)[:400]
    if isinstance(out, str) and not out.strip():
        return True, ""
    return True, ""


def has_statements(sql):
    for line in sql.splitlines():
        s = line.strip()
        if s and not s.startswith("--"):
            return True
    return False


# ---------------------------------------------------------------- schema
def load_schema():
    print("== STEP 1: load public schema ==", flush=True)
    with open(SCHEMA_PATH) as f:
        text = f.read()
    parts = re.split(r"(?m)^(-- -+\n-- .+\.sql\n-- -+\n)", text)
    sections = []
    prelude = parts[0]
    if prelude.strip():
        sections.append(("PRELUDE", prelude))
    i = 1
    while i < len(parts):
        header = parts[i]
        body = parts[i + 1] if i + 1 < len(parts) else ""
        m = re.search(r"-- (.+\.sql)", header)
        name = m.group(1) if m else f"section-{i}"
        sections.append((name, header + body))
        i += 2
    print(f"Total sections: {len(sections)}", flush=True)
    failed = []
    for idx, (name, sql) in enumerate(sections, 1):
        if not sql.strip() or not has_statements(sql):
            print(f"[{idx}/{len(sections)}] {name}: SKIP", flush=True)
            continue
        status, out = mgmt_query(sql)
        ok, detail = query_ok(status, out)
        if not ok and "already exists" in detail.lower():
            print(f"[{idx}/{len(sections)}] {name}: ALREADY", flush=True)
            continue
        print(f"[{idx}/{len(sections)}] {name}: {'OK' if ok else 'FAIL'} (HTTP {status}) {detail if not ok else ''}", flush=True)
        if not ok:
            failed.append((name, status, detail))
    print(f"Schema done. Failed: {len(failed)}", flush=True)
    for name, status, detail in failed:
        print(f"  FAILED: {name} HTTP {status}: {detail[:300]}")
    return failed


# ---------------------------------------------------------------- users
def parse_users():
    """Extract (email, old_id, full_name, role) for all 24 auth users."""
    with open(DATA_PATH) as f:
        text = f.read()
    m = re.search(r"-- auth\.users.*?-- auth\.identities", text, re.S)
    sec = m.group(0)
    users = []
    # Each INSERT is one line; pull email, id, raw_user_meta_data JSON.
    for line in sec.splitlines():
        if not line.startswith("INSERT INTO auth.users"):
            continue
        em = re.search(r"'([^']+@[^']+)'", line)
        if not em:
            continue
        email = em.group(1)
        # id is the UUID right after email_confirmed_at timestamp; find all UUIDs, take the one after the email
        uuids = re.findall(r"'([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'", line)
        # uuids[0] is the user id (instance_id is all zeros, filtered by regex requiring hex non-zero pattern? no, 00000000 matches too)
        # The first non-zero UUID is the user id.
        old_id = None
        for u in uuids:
            if u != "00000000-0000-0000-0000-000000000000":
                old_id = u
                break
        meta = re.search(r"'(\{\"email\".*?\"role\":\"(creator|brand|admin)\"[^']*)\}'::jsonb", line)
        full_name = ""
        role = "creator"
        if meta:
            try:
                j = json.loads(meta.group(1).replace("''", "'"))
                full_name = j.get("full_name", "") or ""
                role = j.get("role", "creator") or "creator"
            except Exception:
                pass
        users.append({"email": email, "old_id": old_id, "full_name": full_name, "role": role})
    return users


def get_service_role_key():
    status, out = mgmt("GET", f"/v1/projects/{TARGET}/api-keys")
    if status != 200 or not isinstance(out, list):
        raise RuntimeError(f"api-keys fetch failed HTTP {status}: {str(out)[:200]}")
    for k in out:
        if k.get("name") == "service_role":
            return k["api_key"]
    raise RuntimeError("service_role key not found")


def admin_create_user(svc_key, email, full_name, role):
    """Create one auth user via the Admin API. Returns the new user id."""
    url = f"https://{TARGET}.supabase.co/auth/v1/admin/users"
    body = json.dumps({
        "email": email,
        "password": TEMP_PASSWORD,
        "email_confirm": True,
        "user_metadata": {"full_name": full_name, "role": role},
    }).encode()
    req = urllib.request.Request(url, data=body, method="POST")
    req.add_header("apikey", svc_key)
    req.add_header("Authorization", f"Bearer {svc_key}")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode())
            return data["id"]
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Admin API create {email} HTTP {e.code}: {e.read().decode()[:300]}")


def create_users(users):
    print("== STEP 2: recreate auth users via Admin API ==", flush=True)
    svc_key = get_service_role_key()
    mapping = {}  # email -> {"old_id":..., "new_id":...}
    for u in users:
        try:
            new_id = admin_create_user(svc_key, u["email"], u["full_name"], u["role"])
            mapping[u["email"]] = {"old_id": u["old_id"], "new_id": new_id}
            print(f"  created {u['email']} -> new id {new_id[:8]}...", flush=True)
        except Exception as e:
            print(f"  FAIL {u['email']}: {e}", flush=True)
            mapping[u["email"]] = {"old_id": u["old_id"], "new_id": None, "error": str(e)}
    ok = sum(1 for v in mapping.values() if v.get("new_id"))
    print(f"Users created: {ok}/{len(users)}", flush=True)
    return mapping


def cleanup_auto_rows(mapping):
    """Delete the profile/wallet/user_role rows the signup trigger auto-created,
    so the migrated data load does not hit duplicate keys."""
    print("== STEP 3: remove trigger-created profile/wallet/role rows ==", flush=True)
    new_ids = [v["new_id"] for v in mapping.values() if v.get("new_id")]
    if not new_ids:
        print("  no users created, skipping", flush=True)
        return
    id_list = ",".join(f"'{i}'" for i in new_ids)
    for stmt in [
        f"DELETE FROM public.wallets WHERE user_id IN ({id_list})",
        f"DELETE FROM public.user_roles WHERE user_id IN ({id_list})",
        f"DELETE FROM public.profiles WHERE id IN ({id_list})",
    ]:
        status, out = mgmt_query(stmt)
        ok, detail = query_ok(status, out)
        print(f"  {stmt[:60]}... {'OK' if ok else 'FAIL ' + detail}", flush=True)


# ---------------------------------------------------------------- data
def load_data(mapping):
    print("== STEP 4: load remapped public data ==", flush=True)
    with open(DATA_PATH) as f:
        text = f.read()
    parts = re.split(r"(?m)^(-- -+\n-- .+?\(\d+ rows\)\n-- -+\n)", text)
    sections = []
    prelude = parts[0]
    if prelude.strip():
        sections.append(("PRELUDE", prelude))
    i = 1
    while i < len(parts):
        header = parts[i]
        body = parts[i + 1] if i + 1 < len(parts) else ""
        m = re.search(r"-- (.+?)\s*\(\d+ rows\)", header)
        name = m.group(1).strip() if m else f"section-{i}"
        sections.append((name, header + body))
        i += 2
    # Remap old auth ids -> new auth ids across the whole text.
    remap = {v["old_id"]: v["new_id"] for v in mapping.values() if v.get("old_id") and v.get("new_id")}
    print(f"Remap pairs: {len(remap)}", flush=True)
    failed = []
    loaded = []
    for idx, (name, sql) in enumerate(sections, 1):
        if name.startswith("auth."):
            print(f"[{idx}/{len(sections)}] {name}: SKIP (auth, never copied)", flush=True)
            continue
        if not sql.strip() or not has_statements(sql):
            print(f"[{idx}/{len(sections)}] {name}: SKIP", flush=True)
            continue
        lines = [ln for ln in sql.splitlines() if not ln.strip().startswith("ALTER TABLE auth.")]
        sql = "\n".join(lines)
        sql = sql.replace("DISABLE TRIGGER ALL", "DISABLE TRIGGER USER")
        sql = sql.replace("ENABLE TRIGGER ALL", "ENABLE TRIGGER USER")
        for old, new in remap.items():
            sql = sql.replace(old, new)
        status, out = mgmt_query(sql)
        ok, detail = query_ok(status, out)
        if not ok and "duplicate key" in detail.lower():
            print(f"[{idx}/{len(sections)}] {name}: ALREADY", flush=True)
            loaded.append(name)
            continue
        print(f"[{idx}/{len(sections)}] {name}: {'OK' if ok else 'FAIL'} (HTTP {status}) {detail if not ok else ''}", flush=True)
        if ok:
            loaded.append(name)
        else:
            failed.append((name, status, detail))
    print(f"Data done. Loaded: {len(loaded)}, Failed: {len(failed)}", flush=True)
    for name, status, detail in failed:
        print(f"  FAILED: {name} HTTP {status}: {detail[:300]}")
    return failed


# ---------------------------------------------------------------- fixups
def extract_accounting_clip_and_f16():
    """Return (fixed accounting_clip SQL, F16 function+trigger SQL) from the repo file."""
    with open(REPO_ACCOUNTING) as f:
        repo = f.read()
    # accounting_clip: from 'CREATE FUNCTION public.accounting_clip' to its closing '$$;'
    m = re.search(r"CREATE FUNCTION public\.accounting_clip\(.*?END \$\$;", repo, re.S)
    clip = m.group(0) if m else ""
    # F16: from the F16 comment to end of file
    m2 = re.search(r"-- F16: auto-reject.*", repo, re.S)
    f16 = m2.group(0) if m2 else ""
    # The repo file uses CREATE FUNCTION (not OR REPLACE) for accounting_clip; make it OR REPLACE.
    clip = clip.replace("CREATE FUNCTION public.accounting_clip", "CREATE OR REPLACE FUNCTION public.accounting_clip", 1)
    return clip, f16


def apply_fixups():
    print("== STEP 5: apply F17 (fixed accounting_clip) + F16 (auto-reject trigger) ==", flush=True)
    clip, f16 = extract_accounting_clip_and_f16()
    for label, sql in [("accounting_clip (F17)", clip), ("auto-reject trigger (F16)", f16)]:
        if not sql.strip():
            print(f"  {label}: EMPTY, skipping", flush=True)
            continue
        status, out = mgmt_query(sql)
        ok, detail = query_ok(status, out)
        print(f"  {label}: {'OK' if ok else 'FAIL'} (HTTP {status}) {detail if not ok else ''}", flush=True)
    # Verify the min_views gate is in the live function.
    status, out = mgmt_query(
        "SELECT count(*) AS gate_count FROM pg_get_functiondef(oid) AS def "
        "FROM pg_proc WHERE proname='accounting_clip' AND pg_get_functiondef(oid) LIKE '%min_views%'"
    )
    print(f"  min_views gate check: HTTP {status} {str(out)[:200]}", flush=True)


def apply_wallet_backfill(mapping):
    print("== STEP 6: F24 wallet backfill ==", flush=True)
    # Values from FIX-REPORT.md (reconciled: pending + locked + paid = accepted).
    backfill = {
        "heythorfin@gmail.com": (0, 2620.73, 1416.67),
        "ramonnn5788@gmail.com": (0, 0, 600.00),
        "johanlibert107@gmail.com": (0, 0, 750.00),
    }
    stmts = ["SELECT set_config('app.accounting_rpc','on',true)"]
    for email, (pend, locked, paid) in backfill.items():
        nid = mapping.get(email, {}).get("new_id")
        if not nid:
            print(f"  {email}: no new id, skipping", flush=True)
            continue
        stmts.append(
            f"UPDATE public.wallets SET pending_balance={pend}, locked_earnings={locked}, "
            f"paid_balance={paid} WHERE user_id='{nid}'"
        )
    sql = ";\n".join(stmts) + ";"
    status, out = mgmt_query(sql)
    ok, detail = query_ok(status, out)
    print(f"  backfill: {'OK' if ok else 'FAIL'} (HTTP {status}) {detail if not ok else ''}", flush=True)


def grant_admin(mapping):
    print("== STEP 7: grant admin role to Ramon ==", flush=True)
    nid = mapping.get("ramonnn5788@gmail.com", {}).get("new_id")
    if not nid:
        print("  Ramon has no new id, cannot grant", flush=True)
        return
    status, out = mgmt_query(
        f"UPDATE public.user_roles SET role='admin' WHERE user_id='{nid}'"
    )
    ok, detail = query_ok(status, out)
    print(f"  grant admin: {'OK' if ok else 'FAIL'} (HTTP {status}) {detail if not ok else ''}", flush=True)
    # Verify.
    status, out = mgmt_query(
        f"SELECT user_id, role FROM public.user_roles WHERE user_id='{nid}'"
    )
    print(f"  verify: HTTP {status} {str(out)[:200]}", flush=True)


def verify_counts():
    print("== STEP 8: verify counts on target ==", flush=True)
    q = (
        "SELECT (SELECT count(*) FROM public.profiles) AS profiles, "
        "(SELECT count(*) FROM public.user_roles) AS user_roles, "
        "(SELECT count(*) FROM public.wallets) AS wallets, "
        "(SELECT count(*) FROM public.campaigns) AS campaigns, "
        "(SELECT count(*) FROM public.social_accounts) AS social_accounts, "
        "(SELECT count(*) FROM public.submissions) AS submissions, "
        "(SELECT count(*) FROM public.final_submissions) AS final_submissions, "
        "(SELECT count(*) FROM public.final_submission_reviews) AS final_reviews, "
        "(SELECT count(*) FROM public.payouts) AS payouts, "
        "(SELECT count(*) FROM public.notifications) AS notifications, "
        "(SELECT count(*) FROM public.admin_logs) AS admin_logs, "
        "(SELECT count(*) FROM auth.users) AS auth_users"
    )
    status, out = mgmt_query(q)
    print(f"  HTTP {status}: {json.dumps(out)[:600]}", flush=True)
    return out


def main():
    schema_failed = load_schema()
    users = parse_users()
    print(f"Parsed {len(users)} users from data_fixed.sql", flush=True)
    for u in users:
        print(f"  {u['email']} old={u['old_id']} name={u['full_name']!r} role={u['role']}", flush=True)
    mapping = create_users(users)
    cleanup_auto_rows(mapping)
    data_failed = load_data(mapping)
    apply_fixups()
    apply_wallet_backfill(mapping)
    grant_admin(mapping)
    counts = verify_counts()
    # Save the id mapping (no secrets) for the report / later steps.
    with open("/home/hatch/workspace/apex-site-fix/recreate_id_mapping.json", "w") as f:
        json.dump({e: {"old_id": v.get("old_id"), "new_id": v.get("new_id")} for e, v in mapping.items()}, f, indent=2)
    print("== DONE ==", flush=True)
    print(f"Schema failures: {len(schema_failed)}, Data failures: {len(data_failed)}", flush=True)
    return 0 if not schema_failed and not data_failed else 1


if __name__ == "__main__":
    raise SystemExit(main())

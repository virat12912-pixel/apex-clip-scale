#!/usr/bin/env python3
"""Load data.sql into the new Supabase project via the Management API SQL endpoint.
Splits data.sql into per-table sections (by the -- --- header blocks) and runs each
section as one query. No retries on timeout (a timed-out section may have landed
server-side; retrying would hit duplicate keys). Logs per-section result.
Usage: SUPABASE_ACCESS_TOKEN=sbp_... python3 load_data.py
"""
import json, os, re, sys, urllib.request

PROJECT_REF = "okkdpeoykzkunkqiback"
DATA_PATH = os.path.expanduser("~/workspace/apex-audit/okkdpeoyk-upload/data_fixed.sql")
TOKEN = os.environ.get("SUPABASE_ACCESS_TOKEN")
if not TOKEN:
    print("SUPABASE_ACCESS_TOKEN not set", file=sys.stderr)
    sys.exit(2)

URL = f"https://api.supabase.com/v1/projects/{PROJECT_REF}/database/query"

def run_query(sql):
    body = json.dumps({"query": sql}).encode()
    req = urllib.request.Request(URL, data=body, headers={
        "Authorization": f"Bearer {TOKEN}",
        "Content-Type": "application/json",
    }, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            return resp.status, resp.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()
    except Exception as e:
        return 0, str(e)

with open(DATA_PATH) as f:
    text = f.read()

# Split on section headers: dashes, then "-- <table>  (N rows)", then dashes.
parts = re.split(r"(?m)^(-- -+\n-- .+?\(\d+ rows\)\n-- -+\n)", text)
sections = []
prelude = parts[0]
if prelude.strip():
    sections.append(("PRELUDE", prelude))
i = 1
while i < len(parts):
    header = parts[i]
    body = parts[i+1] if i+1 < len(parts) else ""
    m = re.search(r"-- (.+?)\s*\(\d+ rows\)", header)
    name = m.group(1).strip() if m else f"section-{i}"
    sections.append((name, header + body))
    i += 2

def has_statements(sql):
    for line in sql.splitlines():
        s = line.strip()
        if s and not s.startswith("--"):
            return True
    return False

print(f"Total sections: {len(sections)}")
failed = []
for idx, (name, sql) in enumerate(sections, 1):
    if not sql.strip() or not has_statements(sql):
        print(f"[{idx}/{len(sections)}] {name}: SKIP (no statements)", flush=True)
        continue
    # The query role cannot disable system (RI constraint) triggers, so
    # DISABLE TRIGGER ALL fails on FK triggers. Use DISABLE/ENABLE TRIGGER
    # USER instead - it only touches user triggers (the guards), leaving
    # the RI constraint triggers alone.
    lines = [ln for ln in sql.splitlines() if not ln.strip().startswith("ALTER TABLE auth.")]
    sql = "\n".join(lines)
    sql = sql.replace("DISABLE TRIGGER ALL", "DISABLE TRIGGER USER")
    sql = sql.replace("ENABLE TRIGGER ALL", "ENABLE TRIGGER USER")
    status, out = run_query(sql)
    ok = False
    detail = ""
    if 200 <= status < 300:
        try:
            parsed = json.loads(out)
            if isinstance(parsed, list):
                ok = True
            elif isinstance(parsed, dict) and "message" not in parsed:
                ok = True
            else:
                detail = out[:300]
        except Exception:
            ok = True if not out.strip() else False
            detail = out[:300]
    else:
        detail = out[:500]
    # "duplicate key" means this section's rows were already inserted by an
    # earlier run - treat as applied and continue (verify.sql confirms counts).
    if not ok and "duplicate key" in detail.lower():
        print(f"[{idx}/{len(sections)}] {name}: ALREADY (rows present, continuing)", flush=True)
        continue
    print(f"[{idx}/{len(sections)}] {name}: {'OK' if ok else 'FAIL'} (HTTP {status}) {detail if not ok else ''}", flush=True)
    if not ok:
        failed.append((name, status, detail))
        print("STOPPING on first failure.", flush=True)
        break

print(f"Done. Failed: {len(failed)}")
for name, status, detail in failed:
    print(f"  FAILED: {name} HTTP {status}: {detail[:400]}")
sys.exit(1 if failed else 0)

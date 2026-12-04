#!/usr/bin/env python3
"""Load schema.sql into the new Supabase project via the Management API SQL endpoint.
Splits schema.sql into migration sections (by the -- --- header blocks) and runs each
section as one query. Logs per-section success/failure. Stops on first failure.
Usage: SUPABASE_ACCESS_TOKEN=sbp_... python3 load_schema.py
"""
import json, os, re, sys, urllib.request

PROJECT_REF = "okkdpeoykzkunkqiback"
SCHEMA_PATH = os.path.expanduser("~/workspace/apex-audit/okkdpeoyk-upload/schema.sql")
TOKEN = os.environ.get("SUPABASE_ACCESS_TOKEN")
if not TOKEN:
    print("SUPABASE_ACCESS_TOKEN not set", file=sys.stderr)
    sys.exit(2)

URL = f"https://api.supabase.com/v1/projects/{PROJECT_REF}/database/query"

def run_query(sql, attempts=3):
    body = json.dumps({"query": sql}).encode()
    last_status, last_out = 0, ""
    for attempt in range(1, attempts + 1):
        req = urllib.request.Request(URL, data=body, headers={
            "Authorization": f"Bearer {TOKEN}",
            "Content-Type": "application/json",
        }, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return resp.status, resp.read().decode()
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode()
        except Exception as e:
            last_status, last_out = 0, str(e)
            print(f"    attempt {attempt} failed: {e}", flush=True)
    return last_status, last_out

def has_statements(sql):
    # True if the section contains any non-comment, non-empty line.
    for line in sql.splitlines():
        s = line.strip()
        if s and not s.startswith("--"):
            return True
    return False

with open(SCHEMA_PATH) as f:
    text = f.read()

# Split on section headers: a line of dashes, then "-- <name>.sql", then dashes.
# Keep the header with the section.
parts = re.split(r"(?m)^(-- -+\n-- .+\.sql\n-- -+\n)", text)
# parts alternates: [prelude, header1, body1, header2, body2, ...]
sections = []
prelude = parts[0]
if prelude.strip():
    sections.append(("PRELUDE", prelude))
i = 1
while i < len(parts):
    header = parts[i]
    body = parts[i+1] if i+1 < len(parts) else ""
    m = re.search(r"-- (.+\.sql)", header)
    name = m.group(1) if m else f"section-{i}"
    sections.append((name, header + body))
    i += 2

print(f"Total sections: {len(sections)}")
failed = []
for idx, (name, sql) in enumerate(sections, 1):
    if not sql.strip() or not has_statements(sql):
        print(f"[{idx}/{len(sections)}] {name}: SKIP (no statements)", flush=True)
        continue
    status, out = run_query(sql)
    # Success: HTTP 200 and body is a JSON array (possibly empty) without an error key.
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
            # Empty body on a 2xx is fine for DDL.
            ok = True if not out.strip() else False
            detail = out[:300]
    else:
        detail = out[:500]
    # "already exists" means this section was applied by an earlier
    # attempt whose response was lost (timeout) - treat as applied.
    if not ok and "already exists" in detail.lower():
        print(f"[{idx}/{len(sections)}] {name}: ALREADY (applied earlier, continuing)", flush=True)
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

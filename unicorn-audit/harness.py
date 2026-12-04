#!/usr/bin/env python3
"""UNICORN audit workstream B — harness lib. Live API/DB probes only.
Never prints secrets. Logs to JSONL."""
import json, os, subprocess, sys, time, urllib.request, urllib.error

REF = "ycvgjzbfsatzymqxbdpr"
BASE = f"https://{REF}.supabase.co"
AUDIT_DIR = "/home/hatch/workspace/apex-site-fix/unicorn-audit"
LOG_PATH = os.path.join(AUDIT_DIR, "sim-log.jsonl")

def _anon():
    # The live bundle embeds the CURRENT project's publishable key
    # (sb_publishable_...). The repo .env still holds the old project's JWT
    # anon key (ref htkcortbngtlkjkmgbca) — 401 on this project. Extract from
    # the public bundle; never print the value.
    import re, subprocess
    home = subprocess.run(["curl", "-s", "https://amplifyclipping.lovable.app/"],
                          capture_output=True, text=True, timeout=60).stdout
    m = re.search(r"index-[A-Za-z0-9]+\.js", home)
    js = subprocess.run(["curl", "-s", f"https://amplifyclipping.lovable.app/assets/{m.group(0)}"],
                        capture_output=True, text=True, timeout=60).stdout
    k = re.search(r"sb_publishable_[A-Za-z0-9_-]+", js)
    if not k:
        raise RuntimeError("publishable key not found in live bundle")
    return k.group(0)

ANON = _anon()

def log(event, **kw):
    rec = {"t": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "event": event, **kw}
    with open(LOG_PATH, "a") as f:
        f.write(json.dumps(rec) + "\n")
    print(json.dumps(rec))
    return rec

def sql(query):
    """Run read/write SQL via Management API. Returns parsed JSON (list) or error dict."""
    payload = json.dumps({"query": query})
    r = subprocess.run(
        ["python3", "/home/hatch/workspace/custom-connectors/custom.supabase/bin/sb_mgmt.py",
         "POST", f"/v1/projects/{REF}/database/query", "--data", payload],
        capture_output=True, text=True, timeout=120)
    try:
        return json.loads(r.stdout)
    except Exception:
        return {"_error": "unparsable", "stdout": r.stdout[:500], "stderr": r.stderr[:500]}

def http(method, url, token=None, body=None, timeout=120, anon_key=True):
    req = urllib.request.Request(url, method=method)
    if anon_key:
        req.add_header("apikey", ANON)
    req.add_header("Authorization", f"Bearer {token or ANON}")
    req.add_header("Content-Type", "application/json")
    data = json.dumps(body).encode() if body is not None else None
    try:
        with urllib.request.urlopen(req, data=data, timeout=timeout) as resp:
            raw = resp.read().decode()
            try:
                return resp.status, json.loads(raw)
            except Exception:
                return resp.status, {"_raw": raw[:1000]}
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"_raw": raw[:1000]}
    except Exception as e:
        return 0, {"_error": str(e)[:500]}

def signup(email, password):
    st, b = http("POST", f"{BASE}/auth/v1/signup", body={"email": email, "password": password})
    uid = (b.get("user") or {}).get("id") if isinstance(b, dict) else None
    return st, uid, b

def signin(email, password):
    st, b = http("POST", f"{BASE}/auth/v1/token?grant_type=password",
                 body={"email": email, "password": password})
    tok = b.get("access_token") if isinstance(b, dict) else None
    uid = (b.get("user") or {}).get("id") if isinstance(b, dict) else None
    return st, tok, uid

def fn(name, token, body, timeout=180):
    return http("POST", f"{BASE}/functions/v1/{name}", token=token, body=body, timeout=timeout)

def rest(method, path, token, body=None):
    return http(method, f"{BASE}/rest/v1/{path}", token=token, body=body)

def qrow(table, select, filt, token):
    st, b = rest("GET", f"{table}?select={select}&{filt}", token)
    return st, b

def wallet(uid):
    r = sql(f"select user_id, pending_balance::text pb, locked_earnings::text lk, paid_balance::text pd from wallets where user_id='{uid}'")
    return r[0] if isinstance(r, list) and r else r

def campaign(cid):
    r = sql(f"select id, name, status, total_budget::text tb, spent_budget::text sb, rate_value::text rv, min_views, max_earnings_per_post::text mx from campaigns where id='{cid}'")
    return r[0] if isinstance(r, list) and r else r

def submission(sid):
    r = sql(f"select id, campaign_id, creator_id, status, views, earnings::text e, auto_rejected, rejection_reason from submissions where id='{sid}'")
    return r[0] if isinstance(r, list) and r else r

def final(fid):
    r = sql(f"select id, campaign_id, user_id, status, verified_views, final_earnings::text fe, tracked_views from final_submissions where id='{fid}'")
    return r[0] if isinstance(r, list) and r else r

def payout(pid):
    r = sql(f"select id, user_id, amount::text amt, status, campaign_id from payouts where id='{pid}'")
    return r[0] if isinstance(r, list) and r else r

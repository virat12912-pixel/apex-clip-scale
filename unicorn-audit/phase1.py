#!/usr/bin/env python3
"""Phase 1 — create test users, roles, verified social accounts, campaigns."""
import json, sys
sys.path.insert(0, "/home/hatch/workspace/apex-site-fix/unicorn-audit")
from harness import *

PW = "UniSim#2026Test"
USERS = {
    "admin":   ("uni-sim-admin@example.com", ["admin", "creator"]),
    "finops":  ("uni-sim-finops@example.com", ["admin"]),
    "high":    ("uni-sim-high@example.com", ["creator"]),
    "low":     ("uni-sim-low@example.com", ["creator"]),
    "min":     ("uni-sim-min@example.com", ["creator"]),
    "fin02":   ("uni-sim-fin02@example.com", ["creator"]),
}
ids, toks = {}, {}
for key, (email, roles) in USERS.items():
    st, uid, b = signup(email, PW)
    if st not in (200, 201) or not uid:
        # maybe already exists (rerun) — look up
        r = sql(f"select id::text uid from profiles where email='{email}'")
        uid = r[0]["uid"] if isinstance(r, list) and r else None
        log("user_signup_existing", key=key, email=email, http=st, uid=uid)
    else:
        log("user_signup", key=key, email=email, http=st, uid=uid)
    ids[key] = uid
    st2, tok, _ = signin(email, PW)
    toks[key] = tok
    log("user_signin", key=key, http=st2, ok=bool(tok))
    for role in roles:
        r = sql(f"insert into user_roles(user_id, role) values ('{uid}','{role}') "
                f"on conflict do nothing returning id::text")
        log("user_role", key=key, role=role, result=r)
    # wallet row should exist via trigger
    log("wallet_check", key=key, wallet=wallet(uid))

with open("/home/hatch/workspace/apex-site-fix/unicorn-audit/sim-users.json", "w") as f:
    json.dump({"ids": ids, "emails": {k: v[0] for k, v in USERS.items()}}, f, indent=1)

# verified social accounts (admin-verified, as prior audits did)
SOC = [("high", "tiktok", "zachking"), ("high", "tiktok", "khaby.lame"),
       ("low", "tiktok", "zachking"), ("min", "tiktok", "zachking"),
       ("fin02", "tiktok", "zachking")]
for key, plat, uname in SOC:
    r = sql(f"""insert into social_accounts(user_id, platform, username, profile_url, verified, verified_at)
        values ('{ids[key]}','{plat}','{uname}','https://www.tiktok.com/@{uname}', true, now())
        on conflict do nothing returning id::text""")
    log("social_link", creator=key, platform=plat, username=uname, result=r)

# campaigns via create-campaign as admin
CAMPS = {
    "HIGH":  {"name": "UNICORN-SIM-HIGH", "description": "Sim: high performer, $5/1k",
              "platforms": ["tiktok"], "rate_value": 5, "rate_unit": 1000, "min_views": 1000,
              "min_payout_views": 10000, "max_earnings_per_post": 50, "total_budget": 1000,
              "duration_days": 30, "niche": "Entertainment"},
    "LOW":   {"name": "UNICORN-SIM-LOW", "description": "Sim: low-budget exhaustible $50",
              "platforms": ["tiktok"], "rate_value": 2, "rate_unit": 1000, "min_views": 1000,
              "min_payout_views": 1000, "max_earnings_per_post": 10, "total_budget": 50,
              "duration_days": 30, "niche": "Entertainment"},
    "ROUND": {"name": "UNICORN-SIM-ROUND", "description": "Sim: rounding $1.50/1k",
              "platforms": ["tiktok"], "rate_value": 1.5, "rate_unit": 1000, "min_views": 1000,
              "min_payout_views": 1000, "max_earnings_per_post": 50, "total_budget": 100,
              "duration_days": 30, "niche": "Entertainment"},
    "END":   {"name": "UNICORN-SIM-END", "description": "Sim: ends before review",
              "platforms": ["tiktok"], "rate_value": 1, "rate_unit": 1000, "min_views": 1000,
              "min_payout_views": 1000, "max_earnings_per_post": 5, "total_budget": 100,
              "duration_days": 30, "niche": "Entertainment"},
    "FIN02": {"name": "UNICORN-SIM-FIN02", "description": "Sim: FIN-02 retest",
              "platforms": ["tiktok"], "rate_value": 2, "rate_unit": 1000, "min_views": 1000,
              "min_payout_views": 1000, "max_earnings_per_post": 20, "total_budget": 100,
              "duration_days": 30, "niche": "Entertainment"},
    "FIN02B": {"name": "UNICORN-SIM-FIN02B", "description": "Sim: FIN-02 second campaign",
              "platforms": ["tiktok"], "rate_value": 2, "rate_unit": 1000, "min_views": 1000,
              "min_payout_views": 1000, "max_earnings_per_post": 20, "total_budget": 100,
              "duration_days": 30, "niche": "Entertainment"},
}
cids = {}
for key, body in CAMPS.items():
    st, b = fn("create-campaign", toks["admin"], body)
    cid = b.get("campaign_id") if isinstance(b, dict) else None
    log("campaign_create", key=key, http=st, campaign_id=cid, body=b if st != 201 else None)
    cids[key] = cid
with open("/home/hatch/workspace/apex-site-fix/unicorn-audit/sim-campaigns.json", "w") as f:
    json.dump(cids, f, indent=1)
with open("/home/hatch/workspace/apex-site-fix/unicorn-audit/sim-tokens.json", "w") as f:
    json.dump(toks, f, indent=1)
log("phase1_done", users=ids, campaigns=cids)

#!/usr/bin/env python3
"""Phase 2 — submissions + approvals + refresh + rejects (LOW exhaustion)."""
import json, sys, time
sys.path.insert(0, "/home/hatch/workspace/apex-site-fix/unicorn-audit")
from harness import *

U = json.load(open("sim-users.json"))["ids"]
C = json.load(open("sim-campaigns.json"))
T = json.load(open("sim-tokens.json"))

def insert_sub(creator_key, camp_key, url, platform="tiktok"):
    st, b = rest("POST", "submissions?select=id", T[creator_key],
                 {"campaign_id": C[camp_key], "creator_id": U[creator_key],
                  "clip_url": url, "platform": platform, "views": 0, "earnings": 0, "status": "pending"})
    sid = None
    r = sql(f"select id::text sid from submissions where creator_id='{U[creator_key]}' "
            f"and campaign_id='{C[camp_key]}' and clip_url='{url}' and status='pending' order by created_at desc limit 1")
    sid = r[0]["sid"] if isinstance(r, list) and r else None
    log("sub_insert", creator=creator_key, camp=camp_key, http=st, sid=sid,
        err=b if st not in (200, 201) else None)
    return sid

def approve(sid, views, admin="admin"):
    st, b = fn("calculate-earnings", T[admin], {"submission_id": sid, "verified_views": views})
    log("approve", sid=sid[:8], views=views, http=st, body=b)
    return st, b

def reject(sid, reason, admin="admin"):
    st, b = fn("reject-submission", T[admin], {"submission_id": sid, "rejection_reason": reason})
    log("reject", sid=sid[:8], http=st, body=b)
    return st, b

TT = "https://www.tiktok.com/@zachking/video/"
KH = "https://www.tiktok.com/@khaby.lame/video/"

subs = {}
# --- HIGH creator, HIGH campaign: real-fetch path for H1 ---
subs["H1"] = insert_sub("high", "HIGH", TT + "7714348533188463902")
# --- other pending rows (insert all while LOW is active) ---
subs["H2"] = insert_sub("high", "HIGH", TT + "7710636682755738893")
subs["H3"] = insert_sub("high", "HIGH", TT + "7652362186873916686")
subs["L1"] = insert_sub("low", "LOW", TT + "7549938079100931341")
subs["L2"] = insert_sub("low", "LOW", TT + "7710636682755738893")   # real 219.7k views, refresh test
subs["M1"] = insert_sub("min", "LOW", TT + "7284622289100918058")
subs["M2"] = insert_sub("min", "LOW", TT + "7714348533188463902")
subs["M3"] = insert_sub("min", "LOW", TT + "7652362186873916686")
subs["M4"] = insert_sub("min", "LOW", TT + "7549938079100931341")
subs["M5"] = insert_sub("min", "LOW", TT + "7710636682755738893")
subs["R1"] = insert_sub("high", "ROUND", TT + "7714348533188463902")
subs["R2"] = insert_sub("high", "ROUND", TT + "7710636682755738893")
subs["R3"] = insert_sub("high", "ROUND", TT + "7652362186873916686")
subs["E1"] = insert_sub("low", "END", TT + "7714348533188463902")
json.dump(subs, open("sim-subs.json", "w"), indent=1)
log("phase2_inserts_done", subs={k: (v or "")[:8] for k, v in subs.items()})

# --- duplicate prevention: re-insert H1 URL for same creator+campaign ---
st, b = rest("POST", "submissions?select=id", T["high"],
             {"campaign_id": C["HIGH"], "creator_id": U["high"],
              "clip_url": TT + "7714348533188463902", "platform": "tiktok",
              "views": 0, "earnings": 0, "status": "pending"})
log("duplicate_insert", http=st, body=b)

# --- S1 real fetch path: H1 fetch + process ---
st, b = fn("fetch-tiktok-views", T["high"],
           {"video_url": TT + "7714348533188463902", "submission_id": subs["H1"]}, timeout=240)
log("fetch_tiktok_H1", http=st, play_count=(b.get("play_count") if isinstance(b, dict) else None),
    has_assertion=bool(isinstance(b, dict) and b.get("metrics_assertion")),
    err=str(b)[:300] if st != 200 else None)
if st == 200 and isinstance(b, dict) and b.get("metrics_assertion"):
    st2, b2 = fn("process-submission", T["high"],
                 {"submission_id": subs["H1"], "metrics_assertion": b["metrics_assertion"]}, timeout=180)
    log("process_submission_H1", http=st2, body=b2)
    log("H1_row_after_process", row=submission(subs["H1"]))

# --- approvals ---
approve(subs["H1"], 3700000)          # expect $50 (cap)
approve(subs["H2"], 20000)            # expect $50 (cap) -> HIGH baseline $100
approve(subs["L1"], 5000)             # expect $10
approve(subs["L2"], 2000)             # expect $4.00 (refresh later)
approve(subs["M1"], 500)              # below min -> $0
approve(subs["M2"], 25000)            # expect $10 (cap)
approve(subs["M3"], 25000)            # expect $10
approve(subs["M4"], 25000)            # expect $10 -> LOW spent $50 -> auto-complete
log("LOW_after_M4", camp=campaign(C["LOW"]))
# approve-after-exhaustion: M5 was pending before completion
approve(subs["M5"], 25000)            # expect 409 budget exhausted
log("M5_row", row=submission(subs["M5"]))
# rounding
approve(subs["R1"], 1234)             # raw 1.851 -> expect $1.85
approve(subs["R2"], 1000)             # expect $1.50
approve(subs["R3"], 2000)             # expect $3.00
log("ROUND_rows", r1=submission(subs["R1"]), r2=submission(subs["R2"]), r3=submission(subs["R3"]))
# reject pending H3 -> $0
reject(subs["H3"], "Sim: not on brief")
log("H3_row", row=submission(subs["H3"]))
# reject approved R3 -> reversal, wallet -$3.00
log("wallet_high_before_R3_reject", wallet=wallet(U["high"]))
reject(subs["R3"], "Sim: approved-clip reversal test")
log("R3_row_after_reject", row=submission(subs["R3"]))
log("wallet_high_after_R3_reject", wallet=wallet(U["high"]))
# approve twice (idempotency): H2 already approved
approve(subs["H2"], 20000)
log("wallets", high=wallet(U["high"]), low=wallet(U["low"]), min=wallet(U["min"]))
log("phase2_done")

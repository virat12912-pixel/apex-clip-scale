#!/usr/bin/env python3
"""Phase 3a — exhaustion aftermath, refresh delta, END auto-reject, B-BE-01, finals."""
import json, sys
sys.path.insert(0, "/home/hatch/workspace/apex-site-fix/unicorn-audit")
from harness import *

U = json.load(open("sim-users.json"))["ids"]
C = json.load(open("sim-campaigns.json"))
T = json.load(open("sim-tokens.json"))
S = json.load(open("sim-subs.json"))
TT = "https://www.tiktok.com/@zachking/video/"

log("LOW_status_check", camp=campaign(C["LOW"]))

# M6: new pending clip in (now completed) LOW campaign, approve -> expect budget-exhausted
st, b = rest("POST", "submissions?select=id", T["min"],
             {"campaign_id": C["LOW"], "creator_id": U["min"],
              "clip_url": TT + "7549938079100931341", "platform": "tiktok",
              "views": 0, "earnings": 0, "status": "pending"})
r = sql(f"select id::text sid from submissions where creator_id='{U['min']}' and campaign_id='{C['LOW']}' and status='pending' order by created_at desc limit 1")
m6 = r[0]["sid"] if isinstance(r, list) and r else None
log("M6_insert", http=st, sid=m6, err=b if st not in (200, 201) else None)
if m6:
    st, b = fn("calculate-earnings", T["admin"], {"submission_id": m6, "verified_views": 25000})
    log("approve_after_exhaustion_M6", http=st, body=b)
    log("M6_row", row=submission(m6))

# Refresh delta: R2 (ROUND, approved $1.50 @1,000 views; real ~219,700) — expect growth to cap $50
log("R2_before_refresh", row=submission(S["R2"]), wallet_high=wallet(U["high"]))
st, b = fn("refresh-views", T["admin"], {"submission_id": S["R2"]}, timeout=240)
log("refresh_R2", http=st, body=b)
log("R2_after_refresh", row=submission(S["R2"]), wallet_high=wallet(U["high"]))
# Refresh on completed campaign: L2 (LOW, approved $4.00 @2,000; real ~219,700) — expect views update, earnings stay
log("L2_before_refresh", row=submission(S["L2"]), wallet_low=wallet(U["low"]))
st, b = fn("refresh-views", T["admin"], {"submission_id": S["L2"]}, timeout=240)
log("refresh_L2_completed_campaign", http=st, body=b)
log("L2_after_refresh", row=submission(S["L2"]), wallet_low=wallet(U["low"]))

# END campaign: complete it with E1 pending -> auto-reject
log("E1_before", row=submission(S["E1"]))
st, b = rest("PATCH", f"campaigns?id=eq.{C['END']}", T["admin"], {"status": "completed"})
log("END_complete_via_api", http=st, body=b)
log("END_camp", camp=campaign(C["END"]))
log("E1_after", row=submission(S["E1"]))
n = sql(f"select type, title from notifications where user_id='{U['low']}' and related_id='{S['E1']}' order by created_at desc limit 3")
log("E1_notifications", rows=n)

# B-BE-01: final WITHOUT screenshots -> insert must fail (trigger)
st, b = rest("POST", "final_submissions?select=id", T["high"],
             {"campaign_id": C["HIGH"], "user_id": U["high"],
              "video_link_1": TT + "7714348533188463902",
              "video_link_2": TT + "7710636682755738893",
              "followers_count": 86700000, "tracked_views": 3720000, "status": "submitted"})
log("final_no_screenshots_insert", http=st, body=b)

def insert_final(creator_key, camp_key, links, tracked):
    body = {"campaign_id": C[camp_key], "user_id": U[creator_key],
            "followers_count": 86700000, "tracked_views": tracked, "status": "submitted",
            "demographics_screenshot": "https://example.com/demo.png",
            "account_analytics_screenshot": "https://example.com/analytics.png"}
    for i, l in enumerate(links, 1):
        body[f"video_link_{i}"] = l
    st, b = rest("POST", "final_submissions?select=id", T[creator_key], body)
    fid = None
    if st in (200, 201):
        r = sql(f"select id::text fid from final_submissions where user_id='{U[creator_key]}' and campaign_id='{C[camp_key]}' order by created_at desc limit 1")
        fid = r[0]["fid"] if isinstance(r, list) and r else None
    log("final_insert", creator=creator_key, camp=camp_key, http=st, fid=fid,
        err=b if st not in (200, 201) else None)
    return fid

def review_final(fid, views, admin="admin"):
    st, b = fn("review-final-submission", T[admin],
               {"final_submission_id": fid, "decision": "approve", "verified_views": views})
    log("final_review_approve", fid=(fid or "")[:8], views=views, http=st, body=b)
    return st, b

F = {}
F["HIGH"] = insert_final("high", "HIGH", [TT + "7714348533188463902", TT + "7710636682755738893"], 3720000)
F["LOW"] = insert_final("low", "LOW", [TT + "7549938079100931341", TT + "7710636682755738893"], 7000)
F["MIN"] = insert_final("min", "LOW", [TT + "7284622289100918058", TT + "7714348533188463902", TT + "7652362186873916686"], 100500)
F["ROUND"] = insert_final("high", "ROUND", [TT + "7714348533188463902", TT + "7710636682755738893"], 220934)
json.dump(F, open("sim-finals.json", "w"), indent=1)
if F["HIGH"]:
    review_final(F["HIGH"], 3720000)   # expect earnings 100, capped_to_baseline true
if F["LOW"]:
    review_final(F["LOW"], 7000)       # campaign completed; expect earnings 14
if F["MIN"]:
    review_final(F["MIN"], 100500)     # expect earnings 36 (baseline), capped
if F["ROUND"]:
    review_final(F["ROUND"], 220934)   # baseline depends on refresh outcome
log("finals_after_review", high=final(F["HIGH"]) if F["HIGH"] else None,
    low=final(F["LOW"]) if F["LOW"] else None,
    min=final(F["MIN"]) if F["MIN"] else None,
    round=final(F["ROUND"]) if F["ROUND"] else None)
log("wallets_after_finals", high=wallet(U["high"]), low=wallet(U["low"]), min=wallet(U["min"]))
log("phase3a_done")

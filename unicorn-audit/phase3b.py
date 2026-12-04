#!/usr/bin/env python3
"""Phase 3b — redo 3-link finals + reviews, then payout scenarios."""
import json, sys
sys.path.insert(0, "/home/hatch/workspace/apex-site-fix/unicorn-audit")
from harness import *

U = json.load(open("sim-users.json"))["ids"]
C = json.load(open("sim-campaigns.json"))
T = json.load(open("sim-tokens.json"))
S = json.load(open("sim-subs.json"))
F = json.load(open("sim-finals.json"))
TT = "https://www.tiktok.com/@zachking/video/"

def insert_final3(creator_key, camp_key, links, tracked):
    body = {"campaign_id": C[camp_key], "user_id": U[creator_key],
            "followers_count": 86700000, "tracked_views": tracked, "status": "submitted",
            "demographics_screenshot": "https://example.com/demo.png",
            "account_analytics_screenshot": "https://example.com/analytics.png",
            "video_link_1": links[0], "video_link_2": links[1], "video_link_3": links[2]}
    st, b = rest("POST", "final_submissions?select=id", T[creator_key], body)
    fid = None
    if st in (200, 201):
        r = sql(f"select id::text fid from final_submissions where user_id='{U[creator_key]}' and campaign_id='{C[camp_key]}' order by created_at desc limit 1")
        fid = r[0]["fid"] if isinstance(r, list) and r else None
    log("final_insert3", creator=creator_key, camp=camp_key, http=st, fid=fid,
        err=b if st not in (200, 201) else None)
    return fid

def review_final(fid, views, admin="admin"):
    st, b = fn("review-final-submission", T[admin],
               {"final_submission_id": fid, "decision": "approve", "verified_views": views})
    log("final_review_approve", fid=(fid or "")[:8], views=views, http=st, body=b)
    return st, b

F["HIGH"] = insert_final3("high", "HIGH",
    [TT + "7714348533188463902", TT + "7710636682755738893", TT + "7652362186873916686"], 3720000)
F["LOW"] = insert_final3("low", "LOW",
    [TT + "7549938079100931341", TT + "7710636682755738893", TT + "7714348533188463902"], 7000)
F["ROUND"] = insert_final3("high", "ROUND",
    [TT + "7714348533188463902", TT + "7710636682755738893", TT + "7652362186873916686"], 5301234)
json.dump(F, open("sim-finals.json", "w"), indent=1)
if F["HIGH"]: review_final(F["HIGH"], 3720000)   # expect earnings 100, capped
if F["LOW"]:  review_final(F["LOW"], 7000)       # expect earnings 14
if F["ROUND"]: review_final(F["ROUND"], 5301234) # expect earnings 51.85, capped
log("finals_state", high=final(F["HIGH"]) if F["HIGH"] else None,
    low=final(F["LOW"]) if F["LOW"] else None,
    round=final(F["ROUND"]) if F["ROUND"] else None)

# ---------- payout scenarios ----------
def req_payout(creator_key, amount, camp_key=None, email=None):
    body = {"amount": amount, "payout_method": "paypal",
            "payout_email": email or f"{creator_key}-payout@example.com"}
    if camp_key: body["campaign_id"] = C[camp_key]
    st, b = fn("request-payout", T[creator_key], body)
    pid = None
    if isinstance(b, dict):
        p = b.get("payout") or {}
        pid = p.get("id")
    log("payout_request", creator=creator_key, amount=amount, camp=camp_key, http=st,
        pid=(pid or "")[:8] if pid else None, body=b if st != 200 else {"amount": (b.get("payout") or {}).get("amount") if isinstance(b, dict) else None})
    return pid

def proc_payout(pid, action, admin="finops", notes=None):
    body = {"payout_id": pid, "action": action}
    if notes: body["admin_notes"] = notes
    st, b = fn("process-payout", T[admin], body)
    log("payout_process", pid=(pid or "")[:8], action=action, admin=admin, http=st, body=b)
    return st, b

# S9 minimum: LOW creator $5 -> 409
req_payout("low", 5, "LOW")
# S1 partial: HIGH $10 of $100 final
p_high1 = req_payout("high", 10, "HIGH")
log("wallet_high_after_req10", wallet=wallet(U["high"]))
# second request while pending (sequential) -> 409
req_payout("high", 10, "HIGH")
if p_high1:
    proc_payout(p_high1, "approve")
    proc_payout(p_high1, "approve")   # idempotency: 2nd approve -> 409
    proc_payout(p_high1, "paid")
    proc_payout(p_high1, "paid")      # idempotency: already_processed
    log("wallet_high_after_paid10", wallet=wallet(U["high"]), final=final(F["HIGH"]))
# S11 second payout after first: HIGH $90 concurrent x3 -> exactly 1 row
import threading
res = []
def _req():
    st, b = fn("request-payout", T["high"],
               {"amount": 90, "payout_method": "paypal", "payout_email": "high-payout@example.com",
                "campaign_id": C["HIGH"]})
    res.append((st, b))
ths = [threading.Thread(target=_req) for _ in range(3)]
[t.start() for t in ths]; [t.join() for t in ths]
ok = [r for r in res if r[0] == 200]
log("concurrent_payout_90", total=3, succeeded=len(ok), statuses=[r[0] for r in res],
    bodies=[str(r[1])[:200] for r in res])
p_high2 = None
if ok:
    p_high2 = (ok[0][1].get("payout") or {}).get("id")
    log("wallet_high_after_req90", wallet=wallet(U["high"]))
    proc_payout(p_high2, "approve")
    proc_payout(p_high2, "paid")
    log("wallet_high_after_paid90", wallet=wallet(U["high"]), final=final(F["HIGH"]))
# LOW $10 (of $14) after campaign ended (S10)
p_low = req_payout("low", 10, "LOW")
if p_low:
    proc_payout(p_low, "approve"); proc_payout(p_low, "paid")
    log("wallet_low_after_paid10", wallet=wallet(U["low"]), final=final(F["LOW"]))
# MIN $10 (of $36)
p_min = req_payout("min", 10, "LOW")
if p_min:
    proc_payout(p_min, "approve"); proc_payout(p_min, "paid")
    log("wallet_min_after_paid10", wallet=wallet(U["min"]), final=final(F["MIN"]))
# over-balance: MIN tries $30 (only $26 left) -> 409
req_payout("min", 30, "LOW")
# ROUND global payout? ROUND final approved $51.85 but HIGH already has campaign payouts on HIGH;
# global eligibility excludes campaigns with payouts. Test global on MIN creator instead in phase 4.
log("phase3b_done")

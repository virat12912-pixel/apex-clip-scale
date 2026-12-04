#!/usr/bin/env python3
"""Phase 4 — stranded-balance proof, FIN-02, ban test, campaign edit, consistency, audit trail."""
import json, sys
sys.path.insert(0, "/home/hatch/workspace/apex-site-fix/unicorn-audit")
from harness import *

U = json.load(open("sim-users.json"))["ids"]
C = json.load(open("sim-campaigns.json"))
T = json.load(open("sim-tokens.json"))
S = json.load(open("sim-subs.json"))
F = json.load(open("sim-finals.json"))
TT = "https://www.tiktok.com/@zachking/video/"

def req_payout(creator_key, amount, camp_key=None):
    body = {"amount": amount, "payout_method": "paypal",
            "payout_email": f"{creator_key}-payout@example.com"}
    if camp_key: body["campaign_id"] = C[camp_key]
    st, b = fn("request-payout", T[creator_key], body)
    pid = ((b.get("payout") or {}).get("id")) if isinstance(b, dict) else None
    log("payout_request", creator=creator_key, amount=amount, camp=camp_key, http=st,
        pid=(pid or "")[:8] if pid else None, body=b if st != 200 else None)
    return pid

def proc_payout(pid, action, admin="finops"):
    st, b = fn("process-payout", T[admin], {"payout_id": pid, "action": action})
    log("payout_process", pid=(pid or "")[:8], action=action, http=st, body=b)
    return st, b

# --- 4a. ROUND campaign payout $51.85 (full) for HIGH creator ---
p_round = req_payout("high", 51.85, "ROUND")
if p_round:
    proc_payout(p_round, "approve"); proc_payout(p_round, "paid")
log("wallet_high_after_round_paid", wallet=wallet(U["high"]))
# Now HIGH has $90 pending stranded in HIGH campaign (final paid $10 of $100).
# Global payout attempt: eligible should be $0 (HIGH excluded by paid payout, ROUND excluded by paid payout)
req_payout("high", 10)          # expect 409 Insufficient approved analytics earnings for global payout
req_payout("high", 90, "HIGH")  # expect 409 already exists (re-confirm)
log("stranded_check_wallet", wallet=wallet(U["high"]), high_final=final(F["HIGH"]))

# --- 4b. FIN-02 retest with fin02 creator ---
def insert_sub(creator_key, camp_key, url):
    st, b = rest("POST", "submissions?select=id", T[creator_key],
                 {"campaign_id": C[camp_key], "creator_id": U[creator_key],
                  "clip_url": url, "platform": "tiktok", "views": 0, "earnings": 0, "status": "pending"})
    r = sql(f"select id::text sid from submissions where creator_id='{U[creator_key]}' and campaign_id='{C[camp_key]}' and status='pending' order by created_at desc limit 1")
    return r[0]["sid"] if isinstance(r, list) and r else None

def insert_final3(creator_key, camp_key, links, tracked):
    body = {"campaign_id": C[camp_key], "user_id": U[creator_key],
            "followers_count": 86700000, "tracked_views": tracked, "status": "submitted",
            "demographics_screenshot": "https://example.com/demo.png",
            "account_analytics_screenshot": "https://example.com/analytics.png",
            "video_link_1": links[0], "video_link_2": links[1], "video_link_3": links[2]}
    st, b = rest("POST", "final_submissions?select=id", T[creator_key], body)
    if st in (200, 201):
        r = sql(f"select id::text fid from final_submissions where user_id='{U[creator_key]}' and campaign_id='{C[camp_key]}' order by created_at desc limit 1")
        return r[0]["fid"] if isinstance(r, list) and r else None
    log("final_insert_fail", creator=creator_key, camp=camp_key, http=st, body=b)
    return None

f1 = insert_sub("fin02", "FIN02", TT + "7714348533188463902")
st, b = fn("calculate-earnings", T["admin"], {"submission_id": f1, "verified_views": 10000})
log("fin02_clip_approve", http=st, body=b)
ff1 = insert_final3("fin02", "FIN02", [TT + "7714348533188463902", TT + "7710636682755738893", TT + "7652362186873916686"], 10000)
st, b = fn("review-final-submission", T["admin"], {"final_submission_id": ff1, "decision": "approve", "verified_views": 10000})
log("fin02_final_approve", http=st, body=b)
# FIN-01 retest: global payout $10 -> 200
p_g = req_payout("fin02", 10)
if p_g:
    proc_payout(p_g, "approve"); proc_payout(p_g, "paid")
log("wallet_fin02_after_global_paid", wallet=wallet(U["fin02"]))
# FIN-02: second campaign final review must now fail
f2 = insert_sub("fin02", "FIN02B", TT + "7710636682755738893")
st, b = fn("calculate-earnings", T["admin"], {"submission_id": f2, "verified_views": 10000})
log("fin02b_clip_approve", http=st, body=b)
ff2 = insert_final3("fin02", "FIN02B", [TT + "7710636682755738893", TT + "7714348533188463902", TT + "7652362186873916686"], 10000)
st, b = fn("review-final-submission", T["admin"], {"final_submission_id": ff2, "decision": "approve", "verified_views": 10000})
log("FIN02_final_review_after_paid_global", http=st, body=b)
log("ff2_state", final=final(ff2) if ff2 else None)
# FIN-02 second arm: reject approved clip -> 409 Cannot reverse
st, b = fn("reject-submission", T["admin"], {"submission_id": f2, "rejection_reason": "FIN-02 reversal probe"})
log("FIN02_clip_reject_after_paid_global", http=st, body=b)
# campaign payout after paid global -> 409 needs reconciliation
req_payout("fin02", 10, "FIN02")

# --- 4c. campaign edit mid-flight (API): FIN02B rate 2 -> 4, max 20 -> 100, then approve a new clip ---
st, b = rest("PATCH", f"campaigns?id=eq.{C['FIN02B']}", T["admin"], {"rate_value": 4, "max_earnings_per_post": 100})
log("campaign_edit_api", http=st, body=b)
log("FIN02B_after_edit", camp=campaign(C["FIN02B"]))
f3 = insert_sub("fin02", "FIN02B", TT + "7549938079100931341")
st, b = fn("calculate-earnings", T["admin"], {"submission_id": f3, "verified_views": 10000})
log("approve_after_rate_edit", http=st, body=b, note="expect earnings 40 if new rate applies, 20 if old rate+cap")

# --- 4d. banned creator mid-lifecycle (LOW creator) ---
r = sql(f"update profiles set is_banned=true where id='{U['low']}' returning id::text")
log("ban_low", result=r)
st, b = fn("request-payout", T["low"], {"amount": 10, "payout_method": "paypal", "payout_email": "low-payout@example.com", "campaign_id": C["LOW"]})
log("banned_payout_request", http=st, body=b)
st, b = rest("POST", "submissions?select=id", T["low"],
             {"campaign_id": C["HIGH"], "creator_id": U["low"],
              "clip_url": TT + "7284622289100918058", "platform": "tiktok",
              "views": 0, "earnings": 0, "status": "pending"})
log("banned_submit_insert", http=st, body=b)
ban_sub = None
if st in (200, 201):
    r = sql(f"select id::text sid from submissions where creator_id='{U['low']}' and campaign_id='{C['HIGH']}' and status='pending' order by created_at desc limit 1")
    ban_sub = r[0]["sid"] if isinstance(r, list) and r else None
    log("banned_submit_row", sid=ban_sub)
r = sql(f"update profiles set is_banned=false where id='{U['low']}' returning id::text")
log("unban_low", result=r)
if ban_sub:
    st, b = fn("reject-submission", T["admin"], {"submission_id": ban_sub, "rejection_reason": "Sim: banned-creator probe cleanup"})
    log("banned_probe_cleanup_reject", http=st, body=b)

# --- 4e. role-consistency reads: creator vs admin vs SQL ---
st1, b1 = rest("GET", f"wallets?select=pending_balance,locked_earnings,paid_balance&user_id=eq.{U['high']}", T["high"])
st2, b2 = rest("GET", f"wallets?select=pending_balance,locked_earnings,paid_balance&user_id=eq.{U['high']}", T["admin"])
st3, b3 = rest("GET", f"submissions?select=id,status,views,earnings&creator_id=eq.{U['high']}&campaign_id=eq.{C['HIGH']}&order=created_at", T["high"])
st4, b4 = rest("GET", f"submissions?select=id,status,views,earnings&creator_id=eq.{U['high']}&campaign_id=eq.{C['HIGH']}&order=created_at", T["admin"])
log("consistency_wallet", creator_view=(st1, b1), admin_view=(st2, b2), sql=wallet(U["high"]))
log("consistency_subs", creator_view=(st3, b3), admin_view=(st4, b4))
# cross-user isolation spot check: LOW creator reads HIGH creator wallet -> expect [] 
st5, b5 = rest("GET", f"wallets?select=pending_balance&user_id=eq.{U['high']}", T["low"])
log("cross_user_wallet_read", http=st5, body=b5)

# --- 4f. admin_logs + notifications audit ---
logs = sql(f"""select action, count(*)::text n from admin_logs
  where admin_id in ('{U['admin']}','{U['finops']}') group by action order by action""")
log("admin_logs_by_action", rows=logs)
notifs = sql(f"""select user_id::text uid, type, count(*)::text n from notifications
  where user_id in ('{U['high']}','{U['low']}','{U['min']}','{U['fin02']}') group by user_id, type order by uid, type""")
log("notifications_by_user_type", rows=notifs)
# any money action without a log? count approves/rejects/final-reviews/payout-processes vs logs
cnt = sql(f"""select (select count(*) from submissions where creator_id in ('{U['high']}','{U['low']}','{U['min']}','{U['fin02']}') and status in ('approved','rejected'))::text clip_reviews,
 (select count(*) from final_submissions where user_id in ('{U['high']}','{U['low']}','{U['min']}','{U['fin02']}') and status in ('approved','paid','rejected'))::text final_reviews,
 (select count(*) from payouts where user_id in ('{U['high']}','{U['low']}','{U['min']}','{U['fin02']}') and status in ('approved','paid','rejected'))::text payouts_processed,
 (select count(*) from admin_logs where admin_id in ('{U['admin']}','{U['finops']}'))::text total_logs""")
log("audit_trail_counts", rows=cnt)
log("phase4_done")

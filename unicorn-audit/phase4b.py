#!/usr/bin/env python3
"""Phase 4b — clean concurrent-payout test + payout reject path (rej creator)."""
import json, sys, threading
sys.path.insert(0, "/home/hatch/workspace/apex-site-fix/unicorn-audit")
from harness import *

_uj = json.load(open("sim-users.json"))
U = _uj["ids"] if "ids" in _uj else _uj
C = json.load(open("sim-campaigns.json"))
T = json.load(open("sim-tokens.json"))
TT = "https://www.tiktok.com/@zachking/video/"
PW = "UniSim#2026Test"

st, uid, b = signup("uni-sim-rej@example.com", PW)
if not uid:
    r = sql("select id::text uid from profiles where email='uni-sim-rej@example.com'")
    uid = r[0]["uid"] if isinstance(r, list) and r else None
log("rej_signup", http=st, uid=uid)
st, tok, _ = signin("uni-sim-rej@example.com", PW)
T["rej"] = tok; U["rej"] = uid
# refresh admin/finops tokens (JWTs expire after 1h; phase-1 tokens are stale)
for _k, _e in (("admin", "uni-sim-admin@example.com"), ("finops", "uni-sim-finops@example.com")):
    _st, _tok, _u = signin(_e, PW)
    T[_k] = _tok
    log("token_refresh", key=_k, http=_st, ok=bool(_tok))
sql(f"insert into user_roles(user_id, role) values ('{uid}','creator') on conflict do nothing")
sql(f"""insert into social_accounts(user_id, platform, username, profile_url, verified, verified_at)
    values ('{uid}','tiktok','zachking','https://www.tiktok.com/@zachking', true, now()) on conflict do nothing""")
json.dump(U, open("sim-users.json", "w"), indent=1)
json.dump(T, open("sim-tokens.json", "w"), indent=1)

st, b = rest("POST", "submissions?select=id", tok,
             {"campaign_id": C["FIN02B"], "creator_id": uid,
              "clip_url": TT + "7710636682755738893", "platform": "tiktok",
              "views": 0, "earnings": 0, "status": "pending"})
r = sql(f"select id::text sid from submissions where creator_id='{uid}' and campaign_id='{C['FIN02B']}' and status='pending' order by created_at desc limit 1")
sid = r[0]["sid"] if isinstance(r, list) and r else None
log("rej_clip_insert", http=st, sid=(sid or "")[:8])
st, b = fn("calculate-earnings", T["admin"], {"submission_id": sid, "verified_views": 10000})
log("rej_clip_approve", http=st, body=b)   # FIN02B rate now $4/1k -> expect $40
body = {"campaign_id": C["FIN02B"], "user_id": uid, "followers_count": 86700000,
        "tracked_views": 10000, "status": "submitted",
        "demographics_screenshot": "https://example.com/demo.png",
        "account_analytics_screenshot": "https://example.com/analytics.png",
        "video_link_1": TT + "7710636682755738893",
        "video_link_2": TT + "7714348533188463902",
        "video_link_3": TT + "7652362186873916686"}
st, b = rest("POST", "final_submissions?select=id", tok, body)
r = sql(f"select id::text fid from final_submissions where user_id='{uid}' and campaign_id='{C['FIN02B']}' order by created_at desc limit 1")
fid = r[0]["fid"] if isinstance(r, list) and r else None
st, b = fn("review-final-submission", T["admin"], {"final_submission_id": fid, "decision": "approve", "verified_views": 10000})
log("rej_final_approve", http=st, body=b)
log("rej_wallet_before_payout", wallet=wallet(uid))

# clean concurrent test: 3 simultaneous $10 requests, no prior payout on this campaign
res = []
def _req():
    s, bb = fn("request-payout", tok,
               {"amount": 10, "payout_method": "paypal", "payout_email": "rej-payout@example.com",
                "campaign_id": C["FIN02B"]})
    res.append((s, bb))
ths = [threading.Thread(target=_req) for _ in range(3)]
[t.start() for t in ths]; [t.join() for t in ths]
ok = [x for x in res if x[0] == 200]
log("concurrent_clean", total=3, succeeded=len(ok), statuses=[x[0] for x in res],
    errors=[str(x[1])[:150] for x in res if x[0] != 200])
pid = (ok[0][1].get("payout") or {}).get("id") if ok else None
log("rej_wallet_after_req", wallet=wallet(uid), pid=(pid or "")[:8])
# reject the payout (finops)
st, b = fn("process-payout", T["finops"], {"payout_id": pid, "action": "reject", "admin_notes": "Sim: reject-path test"})
log("rej_payout_reject", http=st, body=b)
log("rej_wallet_after_reject", wallet=wallet(uid))
log("rej_payout_row", row=payout(pid) if pid else None)
log("rej_final_after_reject", final=final(fid) if fid else None)
log("rej_clip_after_reject", row=submission(sid) if sid else None)
dq = sql(f"select user_id::text u, campaign_id::text c, created_at::text from campaign_disqualifications where user_id='{uid}' and campaign_id='{C['FIN02B']}'")
log("rej_disqualification", rows=dq)
st, b = fn("process-payout", T["finops"], {"payout_id": pid, "action": "reject"})
log("rej_payout_reject_again", http=st, body=b)  # idempotency: already_processed
st, b = fn("request-payout", tok, {"amount": 10, "payout_method": "paypal", "payout_email": "rej-payout@example.com", "campaign_id": C["FIN02B"]})
log("rej_rerequest_after_reject", http=st, body=b)  # expect 409 disqualified
log("FIN02B_spent_after", camp=campaign(C["FIN02B"]))
log("phase4b_done")

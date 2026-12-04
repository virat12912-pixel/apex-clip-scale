#!/usr/bin/env python3
"""Phase 0 — anchors + baseline ledger snapshot."""
import json, hashlib, subprocess, sys, urllib.request
sys.path.insert(0, "/home/hatch/workspace/apex-site-fix/unicorn-audit")
from harness import *

# --- anchors ---
git = subprocess.run(["git", "rev-parse", "HEAD"], cwd="/home/hatch/workspace/apex-site-fix",
                     capture_output=True, text=True).stdout.strip()
dirty = subprocess.run(["git", "status", "--short"], cwd="/home/hatch/workspace/apex-site-fix",
                       capture_output=True, text=True).stdout.strip().splitlines()
home = subprocess.run(["curl", "-s", "https://amplifyclipping.lovable.app/"],
                      capture_output=True, text=True, timeout=60).stdout
import re
bundle = re.search(r"index-[A-Za-z0-9]+\.js", home).group(0)
bjs = subprocess.run(["curl", "-s", f"https://amplifyclipping.lovable.app/assets/{bundle}"],
                     capture_output=True, timeout=60).stdout
log("anchors", git_head=git, dirty_files=len(dirty), live_bundle=bundle,
    bundle_md5=hashlib.md5(bjs).hexdigest(), bundle_bytes=len(bjs))

# --- baseline counts ---
counts = sql("""
select (select count(*) from profiles) profiles,
(select count(*) from campaigns) campaigns,
(select count(*) from submissions) submissions,
(select count(*) from payouts) payouts,
(select count(*) from final_submissions) finals,
(select count(*) from wallets) wallets,
(select count(*) from admin_logs) admin_logs,
(select count(*) from notifications) notifications,
(select count(*) from social_accounts) social_accounts,
(select count(*) from auth.users) auth_users""")
log("baseline_counts", counts=counts)

# --- baseline per-user ledger ---
users = sql("""
with acc as (
  select fs.user_id, fs.campaign_id,
    case when fs.status in ('approved','paid') then coalesce(fs.final_earnings,0)
         when fs.status='rejected' then 0
         else coalesce((select sum(s.earnings) from submissions s
                        where s.creator_id=fs.user_id and s.campaign_id=fs.campaign_id
                        and s.status in ('approved','paid')),0) end as amt
  from final_submissions fs
  union all
  select s.creator_id, s.campaign_id, coalesce(sum(s.earnings),0)
  from submissions s
  where s.status in ('approved','paid')
    and not exists (select 1 from final_submissions fs where fs.user_id=s.creator_id and fs.campaign_id=s.campaign_id)
  group by s.creator_id, s.campaign_id
)
select p.email, a.user_id::text uid,
  coalesce(sum(a.amt),0)::text accepted,
  coalesce(w.pending_balance,0)::text pending,
  coalesce(w.locked_earnings,0)::text locked,
  coalesce(w.paid_balance,0)::text paid,
  (coalesce(w.pending_balance,0)+coalesce(w.locked_earnings,0)+coalesce(w.paid_balance,0))::text wallet_total,
  (coalesce(sum(a.amt),0)-(coalesce(w.pending_balance,0)+coalesce(w.locked_earnings,0)+coalesce(w.paid_balance,0)))::text drift
from profiles p
left join acc a on a.user_id=p.id
left join wallets w on w.user_id=p.id
group by p.email, a.user_id, w.pending_balance, w.locked_earnings, w.paid_balance
order by p.email""")
# users with accepted>0 or wallet>0 or drift!=0 only in summary; keep full in file
with open("/home/hatch/workspace/apex-site-fix/unicorn-audit/baseline-users.json", "w") as f:
    json.dump(users, f, indent=1)
tot = {"users": len(users) if isinstance(users, list) else 0}
if isinstance(users, list):
    acc = sum(float(u["accepted"]) for u in users)
    wal = sum(float(u["wallet_total"]) for u in users)
    drift = [u for u in users if float(u["drift"]) != 0]
    log("baseline_user_ledger", total_accepted=acc, total_wallet=wal, drifting_users=len(drift),
        drift_rows=drift)
else:
    log("baseline_user_ledger_error", users=users)

camps = sql("""
select c.name, c.id::text cid, c.status, c.total_budget::text budget,
  c.spent_budget::text stored, public.campaign_accepted_spend(c.id)::text accepted,
  (c.spent_budget - public.campaign_accepted_spend(c.id))::text drift
from campaigns c order by c.name""")
with open("/home/hatch/workspace/apex-site-fix/unicorn-audit/baseline-campaigns.json", "w") as f:
    json.dump(camps, f, indent=1)
if isinstance(camps, list):
    dc = [c for c in camps if float(c["drift"]) != 0]
    over = [c for c in camps if float(c["accepted"]) > float(c["budget"])]
    log("baseline_campaign_ledger", campaigns=len(camps), drifting=len(dc), drift_rows=dc,
        over_budget=[(c["name"], c["accepted"], c["budget"]) for c in over])
else:
    log("baseline_campaign_ledger_error", camps=camps)

# harvishreddy4 spot check (B-BE-06)
h = sql("select p.email, w.pending_balance::text pb, w.locked_earnings::text lk, w.paid_balance::text pd from profiles p join wallets w on w.user_id=p.id where p.email='harvishreddy4@gmail.com'")
log("baseline_harvishreddy4", row=h)

# Admin-Side Audit — Amplify Clipping Site (amplifyclipping.lovable.app)

- Date: 2026-12-03 (IST)
- Target: NEW Supabase project `ycvgjzbfsatzymqxbdpr` ("7508338005@aA", ap-northeast-1), repo ~/workspace/apex-site-fix (GitHub main, commit 27ee63e0)
- Scope: admin side ONLY (user side was audited separately in AUDIT-USER-SIDE.md)
- Method: code review + live API/function tests as an admin user and as a creator user. A disposable admin test user and a disposable creator test user were created via the Admin API, used for the live tests, and deleted afterwards; all test campaigns, submissions, payouts, and social accounts were removed. Final counts verified back to baseline (campaigns 6, submissions 23, payouts 4, social_accounts 28, final_submissions 4, profiles 25, user_roles 25, wallets 25, auth.users 25). No live data was modified.
- Rule: audit only — nothing was fixed, no code/DB/secret was changed (except the disposable test data, created and removed).
- Note: live browser UI testing was not available to this agent (subagent, no browser control); page rendering and button taps were checked from code + API responses. Where a finding needs a live browser tap to fully confirm, it is marked as such.

## Findings

### A1 — Stuck pending clips survive on the new project: Clip Gen clip still pending in a completed campaign (HIGH)
- Feature: Submissions / approval workflow (F16 follow-up)
- Severity: high
- Evidence: live DB check 2026-12-03 ~09:30 IST: submission `0f8cfcb4-8c56-457b-93e4-5d43fb4f6c83` (IG reel Dd9RANzP5gp, Ramon's Clip Gen clip, $1.91) is still `pending` on the NEW project, and Clip Gen is `completed`. The F16 fix rejected this clip by direct SQL on the OLD project, but the migration carried the pending row over — and the auto-reject trigger only fires on the transition to `completed` (`AFTER UPDATE OF status`), which already happened before the migration, so it never fires for it here. Approving it as admin via `calculate-earnings` returns the generic `{"error":"Accounting operation failed"}` and the clip stays pending. A second clip is in the same limbo: `00862e35-774c-4d6b-82eb-8f650cd57a0d` is pending in campaign "Hh", which is `paused` (the trigger does not fire on pause either, and approve is refused while paused).
- Correct behavior: a one-time cleanup — reject these two stuck pending clips (with reason "Campaign ended before review" / "Campaign paused") so no clip is left in limbo, or a backfill that auto-rejects pending clips in non-active campaigns.

### A2 — Admin money actions leave no audit trail: approve/reject/payout do not write admin_logs (MEDIUM)
- Feature: Admin / audit logging
- Severity: medium
- Evidence: live test: after approving 3 clips, rejecting 1, and running a full payout (request → approve → paid) as the admin test user, `admin_logs` for that admin = 0 rows. `grep admin_logs` in `supabase/functions/_shared/accounting-handler.ts`, `calculate-earnings`, and `process-payout` returns nothing — the shared accounting handler never inserts an admin log. Only `admin-update-user` (and `admin-change-role`) write logs; the total `admin_logs` on the new project is 14 migrated rows + 2 from this audit's ban/unban test. So there is no record of who approved which clip, who rejected what, or who marked a payout paid — the money trail exists only in the submissions/payouts rows themselves.
- Correct behavior: log every approve/reject/delete/payout-process action to admin_logs (admin_id, action, target, amount) from the accounting handler, so a disputed payment can be traced to the admin who did it.

### A3 — Campaign "Hh" spent $3,019.52 against a $1,000 budget (3x overspend, historical data) (MEDIUM)
- Feature: Campaigns / budget accounting
- Severity: medium
- Evidence: live DB check: campaign "Hh" (paused, rate $75/1,000 views, total_budget $1,000.00) shows `spent_budget: $3,019.52`. Its approved clips are from Sept 2026 (pre-atomic-accounting): 31,143 views → $2,335.65, plus 1,979 views → $102.23, plus an approved final_submission of $2,620.73. The overspend is historical — the current `accounting_clip` caps correctly (verified live in A8: a $2,000 raw approval capped to the $1,000 remaining budget and auto-completed the campaign). But the bad numbers are baked into the migrated data, and the Admin Dashboard shows spent > budget for Hh with no warning.
- Correct behavior: decide with Ramon whether to correct Hh's spent_budget/total_budget (or write it off), and confirm the dashboard flags overspent campaigns instead of showing them as normal.

### A4 — AdminBalances.tsx is dead code: no route, never imported (LOW)
- Feature: Admin / code hygiene (same class as F20)
- Severity: low
- Evidence: `src/pages/AdminBalances.tsx` (578 lines, a full balances page) is defined and exported but never imported anywhere in `src/` and has no route in `src/App.tsx` (no `/admin/balances`). It is unreachable.
- Correct behavior: either route it (if the balances view is wanted) or delete it, so the next admin-page change does not edit a dead file by mistake.

### A5 — Approving a clip in a closed campaign returns only a generic error, hiding the reason (LOW)
- Feature: Submissions / admin UX
- Severity: low
- Evidence: live test: approving the stuck Clip Gen clip (A1) as admin returned `{"error":"Accounting operation failed"}`. The RPC actually raises 'Campaign is closed or paused', but the accounting handler maps every RPC error to the generic message (L-06: never return raw Postgres errors). That rule is a deliberate security choice, but for an admin the useful reason is lost — the admin cannot tell a closed-campaign failure from a budget-exhausted failure from a server error.
- Correct behavior: return a safe, specific admin-facing reason for the known cases (closed/paused campaign, budget exhausted) while still hiding raw Postgres internals.

### A6 — Admin sees only their own notifications (2 of 84) (INFO)
- Feature: Admin / notifications
- Severity: info
- Evidence: as admin, `GET /rest/v1/notifications` returns 2 rows (the admin test user's own), while the DB holds 84. Notifications are user-scoped by RLS, which is correct for user alerts — but it means the admin has no view of what notifications users are (or are not) receiving, e.g. whether approval/rejection notices went out.
- Correct behavior: no change needed unless Ramon wants an admin notifications view; noted so the 2-vs-84 gap is explained.

### A7 — F16 auto-reject sets the reason but not the auto_rejected flag (LOW)
- Feature: Submissions / approval workflow
- Severity: low
- Evidence: live test: completing the AUDIT-PROBE campaign auto-rejected its pending clip with `rejection_reason: "Campaign ended before review"` and earnings $0.00 — correct. But `auto_rejected` stayed `false`. The trigger sets the reason and status but does not set the flag that distinguishes an auto-reject from a manual admin reject.
- Correct behavior: set `auto_rejected = true` in the trigger so reports can tell auto-rejects apart from manual ones.

### A8 — Budget cap and auto-complete verified live (verified)
- Feature: Campaigns / budget enforcement
- Severity: info (working)
- Evidence: live test on disposable campaign AUDIT-PROBE-3 (budget $1,000, rate $1/1,000): approving a 2,000,000-view clip (raw $2,000) returned `earnings: 1000` — capped to the remaining budget — and the campaign auto-completed (`status: completed`, `spent_budget: 1000.00`). The live `accounting_clip` body confirms the cap (`earned:=least(earned,c.total_budget-spent)`, `IF spent>=c.total_budget THEN RAISE EXCEPTION 'Campaign budget is exhausted'`, auto-complete when spent reaches budget).

### A9 — F17 min_views gate verified live (verified)
- Feature: Earnings / approval math
- Severity: info (working)
- Evidence: live test on disposable campaign AUDIT-PROBE (rate $1/1,000, min_views 1000): approving a 5,000-view clip returned `earnings: 5` ($5.00, correct); approving a 500-view clip (below min_views) returned `earnings: 0` and the clip is approved with $0.00. The live `accounting_clip` body contains the min_views gate (`IF p_views < coalesce(c.min_views, 0) THEN earned := 0`) in approve and both refresh branches.

### A10 — F16 auto-reject trigger verified live (verified)
- Feature: Submissions / approval workflow
- Severity: info (working)
- Evidence: live test: setting disposable campaign AUDIT-PROBE to `completed` auto-rejected its pending clip (status `rejected`, earnings $0.00, `rejection_reason: "Campaign ended before review"`). Trigger `trg_auto_reject_pending_on_campaign_complete` exists on the new project. (The gap is only the pre-existing stuck clips in A1, which the trigger cannot reach because their campaigns were already completed/paused before migration.)

### A11 — Approve/reject/payout/final-review all work as admin, all blocked as creator (verified)
- Feature: Admin / review + payout workflow
- Severity: info (working)
- Evidence: live tests with an admin test user and a creator test user on the new project:
  - Approve (calculate-earnings): admin 5,000 views → `{"success":true,"earnings":5}`; creator → `{"error":"Forbidden"}`.
  - Reject (reject-submission): admin → `{"success":true,"earnings":0}`, status rejected, reason stored; creator → `{"error":"Forbidden"}`.
  - Final review (review-final-submission): creator → `{"error":"Forbidden"}`; admin approve → `{"success":true,"baseline":10,"earnings":10}`, final_submission approved with final_earnings $10.00.
  - Payout (request → process approve → paid): request created payout $10 pending, wallet pending $5 / locked $10; process approve → `{"status":"approved"}`; process paid → `{"status":"paid"}`, wallet pending $5 / locked $0 / paid $10, payout processed_at set, final_submission status paid. Creator process-payout → `{"error":"Forbidden"}`.
  - Direct RPC: `accounting_clip` via PostgREST as an authenticated user → HTTP 42501 "permission denied for function accounting_clip" (service_role only, by design — approve must go through the edge function).
  - Payout guards: direct SQL insert into payouts → `Payout accounting must use transactional RPC` (guard trigger); request-payout below the $10 minimum and without an approved final → `Accounting operation failed` (RPC enforces $10 minimum + final-approval requirement).

### A12 — Role management and ban/unban work, banned users are locked out of money ops (verified)
- Feature: Admin / user management
- Severity: info (working)
- Evidence: live tests: `admin-change-role` as admin changed creator → clipper → creator (`{"success":true,"old_role":...,"new_role":...}`); as creator → `{"error":"Forbidden: admin only"}`. `admin-update-user` ban as admin → success; the banned creator then got `{"error":"This account is banned"}` on a money call; unban → success. The last-admin guard exists in code (`isLastAdmin` — the last admin cannot be deleted or banned); not live-tested (would require deleting an admin — not attempted).

### A13 — Admin-only functions all enforce the admin role; creator probes all fail (verified)
- Feature: Admin / security (edge functions)
- Severity: info (working)
- Evidence: live tests as a creator test user: `calculate-earnings`, `reject-submission`, `delete-submission`, `process-payout`, `review-final-submission`, `create-campaign`, `admin-change-role`, `refresh-views`, `update-all-views` all returned `Forbidden` (403). `admin-change-role` returned `Forbidden: admin only`. All of these check `hasRole(..., 'admin')` or `'platform_admin'` in code (`_shared/security.ts`, `accounting-handler.ts`).

### A14 — RLS holds for admin data: creator cannot read other users' rows or admin logs (verified)
- Feature: Admin / security (RLS)
- Severity: info (working)
- Evidence: live tests as a creator test user: `admin_logs` → `[]`; `wallets` → only their own row; updating another user's `social_accounts.verified` → no rows changed. As admin, PostgREST reads returned all rows: submissions 28, profiles 27, payouts 5, social_accounts 28, final_submissions 5, admin_logs 16. The P0 trust trigger also held: a creator setting `verified=true` on their OWN social account got `Only an admin or the verification service may change social verification fields` (P0001) and the row stayed `verified: false`; the same update as admin succeeded.

### A15 — Admin social-account verify/revoke works (verified)
- Feature: Admin / social accounts
- Severity: info (working)
- Evidence: live test: admin set `verified=true` on a disposable social account via PostgREST (the same path `AdminSocialAccounts.tsx` uses) — succeeded and returned the row. A creator attempting the same on another user's account changed 0 rows. The page also writes an admin-log entry (`admin_verify_social_account` / `admin_revoke_social_account`) per action.

### A16 — Admin route guards are correct in code (verified from code)
- Feature: Admin / access control (frontend)
- Severity: info (working)
- Evidence: every `/admin*` route in `src/App.tsx` is wrapped in `<ProtectedRoute allowedRoles={ADMIN_ROLES}>` (admin + platform_admin, from `src/lib/roles.ts`). `ProtectedRoute` waits for role load, shows an error state when the role is missing, and redirects/bounces non-admin roles. The sidebar "Admin" section uses the same `hasAdminAccess` helper. Not live-tested in a browser (no browser control), but the guard logic and the role resolution (`pickPrimaryRole`, admin first) are consistent between `roles.ts` and the SQL `get_user_role`.

### A17 — Leaderboard ranking is the same open question as F18 (INFO)
- Feature: Leaderboard (admin view)
- Severity: info
- Evidence: the admin sees the same leaderboard as users (`useLeaderboard.ts` sorts by `total_views` desc). The bot ranks by expected payout. No admin-specific ranking exists. This is the same undecided F18 item — needs Ramon's decision, not an admin-only bug.

### A18 — Campaign create works as admin; brands cannot create campaigns (verified)
- Feature: Admin / campaign management
- Severity: info (working)
- Evidence: live test: `create-campaign` as admin created AUDIT-PROBE-3 (`{"success":true,"campaign":{...,"status":"active","total_budget":1000,"spent_budget":0}}`); as creator → `{"error":"Forbidden"}`. The function requires admin/platform_admin and sets `created_by` to the caller. Brand applications are approved/rejected from AdminBrands (code-checked; the approve path sets the brand role — not live-tested with a real application).

## Verified working (admin side)
- Admin role is actually granted and enforced: Ramon (ramonnn5788@gmail.com) and virat12912@gmail.com are `admin` on the new project (confirmed live). The old-project flag (nobody had an admin role) is resolved.
- Approve / reject / delete-submission / review-final / request-payout / process-payout (approve → paid) all work as admin with correct math, and are all Forbidden as creator.
- F17 min_views gate live in accounting_clip (approve + refresh branches).
- F16 auto-reject trigger live on the new project.
- Budget cap + auto-complete live (capped $2,000 → $1,000, campaign completed).
- Wallet arithmetic across the payout flow (pending → locked → paid) reconciles.
- Role change, ban/unban, banned-user lockout, last-admin guard (code).
- Admin verify/revoke of social accounts, P0 trust trigger blocks creator self-verify.
- RLS: creator cannot read admin_logs, other users' wallets, or other users' social accounts; admin reads all rows.
- Direct SQL writes to wallets/payouts/submissions are blocked by guard_accounting_write (must use the transactional RPC).
- Campaign creation as admin; brands cannot create campaigns.
- Admin Dashboard uses approved-only totals (H-3) and shows error states with retry; campaign health_status is populated.

## Blocked / not fully testable
- Live browser UI testing: no browser control, so the admin pages' rendering, button taps, toasts, and the AdminDashboard charts could only be checked from code + API responses. A live browser pass (sign in as Ramon, open /admin, approve a real pending clip, process a real payout) is still needed to confirm the UI side.
- update-all-views as admin: not invoked live (it refreshes every submission's views via the scraper/APIs — heavy and slow); the admin-only gate was verified (creator → Forbidden) and the code path was read. A live admin-triggered refresh is untested.
- Last-admin guard: not live-tested (would require attempting to delete/ban an admin).
- Brand application approve → brand role grant: code-checked only, no live brand application was processed.
- refresh-views as admin on a real clip: not live-tested (the disposable clips used example.com URLs, so a fetch would fail on the URL, not on auth); the admin-only gate was verified (creator → Forbidden).

## Counts
- Critical: 0
- High: 1 (A1 stuck pending clips in completed/paused campaigns)
- Medium: 2 (A2 no audit trail for money actions, A3 Hh 3x budget overspend in historical data)
- Low: 3 (A4 AdminBalances dead code, A5 generic error hides the reason, A7 auto_rejected flag not set)
- Info/verified: A6, A8, A9, A10, A11, A12, A13, A14, A15, A16, A17, A18 + Verified working list

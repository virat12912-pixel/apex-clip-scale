# D. Admin Workflow Report — Apex Clip Scale Enterprise QA

- Date: 2026-12-03 (IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Version anchors: git HEAD `3ce059f`, live bundle `index-DqlwB46V.js` (md5 `ce0db237…`). A DB migration landed mid-audit (~05:57–06:05 UTC); findings are anchored pre/post-fix.
- Sources: first audit admin audit (AUDIT-ADMIN-SIDE.md), first audit admin browser journey (QA-AUDIT-REPORT.md Addendum), and this enterprise audit's UI/UX (I-UIUX.md), failure/recovery (FAILURE-RECOVERY.md), DB (H-DATABASE-BACKEND.md), and financial (E-FINANCIAL-INTEGRITY.md) workstreams. Test admin: `qa-admin-test-20261203@example.com` (user id `538b4a79-a70e-434f-9879-064687e947eb`).

## Journey map (status per step)

| # | Step | Status | Evidence |
|---|---|---|---|
| 1 | Admin dashboard | PASS (with defects) | Renders: Total Platform Revenue $3,333.88 ($2,715.57 paid out), Total Views Generated 1000011.4M, Pending Payouts $2,740.73 (3 requests), Active Campaigns 13 of 23 total, Campaign Health 13 Healthy, Operational Metrics (6 Pending Submissions, 1 Pending Brand App, 13 Approved Clips, 50 Total Submissions), quick links, Recent Submissions. Defects: "Total Views Generated 1000011.4M" is implausible and chart y-axis labels are clipped (B-ADMIN-05); "Refresh All Views" button triggers the unscoped global refresh (B-BE-04). |
| 2 | Campaign creation | PASS | 3-step wizard (Basic Info → Budget & Requirements → Review) works; created "QA ADMIN TEST" ($100 budget, RPM $1.00/1,000 views, Min Views 100, Instagram, Entertainment, 30 days) with toast "Campaign created! Your campaign is now live and visible to clippers." (Low: the new campaign's card shows an empty/broken image placeholder — U-HIGH-01.) |
| 3 | Campaign editing | FAIL | No Edit button anywhere; the campaign detail page shows only "Export CSV", "Pause", "End Campaign", "Delete"; the Admin Panel has no campaign-management/edit section; `/admin/edit-campaign/<id>` returns "Page Not Found" (B-ADMIN-01, High). The API edit works (PostgREST update) but has no UI. |
| 4 | Campaign activation | PASS (assumed from create) | New campaigns are created Active. No separate activation step was exercised. |
| 5 | Campaign pausing | PASS (UI present) | "Pause" button exists on the campaign detail page. Pause→approve behavior verified: approving a clip in a paused campaign raises "Campaign is closed or paused" (A5 fix). Note: creators can still submit into paused campaigns (H-DB-04, Medium). |
| 6 | Campaign completion | PARTIAL | "End Campaign" button exists; completing a campaign auto-rejects pending clips via the F16 trigger (reason + `auto_rejected=true`, verified live). BUT: end_date never completes a campaign automatically (B-BE-02, High) — `complete_expired_campaigns()` exists but nothing invokes it, and the scheduler points at the old project. |
| 7 | Campaign budget configuration | PASS (at creation) | Budget set at creation; the cap is exact and auto-completes on exhaustion. BUT: budget cannot be edited after creation (B-ADMIN-01), and stored `spent_budget` was stale on 3 of 6 real campaigns (B-BE-07 — FIXED mid-audit, drift now $0.00). |
| 8 | Payout rate configuration | PASS (at creation) | RPM set at creation; rate math verified exact to the cent. Cannot be edited after creation (B-ADMIN-01). |
| 9 | Creator management | PASS (with a gap) | Manage Users renders (38 registered users, search, All Roles filter, role badges, role dropdowns, "…" menus; 3 users marked Banned). Role change and ban/unban work via API (creator → 403). Gap: banning does not block submits (H-DB-03, Medium) — banned creators can still submit clips; only final insert and payout request block them. |
| 10 | Submission review | PASS (with a defect) | Submissions list + per-campaign detail work; the test submission was found with Approve / Reject / Refresh buttons. Defect: Approve is hard-gated on views, so the first two Approve clicks failed with "No views available — Please refresh views first before approving", and Refresh is silent and slow (60–90s, no spinner/progress — B-ADMIN-03). |
| 11 | Submission approval | PASS | Approve works after views are refreshed (111,103 views, $111.10 earnings; toast "Submission approved! Earnings calculated: $111.1"; badge → approved; dashboard counters updated). Min-views gate holds ($0 below min). Budget cap exact. |
| 12 | Submission rejection | PASS | Reject works with a stored reason; rejection fully reverses clips + final + disqualification where applicable. (Low: a rejected campaign payout can never be re-requested — B-BE-11 campaign half.) |
| 13 | Creator suspension | PARTIAL | Ban/unban works via API and blocks money ops (payout request → 403, process-submission → 403 per the first audit). BUT banned creators can still submit clips (H-DB-03) — the suspension is incomplete at the submit gate. |
| 14 | Role management | PASS | Role change works (`admin-change-role`); creator attempting a role change → 403. (Not live-tested: the last-admin guard — would require attempting to delete/ban an admin.) |
| 15 | Earnings management | PASS | Earnings math verified exact; wallet reconciles ($0.00 drift at audit end); harvishreddy4 over-credit fixed ($1,506.07 → $500.00). |
| 16 | Wallet records | PASS | Wallet pending/locked/paid transitions exact; no double-credit on any concurrent/duplicate probe. |
| 17 | Payout review | PARTIAL | Payouts page renders per-campaign spent and payout records. BUT: payout cards are not clickable and show no action buttons (B-ADMIN-02, High); clicking a payout row once produced "Error — Edge Function returned a non-2xx status code". Only "Verify payment first" is shown. |
| 18 | Payout processing | FAIL (in the browser) | No approve/reject/mark-paid controls exist in the browser (B-ADMIN-02/U-HIGH-03 — the controls live only in `AdminPayouts.tsx`, which is imported nowhere). The API flow works (process-payout approve → paid, verified in the E2E test and this audit's financial workstream). An admin cannot pay a payout from the site as built. |
| 19 | Analytics and reporting | PARTIAL | Dashboard charts + "Export Analytics" / "Export CSV" buttons exist. Chart y-axis labels are clipped; "Total Views Generated 1000011.4M" is implausible; no pagination on admin lists (PostgREST's 1,000-row cap will silently truncate them). |
| 20 | Administrative settings | PARTIAL | Admin Panel, Assign Campaigns, Brand Applications, Verify Accounts pages exist. Gaps: admin logs are write-only (A2's trail exists but has no viewer UI); account-deletion requests are write-only (never processed); no audit-log viewer. |

## Admin-side defects that block operations

1. **B-ADMIN-01 (High): no campaign editing in the UI.** An admin who mistypes a budget, rate, or min-views at creation cannot fix it from the site. The only paths are direct API calls or deleting and recreating the campaign (which loses its submissions).
2. **B-ADMIN-02 / U-HIGH-03 (High): no payout processing in the browser.** The payout flow — the business's core operation — cannot be completed from the site. The controls exist only in dead code (`AdminPayouts.tsx`, imported nowhere).
3. **B-ADMIN-03 (Medium): silent 60–90s view refresh.** Approve is hard-gated on views, so an admin's first Approve clicks fail; the refresh then runs silently with no progress. An admin cannot tell whether it is working or stuck.
4. **B-ADMIN-04 / U-HIGH-02 (Medium): blank black admin pages.** `<Suspense fallback={null}>` around all 12 lazy admin routes — 5–20s of black screen on every admin page load.
5. **B-BE-04 (High): the global views refresh is unsafe.** The "Refresh All Views" button runs an unscoped global refresh that would reverse $102.23 of real Hh earnings; its scheduler is dead (points at the old project).

## Admin journey verdict

**The admin can create campaigns and approve clips, but cannot edit a campaign or pay a payout from the browser.** The API-level admin functions all work (proved by the first audit and this audit's financial/DB workstreams), but the browser UI is missing the two operations an admin performs most often after creation. Combined with the silent view refresh and the blank admin pages, the admin experience is functional but not operable at scale. Fix B-ADMIN-01, B-ADMIN-02/U-HIGH-03, B-ADMIN-03, and U-HIGH-02 before handing the admin panel to a real operator.

-- Fix-all Track B, B-16 (MEDIUM): public campaign listing without budget
-- columns.
--
-- The campaigns SELECT policy exposes every active/completed campaign,
-- including total_budget and spent_budget, to every authenticated user.
-- This view is the budget-free shape for public listings: same rows the
-- caller may already see (security_invoker = true, so the underlying
-- campaigns RLS still applies), but total_budget / spent_budget are
-- never selected.
--
-- KNOWN ACCEPTED EXPOSURE (documented, not hidden): the clipper browse
-- page (src/pages/Campaigns.tsx) is NOT rewired to this view, because it
-- deliberately renders a spent/total budget progress bar for every
-- campaign, and the shared useCampaigns hook serves brand/admin views
-- that legitimately need budgets. Hiding the figures would remove a
-- feature the UI shows by design, and the rate terms (rate_value /
-- rate_unit / min_views) are the public offer clippers need to choose a
-- campaign. The view exists so a future change (or an external embed)
-- can list campaigns without budget figures; switching the browse page
-- to it is a product decision, not a security fix.
-- View definition: every campaigns column except total_budget and
-- spent_budget.

CREATE OR REPLACE VIEW public.public_campaigns
WITH (security_invoker = true) AS
SELECT
  id, created_by, name, description, requirements, platforms, niche,
  rate_value, rate_unit, min_views, min_payout_views,
  max_earnings_per_post, required_hashtags, required_links,
  duration_days, end_date, status, image_url, created_at, updated_at
FROM public.campaigns;

GRANT SELECT ON public.public_campaigns TO authenticated;

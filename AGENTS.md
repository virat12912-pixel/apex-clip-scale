# Technical decisions

- Keep live social-profile link and follower checks in an authenticated edge function scoped to verified account records, so client-supplied profile claims are not trusted.
- Keep accepted-budget arithmetic in a pure shared edge-function helper so approval and scheduled refresh enforce the same accepted-only spending rule.
- The prebuild Supabase env check only warns when vars are missing (fails only with CHECK_SUPABASE_ENV_STRICT=1), because Lovable's production build has not supplied them and a hard failure blocked publishing.

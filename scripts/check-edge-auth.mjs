// CI check (audit B-12): every edge function must authenticate in code.
//
// supabase/config.toml deliberately sets verify_jwt = false for all but
// request-payout, because two callers cannot pass a gateway JWT check:
// the daily cron (UPDATE_VIEWS_CRON_SECRET, not a JWT) and the
// service-bearer path on create-notification. Auth therefore rests
// entirely on in-code checks, and a function that forgets its check
// would be unauthenticated by default. This script fails the build if:
//  1. any supabase/functions/<name>/ lacks an explicit [functions.<name>]
//     entry in supabase/config.toml (no silent deploy default), or
//  2. any index.ts calls neither authenticateRequest( nor getClaims( nor
//     routes through accountingHandler( (which authenticates), or
//  3. any function still sends a wildcard CORS origin — except
//     update-all-views, whose file is owned by the workflow stream
//     (B-26 handoff); remove the exception once it is migrated.
// Run in CI: `node scripts/check-edge-auth.mjs`. No dependencies.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const functionsDir = join(root, "supabase/functions");
const config = readFileSync(join(root, "supabase/config.toml"), "utf8");
const configured = new Set(
  [...config.matchAll(/^\[functions\.([A-Za-z0-9-]+)\]/gm)].map((m) => m[1]),
);

const failures = [];
const dirs = readdirSync(functionsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
  .map((d) => d.name);

for (const name of dirs) {
  if (!configured.has(name)) {
    failures.push(`${name}: missing [functions.${name}] entry in supabase/config.toml`);
  }
  const src = readFileSync(join(functionsDir, name, "index.ts"), "utf8");
  if (
    !/authenticateRequest\(/.test(src) &&
    !/getClaims\(/.test(src) &&
    !/accountingHandler\(/.test(src)
  ) {
    failures.push(
      `${name}: no in-code auth (authenticateRequest / getClaims / accountingHandler)`,
    );
  }
  if (
    name !== "update-all-views" &&
    /Access-Control-Allow-Origin["']?\s*:\s*["']\*/.test(src)
  ) {
    failures.push(`${name}: wildcard CORS origin`);
  }
}
for (const name of configured) {
  if (!dirs.includes(name)) {
    failures.push(`${name}: config.toml entry but no supabase/functions/${name}/`);
  }
}

if (failures.length > 0) {
  console.error(
    "Edge-function auth check FAILED:\n" + failures.map((f) => ` - ${f}`).join("\n"),
  );
  process.exit(1);
}
console.log(`Edge-function auth check passed for ${dirs.length} functions.`);

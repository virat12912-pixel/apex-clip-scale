#!/usr/bin/env python3
"""Set all edge-function secrets on the TARGET project via Management API.
Reads provider key values from stdin as JSON (never prints values).
Scraper key is read from the local api-key.txt; METRICS_SIGNING_KEY is
generated fresh (64-char hex). Prints only secret names + HTTP status.
Usage: echo '<json>' | python3 set_target_secrets.py
Stdin JSON keys: YOUTUBE_API_KEY, SOCIALCRAWL_API_KEY, APIFY_API_TOKEN, REEF_API_KEY
"""
import json
import secrets
import sys
import urllib.error
import urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import dynamic_credential_entry

TARGET = "ycvgjzbfsatzymqxbdpr"
ENTRY = dynamic_credential_entry("custom.supabase")
SURROGATE = str(ENTRY["surrogate"]).strip()


def set_secret(name, value):
    url = f"https://api.supabase.com/v1/projects/{TARGET}/secrets"
    body = json.dumps([{"name": name, "value": value}]).encode()
    req = urllib.request.Request(url, data=body, method="POST")
    req.add_header("Authorization", f"Bearer {SURROGATE}")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read().decode()[:200]
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]
    except Exception as e:
        return 0, str(e)


def main():
    vals = json.load(sys.stdin)
    scraper_key = open("/home/hatch/workspace/custom-skills/views-scraper/api-key.txt").read().strip()
    secrets_to_set = {
        "SCRAPER_API_URL": "https://amplify-scraper.shares.zrok.io",
        "SCRAPER_API_KEY": scraper_key,
        "YOUTUBE_API_KEY": vals["YOUTUBE_API_KEY"],
        "SOCIALCRAWL_API_KEY": vals["SOCIALCRAWL_API_KEY"],
        "APIFY_API_TOKEN": vals["APIFY_API_TOKEN"],
        "REEF_API_KEY": vals["REEF_API_KEY"],
        "METRICS_SIGNING_KEY": secrets.token_hex(32),
    }
    results = {}
    for name, value in secrets_to_set.items():
        status, out = set_secret(name, value)
        ok = 200 <= status < 300
        print(f"{name}: HTTP {status} {'OK' if ok else 'FAIL ' + out[:200]}", flush=True)
        results[name] = ok
    print(f"Done. Set: {sum(results.values())}/{len(results)}", flush=True)
    return 0 if all(results.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""Set the scraper secrets on the new Supabase project via the Management API.
Reads the scraper API key from the local api-key.txt (never printed).
Usage: SUPABASE_ACCESS_TOKEN=sbp_... python3 set_secrets.py
"""
import json, os, sys, urllib.request

PROJECT_REF = "okkdpeoykzkunkqiback"
TOKEN = os.environ.get("SUPABASE_ACCESS_TOKEN")
if not TOKEN:
    print("SUPABASE_ACCESS_TOKEN not set", file=sys.stderr)
    sys.exit(2)

KEY_PATH = os.path.expanduser("~/workspace/custom-skills/views-scraper/api-key.txt")
with open(KEY_PATH) as f:
    scraper_key = f.read().strip()

secrets = [
    {"name": "SCRAPER_API_URL", "value": "https://amplify-scraper.shares.zrok.io"},
    {"name": "SCRAPER_API_KEY", "value": scraper_key},
]

URL = f"https://api.supabase.com/v1/projects/{PROJECT_REF}/secrets"
body = json.dumps(secrets).encode()
req = urllib.request.Request(URL, data=body, headers={
    "Authorization": f"Bearer {TOKEN}",
    "Content-Type": "application/json",
}, method="POST")
try:
    with urllib.request.urlopen(req, timeout=60) as resp:
        print(f"HTTP {resp.status}")
        print(resp.read().decode()[:500])
except urllib.error.HTTPError as e:
    print(f"HTTP {e.code}")
    print(e.read().decode()[:500])
    sys.exit(1)

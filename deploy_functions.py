#!/usr/bin/env python3
"""Deploy all edge functions to the TARGET project via the Management API
POST /v1/projects/{ref}/functions/deploy (multipart/form-data).
Each function is uploaded as <function>/index.ts (entrypoint) plus all
supabase/functions/_shared/*.ts files (paths relative to functions/, so the
relative imports ../_shared/... resolve). verify_jwt is taken from
supabase/config.toml [functions.<name>] (default false).
Uses the stored Management API credential via surrogate (never prints secrets).
Usage: python3 deploy_functions.py [function-name ...]  (default: all)
"""
import json
import mimetypes
import os
import re
import sys
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import dynamic_credential_entry

TARGET = "ycvgjzbfsatzymqxbdpr"
FUNCTIONS_DIR = "/home/hatch/workspace/apex-site-fix/supabase/functions"
CONFIG_TOML = "/home/hatch/workspace/apex-site-fix/supabase/config.toml"

ENTRY = dynamic_credential_entry("custom.supabase")
SURROGATE = str(ENTRY["surrogate"]).strip()


def verify_jwt_map():
    text = open(CONFIG_TOML).read()
    m = {}
    for match in re.finditer(r"\[functions\.([^\]]+)\]\s*\nverify_jwt\s*=\s*(true|false)", text):
        m[match.group(1)] = match.group(2) == "true"
    return m


def build_multipart(files, metadata):
    """files: list of (filename, bytes). Returns (body, content_type)."""
    boundary = "----muse" + uuid.uuid4().hex
    parts = []
    # metadata part
    parts.append(f"--{boundary}\r\n".encode())
    parts.append(b'Content-Disposition: form-data; name="metadata"\r\n')
    parts.append(b"Content-Type: application/json\r\n\r\n")
    parts.append(json.dumps(metadata).encode())
    parts.append(b"\r\n")
    for filename, content in files:
        parts.append(f"--{boundary}\r\n".encode())
        parts.append(
            f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'.encode()
        )
        ctype = mimetypes.guess_type(filename)[0] or "application/octet-stream"
        parts.append(f"Content-Type: {ctype}\r\n\r\n".encode())
        parts.append(content)
        parts.append(b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    body = b"".join(parts)
    return body, f"multipart/form-data; boundary={boundary}"


def deploy_one(name, verify_jwt):
    fn_dir = os.path.join(FUNCTIONS_DIR, name)
    index_path = os.path.join(fn_dir, "index.ts")
    if not os.path.isfile(index_path):
        print(f"{name}: SKIP (no index.ts)", flush=True)
        return False
    files = []
    with open(index_path, "rb") as f:
        files.append((f"{name}/index.ts", f.read()))
    shared_dir = os.path.join(FUNCTIONS_DIR, "_shared")
    for fn in sorted(os.listdir(shared_dir)):
        if fn.endswith(".ts"):
            with open(os.path.join(shared_dir, fn), "rb") as f:
                files.append((f"_shared/{fn}", f.read()))
    metadata = {"entrypoint_path": f"{name}/index.ts", "verify_jwt": verify_jwt}
    body, ctype = build_multipart(files, metadata)
    url = f"https://api.supabase.com/v1/projects/{TARGET}/functions/deploy?slug={name}"
    req = urllib.request.Request(url, data=body, method="POST")
    req.add_header("Authorization", f"Bearer {SURROGATE}")
    req.add_header("Content-Type", ctype)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            raw = resp.read().decode("utf-8", "replace")
            print(f"{name}: HTTP {resp.status} OK ({len(raw)} bytes)", flush=True)
            return True
    except urllib.error.HTTPError as e:
        print(f"{name}: HTTP {e.code} FAIL: {e.read().decode()[:400]}", flush=True)
        return False
    except Exception as e:
        print(f"{name}: ERROR {e}", flush=True)
        return False


def main():
    vmap = verify_jwt_map()
    all_fns = sorted(
        d for d in os.listdir(FUNCTIONS_DIR)
        if d != "_shared" and os.path.isdir(os.path.join(FUNCTIONS_DIR, d))
    )
    targets = sys.argv[1:] or all_fns
    print(f"Deploying {len(targets)} functions to {TARGET}", flush=True)
    ok, fail = [], []
    for name in targets:
        if deploy_one(name, vmap.get(name, False)):
            ok.append(name)
        else:
            fail.append(name)
    print(f"Done. OK: {len(ok)}, Failed: {len(fail)}", flush=True)
    if fail:
        print("Failed: " + ", ".join(fail), flush=True)
    return 0 if not fail else 1


if __name__ == "__main__":
    raise SystemExit(main())

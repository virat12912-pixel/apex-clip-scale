#!/usr/bin/env python3
"""Rewrite the auth.users INSERTs in data.sql to omit the generated `confirmed_at`
column (new Supabase Auth schema makes it GENERATED; the old project's export
lists it explicitly, which the new project rejects with 428C9).
Reads data.sql, writes data_fixed.sql with the column+value removed from every
auth.users INSERT. Other tables are untouched.
"""
import re, sys

SRC = "/home/hatch/workspace/apex-audit/okkdpeoyk-upload/data.sql"
DST = "/home/hatch/workspace/apex-audit/okkdpeoyk-upload/data_fixed.sql"

def split_top_level(s):
    """Split a comma-separated list on top-level commas only.
    Respects single-quoted strings ('' escape), double-quoted idents,
    parentheses, and :: casts. Returns list of parts."""
    parts, cur, i = [], [], 0
    n = len(s)
    while i < n:
        c = s[i]
        if c == "'":
            # single-quoted string; '' is an escaped quote
            cur.append(c)
            i += 1
            while i < n:
                cur.append(s[i])
                if s[i] == "'":
                    if i + 1 < n and s[i+1] == "'":
                        cur.append(s[i+1])
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
        elif c == '"':
            cur.append(c)
            i += 1
            while i < n:
                cur.append(s[i])
                if s[i] == '"':
                    i += 1
                    break
                i += 1
        elif c == '(':
            # consume balanced parens
            depth = 0
            while i < n:
                cur.append(s[i])
                if s[i] == '(':
                    depth += 1
                elif s[i] == ')':
                    depth -= 1
                    i += 1
                    if depth == 0:
                        break
                    continue
                i += 1
        elif c == ',':
            parts.append(''.join(cur))
            cur = []
            i += 1
        else:
            cur.append(c)
            i += 1
    parts.append(''.join(cur))
    return parts

GENERATED = {
    'auth.users': {'confirmed_at'},
    'auth.identities': {'email'},
}

with open(SRC) as f:
    lines = f.readlines()

out = []
fixed = 0
for line in lines:
    m_table = re.match(r'^INSERT INTO (auth\.users|auth\.identities) ', line)
    if m_table:
        table = m_table.group(1)
        drop_cols = GENERATED.get(table, set())
        m = re.match(r'^(INSERT INTO ' + re.escape(table) + r' \()(.*)(\) VALUES \()(.*)(\);)\s*$', line.rstrip('\n'), re.DOTALL)
        if not m:
            print(f"WARN: could not parse {table} INSERT line", file=sys.stderr)
            out.append(line)
            continue
        prefix, collist, mid, vallist, suffix = m.groups()
        cols = split_top_level(collist)
        vals = split_top_level(vallist)
        if len(cols) != len(vals):
            print(f"WARN: col/val count mismatch {len(cols)} vs {len(vals)}", file=sys.stderr)
            out.append(line)
            continue
        # Remove each generated column (and its value), right-to-left so indexes stay valid.
        idxs = [j for j, c in enumerate(cols) if c.strip().strip('"') in drop_cols]
        if not idxs:
            out.append(line)
            continue
        for j in sorted(idxs, reverse=True):
            del cols[j]
            del vals[j]
        out.append(prefix + ','.join(cols) + mid + ','.join(vals) + suffix + '\n')
        fixed += 1
    else:
        out.append(line)

with open(DST, 'w') as f:
    f.writelines(out)
print(f"Fixed {fixed} auth.users INSERTs; wrote {DST}")

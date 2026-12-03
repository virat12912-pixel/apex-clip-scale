#!/bin/bash
# Run the Supabase CLI with the stored Management API credential (surrogate).
# The egress proxy swaps the surrogate for the real token on api.supabase.com.
# Usage: ./supabase_cli.sh <supabase args...>
set -e
export SUPABASE_ACCESS_TOKEN=$(python3 -c "
import sys
sys.path.insert(0, '/opt/muse/skills/custom-connector-setup/bin')
from dynamic_credentials import dynamic_credential_entry
print(str(dynamic_credential_entry('custom.supabase')['surrogate']).strip())
")
cd /home/hatch/workspace/apex-site-fix
exec /home/hatch/workspace/.bin/supabase "$@"

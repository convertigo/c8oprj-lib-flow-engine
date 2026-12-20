#!/usr/bin/env bash
# What a tree mutation writes again in a FlowScript v3 text (local, statement, whole), on the v3 samples of the tests.
# Usage: bash tools/flowscript-v3-local-edit-measure.sh [sample id fragment] [mutation path to print, or *]
# Classpath: CONVERTIGO_TEST_CLASSPATH, or the engine and dependencies jars of $CONVERTIGO_ROOT (default ../convertigo),
# followed by the classes of libs/build. The guides are read from ../lib_flow_mcp when it is there, and acorn from the
# Svelte frontbuilder (FLOW_FRONTBUILDER_RESOURCE_ROOT, or ../lib_flow_frontbuilder_svelte/_flow/frontbuilder/svelte).
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
classpath=${CONVERTIGO_TEST_CLASSPATH:-}
if [ -z "$classpath" ]; then
  libs="${CONVERTIGO_ROOT:-$root/../convertigo}/engine/build/libs"
  engine=$(ls "$libs"/convertigo-engine-*.jar 2>/dev/null | head -n 1 || true)
  dependencies=$(ls "$libs"/dependencies-*.jar 2>/dev/null | grep -v -- '-sources-' | head -n 1 || true)
  [ -n "$engine" ] && [ -n "$dependencies" ] || { echo "Missing Convertigo jars in $libs; set CONVERTIGO_ROOT or CONVERTIGO_TEST_CLASSPATH." >&2; exit 2; }
  classpath="$engine:$dependencies:$libs/*"
fi
classpath="$classpath:$root/libs/build/classes"
exec java -Djava.awt.headless=true -Duser.language=en -Duser.country=US -cp "$classpath" \
  org.mozilla.javascript.tools.shell.Main -version 200 "$root/tools/flowscript-v3-local-edit-measure.js" "$root/_flow" "$@"

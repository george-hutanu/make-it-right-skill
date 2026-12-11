#!/bin/sh
# self-test.sh: syntax of every script, then the scripted run through run.mjs and verify.mjs. Touches nothing outside a temp folder.
set -e
DIR=$(cd "$(dirname "$0")" && pwd)
for f in "$DIR"/*.mjs; do node --check "$f"; done
node "$DIR/verify.mjs" --self-test
echo SELFTEST OK

#!/bin/sh
# The leaf's tests, on a PostGIS base. They import the built leaf (dist), as a project does.
#
#   createdb eth_dispatch_test && psql eth_dispatch_test -c 'CREATE EXTENSION postgis'
#   sh src/leafs/ETHDispatchLeaf/tests/run.sh
#
# DISPATCH_TEST_DATABASE_URL picks another base (default postgres://localhost:5432/eth_dispatch_test).
# The base is emptied on every run.
set -e
ROOT=$(cd "$(dirname "$0")/../../../.." && pwd)
OUT=$(mktemp -d "${TMPDIR:-/tmp}/eth-dispatch-tests.XXXXXX")
trap 'rm -rf "$OUT"' EXIT
cd "$ROOT"
node_modules/.bin/tsc -p tsconfig.json
node_modules/.bin/tsc -p src/leafs/ETHDispatchLeaf/tests/tsconfig.json --outDir "$OUT"
# The compiled tests sit outside the package: they reach it, and its sequelize, by links.
mkdir -p "$OUT/node_modules"
ln -s "$ROOT" "$OUT/node_modules/etherial"
ln -s "$ROOT/node_modules/sequelize" "$OUT/node_modules/sequelize"
ln -s "$ROOT/node_modules/express" "$OUT/node_modules/express"
echo '{ "type": "module" }' > "$OUT/package.json"
node --test --test-concurrency=1 "$@" "$OUT"/*.test.js

#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"
cd "$(dirname "$0")/.."
echo "== fmt =="; cargo fmt --all -- --check
echo "== clippy =="; cargo clippy --workspace --exclude engine-wasm --all-targets -- -D warnings
echo "== test =="; cargo test --workspace --exclude engine-wasm
echo "== wasm =="; cargo build -p engine-wasm --target wasm32-unknown-unknown --release && rm -rf app-web/src/engine-pkg && wasm-bindgen target/wasm32-unknown-unknown/release/engine_wasm.wasm --target web --out-dir app-web/src/engine-pkg && rm -rf app-web/public/engine-pkg && cp -r app-web/src/engine-pkg app-web/public/engine-pkg
echo "== consistency =="; node scripts/consistency.mjs
echo "== web build =="; (cd app-web && npm run build)
echo "GATE GREEN"

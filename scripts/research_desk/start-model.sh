#!/usr/bin/env bash
# Ephemeral Ubuntu 24.04 x64 runner; only GGUF weights belong in Actions cache.
set -euo pipefail

: "${RUNNER_TEMP:?Run on a GitHub-hosted Ubuntu runner}"
[[ "$(uname -sm)" == "Linux x86_64" ]] || { echo "llama-server requires Linux x64" >&2; exit 1; }

build=b12939
revision=bb5d59e06d9551d752d08b292a50eb208b07ab1f
weights="$HOME/.cache/research-desk/gguf"
prefix=qwen2.5-7b-instruct-q4_k_m
work=$(mktemp -d "$RUNNER_TEMP/research-desk-engine.XXXXXX")
log="$RUNNER_TEMP/research-desk-model.log"
mkdir -p "$weights"

download() {
  curl --fail --location --silent --show-error --proto '=https' --proto-redir '=https' \
    --connect-timeout 15 --max-time 360 --retry 2 --retry-max-time 420 --output "$2" "$1"
}
verify() {
  printf '%s  %s\n' "$1" "$2" | sha256sum --check --status
}

# This binary executes inside the runner, so check GitHub's published release digest.
archive="$work/llama.tar.gz"
download "https://github.com/ggml-org/llama.cpp/releases/download/$build/llama-$build-bin-ubuntu-x64.tar.gz" "$archive"
verify eebe8be35ecdb31d4c34ee1c80bcc3e8b197c5373874a37818e170d60679cdd6 "$archive" || {
  echo "llama.cpp release digest mismatch" >&2; exit 1;
}
tar -xzf "$archive" -C "$work"
engine="$work/llama-$build"

# Compare each transfer (including a restored cache) to its official Hugging Face LFS oid.
fetch_shard() {
  local file="$prefix-$1-of-00002.gguf" oid="$2"
  if [[ -f "$weights/$file" ]] && verify "$oid" "$weights/$file"; then return; fi
  echo "Downloading $file" >&2
  download "https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF/resolve/$revision/$file" "$work/$file"
  verify "$oid" "$work/$file" || { echo "Model digest mismatch: $file" >&2; exit 1; }
  mv -f "$work/$file" "$weights/$file"
}
fetch_shard 00001 dfce12e3862a5283ccfb88221b48480e58745165de856439950d0f22590580db
fetch_shard 00002 539cf93f78e887edea1c04e2d7d8cdaca9d01dae9c9025bcb8accbe29df3d72a

# llama.cpp loads adjacent shards from the first filename; no merge or second copy.
LD_LIBRARY_PATH="$engine" "$engine/llama-server" \
  --model "$weights/$prefix-00001-of-00002.gguf" --alias desk-editor \
  --host 127.0.0.1 --port 8080 --parallel 1 --ctx-size 12288 --threads "$(nproc)" \
  --no-ui --no-agent >"$log" 2>&1 </dev/null &
pid=$!
printf '%s\n' "$pid" >"$RUNNER_TEMP/research-desk-model.pid"
for _ in {1..120}; do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  if curl --noproxy '*' --fail --silent --max-time 2 http://127.0.0.1:8080/health >/dev/null; then
    echo "desk-editor is ready on 127.0.0.1:8080 (llama.cpp $build, Qwen2.5-7B-Instruct Q4_K_M)."
    exit 0
  fi
  sleep 1
done
echo "llama-server failed to become ready" >&2
tail -n 35 "$log" >&2
kill "$pid" 2>/dev/null || true
exit 1

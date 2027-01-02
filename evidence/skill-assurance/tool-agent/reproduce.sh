#!/usr/bin/env bash
# Separate model/source acquisition from local inference. Never downloads inside the runner.
set -euo pipefail
cd "$(dirname "$0")"
if [[ $# -ne 1 ]]; then
  echo 'Usage: bash reproduce.sh /path/to/empty-or-new-benchmark-directory' >&2
  exit 2
fi
out="$(realpath -m "$1")"
mkdir -p "$out"
if [[ -e "$out/run1.jsonl" || -e "$out/run2.jsonl" ]]; then
  echo 'Choose a fresh directory; existing trials are never overwritten.' >&2
  exit 2
fi
python3 -m venv "$out/venv"
py="$out/venv/bin/python"
"$py" -m pip install -r requirements.txt
base='https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct/resolve/22942cb7d7ba4cc81bb4673549ca4d4614469b5e'
curl -fL --retry 2 "$base/onnx/model_q4.onnx" -o "$out/model_q4.onnx"
curl -fL --retry 2 "$base/tokenizer.json" -o "$out/tokenizer.json"
"$py" last_token.py "$out/model_q4.onnx" "$out/model_last.onnx"
"$py" check_last_token.py "$out/model_q4.onnx" "$out/tokenizer.json" > "$out/smoke-original.json"
"$py" check_last_token.py "$out/model_last.onnx" "$out/tokenizer.json" > "$out/smoke-optimized.json"
cmp "$out/smoke-original.json" "$out/smoke-optimized.json"
curl -fL --retry 2 'https://archive.ics.uci.edu/static/public/352/online+retail.zip' -o "$out/retail.zip"
"$py" freeze.py "$out/retail.zip" property-source.json --output "$out/cohort.json"
cmp cohort.json "$out/cohort.json"
"$py" test_runner.py
"$py" positive_control.py > "$out/positive-control.json"
cmp positive-control.json "$out/positive-control.json"
"$py" run.py "$out" "$out/run1.jsonl"
"$py" run.py "$out" "$out/run2.jsonl"
node report.mjs --reproduce "$out"

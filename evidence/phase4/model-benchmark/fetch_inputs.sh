#!/usr/bin/env bash
set -euo pipefail
# Fetch public inputs only. Inference is fully local after this script completes.
DEST="${1:-./phase4-inputs}"
mkdir -p "$DEST"/{smol,qwen}
DATA_URL="https://raw.githubusercontent.com/PolyAI-LDN/task-specific-datasets/"
DATA_URL+="57ec275d8078af65b7731c2a98be812d844a6d6b/banking_data/test.csv"
curl -fL --retry 2 "$DATA_URL" -o "$DEST/banking77-test.csv"
for spec in \
  'smol HuggingFaceTB/SmolLM2-135M-Instruct 12fd25f77366fa6b3b4b768ec3050bf629380bac' \
  'qwen Qwen/Qwen2.5-0.5B-Instruct 7ae557604adf67be50417f59c2c2f167def9a775'
do
  read -r dir repo rev <<< "$spec"
  for file in config.json generation_config.json tokenizer.json tokenizer_config.json model.safetensors; do
    curl -fL --retry 2 --max-time 600 \
      "https://huggingface.co/$repo/resolve/$rev/$file?download=true" -o "$DEST/$dir/$file"
  done
done
# Validate each exact source artifact before running. Path relative to input root.
CHECKSUMS="$(realpath "$(dirname "$0")")/input-sha256.txt"
(cd "$DEST" && sha256sum -c "$CHECKSUMS")

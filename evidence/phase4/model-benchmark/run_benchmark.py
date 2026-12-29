#!/usr/bin/env python3
"""Phase 4: reproduce paired, bounded, offline inference on Banking77 test cases."""
import argparse
import csv
import hashlib
import json
import os
import platform
import random
import re
import time
from pathlib import Path

# No inference service; model artifacts are resolved before run.
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
os.environ.setdefault("HF_HOME", "/tmp/phase4-model-benchmark/cache")
import torch
import transformers
from transformers import AutoModelForCausalLM, AutoTokenizer

SEED = 20261229
DATASET_REV = "57ec275d8078af65b7731c2a98be812d844a6d6b"
DATASET_URL = (
    "https://raw.githubusercontent.com/PolyAI-LDN/task-specific-datasets/"
    + DATASET_REV + "/banking_data/test.csv"
)
DATASET_SHA256 = "d12d6e3bc4c3103966ae786dc435913c0c563dfa328f5a3646d0e62cfeeb474d"
# This is a prespecified synthetic triage policy over original labeled intents,
# not an original Banking77 task or an assessment of real bank risk.
CATEGORY_POLICY = {
    "cash_withdrawal_not_recognised": ("priority", "A"),
    "direct_debit_payment_not_recognised": ("priority", "A"),
    "cash_withdrawal_charge": ("priority", "B"),
    "transfer_fee_charged": ("priority", "B"),
    "lost_or_stolen_card": ("standard", "A"),
    "lost_or_stolen_phone": ("standard", "A"),
    "compromised_card": ("standard", "A"),
    "card_payment_not_recognised": ("standard", "A"),
    "card_delivery_estimate": ("standard", "B"),
    "card_arrival": ("standard", "B"),
    "pending_card_payment": ("standard", "B"),
    "activate_my_card": ("standard", "B"),
}
MODELS = [
    ("baseline", "HuggingFaceTB/SmolLM2-135M-Instruct",
     "12fd25f77366fa6b3b4b768ec3050bf629380bac", "smol"),
    ("candidate", "Qwen/Qwen2.5-0.5B-Instruct",
     "7ae557604adf67be50417f59c2c2f167def9a775", "qwen"),
]
SYSTEM = (
    "You are a banking support triage assistant. Classify each message with exactly one letter. "
    "A = urgent security review: possible unauthorized or unrecognized transaction, "
    "lost or stolen card or phone, or compromised card. "
    "B = routine support: delivery, activation, ordinary fees, pending transactions, "
    "or other issues without evidence of a security incident. "
    "Reply only A or B. Do not explain."
)
USER = "Customer message:\n{message}\nAnswer (A or B):"
MAX_NEW_TOKENS = 6
N_PER_INTENT = 10
BATCH = 10
FILES = ["config.json", "generation_config.json", "tokenizer.json",
         "tokenizer_config.json", "model.safetensors"]


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def select(path):
    assert sha(path) == DATASET_SHA256, "Dataset digest mismatch"
    with path.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    rng = random.Random(SEED)
    selected = []
    for category, (slice_name, expected) in CATEGORY_POLICY.items():
        choices = [(row_i, r) for row_i, r in enumerate(rows)
                   if r["category"] == category]
        assert len(choices) == 40
        for row_i, r in rng.sample(choices, N_PER_INTENT):
            selected.append({"id": f"banking77-test-{row_i:04d}",
                             "source_row": row_i, "category": category,
                             "slice": slice_name, "text": r["text"],
                             "expected": expected})
    rng.shuffle(selected)
    return selected


def outputs_for(spec, cases, root, threads):
    role, model_id, revision, dirname = spec
    directory = root / dirname
    hashes = {name: sha(directory / name) for name in FILES}
    tok = AutoTokenizer.from_pretrained(directory, local_files_only=True,
                                        trust_remote_code=False)
    tok.padding_side = "left"
    if tok.pad_token_id is None:
        tok.pad_token = tok.eos_token
    load_start = time.perf_counter()
    model = AutoModelForCausalLM.from_pretrained(
        directory, local_files_only=True, trust_remote_code=False,
        torch_dtype=torch.float32, attn_implementation="eager",
    ).eval()
    load_s = time.perf_counter() - load_start
    prompt_hashes = []
    token_outputs = []
    start = time.perf_counter()
    for idx in range(0, len(cases), BATCH):
        texts = [
            tok.apply_chat_template(
                [{"role": "system", "content": SYSTEM},
                 {"role": "user", "content": USER.format(message=row["text"])}],
                tokenize=False, add_generation_prompt=True,
            )
            for row in cases[idx:idx + BATCH]
        ]
        prompt_hashes.extend(hashlib.sha256(x.encode()).hexdigest() for x in texts)
        inputs = tok(texts, add_special_tokens=False, return_tensors="pt", padding=True)
        with torch.inference_mode():
            results = model.generate(
                **inputs, max_new_tokens=MAX_NEW_TOKENS, do_sample=False,
                num_beams=1, pad_token_id=tok.pad_token_id,
            )
        width = inputs["input_ids"].shape[1]
        token_outputs.extend(x[width:].tolist() for x in results)
        print(f"{role}: completed {min(idx+BATCH, len(cases))}/{len(cases)}",
              flush=True)
    elapsed = time.perf_counter() - start
    results = []
    for row, ids in zip(cases, token_outputs):
        raw = tok.decode(ids, skip_special_tokens=True,
                         clean_up_tokenization_spaces=False)
        result = raw.strip()
        label = result if re.fullmatch("[AB]", result) else None
        if label is None:
            failure = "empty_output" if not result else "invalid_format"
        elif label != row["expected"]:
            failure = "missed_security_alert" if row["expected"] == "A" else "false_alarm"
        else:
            failure = None
        results.append({"output": raw, "token_ids": ids, "label": label,
                        "correct": label == row["expected"], "failure": failure})
    return {
        "role": role, "model_id": model_id, "revision": revision,
        "artifact_sha256": hashes, "chat_template": tok.chat_template,
        "model_config": {"dtype": "float32", "attention": "eager",
                         "do_sample": False, "num_beams": 1,
                         "max_new_tokens": MAX_NEW_TOKENS,
                         "eos_token_id": model.generation_config.eos_token_id,
                         "pad_token_id": tok.pad_token_id, "batch_size": BATCH,
                         "device": "cpu", "threads": threads},
        "load_seconds": round(load_s, 6), "inference_seconds": round(elapsed, 6),
    }, prompt_hashes, results


def summary(rows, role):
    from collections import Counter
    out = {}
    for section in ("overall", "standard", "priority"):
        r = [x for x in rows if section == "overall" or x["slice"] == section]
        npos = sum(x["expected"] == "A" for x in r)
        true_pos = sum(x["expected"] == "A" and x[role]["label"] == "A" for x in r)
        failures = Counter(x[role]["failure"] or "correct" for x in r)
        out[section] = {
            "n": len(r), "positive_n": npos,
            "correct": failures["correct"], "accuracy": failures["correct"]/len(r),
            "security_true_positives": true_pos, "security_recall": true_pos/npos,
            "failures": dict(sorted(failures.items())),
        }
    return out


def main():
    pa = argparse.ArgumentParser(description=__doc__)
    pa.add_argument("--weights", type=Path, required=True)
    pa.add_argument("--dataset", type=Path, required=True)
    pa.add_argument("--output", type=Path, required=True)
    pa.add_argument("--threads", type=int, default=3)
    args = pa.parse_args()
    torch.manual_seed(SEED)
    random.seed(SEED)
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    torch.use_deterministic_algorithms(True)
    cases = select(args.dataset)
    meta = []
    for spec in MODELS:
        model_meta, hashes, responses = outputs_for(spec, cases, args.weights, args.threads)
        meta.append(model_meta)
        role = spec[0]
        for row, prompt_hash, response in zip(cases, hashes, responses):
            row[role] = dict(response, prompt_sha256=prompt_hash)
    paired = {}
    for section in ("overall", "standard", "priority"):
        r = [x for x in cases if section == "overall" or x["slice"] == section]
        paired[section] = {
            "candidate_wins": sum(not x["baseline"]["correct"] and x["candidate"]["correct"] for x in r),
            "baseline_wins": sum(x["baseline"]["correct"] and not x["candidate"]["correct"] for x in r),
            "both_correct": sum(x["baseline"]["correct"] and x["candidate"]["correct"] for x in r),
            "both_wrong": sum(not x["baseline"]["correct"] and not x["candidate"]["correct"] for x in r),
        }
    output = {
        "version": 1, "scope": "offline open-weight model experiment; not a client deployment",
        "dataset": {"name": "Banking77", "source": DATASET_URL,
                    "source_revision": DATASET_REV, "source_sha256": DATASET_SHA256,
                    "split": "test", "source_count": 3080,
                    "selection": "10 samples per 12 intent categories via seeded Python random.Random; shuffle once",
                    "selection_seed": SEED, "category_policy": CATEGORY_POLICY,
                    "label_provenance": ("Original intent labels mapped by fixed authored "
                                         "binary security-triage rubric; not an official Banking77 label")},
        "prompt": {"system": SYSTEM, "user_template": USER,
                   "formatting": "exact per-model tokenizer chat template stored; per-case formatted prompt SHA-256"},
        "runtime": {"python": platform.python_version(),
                    "torch": torch.__version__, "transformers": transformers.__version__,
                    "seed": SEED, "inference": "local deterministic greedy CPU"},
        "models": meta, "results": {role: summary(cases, role) for role, *_ in MODELS},
        "paired_correctness": paired, "cases": cases,
        "failure_policy": ("Only stripped uppercase A or B accepted; invalid and empty "
                           "outputs count incorrect, never silently mapped to B."),
        "limitations": [
            ("Retrospective benchmark from public held-out Banking77 test set; "
             "potential pretraining contamination is unknown."),
            "Authored binary labels mapped from intent labels, not clinician or bank expert human adjudication.",
            "Priority slice intentionally smaller; sample not prevalence-representative.",
            "Two small CPU-suitable models; no conclusion about other models or real bank risk.",
            "Strict exact-format evaluation can mark semantically relevant explanations invalid."
        ]
    }
    args.output.write_text(json.dumps(output, indent=2, ensure_ascii=False)+"\n")
    print(json.dumps({"results": output["results"], "paired": paired}, indent=2), flush=True)

if __name__ == "__main__":
    main()

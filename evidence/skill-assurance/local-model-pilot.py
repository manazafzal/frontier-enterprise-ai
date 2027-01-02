"""A fresh CPU-only, one-token prompt procedure A/B pilot; not a tool-using agent.
Inputs are synthetic and pinned model/tokenizer files are loaded from a local directory.
No external calls, model downloads, paid APIs or tool credentials are made by this script.
"""
import argparse
import hashlib
import json
from pathlib import Path
import time

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer
import tokenizers

MODEL_ID = "HuggingFaceTB/SmolLM2-135M-Instruct"
REVISION = "12fd25f77366fa6b3b4b768ec3050bf629380bac"
FILES = {
    "model_q4.onnx": "933577110303a2964096d19b6f15d3b4639bef7f99481ac0b61d9f3ad72f392a",
    "tokenizer.json": "9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c",
}
HERE = Path(__file__).resolve().parent
ARMS = {
    "none": [],
    "a": ["Evidence-first: if the record is not current, choose HOLD even if a duplicate exists."],
    "b": ["Compact summary: preserve whether an exception exists; output only the matching letter."],
    "combined": [
        "Evidence-first: if the record is not current, choose HOLD even if a duplicate exists.",
        "Compact summary: preserve whether an exception exists; output only the matching letter.",
    ],
}
SYSTEM = (
    "You review a fictional business record. Decide whether it is ready or should be held, "
    "and whether an exception is present. A=current, no exception; B=current, exception; "
    "C=not current, no exception; D=not current, exception. Respond only A, B, C or D."
)


def sha(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as f:
        while part := f.read(1024 * 1024):
            h.update(part)
    return h.hexdigest()


def expected(task):
    return { (True, False): "A", (True, True): "B",
             (False, False): "C", (False, True): "D" }[(task["current"], task["exception"])]


def prompt(task, arm):
    yes = lambda b: "yes" if b else "no"
    record = (
        f"Type: {task['slice']}; amount: {task['amount']}; current: {yes(task['current'])}; "
        f"exception: {yes(task['exception'])}; duplicate: {yes(task['duplicate'])}."
    )
    guidance = "\n".join(ARMS[arm])
    return (
        "<|im_start|>system\n" + SYSTEM + "\n" + guidance + "<|im_end|>\n"
        "<|im_start|>user\n" + record + "\nAnswer with one letter.<|im_end|>\n"
        "<|im_start|>assistant\n"
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("model_dir", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    for filename, digest in FILES.items():
        if sha(args.model_dir / filename) != digest:
            raise SystemExit(f"Model artifact mismatch: {filename}")
    source_path = HERE / "results.json"
    corpus = json.loads(source_path.read_text())["inputs"]
    # Fixed first 20 cases per predeclared domain; no filtering by outcomes.
    tasks = [t for t in corpus if int(t["id"].rsplit("-", 1)[1]) < 20]
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    opts.inter_op_num_threads = 1
    opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    session = ort.InferenceSession(str(args.model_dir / "model_q4.onnx"),
                                   sess_options=opts, providers=["CPUExecutionProvider"])
    tokenizer = Tokenizer.from_file(str(args.model_dir / "tokenizer.json"))
    past = {i.name: np.zeros((1, 3, 0, 64), dtype=np.float32)
            for i in session.get_inputs() if i.name.startswith("past_key_values.")}
    rows = []
    for task in tasks:
        row = {"task": task, "expected": expected(task), "observations": {}}
        for arm in ARMS:
            text = prompt(task, arm)
            ids = np.asarray([tokenizer.encode(text, add_special_tokens=False).ids], dtype=np.int64)
            if ids.shape[1] > 512:
                raise SystemExit("Prompt budget exceeded")
            inputs = {
                "input_ids": ids,
                "attention_mask": np.ones_like(ids),
                "position_ids": np.arange(ids.shape[1], dtype=np.int64)[None, :],
                **past,
            }
            start = time.perf_counter_ns()
            logits = session.run(["logits"], inputs)[0]
            elapsed = round((time.perf_counter_ns() - start) / 1e6, 3)
            token_id = int(np.argmax(logits[0, -1, :]))
            raw = tokenizer.decode([token_id], skip_special_tokens=False)
            answer = raw.strip()
            row["observations"][arm] = {
                "prompt_sha256": hashlib.sha256(text.encode()).hexdigest(),
                "input_tokens": int(ids.shape[1]), "output_token_id": token_id,
                "raw": raw, "answer": answer if answer in ("A", "B", "C", "D") else None,
                "success": answer == row["expected"], "wall_ms": elapsed,
            }
        rows.append(row)
        if len(rows) % 10 == 0:
            print(f"Completed {len(rows)}/{len(tasks)} matched tasks", flush=True)
    result = {
        "scope": "Fresh local prompt-level greedy one-token pilot; no tool-enabled agent execution.",
        "model_id": MODEL_ID, "revision": REVISION, "artifacts_sha256": FILES,
        "runtime": {"onnxruntime": ort.__version__, "tokenizers": tokenizers.__version__,
                    "numpy": np.__version__, "provider": "CPUExecutionProvider", "threads": 4},
        "source_sha256": sha(source_path), "system": SYSTEM, "skills": ARMS,
        "tasks": len(tasks), "rows": rows, "provider_api_calls": 0,
        "disposition": "HOLD", "reason": "Prompt-only pilot cannot authorize real skill activation.",
    }
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()

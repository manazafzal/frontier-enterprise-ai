"""Performance-only repeat of already exposed development cases, not a holdout."""

import json
import pickle
import sys
import time
import resource
import hashlib
from pathlib import Path
import offline
from transformers import AutoModelForCausalLM, AutoTokenizer
import torch

e = Path("evidence")
report = json.loads((e / "development.json").read_text())
r = json.loads((e / "routing.json").read_text())
profile = json.loads((e / "classifier-cold.json").read_text())
th = report["models"]["char"]["threshold"]
band = report["models"]["char"]["uncertainty_halfwidth"]
expected = {x["case_id"] for x in r["comparison_examples"]}
assert len(expected) == 8
# Freeze exact prior decisions before loading any model or executing a new request.
lock = dict(
    threshold=th, halfwidth=band, selected_ids=sorted(expected), scope="performance repeat, exposed development"
)
(e / "integrated-route-lock.json").write_text(json.dumps(lock, indent=2))
file = Path(sys.argv[1])
assert hashlib.sha256(file.read_bytes()).hexdigest() == profile["char"]["sha256"]
allrows = json.loads((e / "dev-inputs.json").read_text())
manifest = {
    x["id"].split("/", 1)[1]: x
    for x in json.loads(Path(sys.argv[3]).read_text())
    if x["id"].startswith("release/")
}
torch.set_num_threads(2)
torch.manual_seed(20261230)
offline.deny_network()
t = time.perf_counter()
with file.open("rb") as f:
    clf, calibrator, threshold = pickle.load(f)
assert threshold == th
clf_load_ms = (time.perf_counter() - t) * 1000
t = time.perf_counter()
tok = AutoTokenizer.from_pretrained(sys.argv[2], local_files_only=True, trust_remote_code=False)
model = AutoModelForCausalLM.from_pretrained(
    sys.argv[2],
    local_files_only=True,
    trust_remote_code=False,
    torch_dtype=torch.bfloat16,
    attn_implementation="eager",
).eval()
model_load_ms = (time.perf_counter() - t) * 1000
rows = []
observed = set()
overall = time.perf_counter()
for record in allrows:
    i = str(record["id"])
    t = time.perf_counter()
    p = float(calibrator.predict_proba(clf.decision_function([record["text"]]).reshape(-1, 1))[0, 1])
    decision = int(p >= th)
    selected = abs(p - th) <= band
    clf_ms = (time.perf_counter() - t) * 1000
    elapsed = 0
    raw = None
    output = None
    if selected:
        observed.add(i)
        assert i in expected
        start = time.perf_counter()
        rec = manifest[i]
        prompt = tok.apply_chat_template(
            [{"role": "system", "content": rec["system"]}, {"role": "user", "content": rec["user"]}],
            tokenize=False,
            add_generation_prompt=True,
        )
        inputs = tok(prompt, return_tensors="pt")
        with torch.inference_mode():
            ids = model.generate(
                **inputs, do_sample=False, max_new_tokens=rec["max_tokens"], pad_token_id=tok.eos_token_id
            )
        raw = tok.decode(ids[0, inputs.input_ids.shape[1] :], skip_special_tokens=True)
        output = int(raw.strip() == "A") if raw.strip() in ("A", "B") else None
        elapsed = (time.perf_counter() - start) * 1000
    rows.append(
        dict(
            case_id=i,
            score=p,
            classifier=decision,
            selected=selected,
            raw=raw,
            route_label=output if selected else decision,
            classifier_ms=clf_ms,
            local_ms=elapsed,
            total_ms=(time.perf_counter() - t) * 1000,
        )
    )
assert len(rows) == 60 and observed == expected


def quantile(values, p):
    s = sorted(values)
    return s[min(len(s) - 1, int(p * len(s)))]


def stats(values):
    return dict(p50_ms=quantile(values, 0.5), p95_ms=quantile(values, 0.95), total_ms=sum(values))


out = dict(
    **lock,
    revision=offline.REV,
    tsync=True,
    calls=len(observed),
    rows=rows,
    classifier_load_ms=clf_load_ms,
    model_load_ms=model_load_ms,
    classifier_stage=stats([r["classifier_ms"] for r in rows]),
    local_stage=stats([r["local_ms"] for r in rows if r["selected"]]),
    all_stage=stats([r["total_ms"] for r in rows]),
    whole_elapsed_ms=(time.perf_counter() - overall) * 1000,
    rss_kib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
)
(e / "integrated-route.json").write_text(json.dumps(out, indent=2))
print(json.dumps({k: v for k, v in out.items() if k != "rows"}))

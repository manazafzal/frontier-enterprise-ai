"""Fresh Python process startup, local model loading and a first inference."""

import hashlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path

folder = Path(sys.argv[1])
probe = """import json,pickle,resource,sys,time
t=time.perf_counter()
with open(sys.argv[1],'rb') as f: model,cal,threshold=pickle.load(f)
load=(time.perf_counter()-t)*1000
t=time.perf_counter()
p=cal.predict_proba(model.decision_function(['Can you tell me when my card arrives?']).reshape(-1,1))[0,1]
print(json.dumps(dict(load_ms=load,inference_ms=(time.perf_counter()-t)*1000,label=int(p>=threshold),
 probability=float(p),max_rss_kb=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)))"""
out = {}
for name in ("word", "char"):
    model = folder / (name + ".local-pkl")
    rows = []
    for _ in range(3):
        start = time.perf_counter()
        result = subprocess.run(
            [sys.executable, "-c", probe, str(model)],
            env=dict(os.environ, OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1"),
            capture_output=True,
            text=True,
            check=True,
            timeout=15,
        )
        row = json.loads(result.stdout)
        row["wall_ms"] = (time.perf_counter() - start) * 1000
        rows.append(row)
    out[name] = dict(
        size_bytes=model.stat().st_size, sha256=hashlib.sha256(model.read_bytes()).hexdigest(), cold_runs=rows
    )
out["scope"] = "fresh processes; OS page cache not flushed; no model retraining or independent data"
Path("evidence/classifier-cold.json").write_text(json.dumps(out, indent=2))

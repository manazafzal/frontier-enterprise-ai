"""Derive reference labels/groups only from the pinned public UCI training archive."""
import csv
import gzip
import hashlib
import io
import json
from pathlib import Path
from statistics import median
from sys import argv
from zipfile import ZipFile

archive = Path(argv[1])
output = Path(argv[2])
sha = lambda b: hashlib.sha256(b).hexdigest()
assert sha(archive.read_bytes()) == "0d7b054fea010270e9b3f06411c654c5e59547732ad626381980baffe0a23fb0"
with ZipFile(archive) as dataset:
    raw = dataset.read("optdigits.tra")
assert sha(raw) == "e1b683cc211604fe8fd8c4417e6a69f31380e0c61d4af22e93cc21e9257ffedd"
train = [list(map(int, r)) for r in csv.reader(io.StringIO(raw.decode("ascii")))]
assert len(train) == 3823 and all(len(r) == 65 for r in train)
threshold = median(sum(r[:64]) for r in train)
assert threshold == 314
rows = [
    {
        "id": f"uci-ocr-train-{i}",
        "slice": "light-ink" if sum(r[:64]) < threshold else "regular-ink",
        "truth": int(r[-1] in (8,9)),
    }
    for i, r in enumerate(train)
]
reference = {
    "source": {"name": "UCI Optical Recognition of Handwritten Digits, training partition",
               "sha256": sha(raw)},
    "rows": rows,
}
output.write_bytes(gzip.compress(json.dumps(reference, separators=(",", ":")).encode(), mtime=0))
print(json.dumps({"rows":len(rows), "threshold":threshold, "outputSha256":sha(output.read_bytes())}))

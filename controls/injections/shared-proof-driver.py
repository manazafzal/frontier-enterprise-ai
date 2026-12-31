"""Generate payload from actual canonical shared Python transforms; run Node control."""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

shared = Path(sys.argv[1])
root = Path(sys.argv[2])
runner = Path(sys.argv[3])
spec = importlib.util.spec_from_file_location('shared_failure_injectors', shared)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
policy = {'version': 'joint-correction-upper-bound-v1', 'maxCorrections': {'a': 1}}
payload = {
    'missing_field': module.missing_field(policy['maxCorrections'], 'a'),
    'schema_drift': module.schema_drift(policy, 'maxCorrections', 'correctionMaximum'),
    'capacity_exhaustion': module.capacity_exhaustion(1),
    'conflicting_evidence': module.conflicting_evidence(policy, 'maxCorrections', {'a': 0}),
}
proc = subprocess.run(['node', str(runner), str(root)], input=json.dumps(payload),
    text=True, capture_output=True, check=True)
results = json.loads(proc.stdout)
results['transformedInputs'] = payload
print(json.dumps(results, sort_keys=True, indent=2))

"""Offline schema validation of all bounded fixture records."""
import json
from pathlib import Path
from jsonschema import Draft202012Validator
base = Path(__file__).resolve().parent
s = json.loads((base / 'notice-proposal.schema.json').read_text())
d = json.loads((base / 'bounded-results.json').read_text())
Draft202012Validator.check_schema(s)
validator = Draft202012Validator(s)
n = 0
for r in d['rows']:
    for arm in ['phrase', 'boundedExtraction']:
        validator.validate(r[arm])
        n += 1
print(f'{n} fixture proposal schema validations PASS')

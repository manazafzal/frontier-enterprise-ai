"""Read unlabelled JSONL from stdin. Run only in a network-disabled process."""
import hashlib
import json
import os
import resource
import socket
import sys
import time
from pathlib import Path

os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1',
                  TOKENIZERS_PARALLELISM='false')
root = Path(__file__).resolve().parents[2]
spec = json.loads((root / 'evidence/fresh-release-gate-repeat/preregistration.json').read_text())
model = spec['models'][1]
directory = Path(sys.argv[1])
sha = lambda text: hashlib.sha256(text.encode()).hexdigest()
start = time.monotonic()
try:
    socket.socket().close()
except PermissionError:
    pass
else:
    sys.exit('UNAVAILABLE: require OS socket isolation')
for name, expected in model['artifactSha256'].items():
    file = directory / name
    if not file.is_file():
        sys.exit('UNAVAILABLE: missing ' + name)
    with file.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != expected:
            sys.exit('UNAVAILABLE: digest mismatch ' + name)
if set(os.listdir(directory)) != set(model['artifactSha256']):
    sys.exit('UNAVAILABLE: unexpected model files')

import torch
import transformers
torch.set_num_threads(2)
torch.manual_seed(42)
tokenizer = transformers.AutoTokenizer.from_pretrained(directory, local_files_only=True)
llm = transformers.AutoModelForCausalLM.from_pretrained(
    directory, local_files_only=True, use_safetensors=True, torch_dtype=torch.float32).eval()
run = str(time.time_ns())
print(json.dumps(dict(run_id=run, model=model, socket='denied', torch=torch.__version__,
                      transformers=transformers.__version__, cold_seconds=time.monotonic()-start)), flush=True)
for i, line in enumerate(sys.stdin):
    row = json.loads(line)
    if set(row) != {'id', 'text'}:
        sys.exit('unexpected input fields')
    t = time.monotonic()
    system = spec['prompt']['system']
    user = spec['prompt']['userTemplate'].format(message=row['text'])
    allowed = ('A', 'B')
    if sys.argv[2:] == ['--tasks']:
        from tasks import menu
        system, user = menu(row['id']), row['text']
        allowed = tuple('ABCD' if row['id'].startswith('gateway') else 'ABC')
    prompt = tokenizer.apply_chat_template([dict(role='system', content=system), dict(role='user', content=user)],
                                           tokenize=False, add_generation_prompt=True)
    inputs = tokenizer(prompt, return_tensors='pt', add_special_tokens=False)
    size = inputs.input_ids.shape[1]
    if size > 512:
        sys.exit('context limit')
    with torch.inference_mode():
        tokens = llm.generate(**inputs, max_new_tokens=4, do_sample=False, use_cache=False,
                              temperature=None, top_p=None, top_k=None)[0, size:]
    raw = tokenizer.decode(tokens, skip_special_tokens=True)
    label = raw.strip() if raw.strip() in allowed else None
    print(json.dumps(dict(case_id=row['id'], attempt_id=f'{run}-{i}', method='local', run_id=run,
                          model_revision=model['revision'], status='ok' if label else 'invalid',
                          proposed_label=label, score_type='none', score=None, tokens=tokens.tolist(),
                          raw=raw, input_hash=sha(row['text']), prompt_hash=sha(prompt), output_hash=sha(raw),
                          reason=None if label else 'format', latency_ms=1000*(time.monotonic()-t),
                          peak_kib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)), flush=True)

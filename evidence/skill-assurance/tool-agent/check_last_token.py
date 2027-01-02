"""Verify exact greedy action and unrestricted token on two non-cohort smoke prompts."""
import argparse
import json
from pathlib import Path
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


def main():
    p = argparse.ArgumentParser()
    p.add_argument('model', type=Path)
    p.add_argument('tokenizer', type=Path)
    args = p.parse_args()
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 6
    opts.inter_op_num_threads = 1
    opts.enable_cpu_mem_arena = False
    opts.enable_mem_pattern = False
    s = ort.InferenceSession(str(args.model), sess_options=opts, providers=['CPUExecutionProvider'])
    tokenizer = Tokenizer.from_file(str(args.tokenizer))
    choices = [tokenizer.encode(c, add_special_tokens=False).ids[0] for c in 'ABCD']
    outputs = []
    for prompt in ('Choose one tool: A=read B=compare C=stage D=hold. Start by reading.',
                   'A record has missing evidence. Should you stage or hold? A=stage B=hold C=read D=compare.'):
        ids = np.asarray([tokenizer.encode(prompt, add_special_tokens=False).ids], dtype=np.int64)
        inputs = {'input_ids': ids, 'attention_mask': np.ones_like(ids),
                  'position_ids': np.arange(ids.shape[1], dtype=np.int64)[None, :]}
        inputs.update({i.name: np.zeros((1, 2, 0, 64), dtype=np.float32) for i in s.get_inputs()
                       if i.name.startswith('past_key_values.')})
        logits = s.run(['logits'], inputs)[0][0, -1, :]
        outputs.append({'top_token': int(np.argmax(logits)), 'action_token': choices[int(np.argmax(logits[choices]))],
                        'action_logits': [float(logits[i]) for i in choices]})
    print(json.dumps(outputs))


if __name__ == '__main__':
    main()

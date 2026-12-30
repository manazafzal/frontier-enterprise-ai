"""Bounded local inference, x86_64 Linux kernel seccomp network syscall denial."""

import os

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
import ctypes
import errno
import hashlib
import json
import platform
import resource
import socket
import statistics
import sys
import time
from pathlib import Path
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, __version__ as transformers_version

MODEL = "Qwen/Qwen2.5-0.5B-Instruct"
REV = "7ae557604adf67be50417f59c2c2f167def9a775"


class Filter(ctypes.Structure):
    _fields_ = [("code", ctypes.c_ushort), ("jt", ctypes.c_ubyte), ("jf", ctypes.c_ubyte), ("k", ctypes.c_uint)]


class Program(ctypes.Structure):
    _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.POINTER(Filter))]


def deny_network():
    if platform.system() != "Linux" or platform.machine() != "x86_64":
        raise RuntimeError("unsupported seccomp architecture")
    # Check architecture, then deny socket/connect/socketpair/accept/accept4/io_uring_setup.
    rows = [(0x20, 0, 0, 4), (0x15, 1, 0, 0xC000003E), (0x06, 0, 0, 0x80000000), (0x20, 0, 0, 0)]
    for syscall in (41, 42, 43, 53, 288, 425):
        rows.extend([(0x15, 0, 1, syscall), (0x06, 0, 0, 0x50000 | errno.EPERM)])
    rows.append((0x06, 0, 0, 0x7FFF0000))
    array = (Filter * len(rows))(*[Filter(*r) for r in rows])
    prog = Program(len(rows), array)
    lib = ctypes.CDLL(None, use_errno=True)
    if lib.prctl(38, 1, 0, 0, 0) != 0 or lib.syscall(317, 1, 1, ctypes.byref(prog)) != 0:
        raise OSError(ctypes.get_errno(), "cannot install seccomp")
    try:
        socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    except PermissionError:
        import threading

        results = []

        def probe():
            try:
                socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            except PermissionError:
                results.append(True)

        t = threading.Thread(target=probe)
        t.start()
        t.join()
        if results != [True]:
            raise RuntimeError("thread probe failed")
        return True
    raise RuntimeError("network socket unexpectedly permitted")


def generate(directory, tasks, results):
    torch.set_num_threads(2)
    torch.manual_seed(20261230)
    network = deny_network()
    t = time.perf_counter()
    tok = AutoTokenizer.from_pretrained(directory, local_files_only=True, trust_remote_code=False)
    model = AutoModelForCausalLM.from_pretrained(
        directory,
        local_files_only=True,
        trust_remote_code=False,
        torch_dtype=torch.bfloat16,
        attn_implementation="eager",
    ).eval()
    load_ms = (time.perf_counter() - t) * 1000
    meta = dict(
        model_id=MODEL,
        revision=REV,
        torch=torch.__version__,
        transformers=transformers_version,
        kernel_network_socket_denied=network,
        seccomp_thread_sync=True,
        load_ms=load_ms,
        threads=2,
        dtype="bfloat16",
        seed=20261230,
    )
    with Path(results).open("w") as f:
        for rec in tasks:
            messages = [{"role": "system", "content": rec["system"]}, {"role": "user", "content": rec["user"]}]
            prompt = tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
            inputs = tok(prompt, return_tensors="pt")
            t = time.perf_counter()
            with torch.inference_mode():
                ids = model.generate(
                    **inputs, do_sample=False, max_new_tokens=rec["max_tokens"], pad_token_id=tok.eos_token_id
                )
            raw = tok.decode(ids[0, inputs.input_ids.shape[1] :], skip_special_tokens=True)
            ms = (time.perf_counter() - t) * 1000
            record = dict(
                id=rec["id"],
                run_id="release-v4-offline",
                raw=raw,
                latency_ms=ms,
                exact_prompt=prompt,
                prompt_hash=hashlib.sha256(prompt.encode()).hexdigest(),
                output_tokens=ids[0, inputs.input_ids.shape[1] :].tolist(),
                **meta
            )
            f.write(json.dumps(record) + "\n")
            f.flush()
            os.fsync(f.fileno())
    print(
        json.dumps(
            {**meta, "peak_rss_kib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss, "cases": len(tasks)}
        )
    )


if __name__ == "__main__":
    generate(sys.argv[1], json.loads(Path(sys.argv[2]).read_text()), sys.argv[3])

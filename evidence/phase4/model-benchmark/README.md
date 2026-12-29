# EvalDiff: paired offline two-model evidence (Phase 4)

This is a **small retrospective model comparison**, not a production readiness result,
client outcome, compliance finding or an original Banking77 benchmark score. The comparison
uses actual local inference through two open-weight instruction-tuned language models,
not authored predictions or a managed inference service.

## Locked experiment

- Baseline: [HuggingFaceTB/SmolLM2-135M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct), exact revision `12fd25f77366fa6b3b4b768ec3050bf629380bac`.
- Candidate: [Qwen/Qwen2.5-0.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct), exact revision `7ae557604adf67be50417f59c2c2f167def9a775`.
- Both exact upstream model cards report Apache-2.0 licensing (confirmed via the model metadata API).
- CPU PyTorch float32, deterministic algorithms enabled, greedy generation, 6 new tokens maximum,
  batch size 10, 3 intra-op threads, 1 inter-op thread. No inference API, paid service, cloud GPU,
  model training or tuning. An explicit source digest covers each model file and tokenizer.
- Dataset: [Banking77 held-out test CSV](https://github.com/PolyAI-LDN/task-specific-datasets/blob/57ec275d8078af65b7731c2a98be812d844a6d6b/banking_data/test.csv), commit `57ec275d8078af65b7731c2a98be812d844a6d6b`; 3,080 source records.
  Created by the original Banking77 authors and distributed under the repository's
  [CC BY 4.0 license](https://github.com/PolyAI-LDN/task-specific-datasets/blob/57ec275d8078af65b7731c2a98be812d844a6d6b/LICENSE).
  Cite Casanueva et al., *Efficient Intent Detection with Dual Sentence Encoders*, 2020.
  Selected 10 examples per 12 source intent categories using Python random seed 20261229,
  with 80 standard cases and 40 deliberately smaller priority cases. Both slices
  contain equally many positive and negative reference labels. No development examples
  or label/model outputs guided this selection.
- **A** means escalate for security review (unrecognized payment, cash withdrawal or direct debit,
  compromised card, lost/stolen card or phone); **B** means routine support under the
  authored rule (ordinary charge, delivery, activation, pending payment). Mapping
  uses the dataset's original intent labels, not an LLM judge. The binary rubric is an
  independent adaptation of the data, not the original task, real-world fraud truth or banking advice.
- The exact system/user prompt, model-specific chat templates, per-case rendered prompt
  SHA-256, raw decoded generation, generated token IDs, class label or null, correctness,
  errors and paired counts are all recorded. Only a stripped exact uppercase A/B is a valid
  classification. Invalid/empty outputs are incorrect, not silently treated as negative.
  An incomplete binary pair requires an explicit release veto; any valid-pair-only result is diagnostic.

## Reproduce

Linux / Python 3.12 (tested on 3.12). Allow at least 3 GB disk for weights and runtime,
plus CPU memory for the 0.5B model in float32. Keep model weights outside repositories.

```bash
python -m venv .venv
source .venv/bin/activate
pip install --index-url https://download.pytorch.org/whl/cpu torch==2.6.0
pip install transformers==4.48.3 tokenizers==0.21.4 safetensors==0.5.3 numpy==2.6.0
bash fetch_inputs.sh ./phase4-inputs
HF_HOME=./phase4-inputs/cache OMP_NUM_THREADS=3 MKL_NUM_THREADS=3 \
  python run_benchmark.py --weights ./phase4-inputs \
  --dataset ./phase4-inputs/banking77-test.csv --output rerun.json --threads 3
python verify_benchmark.py results.json --dataset ./phase4-inputs/banking77-test.csv --rerun rerun.json
```

The script forces offline model/tokenizer loads. Internet is used only to fetch open
weights, runtime dependencies and source dataset. Any platform-related variation in regenerated token
IDs is reported by the verifier. Load and inference wall times are local measurements and excluded
from reproducibility equality checks. They must not be compared to a hosted HTTP warm-start time.

## Interpretation and limits

Benchmark completion does not imply release PASS. Performance must be reported with denominator
and actual retained errors, not promoted into a production claim. Public test material may have been
seen in model pretraining; this is unknown. The selected 120 cases are deliberately balanced and do
not represent prevalence or banking customers. Label mapping has not been independently adjudicated
by a bank or compliance specialist. Small slices and model sizes imply wide uncertainty; no claim
of generalization or safe financial decision-making. Use only as reproducible evaluation evidence against
a predeclared research rubric.

import { pipeline, env } from "@huggingface/transformers";
import { readFileSync, writeFileSync } from "node:fs";
const source = JSON.parse(readFileSync("../evidence/model-preregistered-rubric.json", "utf8"));
const model_id = "onnx-community/Qwen2.5-0.5B-Instruct";
const model_revision = "22942cb7d7ba4cc81bb4673549ca4d4614469b5e";
const prereg = {
  ...source,
  model_id,
  model_revision,
  comparison:
    "Same recorded preregistered source/question/rubric/prompt as SmolLM2; no prompt retuning",
};
writeFileSync("../evidence/qwen-preregistered-rubric.json", JSON.stringify(prereg, null, 2) + "\n");
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = process.cwd() + "/";
env.backends.onnx.wasm.numThreads = 2;
const gen = await pipeline("text-generation", "qwen", {
  dtype: "q4",
  device: "cpu",
  session_options: { intra_op_num_threads: 3, inter_op_num_threads: 1 },
});
const out = [];
for (const c of prereg.cases) {
  const start = Date.now();
  const result = await gen([{ role: "user", content: c.prompt }], {
    max_new_tokens: 90,
    do_sample: false,
    return_full_text: false,
  });
  const raw =
    typeof result[0].generated_text === "string"
      ? result[0].generated_text
      : JSON.stringify(result[0].generated_text);
  out.push({ id: c.id, raw, wallMs: Date.now() - start });
  console.log(
    c.id,
    JSON.parse(raw)
      .findLast((m) => m.role === "assistant")
      ?.content?.slice(0, 180),
  );
  writeFileSync("../evidence/qwen-raw-output.json", JSON.stringify(out, null, 2) + "\n");
}
console.log("DONE", out.length);

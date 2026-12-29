import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const dir = new URL("../evidence/fresh-release-gate-repeat/", import.meta.url);
const read = (name) => readFileSync(new URL(name, dir));
const json = (name) => JSON.parse(read(name));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
function subprocess(exe, args) {
  const r = spawnSync(exe, args, { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
test("repeat model outputs and checkpoints match original frozen cases and retained score", () => {
  const frozen = json("frozen-input.json"),
    raw = json("repeat-results.json");
  const original = json("retained-original-gate.json"),
    repeat = json("repeat-gate.json");
  assert.equal(
    sha(read("frozen-input.json")),
    "4a4866f2202433eccdaa60f2ee1242bf41b9c711f9e1395253028af7dce97d01",
  );
  assert.equal(
    sha(read("retained-original-gate.json")),
    "5d80c87594dab45691d139a779526337f74c564ca1dfe6a9f3991e63fe3856d5",
  );
  assert.equal(sha(read("repeat-results.json")), repeat.rawResultsSha256);
  assert.notEqual(original.rawResultsSha256, repeat.rawResultsSha256);
  assert.deepEqual(
    raw.cases.map(({ baseline, candidate, ...row }) => row),
    frozen.cases,
  );
  for (const role of ["baseline", "candidate"]) {
    const checkpoint = json("repeat-results." + role + ".checkpoint.json");
    assert.deepEqual(
      checkpoint.rows,
      raw.cases.map((row) => ({ id: row.id, output: row[role] })),
    );
  }
  assert.equal(raw.cases.length, 240);
  assert.equal(repeat.releaseDecision, "BLOCK");
  assert.equal(repeat.completePairs, 218);
  assert.equal(repeat.baselineDisposition, "REJECT COMPARATOR");
  assert.equal(repeat.candidateDisposition, "WITHHOLD");
  const { rawResultsSha256: originalDigest, ...originalGate } = original;
  const { rawResultsSha256: repeatDigest, ...repeatGate } = repeat;
  assert.notEqual(originalDigest, repeatDigest);
  assert.deepEqual(originalGate, repeatGate);
});
test("frozen repeat source archive replays exact repeated gate, no new inference", () => {
  const temp = mkdtempSync(join(tmpdir(), "gate-repeat-"));
  try {
    const names = ["frozen_selection.py", "run.py", "score.mjs"];
    const arch = fileURLToPath(new URL("frozen-source.tar.gz", dir));
    assert.equal(
      sha(read("frozen-source.tar.gz")),
      "a90323b76c58c10bf97724c4ac27dc1495a62740200d22dd267dd7f5184e91aa",
    );
    assert.deepEqual(
      subprocess("tar", ["-tzf", arch]).trim().split("\n").sort(),
      names,
    );
    assert(
      subprocess("tar", ["-tvzf", arch])
        .trim()
        .split("\n")
        .every((line) => line.startsWith("-")),
    );
    subprocess("tar", ["-xzf", arch, "-C", temp]);
    const prereg = json("preregistration.json");
    assert.equal(
      sha(read("preregistration.json")),
      "72022045f190ddbc3bf94267aa446c2b85716024897ab5a56181490d94420332",
    );
    for (const name of names)
      assert.equal(
        sha(readFileSync(join(temp, name))),
        prereg.runnerSha256[name],
      );
    for (const name of [
      "preregistration.json",
      "preregistration.sha256",
      "frozen-input.json",
    ]) {
      writeFileSync(join(temp, name), read(name));
    }
    const resume = fileURLToPath(new URL("resume-source.tar.gz", dir));
    assert.equal(
      sha(read("resume-source.tar.gz")),
      "92e52bf30e3b87c13dde4097d2b7ea646ca974eedc978649ae11aa574fbe90d6",
    );
    assert.deepEqual(subprocess("tar", ["-tzf", resume]).trim().split("\n"), [
      "resume_candidate.py",
    ]);
    assert(
      subprocess("tar", ["-tvzf", resume])
        .trim()
        .split("\n")
        .every((line) => line.startsWith("-")),
    );
    subprocess("tar", ["-xzf", resume, "-C", temp]);
    const resumeSource = join(temp, "resume_candidate.py");
    assert.equal(
      sha(readFileSync(resumeSource)),
      json("memory-recovery.json").candidateResumeSourceSha256,
    );
    subprocess("python3", [
      "-c",
      "import ast,sys; [ast.parse(open(p).read()) for p in sys.argv[1:]]",
      join(temp, "frozen_selection.py"),
      join(temp, "run.py"),
      resumeSource,
    ]);
    const scorer = join(temp, "score.mjs");
    subprocess(process.execPath, ["--check", scorer]);
    subprocess(process.execPath, [scorer, "--test"]);
    const out = join(temp, "gate.json");
    subprocess(process.execPath, [
      scorer,
      fileURLToPath(new URL("repeat-results.json", dir)),
      fileURLToPath(new URL("../apps/evaldiff.mjs", import.meta.url)),
      out,
    ]);
    assert.deepEqual(readFileSync(out), read("repeat-gate.json"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

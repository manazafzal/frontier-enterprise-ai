import { makeDocument, makeManifest, VOCAB, FIELDS } from "./facts.mjs";
/** Fictional scenario notes, authored by the assistant; not actual business or tenant facts. */
const yes = {
  appEntity: "yes",
  arranged: "yes",
  personal: "yes",
  significant: "yes",
  role: "sole",
  date: "current",
};
const text = (values) =>
  FIELDS.flatMap((k) => (VOCAB[k][values[k]] ? [VOCAB[k][values[k]]] : [])).join("\n");
export const examples = [
  ["individual-commercial-lease", 1, text(yes), yes],
  ["vendor-review", 1, text({ ...yes, role: "substantial" }), { ...yes, role: "substantial" }],
  [
    "company-only",
    1,
    text({ ...yes, personal: "no", significant: "no" }),
    { ...yes, personal: "no", significant: "no" },
  ],
  ["clerical-drafting", 1, text({ ...yes, role: "clerical" }), { ...yes, role: "clerical" }],
  ["before-commencement", 1, text({ ...yes, date: "before" }), { ...yes, date: "before" }],
  [
    "unknown-effect",
    1,
    text({ ...yes, significant: "unknown" }),
    { ...yes, significant: "unknown" },
  ],
  [
    "conflicting-coverage",
    1,
    text(yes) + "\n" + VOCAB.appEntity.no,
    { ...yes, appEntity: "unknown" },
  ],
  [
    "negated-personal-assertion",
    1,
    text({ ...yes, personal: "unknown" }) +
      "\nThe draft states “" +
      VOCAB.personal.no +
      "” but supporting evidence is missing.",
    { ...yes, personal: "unknown" },
  ],
  // Realistic paraphrases not in fixed vocabulary; safe abstention, not exact extraction success.
  [
    "paraphrased-role",
    1,
    text({ ...yes, role: "unknown" }) +
      "\nSoftware suggestions substantially shape final judgment.",
    { ...yes, role: "substantial" },
  ],
  [
    "paraphrased-data",
    1,
    text({ ...yes, personal: "unknown" }) +
      "\nThe workflow processes only corporate financial figures.",
    { ...yes, personal: "no" },
  ],
  ["duplicate-claim", 1, text(yes) + "\n" + VOCAB.personal.yes, { ...yes, personal: "unknown" }],
  [
    "company-only",
    2,
    text({ ...yes, personal: "yes", significant: "yes" }),
    { ...yes, personal: "yes", significant: "yes" },
  ],
];
export async function fixtureBundles() {
  return Promise.all(
    examples.map(async ([id, version, body, reference]) => {
      const doc = await makeDocument({ id, version, text: body });
      return { id, version, reference, ...(await makeManifest(doc)) };
    }),
  );
}

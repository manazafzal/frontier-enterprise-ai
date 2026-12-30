# Interactive AI assurance studies

[Open the portfolio](https://manazafzal.com.au/) and select a project by name. Each decision is calculated in the browser. Change an input to recalculate it, then choose **Save result** for a JSON record of inputs, revisions, and evidence. Reopening a study on the same page restores its inputs. Choose **Reset** to start again.

These modules implement small experiments with explicit boundaries. The deeper local services and separate hosted demos have their own dependencies and verification suites.

| Study | Try this | Check the result |
|---|---|---|
| [Agent Gateway](https://manazafzal.com.au/#gateway) | Select strict review, scope approval to payment only, then approve. | Only the payment posts. Repeat submissions leave the amount unchanged. This is an in-memory policy exercise with a simulated reviewer. |
| [Release Gate](https://manazafzal.com.au/#sentinel) | Switch from SmolLM2 to Qwen and change the minimum recall. | Inspect the paired counts and incorrect case IDs in the export. Both runs use saved predictions. Interactive thresholds illustrate a simplified gate. |
| [Decision Register](https://manazafzal.com.au/#chronicle) | Document a role, select an independent reviewer and change a fact. | The interface resets review after a change. Unknown facts block completion. The roles are fictional and the result has no legal effect. |
| [Incident Atlas](https://manazafzal.com.au/#atlas) | Compare a complete and an incomplete trace for the same incident. | The complete synthetic case permits controlled substitutions. The partial case withholds the repair. [Python project](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/incident-atlas) |
| [DataChronos](https://manazafzal.com.au/#chronos) | Compare a 30-day adjustment on day 15 with one on day 90. | The last-day adjustment affects one row. A separate full recalculation checks all 10,800 rows. [Python project](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/datachronos) |

## Reproduce

From the repository root with Node 22 or later, run the command below. No install, API key or model download is needed.

```sh
node --test tests/experiments.test.mjs tests/portfolio-evidence.test.mjs
```

The tests check all 64 fault configurations, thirty rolling-window corrections, approval and review logic, model outcomes, and every projected observation against the tracked source rows. [engines.mjs](engines.mjs) contains the calculation functions. [observations.mjs](observations.mjs) contains only identifiers, slices, expected labels and two recorded labels per row. Invalid generations have a null label.

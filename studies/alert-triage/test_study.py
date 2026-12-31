"""Run with python -m unittest discover -s studies/alert-triage."""
import json
import unittest
from pathlib import Path

from study import boundary, counts

HERE = Path(__file__).resolve().parent


class TrialTests(unittest.TestCase):
    def test_tie_keeps_both(self):
        y, values = [1, 0, 0], [.4, .4, .1]
        threshold = boundary(y, values)
        got = counts(y, [int(v >= threshold) for v in values])
        self.assertEqual((got["false_alarms"], got["missed"]), (1, 0))

    def test_missing_or_invalid_cannot_improve_results(self):
        for labels, scores in [([1], [.2]), ([1, 0], [.3]), ([1, 0], [1, float("nan")])]:
            with self.assertRaises(ValueError):
                boundary(labels, scores)
        with self.assertRaises(ValueError):
            counts([0, 1], [0, None])

    def test_alarm_everything(self):
        result = counts([0, 1] * 30, [1] * 60)
        self.assertEqual((result["caught"], result["correct"], result["false_alarms"]), (30, 30, 30))

    def test_recount_all_cases(self):
        dev = json.loads((HERE / "result.json").read_text())
        replay = json.loads((HERE / "replay.json").read_text())
        self.assertEqual(dev["chosen"], replay["chosen"])
        threshold = dev["chosen"]["cutoff"]
        self.assertEqual(dev["chosen"]["calibration"]["missed"], 0)
        self.assertEqual(min(t["calibration"]["false_alarms"] for t in dev["trials"]), 7)
        for data, expected in [(dev, (60, 58, 30, 2)), (replay["original"], (120, 116, 59, 3)),
                               (replay["repeat"], (240, 233, 120, 7))]:
            rows = data["rows"]
            self.assertEqual(len({r["id"] for r in rows}), expected[0])
            for row in rows:
                self.assertEqual(row["candidate"], int(row["score"] >= threshold))
            c = counts([r["truth"] for r in rows], [r["candidate"] for r in rows])
            self.assertEqual((c["n"], c["correct"], c["caught"], c["false_alarms"]), expected)

    def test_all_possible_historical_rank_cutoffs(self):
        sample = json.loads((HERE / "replay.json").read_text())
        rows = sample["original"]["rows"] + sample["repeat"]["rows"]
        candidates = {r["score"] for r in rows} | {float("inf")}
        outcomes = [counts([r["truth"] for r in rows], [int(r["score"] >= t) for r in rows])
                    for t in candidates]
        self.assertEqual(min(c["false_alarms"] for c in outcomes if c["missed"] == 0), 12)
        self.assertLess(max(c["correct"] for c in outcomes), 360)

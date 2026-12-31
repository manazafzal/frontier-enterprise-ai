"""Strict comparison checks without any service or external data."""
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

source = Path(__file__).with_name("verify-portfolio-master.py")
spec = importlib.util.spec_from_file_location("master", source)
master = importlib.util.module_from_spec(spec)
spec.loader.exec_module(master)


def raw(cases):
    return b"".join(json.dumps(row).encode() + b"\n" for row in cases)


class MasterComparison(unittest.TestCase):
    def compare(self, historical, current, count=1):
        with TemporaryDirectory() as tmp:
            current_path = Path(tmp) / "cases.jsonl"
            current_path.write_bytes(raw(current))
            result = {}
            master.compare_campaign("fixture", raw(historical), current_path, count, "id", {"elapsed"}, result)
            return result

    def test_only_declared_timing_field_can_vary(self):
        base = {"id": "a", "input": 3, "status": "PASS", "actual": 5}
        observed = self.compare([dict(base, elapsed=1)], [dict(base, elapsed=2)])
        self.assertEqual(observed["changed_case_ids"], [])
        self.assertNotEqual(observed["historical_bytes_sha256"], observed["fresh_bytes_sha256"])

    def test_changed_outcome_fails_even_with_pass_label(self):
        base = {"id": "a", "status": "PASS", "actual": 5}
        with self.assertRaisesRegex(ValueError, "comparison failed"):
            self.compare([base], [dict(base, actual=6)])

    def test_false_pass_and_matching_bad_result_fail(self):
        row = {"id": "a", "pass": False}
        with self.assertRaisesRegex(ValueError, "comparison failed"):
            self.compare([row], [row])

    def test_duplicate_id_fails(self):
        row = {"id": "a", "pass": True}
        with self.assertRaisesRegex(ValueError, "duplicate"):
            self.compare([row, row], [row, row], 2)

    def test_missing_record_fails(self):
        row = {"id": "a", "pass": True}
        with self.assertRaisesRegex(ValueError, "expected"):
            self.compare([row], [], 1)

    def test_changed_input_fails(self):
        row = {"id": "a", "pass": True, "input": ["a"]}
        with self.assertRaisesRegex(ValueError, "comparison failed"):
            self.compare([row], [dict(row, input=["b"])])


if __name__ == "__main__":
    unittest.main()

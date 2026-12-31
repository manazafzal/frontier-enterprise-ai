import copy
import tempfile
import unittest
from pathlib import Path

from failure_injectors import capacity_exhaustion, conflicting_evidence, late_data, missing_field, schema_drift
from receipt import canonical, digest, load_json, sha256_file, verify


class ContractTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "input.json").write_text('{"state":"HOLD"}')
        self.payload = {
            "version": 1, "system": "example", "case_id": "missing",
            "decision": "HOLD", "policy_version": "fixture-v1", "actor": "synthetic-test",
            "timestamp": "2026-12-31T00:00:00Z", "previous_digest": None,
            "evidence": [{"path": "input.json", "sha256": sha256_file(self.root / "input.json")}],
            "residual_risk_flags": ["no-production-validation"],
        }
        self.signature = {"mode": "UNSIGNED_CHECKSUM", "reference": None}

    def tearDown(self):
        self.tmp.cleanup()

    def receipt(self, payload=None, signature=None):
        payload = payload or self.payload
        signature = signature or self.signature
        return {"payload": payload, "signature": signature, "digest": digest(payload, signature)}

    def test_canonical_order_and_unicode(self):
        self.assertEqual(canonical({"b": "é", "a": 0}), b'{"a":0,"b":"\xc3\xa9"}')
        self.assertNotEqual(canonical("é"), canonical("e\u0301"))

    def test_invalid_values(self):
        for value in (0.1, float("nan"), 2**53, "\ud800", {"é": 1}):
            with self.subTest(value=repr(value)), self.assertRaises(ValueError):
                canonical(value)

    def test_duplicate_members(self):
        (self.root / "dup.json").write_text('{"x":1,"x":2}')
        with self.assertRaises(ValueError):
            load_json(self.root / "dup.json")

    def test_valid_chain(self):
        head = verify(self.receipt(), self.root)
        next_payload = dict(self.payload, previous_digest=head, case_id="next")
        verify(self.receipt(next_payload), self.root, head)
        with self.assertRaises(ValueError):
            verify(self.receipt(next_payload), self.root)

    def test_tampered_decision(self):
        receipt = self.receipt(copy.deepcopy(self.payload))
        receipt["payload"]["decision"] = "ALLOW"
        with self.assertRaises(ValueError):
            verify(receipt, self.root)

    def test_changed_fixture(self):
        (self.root / "input.json").write_text('{"state":"PASS"}')
        with self.assertRaises(ValueError):
            verify(self.receipt(), self.root)

    def test_fake_signature(self):
        with self.assertRaises(ValueError):
            verify(self.receipt(signature={"mode": "NATIVE_REFERENCE", "reference": "missing.json"}), self.root)

    def test_outside_path(self):
        new = dict(self.payload, evidence=[{"path": "../outside", "sha256": "a" * 64}])
        with self.assertRaises(ValueError):
            verify(self.receipt(new), self.root)

    def test_injectors(self):
        x = {"id": 1, "value": 100}
        self.assertEqual(late_data([1, 2]), [2, 1])
        self.assertEqual(missing_field(x, "value"), {"id": 1})
        self.assertEqual(schema_drift(x, "value", "other"), {"id": 1, "other": 100})
        self.assertEqual(capacity_exhaustion(2), 3)
        self.assertEqual(conflicting_evidence(x, "value", 0), [x, {"id": 1, "value": 0}])
        self.assertEqual(x["value"], 100)


if __name__ == "__main__":
    unittest.main()

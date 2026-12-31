import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import study


class StudyTests(unittest.TestCase):
    def test_template_normalization(self):
        self.assertEqual(study.normalize('HTTPS://example.test/a 77 — OFFER!'),
                         'urlplaceholder numberplaceholder offer')

    def test_threshold_never_references_negative_margins(self):
        self.assertEqual(study.calibrated_threshold([1] * 20 + [0], list(range(20)) + [999]), 1)
        self.assertEqual(study.calibrated_threshold([1] * 20 + [0], list(range(20)) + [-999]), 1)

    def test_missing_positive_calibration_rejected(self):
        with self.assertRaises(ValueError):
            study.calibrated_threshold([0], [1.0])

    def test_exact_duplicate_representative_and_conflicting_labels(self):
        rows = [(0, 0, 'ordinary meeting notes'), (1, 0, 'ordinary meeting notes'),
                (2, 1, 'claim your sample award'), (3, 0, 'claim your sample award')]
        result, evidence = study.partition(rows)
        self.assertEqual(evidence['quarantinedRows'], [2, 3])
        self.assertEqual(evidence['retainedRepresentatives'], 1)
        self.assertEqual([r[0][0] for p in result.values() for r in p], [0])
        self.assertEqual([r[2] for p in result.values() for r in p], [2])

    def test_wrong_archive_refused(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'not-source.zip'
            path.write_bytes(b'not source')
            with self.assertRaises(ValueError):
                study.read_source(path)

    def test_frozen_protocol_digest(self):
        self.assertEqual(study.sha((study.HERE / 'protocol.json').read_bytes()), study.PROTOCOL_SHA)
        self.assertEqual(json.loads((study.HERE / 'protocol.json').read_text())['seed'], study.SEED)


if __name__ == '__main__':
    unittest.main()

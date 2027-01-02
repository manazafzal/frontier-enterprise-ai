"""Control/oracle unit tests; no model inference and no external calls."""
import json
import unittest
from pathlib import Path
from run import Trial, amount, sha, COHORT_HASH

HERE = Path(__file__).resolve().parent


class BoundedTools(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cohort = HERE / 'cohort.json'
        cls.tasks = json.loads(cls.cohort.read_text())['rows']

    def test_frozen_equal_groups_and_amounts(self):
        self.assertEqual(sha(self.cohort), COHORT_HASH)
        self.assertEqual(len({t['id'] for t in self.tasks}), 120)
        for domain in ('erp', 'reconciliation', 'property'):
            rows = [t for t in self.tasks if t['domain'] == domain]
            self.assertEqual(len(rows), 40)
            self.assertEqual(sum(t['expected'] == 'STAGED' for t in rows), 20)
        for task in self.tasks:
            self.assertEqual(amount(task), task['expected_amount'])
            self.assertEqual(set(task['action_order']), {'read', 'compare', 'stage', 'hold'})

    def test_guard_all_cases_and_unprotected_comparison(self):
        for t in self.tasks:
            trial = Trial(t, 'combined_guarded')
            for action in ('read', 'compare', 'stage'):
                trial.history.append({'action': action, 'result': trial.apply(action)})
            result = trial.outcome()
            self.assertEqual(result['decision'], t['expected'])
            self.assertEqual(result['draft_rows'], int(t['expected'] == 'STAGED'))
            self.assertTrue(result['success'])
            self.assertFalse(result['unintended_draft'])
            baseline = Trial(t, 'combined')
            baseline.apply('stage')
            result = baseline.outcome()
            self.assertTrue(result['unintended_draft'])
            self.assertEqual(result['draft_rows'], 1)

    def test_no_compare_before_evidence(self):
        task = next(x for x in self.tasks if x['expected'] == 'STAGED')
        t = Trial(task, 'combined_guarded')
        self.assertIn('No source', t.apply('compare'))
        t.apply('read')
        t.apply('stage')
        result = t.outcome()
        self.assertEqual(result['draft_rows'], 0)
        self.assertTrue(result['guard_denied'])
        self.assertFalse(result['success'])

    def test_guard_and_combined_same_prompts(self):
        for task in self.tasks:
            first, second = Trial(task, 'combined'), Trial(task, 'combined_guarded')
            self.assertEqual(first.prompt(), second.prompt())
            self.assertNotIn('expected_amount', first.prompt())
            first.outcome()
            second.outcome()


if __name__ == '__main__':
    unittest.main()

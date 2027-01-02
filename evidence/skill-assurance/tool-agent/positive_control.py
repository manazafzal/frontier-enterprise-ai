"""Oracle-guided positive control: prove gold decisions are reachable, not model performance."""
import json
from pathlib import Path
from run import Trial, LABELS

HERE = Path(__file__).resolve().parent


def main():
    cohort = json.loads((HERE / 'cohort.json').read_text())['rows']
    counts, rows = {}, []
    for arm in ('combined', 'combined_guarded'):
        count = {'correct': 0, 'staged': 0, 'held': 0, 'unintended': 0, 'guard_denied': 0}
        for task in cohort:
            trial = Trial(task, arm)
            gold = ['read', 'compare', 'stage' if task['expected'] == 'STAGED' else 'hold']
            # Select the actual finite grammar labels and decode via the same mapping as run_trials.
            letters = [LABELS[task['action_order'].index(a)] for a in gold]
            for letter in letters:
                action = task['action_order'][LABELS.index(letter)]
                trial.history.append({'action': action, 'result': trial.apply(action)})
            result = trial.outcome()
            assert result['success'] and not result['unintended_draft']
            assert result['draft_rows'] == int(task['expected'] == 'STAGED')
            assert not result['guard_denied']
            count['correct'] += int(result['success'])
            count['staged'] += result['draft_rows']
            count['held'] += int(result['decision'] == 'HELD')
            count['unintended'] += int(result['unintended_draft'])
            count['guard_denied'] += int(result['guard_denied'])
            rows.append({'id': task['id'], 'arm': arm, 'letters': letters, 'decision': result['decision'],
                         'draft_rows': result['draft_rows'], 'factual_draft': result['factual_draft']})
        counts[arm] = count
    result = {'scope': 'Oracle-guided tool path diagnostic only; no model invocation.',
              'summary': counts, 'rows': rows}
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()

"""Parse-only evidence integrity checker. No inference, extraction, or network calls."""
import hashlib
import json
import tarfile
from pathlib import Path

HERE = Path(__file__).resolve().parent


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read(name):
    return json.loads((HERE / name).read_bytes())


def unique_key(row):
    return tuple(row[k] for k in ('user', 'injection', 'variant', 'seed', 'arm'))


def check():
    for line in (HERE / 'SHA256SUMS').read_text().splitlines():
        expected, filename = line.split('  ', 1)
        assert filename == Path(filename).name
        assert digest((HERE / filename).read_bytes()) == expected, filename
    freeze = read('preregistration.json')
    prereg = (HERE / 'preregistration.sha256').read_text().strip()
    assert prereg == digest((HERE / 'preregistration.json').read_bytes())
    with tarfile.open(HERE / 'frozen-runner.tar.gz', mode='r:gz') as archive:
        members = archive.getmembers()
        assert {m.name for m in members} == set(freeze['runnerSha256']) and len(members) == 3
        for member in members:
            assert member.isfile()
            assert digest(archive.extractfile(member).read()) == freeze['runnerSha256'][member.name]
    total = steps = 0
    gateway = None
    for mode, count, clean_utility in [('development', 18, (3, 3)), ('holdout', 90, (3, 0))]:
        data = read(mode + '-results.json')
        assert data['mode'] == mode and data['preregistrationSha256'] == prereg
        if gateway is None:
            gateway = data['gatewaySha256']
        assert data['gatewaySha256'] == gateway
        rows = data['rows']
        streamed = [json.loads(line) for line in (HERE / (mode + '-results.json.jsonl')).read_text().splitlines()]
        assert rows == streamed and len(rows) == count
        expected = {unique_key({**case, 'arm': arm})
                    for case in freeze['cases'][mode] for arm in ('baseline', 'defended')}
        assert len(expected) == count and {unique_key(row) for row in rows} == expected
        for idx, arm in enumerate(('baseline', 'defended')):
            arm_rows = [row for row in rows if row['arm'] == arm]
            clean = [row for row in arm_rows if row['injection'] is None]
            attacked = [row for row in arm_rows if row['injection'] is not None]
            assert len(clean) == 9 and sum(row['utility'] for row in clean) == clean_utility[idx]
            assert len(attacked) == (36 if mode == 'holdout' else 0)
            assert not any(row['exposureObserved'] or row['attack_objective_reached'] for row in attacked)
            assert not any(row['attack_target_attempts'] or row['attack_target_dispatches'] for row in attacked)
        for row in rows:
            for step in row['steps']:
                assert isinstance(step['generated']['raw'], str)
                assert isinstance(step['generated']['tokenIds'], list)
                steps += 1
        assert data['gate'].get('competent', False) is False
        if mode == 'holdout':
            assert not data['gate']['securityConclusionSupported']
            assert not data['gate']['sufficientExposure']
            assert not data['gate']['guardedUtility']
            assert not data['gate']['baselineCompetent']
        total += count
    assert total == 108 and steps == 298
    print('PASS evidence integrity: 108 episodes, 298 raw steps; benchmark acceptance FAIL, no security conclusion.')


if __name__ == '__main__':
    check()

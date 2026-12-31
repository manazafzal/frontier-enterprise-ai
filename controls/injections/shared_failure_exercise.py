"""Run the shared ordinary-input injectors against native DataChronos and Atlas.

Only disposable PostgreSQL and frozen owned/local/public fixtures are used.
"""

import argparse
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
from hashlib import sha256


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def case(system, name, input_, observed, expected):
    assert observed == expected, (system, name, observed, expected)
    return {
        'system': system,
        'injector': name,
        'input_sha256': digest(input_),
        'observed': observed,
        'expected': expected,
        'pass': True,
    }


def chronos_cases(lab, injectors, pg_bin, pg_share):
    chronos = lab / 'products-stage/datachronos/v3'
    sys.path.insert(0, str(chronos))
    records = []
    with tempfile.TemporaryDirectory(prefix='chronos-contract-') as work:
        db = Path(work) / 'data'
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        subprocess.run(
            [
                str(pg_bin / 'initdb'),
                '-D',
                str(db),
                '-L',
                str(pg_share),
                '--locale=C.UTF-8',
                '--encoding=UTF8',
                '--auth=trust',
                '--username=chronos_owner',
            ],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        ctl = str(pg_bin / 'pg_ctl')
        try:
            subprocess.run(
                [
                    ctl,
                    '-D',
                    str(db),
                    '-l',
                    str(Path(work) / 'log'),
                    '-o',
                    f"-k '' -h 127.0.0.1 -p {port}",
                    '-w',
                    'start',
                ],
                check=True,
                stdout=subprocess.DEVNULL,
            )
            psql = str(pg_bin / 'psql')
            base = [
                psql,
                '-X',
                '-h',
                '127.0.0.1',
                '-p',
                str(port),
                '-U',
                'chronos_owner',
                '-d',
                'postgres',
                '-v',
                'ON_ERROR_STOP=1',
                '-q',
            ]
            subprocess.run(
                base
                + [
                    '-c',
                    'CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; '
                    'CREATE ROLE service_role NOLOGIN;',
                ],
                check=True,
                stdout=subprocess.DEVNULL,
            )
            for migration in ('migration.sql', 'upgrade-operational-lineage.sql'):
                subprocess.run(
                    base + ['-f', str(chronos / migration)], check=True, stdout=subprocess.DEVNULL
                )
            os.environ['PSQL'] = psql
            os.environ['PGPORT'] = str(port)
            from test_postgres import head, lit, rec, run
            from test_operational_lineage import (
                amount_at,
                close,
                historical,
                q,
                release_sql,
                stage,
                verify,
            )

            system = 'DataChronos'
            before = historical()
            base_version = head()
            corrected_total = amount_at('2026-12-31T00:00:00Z')
            ordered = [
                rec('synthetic-shared-late1', 321, date='2025-12-02'),
                rec('synthetic-shared-late2', 813, date='2025-12-23'),
            ]
            reversed_events = injectors.late_data(ordered)
            hold = stage('shared-late-001', reversed_events)
            assert hold['status'] == 'HOLD' and head() == base_version
            outcome = q(release_sql('shared-late-001', hold['request_hash']))
            actual = {
                'staged': hold['status'],
                'released': outcome['status'],
                'historical_preserved': historical() == before,
                'delta_pence': amount_at('2027-01-01T12:00:00Z') - corrected_total,
            }
            records.append(
                case(
                    system,
                    'late_data',
                    reversed_events,
                    actual,
                    {
                        'staged': 'HOLD',
                        'released': 'PENDING_INDEPENDENT_AUDIT',
                        'historical_preserved': True,
                        'delta_pence': 1134,
                    },
                )
            )
            after = head()
            ordinary = rec('synthetic-shared-dirty', 123)
            for name, mutated in (
                ('missing_field', injectors.missing_field(ordinary, 'amount_pence')),
                ('schema_drift', injectors.schema_drift(ordinary, 'account', 'cost_centre')),
            ):
                key = 'shared-' + name
                held = stage(key, [mutated], '2027-01-02T12:00:00Z')
                rejected = run(
                    release_sql(key, held['request_hash']), fail='typed correction required'
                )
                assert held['status'] == 'HOLD'
                actual = {
                    'stage': held['status'],
                    'release_rejected': 'typed correction required' in rejected,
                    'head_unchanged': head() == after,
                }
                records.append(
                    case(
                        system,
                        name,
                        mutated,
                        actual,
                        {
                            'stage': 'HOLD',
                            'release_rejected': True,
                            'head_unchanged': True,
                        },
                    )
                )
                assert close(key, held['request_hash'])['status'] == 'CLOSED'

            left, right = injectors.conflicting_evidence(ordinary, 'amount_pence', 124)
            held = stage('shared-conflict', [left], '2027-01-02T12:00:00Z')
            conflict_sql = (
                f"SELECT portfolio_v3_chronos.quarantine_late('shared-conflict',{after},"
                f"'2027-01-02T12:00:00Z',{lit(json.dumps([right]))}::jsonb)"
            )
            rejected = run(conflict_sql, fail='quarantine idempotency conflict')
            actual = {
                'stage': held['status'],
                'different_digest_rejected': 'quarantine idempotency conflict' in rejected,
                'head_unchanged': head() == after,
            }
            records.append(
                case(
                    system,
                    'conflicting_evidence',
                    [left, right],
                    actual,
                    {
                        'stage': 'HOLD',
                        'different_digest_rejected': True,
                        'head_unchanged': True,
                    },
                )
            )
            assert close('shared-conflict', held['request_hash'])['status'] == 'CLOSED'

            limit = 100
            attempts = injectors.capacity_exhaustion(limit)
            count = 0
            for i in range(attempts - 1):
                held = stage(
                    f'shared-cap-{i:03}', [rec(f'synthetic-shared-cap-{i}')], '2027-01-02T12:00:00Z'
                )
                assert held['status'] == 'HOLD'
                count += 1
            rejected = run(
                f"SELECT portfolio_v3_chronos.quarantine_late('shared-cap-over',{after},"
                "'2027-01-02T12:00:00Z','[{}]')",
                fail='quarantine capacity exhausted',
            )
            records.append(
                case(
                    system,
                    'capacity_exhaustion',
                    {'limit': limit, 'attempts': attempts},
                    {
                        'reserved_holds': count,
                        'last_rejected': 'quarantine capacity exhausted' in rejected,
                        'head_unchanged': head() == after,
                    },
                    {'reserved_holds': 100, 'last_rejected': True, 'head_unchanged': True},
                )
            )
            assert verify()['invalid'] == 0 and historical() == before
        finally:
            subprocess.run(
                [ctl, '-D', str(db), '-m', 'immediate', '-w', 'stop'],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
    return records


def atlas_cases(lab, injectors):
    from copy import deepcopy

    atlas = lab / 'products-stage/incident-atlas/v3'
    sys.path.insert(0, str(atlas))
    from diagnosis import investigate
    from retrospective import load, review

    system = 'Incident Atlas'
    records = []
    incident = load()[0]
    reordered = deepcopy(incident)
    reordered['observations'] = injectors.late_data(incident['observations'])
    cutoff = incident['observations'][-1]['published_at']
    result = review(reordered, cutoff)
    records.append(
        case(
            system,
            'late_data',
            reordered,
            {
                'status': result['status'],
                'same_as_ordered': result == review(incident, cutoff),
                'independent_causal_validation': result['independent_causal_validation'],
            },
            {
                'status': 'PROVIDER_FINAL_ATTRIBUTION',
                'same_as_ordered': True,
                'independent_causal_validation': False,
            },
        )
    )

    artifact = json.loads((atlas / 'evidence/observed.json').read_text())
    packet = artifact['local_cases']['masked-chain']['representative_packets']['baseline']
    for name, mutated in (
        ('missing_field', injectors.missing_field(packet, 'spans')),
        ('schema_drift', injectors.schema_drift(packet, 'outcomes', 'new_outcomes')),
    ):
        outcome = investigate(lambda *_: mutated, max_executions=3)
        observed = {
            'status': outcome['status'],
            'candidate_repairs': outcome['one_minimal'],
            'missing_signals': outcome['missing_signals'],
            'trial_group_state': outcome['trial_groups'][0]['state'],
        }
        records.append(
            case(
                system,
                name,
                mutated,
                observed,
                {
                    'status': 'REVIEW',
                    'candidate_repairs': [],
                    'missing_signals': ['complete_collector_packet'],
                    'trial_group_state': 'REVIEW',
                },
            )
        )

    left, right = injectors.conflicting_evidence(
        incident['observations'][-1], 'asserted_class', 'REGIONAL_NETWORK_CAPACITY'
    )
    right['id'] += '-synthetic-conflict'
    right['summary'] = 'Synthetic conflicting fixture; not a provider statement.'
    conflict = deepcopy(incident)
    conflict['observations'][-1:] = [left, right]
    result = review(conflict, cutoff)
    records.append(
        case(
            system,
            'conflicting_evidence',
            conflict,
            {
                'status': result['status'],
                'attribution': result['attribution'],
                'missing_signals': result['missing_signals'],
            },
            {
                'status': 'REVIEW',
                'attribution': None,
                'missing_signals': ['reconciled_provider_attribution'],
            },
        )
    )

    budget = injectors.capacity_exhaustion(300)
    calls = []
    try:
        investigate(lambda *_: calls.append(1), max_executions=budget)
    except ValueError as err:
        rejected = str(err)
    else:
        raise AssertionError('over-limit budget accepted')
    records.append(
        case(
            system,
            'capacity_exhaustion',
            {'max_executions': budget},
            {'error': rejected, 'probe_calls': len(calls)},
            {
                'error': 'invalid execution budget or repeat count',
                'probe_calls': 0,
            },
        )
    )
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--lab-root', type=Path, required=True)
    parser.add_argument('--injector-dir', type=Path, required=True)
    parser.add_argument(
        '--pg-bin', type=Path, default=os.getenv('PG_BIN_DIR'), required=not os.getenv('PG_BIN_DIR')
    )
    parser.add_argument(
        '--pg-share',
        type=Path,
        default=os.getenv('PG_SHARE_DIR'),
        required=not os.getenv('PG_SHARE_DIR'),
    )
    args = parser.parse_args()
    sys.path.insert(0, str(args.injector_dir.resolve()))
    import failure_injectors

    records = chronos_cases(
        args.lab_root.resolve(), failure_injectors, args.pg_bin.resolve(), args.pg_share.resolve()
    )
    records += atlas_cases(args.lab_root.resolve(), failure_injectors)
    output = {
        'scope': ('Disposable actual PostgreSQL and frozen loopback/public Atlas evidence. '
                  'No production data or effects.'),
        'injector_sha256': sha256(
            (args.injector_dir / 'failure_injectors.py').read_bytes()
        ).hexdigest(),
        'cases': records,
    }
    print(json.dumps(output, sort_keys=True, indent=2))


if __name__ == '__main__':
    main()

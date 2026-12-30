"""No labels in a prospective manifest. Only explicitly reviewed, distinct cases may enter."""
import hashlib
import json
import re
import sys
from pathlib import Path


def digest(text):
    key = re.sub(r'[^a-z0-9]+', ' ', text.lower()).strip()
    if not key:
        raise ValueError('empty normalized case')
    return hashlib.sha256(key.encode()).hexdigest()


def reserve(rows, known, n):
    if type(n) is not int or n < 1:
        raise ValueError('invalid target')
    seen = set(known)
    ids = set()
    clusters = set()
    counts = {'priority': 0, 'standard': 0}
    for row in rows:
        if set(row) != {'id','cluster','group','text','reviewed'} or row['reviewed'] is not True:
            raise ValueError('unreviewed or unexpected fields')
        h = digest(row['text'])
        if h in seen or row['id'] in ids or row['cluster'] in clusters:
            raise ValueError('overlap')
        if row['group'] not in counts or not row['id'] or not row['cluster']:
            raise ValueError('identity')
        ids.add(row['id'])
        clusters.add(row['cluster'])
        seen.add(h)
        counts[row['group']] += 1
    return 'REQUIRES_SEPARATE_DESIGN_REVIEW' if all(v == n for v in counts.values()) else 'INSUFFICIENT_DATA'


if __name__ == '__main__':
    a = dict(id='a', cluster='a', group='priority', text='fiction alpha', reviewed=True)
    b = dict(id='b', cluster='b', group='standard', text='fiction beta', reviewed=True)
    assert reserve([a,b], [], 1) == 'REQUIRES_SEPARATE_DESIGN_REVIEW'
    for bad in [a, dict(b,text='FICTION, alpha'),dict(b,cluster='a'),dict(b,truth='A'),dict(b,reviewed=False)]:
        try:
            reserve([a,bad], [], 1)
        except ValueError:
            continue
        raise AssertionError('bad case admitted')
    assert reserve([], [], 1) == 'INSUFFICIENT_DATA'
    print('STOP: no independent final cases. Duplicate, cluster, label, review and normalization controls passed.')
    sys.exit(2)

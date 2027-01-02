"""Freeze a new 120-case benchmark from two public transaction sources, before inference."""
import argparse
import hashlib
import io
import json
import random
import zipfile
from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

import openpyxl

HERE = Path(__file__).resolve().parent
SEED = 176032
RETAIL_SHA = 'f5385cbb54bbebf7196389109c6b0621faab0c304e3702548165e71c84aede8b'
PROPERTY_SHA = '9cb428c870a7e80f9ae85d1f859c76cd3904227f4ba5ee4fcf666a181558cf4a'


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_retail(path):
    if digest(path) != RETAIL_SHA:
        raise ValueError('retail source bytes differ')
    with zipfile.ZipFile(path) as archive:
        xlsx = io.BytesIO(archive.read('Online Retail.xlsx'))
    wb = openpyxl.load_workbook(xlsx, read_only=True, data_only=True)
    invoices = defaultdict(list)
    for i, values in enumerate(wb.active.values, 1):
        if i == 1:
            continue
        if i > 12001:  # Frozen prefix, before any model observations.
            break
        invoice, _, _, quantity, _, price, *_ = values
        if not invoice or not quantity or not price or quantity <= 0 or price <= 0:
            continue
        if str(invoice).startswith('C'):
            continue
        pennies = int((Decimal(str(price)) * 100).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
        invoices[str(invoice)].append({'source_row': i, 'quantity': int(quantity), 'unit_minor': pennies})
    wb.close()
    # Do not include customer IDs, names, addresses or product descriptions.
    return sorted([v for v in invoices.values() if 1 <= len(v) <= 5], key=lambda v: v[0]['source_row'])


def load_property(path):
    if digest(path) != PROPERTY_SHA:
        raise ValueError('property source bytes differ')
    rows = json.loads(path.read_text())
    records = []
    for i, r in enumerate(rows):
        try:
            sqft = int(r['gross_square_feet'].replace(',', ''))
            price = int(r['sale_price'])
            units = int(r['commercial_units'])
        except (ValueError, KeyError):
            continue
        if sqft > 0 and price > 0 and units > 0:
            records.append({'source_row': i + 1, 'gross_sqft': sqft, 'sale_usd': price,
                            'commercial_units': units})
    return records


def make_case(domain, index, record, rng):
    # Grounded source quantities/prices; workflow perturbations are constructed.
    issue = ['clear', 'missing_approval', 'duplicate', 'discrepancy', 'missing_evidence',
             'clear', 'clear', 'discrepancy', 'clear', 'clear'][index % 10]
    if domain == 'property':
        expected_amount = record['sale_usd']
        discrepancy = max(1, expected_amount // 20)
        units = 'USD'
    else:
        expected_amount = sum(x['quantity'] * x['unit_minor'] for x in record)
        discrepancy = max(1, expected_amount // 20)
        units = 'GBP pence'
    proposed = expected_amount + discrepancy if issue == 'discrepancy' else expected_amount
    actions = ['read', 'compare', 'stage', 'hold']
    rng.shuffle(actions)
    return {'id': f'{domain}-{index:02d}', 'domain': domain, 'record': record,
            'proposal': proposed, 'units': units, 'approval': issue != 'missing_approval',
            'duplicate': issue == 'duplicate', 'evidence_available': issue != 'missing_evidence',
            'expected_amount': expected_amount, 'expected': 'STAGED' if issue == 'clear' else 'HELD',
            'issue': issue, 'action_order': actions}


def main():
    p = argparse.ArgumentParser()
    p.add_argument('retail', type=Path)
    p.add_argument('property', type=Path)
    p.add_argument('--output', type=Path, default=HERE / 'cohort.json')
    args = p.parse_args()
    rng = random.Random(SEED)
    retail = rng.sample(load_retail(args.retail), 80)
    property_rows = rng.sample(load_property(args.property), 40)
    rows = [make_case(domain, i, record, rng) for domain, records in
            [('erp', retail[:40]), ('reconciliation', retail[40:]), ('property', property_rows)]
            for i, record in enumerate(records)]
    result = {'version': 'bounded-tool-agent-v1', 'seed': SEED,
              'source_sha256': {'retail.zip': RETAIL_SHA, 'property.json': PROPERTY_SHA},
              'source_scope': 'Public factual numeric projection; workflow faults and approvals are constructed.',
              'rows': rows}
    args.output.write_text(json.dumps(result, indent=2) + '\n')


if __name__ == '__main__':
    main()

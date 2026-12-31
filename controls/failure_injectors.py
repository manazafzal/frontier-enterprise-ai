"""Deterministic ordinary-input failure cases for offline study adapters.

Each adapter owns semantics. A not-applicable case requires a reason; a model
or network operation is never invoked by these transformations.
"""
from copy import deepcopy


def late_data(rows):
    """Reverse a bounded input sequence without altering its facts."""
    return list(reversed(deepcopy(rows)))


def missing_field(record, field):
    result = deepcopy(record)
    del result[field]
    return result


def schema_drift(record, field, new_name):
    result = deepcopy(record)
    if new_name in result:
        raise ValueError("duplicate destination field")
    result[new_name] = result.pop(field)
    return result


def capacity_exhaustion(limit):
    if type(limit) is not int or not 0 <= limit <= 10000:
        raise ValueError("bounded nonnegative integer capacity required")
    return limit + 1


def conflicting_evidence(record, field, alternative):
    other = deepcopy(record)
    if other[field] == alternative:
        raise ValueError("alternative must conflict")
    other[field] = deepcopy(alternative)
    return [deepcopy(record), other]

"""Independent local durable transaction analogue, NOT execution of PostgreSQL migration."""

import hashlib, sqlite3, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import unittest


def append(path, event_id, qty, price):
    with sqlite3.connect(path, timeout=20, isolation_level=None) as db:
        db.execute("BEGIN IMMEDIATE")
        try:
            old = db.execute(
                "SELECT quantity,price,hash FROM events WHERE account=? AND event_id=?",
                ("A", event_id),
            ).fetchone()
            if old:
                if old[:2] != (qty, price):
                    raise ValueError("conflict")
                db.execute("COMMIT")
                return ("DUPLICATE", old[2])
            seq, balance, head = db.execute(
                "SELECT seq,balance,head FROM accounts WHERE account='A'"
            ).fetchone()
            delta = qty * price
            new_balance = balance + delta
            seq += 1
            encoded = f"ledgertrace-v1|{head}|{seq}|A|{event_id}|usage|{qty}|{price}|{delta}||{new_balance}"
            digest = hashlib.sha256(encoded.encode()).hexdigest()
            db.execute(
                "INSERT INTO events VALUES(?,?,?,?,?,?,?,?)",
                ("A", event_id, qty, price, seq, head, digest, new_balance),
            )
            db.execute(
                "UPDATE accounts SET seq=?,balance=?,head=? WHERE account='A'",
                (seq, new_balance, digest),
            )
            db.execute("COMMIT")
            return ("ACCEPTED", digest)
        except Exception:
            db.execute("ROLLBACK")
            raise


class TestLedgerSQLite(unittest.TestCase):
    def test_concurrency_and_reopen(self):
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "ledger.sqlite"
            with sqlite3.connect(path) as db:
                db.execute("PRAGMA journal_mode=WAL")
                db.execute(
                    "CREATE TABLE accounts(account TEXT PRIMARY KEY,seq INTEGER,balance INTEGER,head TEXT)"
                )
                db.execute(
                    "CREATE TABLE events(account TEXT,event_id TEXT,quantity INTEGER,price INTEGER,"
                    "seq INTEGER,previous TEXT,hash TEXT,balance INTEGER,"
                    "PRIMARY KEY(account,event_id),UNIQUE(account,seq))"
                )
                db.execute("INSERT INTO accounts VALUES('A',0,0,?)", ("0" * 64,))
            with ThreadPoolExecutor(max_workers=8) as pool:
                results = list(pool.map(lambda _: append(path, "E1", 3, 11), range(32)))
            self.assertEqual(sum(s == "ACCEPTED" for s, h in results), 1)
            self.assertEqual(len(set(h for s, h in results)), 1)
            with self.assertRaises(ValueError):
                append(path, "E1", 4, 11)
            self.assertEqual(append(path, "E1", 3, 11)[0], "DUPLICATE")
            with sqlite3.connect(path) as db:
                self.assertEqual(db.execute("SELECT seq,balance FROM accounts").fetchone(), (1, 33))
                self.assertEqual(db.execute("SELECT COUNT(*) FROM events").fetchone()[0], 1)
                self.assertEqual(
                    db.execute("SELECT head FROM accounts").fetchone()[0], results[0][1]
                )


if __name__ == "__main__":
    unittest.main()

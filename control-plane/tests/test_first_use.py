"""Several requests can be the first to use a table: none of them may fail."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from paas_control_plane import (app_revisions, audit_log, contract_registry, file_buckets, hook_store, operation_store,
                                project_access)

STORES = [app_revisions._ensure_schema, audit_log._ensure_schema, contract_registry._ensure_schema, file_buckets._ensure_schema,
          hook_store._ensure_schema, operation_store._pg_ensure_schema, project_access._ensure_schema]


class Database:
    """Refuses the first statements, as PostgreSQL does when another session creates the same table."""

    def __init__(self, *codes: str) -> None:
        self.codes, self.rolled_back, self.committed = list(codes), 0, 0

    def cursor(self):
        return self

    def execute(self, *_):
        if self.codes:
            raise RuntimeError({"C": self.codes.pop(0), "M": "refused"})

    def rollback(self):
        self.rolled_back += 1

    def commit(self):
        self.committed += 1


class FirstUseTest(unittest.TestCase):
    def test_another_session_creates_the_same_table(self):
        for ensure in STORES:
            with self.subTest(ensure.__module__):
                database = Database("23505", "42P07")
                ensure(database)
                self.assertEqual((database.rolled_back, database.committed), (2, 1))

    def test_other_errors_are_not_hidden(self):
        for codes in (["42501"], ["23505"] * 20):
            with self.assertRaises(RuntimeError):
                project_access._ensure_schema(Database(*codes))


if __name__ == "__main__":
    unittest.main()

#!/usr/bin/env python3
"""A backup must restore the same content, and never silently lose data. Needs Docker."""
import os
import io
import re
import secrets
import subprocess
import tarfile
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
IMAGE = "paas-backup:test"
RUN = f"paas-backup-test-{secrets.token_hex(3)}"
SEED = """
CREATE ROLE reader LOGIN PASSWORD 'old-reader';
CREATE TABLE notes (id serial PRIMARY KEY, body text);
INSERT INTO notes (body) SELECT 'note ' || n || ' é' FROM generate_series(1, 500) n;
GRANT SELECT ON notes TO reader;
CREATE DATABASE "second db" OWNER reader;
"""
CONTENT = "SELECT md5(string_agg(id || body, ',' ORDER BY id)) FROM notes"


def docker(*args, check=True, **kwargs):
    result = subprocess.run(["docker", *args], capture_output=True, text=kwargs.pop("text", True), **kwargs)
    if check and result.returncode:
        raise AssertionError(f"docker {' '.join(args)}\n{result.stderr}")
    return result


class BackupImage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        docker("build", "-q", "-t", IMAGE, str(ROOT / "infra/images/backup"))
        docker("network", "create", RUN)
        cls.addClassCleanup(docker, "network", "rm", RUN, check=False)
        cls.keys = docker("run", "--rm", IMAGE, "age-keygen").stdout
        cls.recipient = re.search(r"public key: (\S+)", cls.keys).group(1)
        cls.start("s3", "-v", f"{ROOT}/infra/scripts/ci/fake-s3.py:/fake-s3.py:ro", "python:3.12-alpine",
                  "python3", "/fake-s3.py", "/data", "8000")
        for server in ("source", "target"):
            cls.start(server, "-e", "POSTGRES_USER=app", "-e", f"POSTGRES_PASSWORD={server}-pw", "-e", "POSTGRES_DB=app",
                      "postgres:16-alpine")
        for server in ("source", "target"):
            for _ in range(60):
                # The first start listens on the network only once the server is ready.
                if docker("exec", f"{RUN}-{server}", "pg_isready", "-h", f"{RUN}-{server}", check=False).returncode == 0:
                    break
                time.sleep(0.5)
        cls.sql("source", SEED)
        cls.sql("source", "CREATE TABLE more (v int); INSERT INTO more VALUES (7)", "second db")

    @classmethod
    def start(cls, name, *args):
        docker("run", "-d", "--name", f"{RUN}-{name}", "--network", RUN, "-m", "256m", *args)
        cls.addClassCleanup(docker, "rm", "-fv", f"{RUN}-{name}", check=False)

    @classmethod
    def sql(cls, server, query, database="app"):
        return docker("exec", "-i", f"{RUN}-{server}", "psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-U", "app", "-d", database,
                      input=query).stdout.strip()

    def tool(self, server, *command, env=(), check=True, **kwargs):
        settings = {"PGHOST": f"{RUN}-{server}", "POSTGRES_USER": "app", "POSTGRES_PASSWORD": f"{server}-pw", **dict(env)}
        flags = [part for key, value in settings.items() for part in ("-e", f"{key}={value}")]
        return docker("run", "--rm", "-i", "--network", RUN, *flags, IMAGE, *command, check=check, **kwargs)

    def backup(self, check=True, **changes):
        env = {"BACKUP_NAME": "platform", "BACKUP_S3_ENDPOINT": f"http://{RUN}-s3:8000", "BACKUP_S3_REGION": "gra",
               "BACKUP_S3_BUCKET": "backups", "BACKUP_S3_ACCESS_KEY_ID": "key", "BACKUP_S3_SECRET_ACCESS_KEY": "secret",
               "BACKUP_AGE_RECIPIENT": self.recipient, "RCLONE_LOW_LEVEL_RETRIES": "1", **changes}
        return self.tool("source", "paas-backup", env=env, check=check)

    def stored(self):
        return docker("exec", f"{RUN}-s3", "sh", "-c", "find /data -type f 2>/dev/null | sort").stdout.split()

    def test_restores_the_same_content(self):
        sent = self.backup().stdout
        path = "/data/backups/" + re.search(r"sent (daily/platform/\S+)", sent).group(1)
        self.assertIn(path, self.stored())
        encrypted = docker("exec", f"{RUN}-s3", "cat", path, text=False).stdout
        self.assertTrue(encrypted.startswith(b"age-encryption.org/"))
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "key").write_text(self.keys)
            plain = docker("run", "--rm", "-i", "--user", "0", "-v", f"{tmp}:/keys:ro", IMAGE, "age", "--decrypt", "-i", "/keys/key",
                           input=encrypted, text=False).stdout

        # In an empty server.
        self.tool("target", "paas-restore", input=plain, text=False)
        self.assertEqual(self.sql("target", CONTENT), self.sql("source", CONTENT))
        self.assertEqual(self.sql("target", "SELECT v FROM more", "second db"), "7")
        self.assertEqual(self.sql("target", "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = 'second db'"), "reader")
        self.assertEqual(self.sql("target", "SELECT has_table_privilege('reader', 'notes', 'SELECT')"), "t")
        self.sql("target", "INSERT INTO notes (body) VALUES ('sequence works')")

        # Newer data is refused, then kept aside.
        refused = self.tool("target", "paas-restore", input=plain, text=False, check=False)
        self.assertNotEqual(refused.returncode, 0)
        self.assertIn(b"is not empty", refused.stderr)
        self.assertEqual(self.sql("target", "SELECT count(*) FROM notes"), "501")
        self.tool("target", "paas-restore", "--replace", input=plain, text=False)
        self.assertEqual(self.sql("target", CONTENT), self.sql("source", CONTENT))
        old = self.sql("target", "SELECT datname FROM pg_database WHERE datname LIKE 'before_%' ORDER BY 1").splitlines()
        self.assertEqual(len(old), 2)
        self.sql("target", f'ALTER DATABASE "{old[0]}" ALLOW_CONNECTIONS true')
        self.assertEqual(self.sql("target", "SELECT count(*) FROM notes", old[0]), "501")

        # The monthly check, on the same file.
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "key").write_text(self.keys)
            Path(tmp, "backup").write_bytes(encrypted)
            drill = subprocess.run([str(ROOT / "infra/scripts/backup/restore-drill.sh"), "platform", "--key", f"{tmp}/key",
                                    "--file", f"{tmp}/backup"], capture_output=True, text=True, env={**os.environ, "BACKUP_IMAGE": IMAGE})
        self.assertEqual(drill.returncode, 0, drill.stderr)
        self.assertIn("app: 1 tables, about 500 rows", drill.stdout)

        # A damaged file changes nothing.
        broken = self.tool("target", "paas-restore", "--replace", input=plain[: len(plain) // 2], text=False, check=False)
        self.assertNotEqual(broken.returncode, 0)
        self.assertEqual(self.sql("target", CONTENT), self.sql("source", CONTENT))

    def test_waits_for_the_network(self):
        # Kubernetes opens the network of a new pod a few seconds after its start.
        archive = io.BytesIO()
        with tarfile.open(fileobj=archive, mode="w") as tar:
            for name in ("databases.tsv", "globals.sql"):
                tar.addfile(tarfile.TarInfo(name))
            empty = b"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  globals.sql\n"
            sums = tarfile.TarInfo("SHA256SUMS")
            sums.size = len(empty)
            tar.addfile(sums, io.BytesIO(empty))
        server = "late"
        late = {"PGHOST": f"{RUN}-{server}", "POSTGRES_PASSWORD": f"{server}-pw", "BACKUP_NAME": server}
        with ThreadPoolExecutor() as pool:
            backup = pool.submit(self.backup, check=False, **late)
            restore = pool.submit(self.tool, server, "paas-restore", input=archive.getvalue(), text=False, check=False)
            time.sleep(3)
            self.start(server, "-e", "POSTGRES_USER=app", "-e", f"POSTGRES_PASSWORD={server}-pw", "postgres:16-alpine")
        self.assertEqual(backup.result().returncode, 0, backup.result().stderr)
        self.assertEqual(restore.result().returncode, 0, restore.result().stderr)

    def test_fails_rather_than_store_a_partial_backup(self):
        for change, message in (({"BACKUP_AGE_RECIPIENT": ""}, "BACKUP_AGE_RECIPIENT is missing"),
                                ({"POSTGRES_PASSWORD": "wrong"}, "authentication failed"),
                                ({"BACKUP_AGE_RECIPIENT": "age1wrong"}, "recipient"),
                                ({"BACKUP_S3_ENDPOINT": f"http://{RUN}-s3:9"}, "refused")):
            before = self.stored()
            result = self.backup(check=False, **change)
            self.assertNotEqual(result.returncode, 0, change)
            self.assertIn(message, result.stderr)
            self.assertEqual(self.stored(), before)


if __name__ == "__main__":
    unittest.main()

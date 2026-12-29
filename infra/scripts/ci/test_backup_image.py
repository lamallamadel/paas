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

    def settings(self, name):
        return {"BACKUP_NAME": name, "BACKUP_S3_ENDPOINT": f"http://{RUN}-s3:8000", "BACKUP_S3_REGION": "gra",
               "BACKUP_S3_BUCKET": "backups", "BACKUP_S3_ACCESS_KEY_ID": "key", "BACKUP_S3_SECRET_ACCESS_KEY": "secret",
               "BACKUP_AGE_RECIPIENT": self.recipient, "RCLONE_LOW_LEVEL_RETRIES": "1"}

    def backup(self, check=True, **changes):
        env = {**self.settings("platform"), **changes}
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

    def files(self, volume, *command, check=True, **kwargs):
        """Runs as the apps do, with the volume at the place given by the backup job."""
        env = {**self.settings("project-acme.api"), "HOME": "/tmp"}
        flags = [part for key, value in env.items() for part in ("-e", f"{key}={value}")]
        return docker("run", "--rm", "-i", "--network", RUN, "--user", "1001:1001", "-v", f"{RUN}-{volume}:/volumes/data", *flags,
                      IMAGE, *command, check=check, **kwargs)

    def test_restores_the_files_of_an_app(self):
        for volume in ("files", "new"):
            docker("volume", "create", f"{RUN}-{volume}")
            self.addCleanup(docker, "volume", "rm", "-f", f"{RUN}-{volume}", check=False)
            docker("run", "--rm", "--user", "0", "-v", f"{RUN}-{volume}:/v", IMAGE, "chmod", "777", "/v")
        self.files("files", "bash", "-ec", r"""cd /volumes/data
            mkdir -p 'repo/a dir' .before_old lost+found; echo hello > "repo/a dir/it's"; ln -s /etc/passwd repo/link
            echo old > .before_old/file; chmod 400 "repo/a dir/it's"
            sqlite3 app.db 'PRAGMA journal_mode=WAL; CREATE TABLE t (v); INSERT INTO t VALUES (1)'
            printf 'SQLite format 3 but not really' > repo/fixture.db""")
        # The app keeps its database open: the last rows are only in the journal.
        self.start("writer", "--user", "1001:1001", "-v", f"{RUN}-files:/volumes/data", "python:3.12-alpine", "python3", "-c",
                   "import sqlite3, time\nc = sqlite3.connect('/volumes/data/app.db', isolation_level=None)\n"
                   "c.execute('PRAGMA wal_autocheckpoint=0')\nc.execute('INSERT INTO t VALUES (2)')\n"
                   "print('ready', flush=True)\ntime.sleep(600)")
        self.addCleanup(docker, "rm", "-f", f"{RUN}-writer", check=False)  # Before its volume.
        for _ in range(40):
            if "ready" in docker("logs", f"{RUN}-writer").stdout:
                break
            time.sleep(0.25)

        result = self.files("files", "paas-backup-files")
        self.assertIn("repo/fixture.db", result.stderr)  # Copied as it is, and said so.
        path = "/data/backups/" + re.search(r"sent (daily/project-acme.api/\S+)", result.stdout).group(1)
        encrypted = docker("exec", f"{RUN}-s3", "cat", path, text=False).stdout
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "key").write_text(self.keys)
            Path(tmp, "backup").write_bytes(encrypted)
            plain = docker("run", "--rm", "-i", "--user", "0", "-v", f"{tmp}:/keys:ro", IMAGE, "age", "--decrypt", "-i", "/keys/key",
                           input=encrypted, text=False).stdout
            drill = subprocess.run([str(ROOT / "infra/scripts/backup/restore-drill.sh"), "project-acme.api", "--key", f"{tmp}/key",
                                    "--file", f"{tmp}/backup"], capture_output=True, text=True, env={**os.environ, "BACKUP_IMAGE": IMAGE})
        self.assertEqual(drill.returncode, 0, drill.stderr)
        self.assertIn("data: 3 files, 1 databases", drill.stdout)

        look = r"""cd /volumes/data; cat "repo/a dir/it's"; stat -c %a "repo/a dir/it's"; readlink repo/link
            sqlite3 app.db 'SELECT group_concat(v) FROM t'; ls -d .before* .restore* 2>/dev/null | wc -l"""
        self.files("new", "paas-restore-files", input=plain, text=False)
        self.assertEqual(self.files("new", "bash", "-c", look).stdout.split(), ["hello", "400", "/etc/passwd", "1,2", "0"])

        # Newer files are refused, then kept aside.
        self.files("new", "sqlite3", "/volumes/data/app.db", "INSERT INTO t VALUES (3)")
        refused = self.files("new", "paas-restore-files", input=plain, text=False, check=False)
        self.assertNotEqual(refused.returncode, 0)
        self.assertIn(b"is not empty", refused.stderr)
        for damaged in (plain[: len(plain) // 2], plain[:-10240]):
            broken = self.files("new", "paas-restore-files", "--replace", input=damaged, text=False, check=False)
            self.assertNotEqual(broken.returncode, 0)
        self.assertEqual(self.files("new", "bash", "-c", look).stdout.split(), ["hello", "400", "/etc/passwd", "1,2,3", "0"])
        self.files("new", "paas-restore-files", "--replace", input=plain, text=False)
        self.assertEqual(self.files("new", "bash", "-c", look).stdout.split(), ["hello", "400", "/etc/passwd", "1,2", "1"])
        kept = self.files("new", "bash", "-c", "sqlite3 /volumes/data/.before_*/app.db 'SELECT group_concat(v) FROM t'")
        self.assertEqual(kept.stdout.strip(), "1,2,3")

        # A database that cannot be read is not a success.
        before = self.stored()
        self.files("files", "bash", "-c", "mkdir /volumes/data/closed && chmod 0 /volumes/data/closed")
        self.assertNotEqual(self.files("files", "paas-backup-files", check=False).returncode, 0)
        self.assertEqual(self.stored(), before)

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

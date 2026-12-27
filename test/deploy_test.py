import importlib.util
import json
from pathlib import Path
import sqlite3
import stat
import tarfile
import tempfile
import unittest
from datetime import datetime, timezone
from unittest.mock import patch


script = Path(__file__).resolve().parents[1] / "deploy" / "apply-release.py"
spec = importlib.util.spec_from_file_location("release", script)
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)

backup_script = Path(__file__).resolve().parents[1] / "deploy" / "backup-user-data.py"
backup_spec = importlib.util.spec_from_file_location("backup_user_data", backup_script)
backup = importlib.util.module_from_spec(backup_spec)
backup_spec.loader.exec_module(backup)


def build(root, version):
    dist = root / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "build.json").write_text(json.dumps({"build": version}))
    (dist / "index.html").write_text(f'<script src="/beta/assets/{version}.js"></script>')
    (dist / "assets" / f"{version}.js").write_text(version)


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.app = self.root / "app"
        build(self.app, "old")
        self.stage = self.root / "stage"
        build(self.stage, "new")
        self.release_id = "20261212T220000Z"

    def deploy(self, rollback=None):
        with patch.object(release, "run") as run:
            release.frontend(self.app, self.stage, self.release_id, "backend", 4174, rollback)
            self.assertTrue(all(call.args[0] == "chown" for call in run.call_args_list))

    @patch.object(release, "probe")
    def test_frontend_rollback_preserves_both_asset_sets(self, probe):
        self.deploy()
        history = self.app / "frontend-backups"
        backup = history / self.release_id
        self.assertEqual(stat.S_IMODE(history.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE(backup.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE((backup / "backend.sha256").stat().st_mode), 0o600)
        previous = self.release_id
        self.release_id = "20261212T220100Z"
        self.assertEqual(release.manifest(self.app / "dist")["build"], "new")
        self.assertTrue((self.app / "dist/assets/old.js").exists())
        self.deploy(previous)
        self.assertEqual(release.manifest(self.app / "dist")["build"], "old")
        self.assertTrue((self.app / "dist/assets/new.js").exists())

    @patch.object(release, "probe")
    def test_frontend_rollback_rejects_different_backend(self, probe):
        self.deploy()
        with patch.object(release, "run") as run:
            with self.assertRaisesRegex(ValueError, "different backend"):
                release.frontend(self.app, self.stage, "20261212T220100Z", "other-backend", 4174, self.release_id)
            assert not run.called
        self.assertEqual(release.manifest(self.app / "dist")["build"], "new")

    def test_restrict_sets_private_mode(self):
        path = self.root / "secret"
        path.write_text("x")
        path.chmod(0o644)
        release.restrict(path, 0o600)
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)

    @patch.object(release, "probe", side_effect=ValueError("probe failed"))
    def test_failed_probe_restores_original_directory(self, probe):
        with self.assertRaisesRegex(ValueError, "probe failed"):
            self.deploy()
        self.assertEqual(release.manifest(self.app / "dist")["build"], "old")

    def test_missing_entry_asset_rejected_before_switch(self):
        (self.stage / "dist/assets/new.js").unlink()
        with self.assertRaisesRegex(ValueError, "Incomplete HTML"):
            self.deploy()
        self.assertEqual(release.manifest(self.app / "dist")["build"], "old")

    def test_failed_server_start_restores_code_and_database(self):
        runtime = self.stage / "runtime"
        runtime.mkdir()
        for root, name in [(self.app, "old"), (runtime, "new")]:
            (root / "server.mjs").write_text(name)
            for package in ["package.json", "package-lock.json"]:
                (root / package).write_text("{}")
        (self.app / "node_modules").mkdir()
        (self.app / "data").mkdir()
        db = self.app / "data/packets.sqlite"
        db.write_text("before")
        storage = self.stage / "storage.conf"
        storage.write_text("unchanged")
        real_run = release.run

        def fake_run(*args, **kwargs):
            if args[0] == "cp":
                real_run(*args)
            elif args[0] == "install":
                release.shutil.copy2(args[-2], args[-1])

        def probe(port, version, dist, timeout):
            if version == "new":
                db.write_text("after")
                raise ValueError("start failed")

        (self.stage / "rollback-vps.sh").touch()
        with patch.object(release, "run", fake_run), patch.object(release, "probe", probe):
            with self.assertRaisesRegex(ValueError, "start failed"):
                release.full(self.app, self.stage, self.release_id, "fake", 4174, storage, self.root / "rollback")
        self.assertEqual(db.read_text(), "before")
        self.assertEqual((self.app / "server.mjs").read_text(), "old")
        self.assertEqual(release.manifest(self.app / "dist")["build"], "old")
        self.assertEqual((self.app / "backups" / (self.release_id + ".failed-data") / db.name).read_text(), "after")


class BackupTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.app = self.root / "app"
        self.connections = []
        self.make_db(self.app / "data/node-info.sqlite", "node_info", "Popisek nodu")
        self.make_db(self.app / "data/comments.sqlite", "node_comments", "Komentář")
        self.make_db(self.app / "data/feedback.sqlite", "feedback", "Vzkaz")
        self.make_db(self.app / "data/visits.sqlite", "visits", "Návštěva")
        self.make_db(self.app / "uploads/photos.sqlite", "photos", "Popisek fotky")
        photo = self.app / "uploads/files/aa/photo.webp"
        photo.parent.mkdir(parents=True)
        photo.write_bytes(b"webp-data")
        self.backup_dir = self.app / "backups/user"
        self.backup_dir.mkdir(parents=True, mode=0o700)
        self.now = datetime(2026, 12, 27, 3, 15, tzinfo=timezone.utc).timestamp()
        (self.backup_dir / "user-20261120T031500Z.tar.gz").write_bytes(b"old")
        (self.backup_dir / "user-20261220T031500Z.tar.gz").write_bytes(b"recent")
        (self.backup_dir / "other.tar.gz").write_bytes(b"other")

    def make_db(self, path, table, value):
        path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(path)
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute(f"CREATE TABLE {table} (value TEXT)")
        connection.execute(f"INSERT INTO {table} VALUES (?)", (value,))
        connection.commit()
        self.connections.append(connection)
        return connection

    def tearDown(self):
        for connection in self.connections:
            connection.close()

    def test_user_content_backup_archives_snapshots_and_prunes_old(self):
        result = backup.backup_instance("prod", self.app, now=self.now, retention_days=31)
        archive = self.backup_dir / "user-20261227T031500Z.tar.gz"
        self.assertEqual(result["archive"], archive)
        self.assertTrue(archive.is_file())
        self.assertEqual(stat.S_IMODE(archive.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(self.backup_dir.stat().st_mode), 0o700)
        self.assertEqual(result["removed"], ["user-20261120T031500Z.tar.gz"])
        self.assertFalse((self.backup_dir / "user-20261120T031500Z.tar.gz").exists())
        self.assertTrue((self.backup_dir / "user-20261220T031500Z.tar.gz").exists())
        self.assertTrue((self.backup_dir / "other.tar.gz").exists())

        with tarfile.open(archive, "r:gz") as tar:
            names = sorted(tar.getnames())
            manifest = json.loads(tar.extractfile("backup.json").read())
            self.assertEqual(manifest["instance"], "prod")
            self.assertEqual(manifest["uploads"], 1)
            self.assertIn("uploads/files/aa/photo.webp", names)
            self.assertIn("uploads/photos.sqlite", names)
            self.assertIn("data/node-info.sqlite", names)
            self.assertIn("data/comments.sqlite", names)
            self.assertIn("data/feedback.sqlite", names)
            self.assertIn("data/visits.sqlite", names)
            self.assertFalse(any(name.endswith(("-wal", "-shm")) for name in names))
            extracted = self.root / "extracted"
            extracted.mkdir()
            for name in ("data/node-info.sqlite", "uploads/photos.sqlite"):
                tar.extract(name, extracted)
            with sqlite3.connect(extracted / "data/node-info.sqlite") as db:
                self.assertEqual(db.execute("SELECT value FROM node_info").fetchone()[0], "Popisek nodu")
            with sqlite3.connect(extracted / "uploads/photos.sqlite") as db:
                self.assertEqual(db.execute("SELECT value FROM photos").fetchone()[0], "Popisek fotky")


if __name__ == "__main__":
    unittest.main()

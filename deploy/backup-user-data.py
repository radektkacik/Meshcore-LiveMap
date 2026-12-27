#!/usr/bin/env python3
"""Weekly backup of MeshCore LiveMap user content.

Backs up photos (uploads/files + consistent uploads/photos.sqlite snapshot) and
user databases (node info, comments, feedback, visits) for each instance.
Archives are written under <APP_DIR>/backups/user/ with root-only permissions
and retained for RETENTION_DAYS days.
"""

import argparse
import calendar
import fcntl
import io
import json
import os
import re
import shutil
import sqlite3
import sys
import tarfile
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

INSTANCES = (
    ("prod", Path("/opt/meshcore-live-map")),
    ("beta", Path("/opt/meshcore-live-map-stage")),
)
USER_DATABASES = (
    "data/node-info.sqlite",
    "data/comments.sqlite",
    "data/feedback.sqlite",
    "data/visits.sqlite",
)
PHOTO_DATABASE = "uploads/photos.sqlite"
UPLOAD_SKIP_NAMES = frozenset({
    "photos.sqlite",
    "photos.sqlite-wal",
    "photos.sqlite-shm",
})
DEFAULT_RETENTION_DAYS = 31
ARCHIVE_RE = re.compile(r"^user-(\d{8}T\d{6}Z)\.tar\.gz$")


def utc_stamp(now):
    return datetime.fromtimestamp(now, timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def sqlite_snapshot(source, destination):
    """Copy a live SQLite database through the backup API and verify it."""
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    source_uri = source.resolve().as_uri() + "?mode=ro"
    src = sqlite3.connect(source_uri, uri=True, timeout=15)
    dst = sqlite3.connect(str(destination))
    try:
        src.backup(dst)
        dst.execute("PRAGMA journal_mode=DELETE")
        dst.commit()
        check = dst.execute("PRAGMA quick_check").fetchone()
        if not check or check[0] != "ok":
            raise RuntimeError(f"SQLite quick_check failed for {source.name}: {check}")
    finally:
        dst.close()
        src.close()
    for suffix in ("-wal", "-shm"):
        sidecar = Path(str(destination) + suffix)
        sidecar.unlink(missing_ok=True)


def prune_archives(backup_dir, now, retention_days):
    cutoff = now - retention_days * 86_400
    removed = []
    for path in sorted(backup_dir.iterdir()):
        match = ARCHIVE_RE.match(path.name)
        if not match or not path.is_file():
            continue
        created = calendar.timegm(time.strptime(match.group(1), "%Y%m%dT%H%M%SZ"))
        if created < cutoff:
            path.unlink()
            removed.append(path.name)
    return removed


def backup_instance(name, app_dir, *, now=None, retention_days=DEFAULT_RETENTION_DAYS, backup_root=None):
    app_dir = Path(app_dir)
    if not app_dir.is_dir():
        raise FileNotFoundError(f"Instance directory not found: {app_dir}")
    now = time.time() if now is None else float(now)
    stamp = utc_stamp(now)
    backup_dir = Path(backup_root) if backup_root else app_dir / "backups" / "user"
    backup_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(backup_dir, 0o700)
    archive = backup_dir / f"user-{stamp}.tar.gz"
    if archive.exists():
        raise FileExistsError(f"Backup already exists: {archive}")

    partial = backup_dir / f".user-{stamp}.tar.gz.partial"
    stage = Path(tempfile.mkdtemp(prefix=f".user-backup-{stamp}-", dir=backup_dir))
    os.chmod(stage, 0o700)
    try:
        databases = []
        for relative in (*USER_DATABASES, PHOTO_DATABASE):
            source = app_dir / relative
            if not source.is_file():
                continue
            destination = stage / relative
            sqlite_snapshot(source, destination)
            os.chmod(destination, 0o600)
            databases.append(relative)

        uploads_dir = app_dir / "uploads"
        upload_files = []
        if uploads_dir.is_dir():
            for path in sorted(uploads_dir.rglob("*")):
                if not path.is_file():
                    continue
                relative = path.relative_to(app_dir)
                if len(relative.parts) == 2 and relative.parts[0] == "uploads" and relative.parts[1] in UPLOAD_SKIP_NAMES:
                    continue
                upload_files.append((path, relative))
        upload_bytes = sum(path.stat().st_size for path, _ in upload_files)

        manifest = {
            "version": 1,
            "instance": name,
            "createdAt": stamp,
            "databases": databases,
            "uploads": len(upload_files),
            "uploadBytes": upload_bytes,
        }
        manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

        with tarfile.open(partial, "w:gz", compresslevel=6) as tar:
            info = tarfile.TarInfo("backup.json")
            info.size = len(manifest_bytes)
            info.mode = 0o644
            info.mtime = int(now)
            tar.addfile(info, io.BytesIO(manifest_bytes))
            for relative_db in databases:
                tar.add(stage / relative_db, arcname=relative_db, recursive=False)
            for source, relative in upload_files:
                tar.add(source, arcname=str(relative), recursive=False)
        os.chmod(partial, 0o600)
        partial.rename(archive)
        removed = prune_archives(backup_dir, now, retention_days)
        return {
            "instance": name,
            "archive": archive,
            "bytes": archive.stat().st_size,
            "databases": databases,
            "uploads": len(upload_files),
            "uploadBytes": upload_bytes,
            "removed": removed,
        }
    finally:
        shutil.rmtree(stage, ignore_errors=True)
        partial.unlink(missing_ok=True)


def parse_targets(app_dirs):
    if app_dirs:
        targets = []
        for value in app_dirs:
            if "=" in value:
                name, path = value.split("=", 1)
            else:
                name, path = Path(value).name, value
            targets.append((name, Path(path)))
        return targets
    return list(INSTANCES)


def acquire_lock():
    path = Path("/run/lock/meshcore-user-backup.lock")
    try:
        fd = os.open(path, os.O_CREAT | os.O_RDWR, 0o600)
    except OSError:
        fd = os.open("/tmp/meshcore-user-backup.lock", os.O_CREAT | os.O_RDWR, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(fd)
        return None
    return fd


def main(argv=None):
    parser = argparse.ArgumentParser(description="Back up MeshCore LiveMap user content (photos and user databases).")
    parser.add_argument("--all", action="store_true", help="Back up both prod and beta instances")
    parser.add_argument("--app-dir", action="append", default=[], metavar="NAME=PATH", help="Back up a specific instance directory")
    parser.add_argument("--retention-days", type=int, default=DEFAULT_RETENTION_DAYS, help="Delete archives older than this many days")
    args = parser.parse_args(argv)
    if args.retention_days < 1:
        parser.error("--retention-days must be at least 1")
    if not args.all and not args.app_dir:
        parser.error("Use --all or --app-dir NAME=PATH")
    targets = parse_targets(args.app_dir if not args.all else [])
    lock_fd = acquire_lock()
    if lock_fd is None:
        print(f"{utc_stamp(time.time())} backup already running, skipping", flush=True)
        return 0
    failures = 0
    try:
        for name, app_dir in targets:
            if not app_dir.is_dir():
                print(f"{utc_stamp(time.time())} {name}: skipped (missing {app_dir})", flush=True)
                continue
            try:
                result = backup_instance(name, app_dir, retention_days=args.retention_days)
            except Exception as error:
                failures += 1
                print(f"{utc_stamp(time.time())} {name}: FAILED: {error}", file=sys.stderr, flush=True)
                continue
            removed = f", removed {len(result['removed'])} old" if result["removed"] else ""
            print(
                f"{utc_stamp(time.time())} {name}: {result['archive']} "
                f"({result['bytes']} B, {result['uploads']} files, {len(result['databases'])} DBs{removed})",
                flush=True,
            )
    finally:
        os.close(lock_fd)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

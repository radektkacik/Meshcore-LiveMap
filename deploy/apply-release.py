"""VPS-side release transaction. Run from a private staging directory under /opt."""

import ctypes
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import urllib.request


def run(*args, cwd=None):
    subprocess.run(args, cwd=cwd, check=True)


def exchange(left, right):
    # Linux RENAME_EXCHANGE keeps dist/ a directory, also for legacy backups.
    rename = ctypes.CDLL(None, use_errno=True).renameat2
    if rename(-100, os.fsencode(left), -100, os.fsencode(right), 2):
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error))


def runtime_files(root):
    return sorted([*root.glob("*.mjs"), root / "package.json", root / "package-lock.json"])


def fingerprint(root, storage):
    digest = hashlib.sha256()
    for path in [*runtime_files(root), storage]:
        digest.update(path.name.encode() + b"\0")
        digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


def manifest(dist):
    data = json.loads((dist / "build.json").read_text())
    if not data.get("build") or not (dist / "index.html").is_file():
        raise ValueError(f"Incomplete build: {dist}")
    links = re.findall(r'(?:src|href)="[^"]*?/(assets/[^"?]+)', (dist / "index.html").read_text())
    if not links or not all((dist / link).is_file() for link in links):
        raise ValueError(f"Incomplete HTML assets: {dist}")
    return data


def prepare_assets(old, new):
    # Keep two prior Vite asset sets for open tabs and lazy imports. Do not
    # recursively inherit every older generation on successive deployments.
    incoming = manifest(new)
    outgoing = manifest(old)

    def generations(dist, data):
        return data.get("assetGenerations") or [
            sorted(str(p.relative_to(dist)) for p in (dist / "assets").rglob("*") if p.is_file())
        ]

    groups = [generations(new, incoming)[0], *generations(old, outgoing)[:2]]
    for index, group in enumerate(groups):
        for name in group:
            path = Path(name)
            if not name.startswith("assets/") or ".." in path.parts:
                raise ValueError(f"Invalid asset path: {name}")
            dest = new / path
            if index and not dest.exists():
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(old / path, dest)
            if not dest.is_file():
                raise ValueError(f"Missing asset: {name}")
    incoming["assetGenerations"] = groups
    (new / "build.json").write_text(json.dumps(incoming) + "\n")
    return incoming["build"]


def probe(port, build, dist, timeout):
    deadline = time.monotonic() + timeout
    while True:
        try:
            def read(path):
                with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=3) as response:
                    return response.read()
            if json.loads(read("/api/version"))["build"] != build:
                raise ValueError("Unexpected build")
            if read("/") != (dist / "index.html").read_bytes():
                raise ValueError("Unexpected index")
            health = json.loads(read("/api/health"))
            if health["build"] != build:
                raise ValueError("Unexpected health response")
            if health["status"] != "ok":
                print("Health degraded; check MQTT and upstream cache freshness", file=sys.stderr)
            return
        except (OSError, ValueError, KeyError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.2)


def restrict(path, mode):
    os.chmod(path, mode)
    if os.geteuid() == 0:
        os.chown(path, 0, 0)


def prune(directory, pattern):
    backups = sorted(directory.glob(pattern), reverse=True)
    for path in backups[20:]:
        if path.is_dir():
            shutil.rmtree(path)
        else:
            path.unlink()


def frontend(app, stage, release, signature, port, rollback):
    history = app / "frontend-backups"
    history.mkdir(exist_ok=True)
    restrict(history, 0o700)
    old, new = app / "dist", stage / "dist"
    if rollback:
        source = history / rollback
        if (source / "backend.sha256").read_text() != signature:
            raise ValueError("Frontend was built for a different backend")
        shutil.copytree(source / "dist", new)
    build = prepare_assets(old, new)
    backup = history / release
    backup.mkdir(mode=0o700)
    restrict(backup, 0o700)
    (backup / "backend.sha256").write_text(signature)
    restrict(backup / "backend.sha256", 0o600)
    run("chown", "-R", "meshcore-map:meshcore-map", new)
    try:
        exchange(old, new)
        try:
            probe(port, build, old, 5)
            new.rename(backup / "dist")
        except BaseException:
            exchange(old, new)
            raise
    except BaseException:
        shutil.rmtree(backup)
        raise
    prune(history, "????????T??????Z")
    print(f"Frontend {build}, no restart. Rollback: --rollback-frontend {release}")


def install_files(source, app):
    for path in runtime_files(source):
        run("install", "-o", "meshcore-map", "-g", "meshcore-map", "-m", "644", path, app / path.name)


def full(app, stage, release, service, port, storage, rollback_script):
    runtime = stage / "runtime"
    for path in runtime.glob("*.mjs"):
        run("node", "--check", path)
    modules = runtime / "node_modules"
    replace_modules = any(
        (app / name).read_bytes() != (runtime / name).read_bytes()
        for name in ("package.json", "package-lock.json")
    )
    if replace_modules:
        run("npm", "ci", "--omit=dev", cwd=runtime)
        run("chown", "-R", "meshcore-map:meshcore-map", modules)
    else:
        modules.symlink_to(app / "node_modules", target_is_directory=True)
    run("node", "--input-type=module", "-e",
        'import "sharp"; import "@michaelhart/meshcore-decoder"; import "better-sqlite3";', cwd=runtime)
    old, new = app / "dist", stage / "dist"
    build = prepare_assets(old, new)
    run("chown", "-R", "meshcore-map:meshcore-map", new)
    backups = app / "backups"
    backups.mkdir(exist_ok=True)
    restrict(backups, 0o700)
    snapshot = backups / (release + ".snapshot")
    archive = backups / (release + ".tar.gz")
    if archive.exists():
        raise FileExistsError(archive)
    snapshot.mkdir(mode=0o700)
    restrict(snapshot, 0o700)
    for path in runtime_files(app):
        shutil.copy2(path, snapshot)
    shutil.copytree(old, snapshot / "dist")
    storage.parent.mkdir(parents=True, exist_ok=True)
    changed = not storage.exists() or storage.read_bytes() != (stage / "storage.conf").read_bytes()
    if changed and storage.exists():
        shutil.copy2(storage, stage / "previous-storage.conf")
    run("install", "-m", "755", stage / "rollback-vps.sh", rollback_script)
    # Check the filesystem supports atomic directory exchanges before stopping.
    for name in ("a", "b"):
        (stage / name).mkdir()
    exchange(stage / "a", stage / "b")
    swapped = installed = deps_swapped = False
    start = time.monotonic()
    try:
        run("systemctl", "stop", service)
        # All SQLite writers are in the stopped unit. Copy the entire data
        # directory, including WAL files, before allowing any writes again.
        run("cp", "-a", "--reflink=auto", app / "data", snapshot / "data")
        installed = True
        if changed:
            run("install", "-m", "644", stage / "storage.conf", storage)
            run("systemctl", "daemon-reload")
        install_files(runtime, app)
        for obsolete in {p.name for p in runtime_files(app)} - {p.name for p in runtime_files(runtime)}:
            (app / obsolete).unlink()
        if replace_modules:
            exchange(modules, app / "node_modules")
            deps_swapped = True
        exchange(old, new)
        swapped = True
        run("systemctl", "start", service)
        probe(port, build, old, 15)
    except BaseException:
        if installed:
            run("systemctl", "stop", service)
            if swapped:
                exchange(old, new)
            if deps_swapped:
                exchange(modules, app / "node_modules")
            install_files(snapshot, app)
            for added in {p.name for p in runtime_files(runtime)} - {p.name for p in runtime_files(snapshot)}:
                (app / added).unlink(missing_ok=True)
            if changed:
                previous = stage / "previous-storage.conf"
                if previous.exists():
                    shutil.copy2(previous, storage)
                else:
                    storage.unlink(missing_ok=True)
                run("systemctl", "daemon-reload")
            # Preserve the failed release's writes for recovery.
            if swapped:
                shutil.copytree(snapshot / "data", stage / "restore-data", copy_function=shutil.copy2)
                run("chown", "-R", "meshcore-map:meshcore-map", stage / "restore-data")
                exchange(stage / "restore-data", app / "data")
                (stage / "restore-data").rename(backups / (release + ".failed-data"))
        run("systemctl", "start", service)
        probe(port, manifest(old)["build"], old, 15)
        raise
    print(f"Full deployment {build}: stop to successful probe {time.monotonic() - start:.2f} s", flush=True)
    # Compression is deliberately outside the rollback transaction. Keep the
    # raw snapshot if compression fails rather than reverting a healthy service.
    partial = archive.with_suffix(".partial")
    run("tar", "-czf", partial, "-C", snapshot, *sorted(p.name for p in snapshot.iterdir()))
    restrict(partial, 0o600)
    partial.rename(archive)
    shutil.rmtree(snapshot)
    prune(backups, "????????T??????Z.tar.gz")
    print(f"Backup: {archive}")


def main(target, release, mode, rollback):
    if target not in ("prod", "beta") or mode not in ("auto", "full", "frontend", "rollback-frontend"):
        raise ValueError("Unknown target or release mode")
    for value in [release, *([rollback] if mode == "rollback-frontend" else [])]:
        if not re.fullmatch(r"\d{8}T\d{6}Z", value):
            raise ValueError("Invalid release ID")
    beta = target == "beta"
    name = "meshcore-live-map-stage" if beta else "meshcore-live-map"
    service = name + ".service"
    app = Path("/opt") / name
    stage = Path(__file__).resolve().parent
    storage = Path("/etc/systemd/system") / (service + ".d") / "storage.conf"
    port = 4174 if beta else 4173
    rollback_script = "/root/rollback-meshcore-stage.sh" if beta else "/root/rollback-meshcore.sh"
    with open(f"/run/lock/{name}-deploy.lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if app.stat().st_dev != stage.stat().st_dev:
            raise ValueError("Stage and application must share a filesystem")
        if mode == "full":
            return full(app, stage, release, service, port, storage, rollback_script)
        signature = fingerprint(app, storage) if storage.exists() else None
        if mode == "rollback-frontend":
            return frontend(app, stage, release, signature, port, rollback)
        if signature != fingerprint(stage / "runtime", stage / "storage.conf"):
            if mode == "frontend":
                raise ValueError("Backend differs; refusing frontend-only deployment")
            return full(app, stage, release, service, port, storage, rollback_script)
        frontend(app, stage, release, signature, port, None)


if __name__ == "__main__":
    main(*sys.argv[1:])

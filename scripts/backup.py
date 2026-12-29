#!/usr/bin/env python3
"""Weekly Supabase backup: dump, check, encrypt, test, then remove the plain SQL files.

Run from anywhere:  python3 scripts/backup.py
"""
import datetime
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

PROJECT_REF = "xkgsxnebzplrxxzbczrv"
PROJECT_DIR = Path(__file__).resolve().parent.parent  # this file lives in <project>/scripts
BACKUP_DIR = Path.home() / "mjtechpos-backups"        # outside the project, so Git never sees it


def fail(message):
    sys.exit(f"\nBACKUP FAILED: {message}")


def dump(target, extra, tries=3):
    command = ["npx", "--yes", "supabase", "db", "dump",
               f"--remote={PROJECT_REF}", "-f", str(target), *extra]
    for attempt in range(1, tries + 1):
        ok = subprocess.run(command, cwd=PROJECT_DIR).returncode == 0
        if ok and target.exists() and target.stat().st_size > 0:
            return
        if attempt < tries:
            print(f"\nAttempt {attempt} failed, trying again in 30 seconds...")
            time.sleep(30)
    fail(f"could not create {target.name}")


def main():
    for tool in ("npx", "zip", "unzip"):
        if not shutil.which(tool):
            fail(f"'{tool}' is not installed")

    BACKUP_DIR.mkdir(mode=0o700, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")
    archive = BACKUP_DIR / f"mjtechpos-backup-{stamp}.zip"

    # The temporary folder (with the unencrypted files) is deleted even if something fails.
    with tempfile.TemporaryDirectory(dir=BACKUP_DIR) as tmp:
        schema = Path(tmp) / "backup-schema.sql"
        data = Path(tmp) / "backup-data.sql"
        dump(schema, [])
        dump(data, ["--data-only"])

        if '"auth"."users"' not in data.read_text(errors="replace"):
            fail("the login accounts are not in the data file")

        print("\nChoose the backup password (nothing shows as you type).")
        if subprocess.run(["zip", "-e", "-j", str(archive), str(schema), str(data)]).returncode != 0:
            archive.unlink(missing_ok=True)
            fail("zip did not finish")

        print("\nEnter the password once more to test the backup.")
        if subprocess.run(["unzip", "-t", str(archive)]).returncode != 0:
            archive.unlink(missing_ok=True)
            fail("the zip did not pass the test")

    print(f"\nBackup ready: {archive}")
    print("Copy it to your other devices.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("\nBackup cancelled.")

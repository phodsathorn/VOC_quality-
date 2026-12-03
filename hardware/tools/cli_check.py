"""Shared `--check` mode helper for schematic generator and validator scripts."""
from __future__ import annotations

import difflib
from pathlib import Path
import sys
import tempfile


def write_or_check(out_dir: Path, files: dict[str, str], check: bool) -> int:
    """Write generated files to `out_dir`, or in `--check` mode render to a
    tempdir and diff byte-for-byte against the committed files in `out_dir`.
    """
    if not check:
        for name, content in files.items():
            (out_dir / name).write_text(content, encoding="utf-8")
        return 0

    mismatches = 0
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for name, content in files.items():
            tmp_file = tmp_dir / name
            tmp_file.write_text(content, encoding="utf-8")
            committed = out_dir / name
            if not committed.exists():
                print(f"[CHECK FAIL] Missing committed file: {committed}", file=sys.stderr)
                mismatches += 1
                continue
            expected_bytes = tmp_file.read_bytes()
            actual_bytes = committed.read_bytes()
            if expected_bytes != actual_bytes:
                mismatches += 1
                print(f"[CHECK FAIL] {committed} differs from generated output:", file=sys.stderr)
                diff = list(
                    difflib.unified_diff(
                        committed.read_text(encoding="utf-8").splitlines(keepends=True),
                        content.splitlines(keepends=True),
                        fromfile=f"committed/{name}",
                        tofile=f"generated/{name}",
                        n=2,
                    )
                )
                sys.stderr.writelines(diff[:60])
                if len(diff) > 60:
                    print(f"... ({len(diff) - 60} more diff lines truncated)", file=sys.stderr)
    return 1 if mismatches else 0

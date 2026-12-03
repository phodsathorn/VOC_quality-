"""Verify the Pro source read from File > File Source after import."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent
TOOLS_DIR = ROOT.parent / "tools"
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from cli_check import write_or_check  # noqa: E402


def build_report(root: Path = ROOT) -> dict:
    source = (root / "EasyEDA_Pro_source_snapshot.txt").read_text(encoding="utf-8")
    records = []
    pattern = r'(\{"type":"[^"]+"[^}]*\})\|\|([\s\S]*?)(?=\|\s*\{"type":|$)'
    for header, data in re.findall(pattern, source):
        records.append((json.loads(header), json.loads(re.sub(r"\|\s*$", "", data))))
    expected = json.loads((root / "connections.json").read_text(encoding="utf-8"))
    components = [h for h, d in records if h["type"] == "COMPONENT"]
    refs = {
        d["value"]
        for h, d in records
        if h["type"] == "ATTR" and d.get("key") == "Designator"
    }
    net_names = {
        d["value"]
        for h, d in records
        if h["type"] == "ATTR" and d.get("key") == "NET" and d.get("value")
    }
    expected_count = len(expected["parts"])
    assert expected_count > 0, "expected['parts'] must not be empty"
    assert len(components) == expected_count, (
        f"component count mismatch: snapshot={len(components)} vs expected={expected_count}"
    )
    assert refs == {p["reference"] for p in expected["parts"]}
    assert net_names == set(expected["nets"])
    return {
        "status": "source structure verified after EasyEDA Pro import",
        "components": len(components),
        "reference_designators": len(refs),
        "named_nets": len(net_names),
        "page_uuid": records[0][1]["uuid"],
        "limitations": [
            f"PCB netlist export blocked by {len(components)} unassigned footprints.",
            "Source structure verification is not electrical simulation or complete ERC.",
            "Module SKUs, harness pin order, MCU headers and footprints require selection before PCB.",
        ],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Validate snapshot and diff verification.json against committed file.",
    )
    args = parser.parse_args(argv)

    report = build_report(ROOT)
    content = json.dumps(report, indent=2)
    rc = write_or_check(ROOT, {"verification.json": content}, args.check)
    if rc == 0:
        print(content)
    return rc


if __name__ == "__main__":
    raise SystemExit(main())

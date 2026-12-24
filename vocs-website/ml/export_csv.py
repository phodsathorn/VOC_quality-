"""Read a CSV from /api/export/csv for training. A blank cell means "not known", never clean air or a pass."""
import io

import pandas as pd


def read_export_csv(source) -> pd.DataFrame:
    """source: a path or a binary file object. Skips the "# ..." lines the export puts above the header."""
    if hasattr(source, "read"):
        text = source.read().decode("utf-8-sig")
    else:
        with open(source, encoding="utf-8-sig") as f:
            text = f.read()
    lines = text.splitlines(keepends=True)
    start = 0
    while start < len(lines) and lines[start].startswith("#"):
        start += 1
    return pd.read_csv(io.StringIO("".join(lines[start:])))


def usable_rows(df: pd.DataFrame) -> pd.DataFrame:
    """Rows with a label that passed the ingest checks (files older than is_valid keep every labelled row)."""
    keep = df["label"].notna() & (df["label"].astype(str).str.strip() != "")
    if "is_valid" in df.columns:
        keep &= df["is_valid"].astype(str).str.strip().str.lower() == "true"
    print(f"Rows without a label or not marked valid, left out: {int((~keep).sum())}")
    return df[keep].copy()

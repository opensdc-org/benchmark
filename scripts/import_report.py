"""Package the dated single-thread report separately from the audited reference."""
import csv
import json
import math
import shutil
from pathlib import Path

REPORT = Path(__file__).resolve().parents[1] / "reports" / "2026-12-22"


def package_report(output, metrics, site_revision):
    meta = json.loads((REPORT / "report.json").read_text(encoding="utf-8"))
    groups = {}
    for dataset, count in meta["fields"].items():
        for bound in meta["bounds"]:
            groups[dataset, bound] = {
                "id": f'{meta["id"]}/{dataset}/{bound}',
                "protocol": {"dataset": dataset, "threads": meta["threads"], "track": "general", "alpha": float(bound)},
                "field_count": count, "entries": [],
            }
    seen = set()
    with (REPORT / "results.csv").open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            codec = row["compressor"]
            group = groups[row["dataset"], row["bound"]]
            key = (group["id"], codec)
            if key in seen or row["platform"] != meta["platform"] or row["batch"] != meta["codecs"][codec]["batch"]:
                raise ValueError(f"Unexpected report record {key}")
            seen.add(key)
            counts = {key: int(row[key]) if row[key] else None
                      for key in ("fallback_fields", "corrected_fields", "zero_change_fields")}
            if int(row["fields"]) != group["field_count"] or any(
                    n is not None and not 0 <= n <= group["field_count"] for n in counts.values()):
                raise ValueError(f"Invalid field counts for {key}")
            fallback = counts["fallback_fields"] == group["field_count"]
            values = {}
            for metric in metrics:
                if row[metric] == "∞" and fallback and metric == "psnr_db":
                    values[metric] = "∞"
                else:
                    values[metric] = float(row[metric])
                    if not math.isfinite(values[metric]):
                        raise ValueError(f"Invalid {metric} for {key}")
            group["entries"].append({
                "cohort": group["id"], "codec": codec, "display_name": meta["codecs"][codec]["name"],
                "status": "raw_fallback" if fallback else "reported", "metrics": values, **counts,
            })
    if len(seen) != len(groups) * len(meta["codecs"]):
        raise ValueError("Incomplete report")
    directory = output / "reports" / meta["id"]
    directory.mkdir(parents=True)
    for filename in ("report.json", "results.csv"):
        shutil.copyfile(REPORT / filename, directory / filename)
    board = {
        "schema_version": 1, "report": meta, "source_revision": site_revision, "metrics": metrics,
        "datasets": list(meta["fields"]), "groups": list(groups.values()),
    }
    (directory / "leaderboard.json").write_text(json.dumps(board, allow_nan=False, separators=(",", ":")), encoding="utf-8")

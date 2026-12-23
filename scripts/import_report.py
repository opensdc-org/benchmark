"""Package the dated single-thread report separately from the audited reference."""
import csv
import json
import math
import shutil
from pathlib import Path

from plot_report import plot_report

REPORT = Path(__file__).resolve().parents[1] / "reports" / "2026-12-22"


def package_report(output, reference, site_revision):
    metrics = reference["metrics"]
    shared = {"Falcons", "ZFP", "PFPL", "SPERR"}
    timings = {}
    for group in reference["groups"]:
        protocol = group["protocol"]
        if protocol["track"] != "general" or protocol["threads"] != 1:
            continue
        for entry in group["entries"]:
            if entry["codec"] not in shared or entry["status"] != "verified" or entry["cohort"] != group["id"]:
                continue
            key = (protocol["dataset"], protocol["alpha"], group["field_count"], entry["codec"])
            timings[key] = {k: entry["metrics"][k] for k in ("compress_MiB_s", "decompress_MiB_s")}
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
            peer = timings.get((row["dataset"], float(row["bound"]), group["field_count"], codec))
            if codec in shared and not peer:
                raise ValueError(f"Missing matched Xeon timing for {key}")
            group["entries"].append({
                "cohort": group["id"], "codec": codec, "display_name": meta["codecs"][codec]["name"],
                "status": "raw_fallback" if fallback else "reported", "metrics": values, "xeon": peer, **counts,
            })
    if len(seen) != len(groups) * len(meta["codecs"]):
        raise ValueError("Incomplete report")
    directory = output / "reports" / meta["id"]
    directory.mkdir(parents=True)
    for filename in ("report.json", "results.csv"):
        shutil.copyfile(REPORT / filename, directory / filename)
    board = {
        "schema_version": 1, "report": meta, "source_revision": site_revision, "metrics": metrics,
        "timing_revision": reference["benchmark_revision"],
        "datasets": list(meta["fields"]), "groups": list(groups.values()),
    }
    (directory / "leaderboard.json").write_text(json.dumps(board, allow_nan=False, separators=(",", ":")), encoding="utf-8")
    return plot_report(directory, board)

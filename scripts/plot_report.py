"""Adapt the aggregate CSV to OpenSDC-Bench's original plotting functions."""

import csv

import plot_quality_rd as quality
import plot_sdrbench as sdr
from plot_panels import CODEC_STYLES

QUALITY_COLUMNS = {
    "ssim_rd": "ssim",
    "pcc_rd": "pcc",
    "spectral_l1_rd": "spectral_l1",
    "field_acf_rd": "field_acf_delta",
}


def plot_report(directory, board):
    meta = board["report"]
    labels = {c: v["name"] for c, v in meta["codecs"].items()}
    labels.update({"SZ3": "SZ3 3.4.0", "DCTZ RR1": "DCTZ RR1", "TTHRESH v2 RR1": "TTHRESH v2 RR1"})
    codecs = [c for c in CODEC_STYLES if c in labels]
    datasets = sdr.DATASET_ORDER
    if set(codecs) != set(meta["codecs"]) or set(datasets) != set(meta["fields"]):
        raise ValueError("No plotting style or dataset layout for this report")
    bounds = [float(b) for b in meta["bounds"]]
    summary = directory.parents[1] / "sdrbench" / "summary_by_dataset.csv"
    with summary.open(newline="", encoding="utf-8") as source:
        reference = list(csv.DictReader(source))
    dtypes = {row["dataset"]: row["dtype"] for row in reference}
    # The archived maximum bit rate varies by dataset. Keep the original framing
    # and provide the uncropped counterpart for higher-rate methods.
    limits = {dataset: sdr.rd_rate_limit(dataset, (
        float(row["bits_per_value"]) for row in reference
        if row["dataset"] == dataset and float(row["alpha"]) >= sdr.RD_MIN_ALPHA
    )) for dataset in datasets}

    table, records, xeon, points = [], [], [], []
    unavailable = set()
    for group in board["groups"]:
        dataset, alpha = group["protocol"]["dataset"], group["protocol"]["alpha"]
        for entry in group["entries"]:
            codec, values = entry["codec"], entry["metrics"]
            key = dict(dataset=dataset, alpha=alpha, codec=codec)
            active = entry["status"] == "reported"
            table.append(dict(**key, ratio=values["ratio"] if active else None))
            if not active:
                unavailable.add((dataset, codec, alpha))
                continue
            records.append(dict(**key, dtype=dtypes[dataset], **values))
            if entry.get("xeon"):
                xeon.append(dict(**key, dtype=dtypes[dataset], ratio=values["ratio"], **entry["xeon"]))
            if alpha in quality.ALPHAS:
                for name, column in QUALITY_COLUMNS.items():
                    points.append(dict(**key, metric=name, bits_per_value=values["bits_per_value"],
                                       value=values[column]))

    shared = [c for c in codecs if any(r["codec"] == c for r in xeon)]
    common = dict(datasets=datasets, alphas=bounds, labels=labels, unavailable=unavailable)
    figures = sdr.render_figures(records, directory / "figures", codecs=codecs, kinds=("rd",),
                                 rd_limits=limits, **common)
    full_rd = [name for name in figures if name.endswith("_full")]
    figures = [name for name in figures if name not in full_rd]
    timings = ("throughput", "pareto", "pareto_single")
    figures.extend(sdr.render_figures(records, directory / "epyc", codecs=codecs, cpu=meta["platform"],
                                      kinds=timings, **common))
    sdr.render_figures(xeon, directory / "xeon", codecs=shared, cpu="Intel Xeon Gold 6530",
                       kinds=timings, **common)

    metrics = {name: quality.METRICS[name] for name in QUALITY_COLUMNS}
    plots, full, limits = quality.render_figures(points, directory / "figures", codecs=codecs,
                                                 metrics=metrics, labels=labels, unavailable=unavailable)
    return {"table": table, "labels": labels, "codecs": list(labels), "datasets": datasets,
            "bounds": bounds, "figures": figures + plots, "full_range_figures": full_rd,
            "quality_rd": {"metrics": {k: {"description": v["label"] + " versus bits per value."}
                                       for k, v in metrics.items()},
                           "figures": plots, "full_range_figures": full, "zoomed_bit_rates": limits}}

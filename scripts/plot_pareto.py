"""Render a selected dataset using the published Pareto points and frontier flags."""
import csv
from collections import defaultdict

from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from matplotlib.lines import Line2D


STYLES = {
    "ZFP": ("#3C4248", "s"), "PFPL": ("#FB9700", "v"), "SPERR": ("#93999F", "o"),
    "SZ3": ("#1F77B4", "^"), "Falcons": ("#D62728", "D"),
}


def plot_pareto(directory, datasets):
    groups = defaultdict(list)
    with (directory / "pareto_1e-3.csv").open(newline="", encoding="utf-8") as source:
        for row in csv.DictReader(source):
            if row["dataset"] in datasets and float(row["alpha"]) == 1e-3:
                groups[row["dataset"]].append(row)

    names = []
    for dataset, rows in groups.items():
        if "/" in dataset or "\\" in dataset:
            raise ValueError(f"Unexpected dataset name: {dataset}")
        for phase, label in (("compress", "Compression"), ("decompress", "Decompression")):
            figure = Figure(figsize=(6.4, 4.1), layout="constrained")
            FigureCanvasAgg(figure)
            ax = figure.subplots()
            frontier = []
            for index, row in enumerate(rows):
                codec = row["codec"]
                color, marker = STYLES.get(codec, (f"C{index % 10}", "o"))
                x, y = float(row[phase + "_MiB_s"]), float(row["ratio"])
                if row[phase + "_pareto"] == "True":
                    frontier.append((x, y))
                    ax.scatter(x, y, s=160, facecolors="none", edgecolors="#262626", zorder=3)
                ax.scatter(x, y, color=color, marker=marker, s=52, edgecolors="white", linewidths=.5,
                           label="SZ3.3" if codec == "SZ3" else codec, zorder=4)
            if len(frontier) > 1:
                ax.plot(*zip(*sorted(frontier)), color="#262626", linestyle="--", linewidth=1)
            handles, labels = ax.get_legend_handles_labels()
            handles.append(Line2D([], [], marker="o", color="#262626", markerfacecolor="none", linestyle="--"))
            ax.legend(handles, [*labels, "Pareto frontier"], loc="upper center", bbox_to_anchor=(.5, -.20),
                      ncol=3, frameon=False, fontsize=9)
            ax.set(title=f"{dataset} · 1E-3", xlabel=f"{label} throughput (MiB/s)", ylabel="Compression ratio (×)")
            ax.margins(x=.10, y=.12)
            ax.grid(alpha=.22)
            name = f"{dataset}_pareto_{phase}_1e-3"
            for suffix in ("png", "pdf"):
                figure.savefig(directory / "figures" / f"{name}.{suffix}", dpi=160)
            names.append(name)
    return names

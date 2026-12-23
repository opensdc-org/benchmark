"""Plot one common set of rate/quality points and CPU-specific timings."""
from collections import defaultdict

from matplotlib.figure import Figure
from matplotlib.lines import Line2D
from matplotlib.ticker import MaxNLocator

from plot_pareto import STYLES

STYLES = {**STYLES, "HPEZ": ("#168268", "P"), "MGARD-X": ("#a8437b", "X"),
          "TTHRESH v2 RR1": ("#80602d", "h"), "DCTZ RR1": ("#5f5598", "p")}
QUALITY = {
    "rd": ("psnr_db", "PSNR (dB)"),
    "ssim_rd": ("ssim", "SSIM"),
    "pcc_rd": ("pcc", "Pearson correlation"),
    "spectral_l1_rd": ("spectral_l1", "Spectral power L1 error"),
    "field_acf_rd": ("field_acf_delta", "Field autocorrelation difference"),
}
BOUNDS = [1e-2, 1e-3, 1e-4, 1e-5]


def rate_panel(ax, rows, field, label, full):
    inset = ax.inset_axes([.54, .12, .42, .34]) if field == "psnr_db" else None
    for codec, samples in rows.items():
        samples = sorted((v for v in samples if v["alpha"] >= 1e-5), key=lambda v: v["bits_per_value"])
        xs = [v["bits_per_value"] for v in samples]
        ys = [v[field] for v in samples]
        color, marker = STYLES[codec]
        if field in ("ssim", "pcc") and not full:
            end = next((i+1 for i, y in enumerate(ys) if y >= .9999), len(ys))
            xs, ys = xs[:max(end, 2)], ys[:max(end, 2)]
        ax.plot(xs, ys, color=color, marker=marker, linewidth=1.25, markersize=4)
        if inset is not None:
            inset.plot(xs, ys, color=color, marker=marker, linewidth=1, markersize=2)
    ax.set(xlabel="Bits per value", ylabel=label, xlim=(0, None))
    if field in ("spectral_l1", "field_acf_delta"):
        ax.set_yscale("log")
    if inset is not None:
        limit = ax.get_xlim()[1] * .14
        values = [v[field] for group in rows.values() for v in group
                  if v["alpha"] >= 1e-5 and v["bits_per_value"] <= limit]
        inset.set_xlim(0, limit)
        if values:
            inset.set_ylim(min(values)-3, max(values)+3)
        inset.xaxis.set_major_locator(MaxNLocator(3))
        inset.yaxis.set_major_locator(MaxNLocator(3))
        inset.tick_params(labelsize=6, pad=1)
        inset.grid(alpha=.2)


def speed_panel(ax, rows, phase, pareto):
    key = phase + "_MiB_s"
    label = ("Compression" if phase == "compress" else "Decompression") + " throughput (MiB/s)"
    if pareto:
        points = []
        for codec, samples in rows.items():
            sample = next(v for v in samples if v["alpha"] == .001)
            x, y = sample[key], sample["ratio"]
            points.append((x, y))
            color, marker = STYLES[codec]
            ax.scatter(x, y, color=color, marker=marker, s=42, edgecolors="white", linewidths=.5, zorder=3)
        frontier = sorted(p for p in points if not any(q[0] >= p[0] and q[1] >= p[1] and q != p for q in points))
        ax.plot(*zip(*frontier), color="#273c35", marker="o", markerfacecolor="none",
                markersize=11, linestyle="--", linewidth=1)
        ax.set(xlabel=label, ylabel="Compression ratio (×)")
        ax.margins(.12)
        return
    width = .82 / len(rows)
    for index, (codec, samples) in enumerate(rows.items()):
        values = {v["alpha"]: v[key] for v in samples}
        positions = [i + (index - (len(rows)-1)/2) * width for i, alpha in enumerate(BOUNDS) if alpha in values]
        ax.bar(positions, [values[b] for b in BOUNDS if b in values], width=width*.96, color=STYLES[codec][0])
    ax.set_xticks(range(4), ["1E-2", "1E-3", "1E-4", "1E-5"])
    ax.set(xlabel="Range-relative error bound", ylabel=label, ylim=(0, None))


def render(directory, grouped, labels, kind, dataset, cpu="", full=False):
    panels = list(grouped) if dataset == "datasets" else [dataset]
    both = kind == "throughput"
    wide = len(panels) > 1
    columns = len(panels) if wide else 2 if both else 1
    height = 6.8 if both and wide else 3.95 if wide else 4.6
    width = columns * (3.35 if wide else 5.3 if both else 6.6)
    fig = Figure(figsize=(width, height))
    axes = fig.subplots(2 if both and wide else 1, columns, squeeze=False)
    fig.subplots_adjust(left=.04 if wide else .09 if both else .14, right=.98,
                        bottom=.13 if wide and both else .17, top=.86 if wide else .77,
                        wspace=.41 if wide else .28, hspace=.5)
    for j, name in enumerate(panels):
        rows = grouped[name]
        for k, phase in enumerate(["compress","decompress"] if both else [kind]):
            ax = axes[k, j] if wide else axes[0, k]
            ax.set_axisbelow(True)
            ax.grid(alpha=.2)
            ax.tick_params(labelsize=8)
            if kind in QUALITY:
                rate_panel(ax, rows, *QUALITY[kind], full)
            else:
                speed_panel(ax, rows, phase, not both)
            ax.set_title(name if both or not cpu else name + " · 1E-3", fontsize=10)
    legend = [Line2D([], [], marker=STYLES[c][1], color=STYLES[c][0], linestyle="none", label=labels[c])
              for c in grouped[panels[0]]]
    if cpu and not both:
        legend.append(Line2D([], [], marker="o", color="#273c35", markerfacecolor="none",
                             linestyle="--", label="Pareto frontier"))
    fig.legend(handles=legend, loc="upper center", ncol=len(legend) if wide else 4,
               frameon=False, fontsize=8, columnspacing=1, handletextpad=.2, title=cpu or None, title_fontsize=9)
    filename = dataset + "_" + (kind if both or not cpu else "pareto_" + kind + "_1e-3")
    if full:
        filename += "_full"
    directory.mkdir(parents=True, exist_ok=True)
    for extension in ("png", "pdf"):
        fig.savefig(directory / (filename + "." + extension), dpi=150)
    fig.clear()
    return filename


def plot_report(directory, board):
    meta = board["report"]
    labels = {c: v["name"] for c, v in meta["codecs"].items()}
    labels.update({"SZ3": "SZ3 3.4.0", "DCTZ RR1": "DCTZ RR1", "TTHRESH v2 RR1": "TTHRESH v2 RR1"})
    datasets = ["NYX", "Hurricane", "Miranda", "SCALE", "CESM", "JHTDB"]
    records = {d: defaultdict(list) for d in datasets}
    xeon = {d: defaultdict(list) for d in datasets}
    table = []
    for group in board["groups"]:
        dataset, alpha = group["protocol"]["dataset"], group["protocol"]["alpha"]
        for entry in group["entries"]:
            codec = entry["codec"]
            original = entry["metrics"]
            active = entry["status"] == "reported"
            table.append(dict(dataset=dataset, alpha=alpha, codec=codec, ratio=original["ratio"] if active else None))
            if active:
                records[dataset][codec].append(dict(alpha=alpha, **original))
            if entry.get("xeon"):
                xeon[dataset][codec].append(dict(alpha=alpha, ratio=original["ratio"], **entry["xeon"]))
    figures, full = [], []
    for dataset in [*datasets, "datasets"]:
        for kind in QUALITY:
            figures.append(render(directory / "figures", records, labels, kind, dataset))
            if kind in ("ssim_rd", "pcc_rd"):
                full.append(render(directory / "figures", records, labels, kind, dataset, full=True))
        for platform, source, title in (("epyc", records, meta["platform"]), ("xeon", xeon, "Intel Xeon Gold 6530")):
            for kind in ("throughput", "compress", "decompress"):
                name = render(directory / platform, source, labels, kind, dataset, title)
                if platform == "epyc":
                    figures.append(name)
    return {"table": table, "labels": labels, "codecs": list(labels), "datasets": datasets,
            "bounds": [float(b) for b in meta["bounds"]], "figures": figures,
            "quality_rd": {"metrics": {k: {"description": label + " versus bits per value."}
                                      for k, (_, label) in QUALITY.items() if k != "rd"},
                           "figures": figures, "full_range_figures": full}}

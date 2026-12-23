# OpenSDC-Bench Website

[**Open the benchmark website**](https://opensdc-org.github.io/benchmark/) · [Benchmark code](https://github.com/opensdc-org/OpenSDC-Bench) · [Dataset guide](https://github.com/opensdc-org/OpenSDC-Bench/tree/main/datasets)

OpenSDC-Bench is the Open Scientific Data Compression Benchmark Suite. It compares compressors on scientific datasets under a common, documented protocol. Use the website to see how compressed size, throughput, and reconstruction quality vary by dataset and error bound.

## Explore the results

| Section | What you can do |
| --- | --- |
| [Leaderboard](https://opensdc-org.github.io/benchmark/#leaderboard) | Choose a dataset and error bound, then rank compressors by compression ratio, compression or decompression throughput, or reconstruction quality. Reverse the display order, export the selected ranking as CSV, or cite its benchmark revision. |
| [Results](https://opensdc-org.github.io/benchmark/#results) | View rate–distortion curves, throughput plots, and Pareto frontiers. Inspect SSIM, correlation, and spectral error. |
| [Datasets](https://opensdc-org.github.io/benchmark/#datasets) | Find data sources and see which fields and array layouts were used. |
| [Methods](https://opensdc-org.github.io/benchmark/#methods) | See how the benchmark sets error bounds, measures throughput, and aggregates results. |
| [Downloads](https://opensdc-org.github.io/benchmark/#downloads) | Download individual measurements, summary tables, quality results, and audit reports. |

The throughput selector defaults to AMD EPYC 9354. Switching to Intel Xeon Gold 6530 updates the timings for Falcons, PFPL, SPERR and ZFP. A dash indicates an unavailable timing for that version. Compression ratios and fidelity metrics use the same data on both views. The [AMD EPYC 9354 report](reports/2026-12-22/) covers nine compressors and 119 fields. It combines three measurement batches. Full raw fallback is excluded from ranks and plots. The original values are available in the CSV.

The [report adapter](scripts/plot_report.py) passes the measurements to the original [performance and PSNR plots](https://github.com/opensdc-org/OpenSDC-Bench/blob/main/scripts/plot_sdrbench.py) and [quality plots](https://github.com/opensdc-org/OpenSDC-Bench/blob/main/scripts/plot_quality_rd.py). The default PSNR plots use the original horizontal range for each dataset. Select **Full rate range** to see every plotted point from 1E-1 through 1E-5.

## Contributing

**Website changes:** [Fork this repository](https://github.com/opensdc-org/benchmark/fork) and open a pull request for changes to the interface, navigation, or documentation.

**Benchmark changes:** The [benchmark repository](https://github.com/opensdc-org/OpenSDC-Bench) contains the [native test harness](https://github.com/opensdc-org/OpenSDC-Bench/tree/main/native), the [LFCQuality analysis library](https://github.com/opensdc-org/OpenSDC-Bench/tree/main/quality), dataset documentation, and published measurements. Follow its [contribution guide](https://github.com/opensdc-org/OpenSDC-Bench/blob/main/CONTRIBUTING.md) to add a compressor, metric, dataset, or result.

## Build and preview

Use Git and Python 3.13 to reproduce the archived leaderboard aggregates. Clone both repositories side by side. This repository contains the website; the build uses published results from the separate benchmark implementation repository.

```bash
git clone https://github.com/opensdc-org/benchmark.git
git clone https://github.com/opensdc-org/OpenSDC-Bench.git
cd benchmark
python3 -m pip install -r scripts/requirements.txt
python3 scripts/assemble.py --benchmark ../OpenSDC-Bench --output _site
python3 -m http.server 8000 --directory _site --bind 127.0.0.1
```

Open [localhost:8000](http://localhost:8000/). For a subsequent build, use a new output directory or remove the generated `_site` directory first.

## Publishing

The [deployment workflow](.github/workflows/deploy.yml) regenerates the leaderboard from published benchmark data, checks the site, and deploys it to GitHub Pages. It runs on pushes to this repository's `main` branch, on demand, and every six hours to pick up benchmark updates.

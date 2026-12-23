#!/usr/bin/env python3
"""Assemble a static site using a checked-out, auditable benchmark revision."""
import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

from plot_pareto import plot_pareto

SITE = Path(__file__).resolve().parents[1]


def revision(path):
    return subprocess.run(["git", "-C", str(path), "rev-parse", "HEAD"],
                          check=True, text=True, capture_output=True).stdout.strip()


def assemble(benchmark, output):
    benchmark, output = benchmark.resolve(), output.resolve()
    if output.exists():
        raise FileExistsError(f"Output already exists: {output}")
    if not (benchmark / "scripts/build_site_data.py").is_file():
        raise FileNotFoundError("Expected an openSDC-Bench checkout")
    # Use the renderers from the same checkout that provides the reference data.
    sys.path.insert(0, str(benchmark / "scripts"))
    from import_report import package_report

    benchmark_revision = revision(benchmark)
    version = revision(SITE)[:12] + "-" + benchmark_revision[:12]
    output.mkdir(parents=True)
    try:
        for name in ("index.html", "site.css", "site.js", "leaderboard.js"):
            text = (SITE / name).read_text(encoding="utf-8")
            # A changed commit gets fresh browser assets and fresh data requests.
            text = re.sub(r"(?<=\?v=)[A-Za-z0-9._-]+", version, text)
            if name == "site.js":
                text = re.sub(r'(const (?:dataVersion|qualityVersion) = ")[^"]+(")',
                              lambda match: match[1] + version + match[2], text)
            (output / name).write_text(text, encoding="utf-8")
        subprocess.run([sys.executable, str(benchmark / "scripts/build_site_data.py"),
                        "--output", str(output / "data")], check=True)
        data = output / "data"
        ranking = data / "leaderboard.json"
        board = json.loads(ranking.read_text(encoding="utf-8"))
        # Older rankings can be reopened from GitHub only when the checked-in export matches.
        archive = benchmark / "docs/data/leaderboard.json"
        board["archived_leaderboard"] = archive.is_file() and json.loads(archive.read_text(encoding="utf-8")) == board
        board["benchmark_revision"] = benchmark_revision
        ranking.write_text(json.dumps(board, separators=(",", ":")), encoding="utf-8")

        manifest = data / "results.json"
        results = json.loads(manifest.read_text(encoding="utf-8"))
        run = results["sdrbench"] if "sdrbench" in results else results["runs"]["sdrbench"]
        run["figures"].extend(plot_pareto(data / "sdrbench", run["datasets"]))
        results["epyc"] = package_report(data, board, revision(SITE))
        manifest.write_text(json.dumps(results, separators=(",", ":")), encoding="utf-8")
        (output / ".nojekyll").touch()
    except BaseException:
        shutil.rmtree(output)
        raise
    print(f"Built {output} from benchmark {revision(benchmark)} and site {revision(SITE)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--benchmark", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    assemble(args.benchmark, args.output)

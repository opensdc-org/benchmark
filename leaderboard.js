"use strict";

(() => {
  const get = id => document.getElementById(id);
  const dataset = get("rank-dataset"), bound = get("rank-bound");
  const metricColumns = new Map(Array.from(document.querySelectorAll("button[data-rank-metric]"),
    button => [button.dataset.rankMetric, button]));
  const buttons = {
    general: get("track-general"),
    domain_specific: get("track-domain_specific"),
    particle: get("track-particle"),
  };
  const query = new URLSearchParams(window.location.search);
  const cpu = get("rank-platform");
  const useReport = !query.has("rank_revision") && query.get("platform") !== "reference";
  cpu.value = useReport && query.get("platform") !== "xeon" ? "epyc" : "xeon";
  get("rank-cpu-label").hidden = !useReport;
  const cpuName = () => cpu.value === "xeon" ? "Intel Xeon Gold 6530" : data.report.platform;
  const requestedTrack = query.get("rank_track");
  let data = null, track = Object.hasOwn(buttons, requestedTrack) ? requestedTrack : "general";
  const legacyMetrics = {compress_MB_s:"compress_MiB_s", decompress_MB_s:"decompress_MiB_s"};
  const requestedMetric = query.get("rank_metric");
  const requestedOrder = query.get("rank_order");
  let sortMetric = Object.hasOwn(legacyMetrics, requestedMetric) ? legacyMetrics[requestedMetric] : requestedMetric || "ratio";
  let sortOrder = ["asc", "desc"].includes(requestedOrder) ? requestedOrder : null;
  let historical = false;
  let initial = {dataset:query.get("rank_dataset"), bound:query.get("rank_bound")};

  function options(select, values, preferred) {
    const previous = select.value;
    select.replaceChildren(...values.map(([value, label]) => new Option(label, value)));
    select.value = values.some(([value]) => value === previous) ? previous : preferred;
  }
  function number(value, key) {
    if (value === "∞") return value;
    if (key === "ratio" && value > .9999 && value < 1) return "<1";
    if (value === null || value === undefined || !Number.isFinite(value)) return "—";
    if (value !== 0 && Math.abs(value) < 0.0001) return value.toExponential(2);
    const digits = key === "ssim" || key === "pcc" ? (value > .999999 && value < 1 ? 10 : 6) : key === "spectral_l1" || key === "field_acf_delta" ? 5 : 2;
    return new Intl.NumberFormat("en", {maximumFractionDigits: digits}).format(value);
  }
  function nameOfBound(value) { return Number(value).toExponential().toUpperCase(); }
  function cell(row, value, className) {
    const td = row.insertCell(); td.textContent = value;
    if (className) td.className = className;
    return td;
  }
  const figures = {
    ratio: "ratio", bits_per_value: "rd", compress_MiB_s: "throughput", decompress_MiB_s: "throughput",
    psnr_db: "rd", ssim: "ssim_rd", pcc: "pcc_rd", spectral_l1: "spectral_l1_rd", field_acf_delta: "field_acf_rd",
  };

  function updateLinks() {
    const url = new URL(window.location.href);
    url.searchParams.set("platform", useReport ? cpu.value : "reference");
    url.searchParams.set("rank_track", track);
    url.searchParams.set("rank_dataset", dataset.value);
    url.searchParams.set("rank_bound", bound.value);
    url.searchParams.set("rank_metric", sortMetric);
    if (sortOrder) url.searchParams.set("rank_order", sortOrder);
    else url.searchParams.delete("rank_order");
    url.hash = "leaderboard";
    get("rank-permalink").href = url.toString();
    const versionLink = get("rank-version-link");
    versionLink.hidden = !data?.archived_leaderboard && !data?.report;
    if (!versionLink.hidden) {
      const fixed = new URL(url);
      if (useReport) fixed.searchParams.set("report",data.report.id);
      else fixed.searchParams.set("rank_revision", data.benchmark_revision);
      versionLink.href = fixed.toString();
    }
    url.searchParams.set("view_dataset", dataset.value);
    url.searchParams.set("view_bound", bound.value);
    url.searchParams.set("view_figure", figures[sortMetric]);
    url.hash = "results";
    get("rank-explore-link").href = url.toString();
  }
  function updateExport(group, rows, ranks) {
    const revision = useReport ? data.report.id : data.benchmark_revision;
    const repo = "https://github.com/opensdc-org/OpenSDC-Bench/";
    const title = [track, group.protocol.dataset, nameOfBound(group.protocol.alpha) + " range-relative",
      group.protocol.threads + " CPU thread", data.metrics[sortMetric].label].join(" · ");
    const snapshot = get("rank-source");
    if (useReport) {
      get("rank-citation-text").textContent = ["OpenSDC-Bench",title,revision,"Throughput on " + cpuName()].join(" · ");
      snapshot.href = "https://github.com/opensdc-org/benchmark/tree/" + data.source_revision + "/reports/" + revision;
      snapshot.textContent = "Report data · " + revision + " ↗";
    } else {
      get("rank-citation-text").textContent = "OpenSDC-Bench. " + title + ". Benchmark revision " + revision + ".";
      snapshot.href = data.archived_leaderboard ? repo + "blob/" + revision + "/docs/data/leaderboard.json"
        : repo + "tree/" + revision + "/docs/data";
      snapshot.textContent = "Benchmark data at " + revision.slice(0, 12) + " ↗";
    }
    const columns = [...metricColumns.keys()];
    const records = [["dataset", "track", "range_relative_bound", "threads", "fields", "rank_metric", "display_order",
      "rank", "compressor", "status", ...columns, "benchmark_revision"]];
    if (useReport) records[0].push("throughput_cpu","timing_source","configuration","raw_fields","corrected_fields");
    for (const entry of rows) {
      records.push([group.protocol.dataset, track, group.protocol.alpha, group.protocol.threads, group.field_count,
        sortMetric, sortOrder, ranks.get(entry), entry.display_name || entry.codec, entry.status,
        ...columns.map(key => entry.metrics[key]), revision]);
      if (useReport) {
        const config = data.report.codecs[entry.codec];
        const source = cpu.value === "epyc" ? config.batch : entry.xeon ? data.timing_revision : "";
        records.at(-1).push(cpuName(),source,config.variant,entry.fallback_fields,entry.corrected_fields);
      }
    }
    const csv = records.map(row => row.map(value => '"' + String(value ?? "").replaceAll('"', '""') + '"').join(",")).join("\r\n") + "\r\n";
    const link = get("rank-csv");
    link.href = "data:text/csv;charset=utf-8," + encodeURIComponent(csv);
    link.download = [cpu.value, dataset.value, nameOfBound(group.protocol.alpha), sortMetric, sortOrder, revision.slice(0,12)].join("-") + ".csv";
  }
  function showEmpty(message) {
    get("report-note").hidden = true;
    get("rank-body").replaceChildren();
    get("rank-empty").hidden = false;
    get("rank-empty").textContent = message;
    get("rank-context").textContent = "No verified cohort available";
    get("rank-direction").textContent = "";
    get("rank-scroll").hidden = true;
    get("rank-scroll-hint").hidden = true;
    get("rank-explore-link").hidden = true;
    get("rank-csv").hidden = true;
    get("rank-citation").hidden = true;
    for (const select of [dataset,bound]) select.disabled = true;
    updateLinks();
  }
  function render() {
    for (const [name, button] of Object.entries(buttons)) {
      const active = name === track;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    if (!data) return;
    const groups = data.groups.filter(group => group.protocol.track === track);
    get("experiment-hardware").hidden = cpu.value !== "xeon" || historical || !groups.length;
    get("report-note").hidden = !useReport || !groups.length;
    get("report-note").textContent = cpu.value === "xeon"
      ? "Only matching versions have Intel timings. A dash indicates unavailable throughput."
      : "Throughput measurements span three batches. Full raw fallback is unranked.";
    if (!groups.length) {
      const subject = track === "particle" ? "particle compressors" : "domain-specific compressors";
      showEmpty("No verified " + subject + " have been published yet. Register an adapter and submit an auditable result to create this track.");
      initial = null;
      return;
    }
    get("rank-empty").hidden = true;
    get("rank-scroll").hidden = false;
    get("rank-scroll-hint").hidden = false;
    get("rank-explore-link").hidden = historical;
    for (const select of [dataset,bound]) select.disabled = false;
    const names = data.datasets.filter(name => groups.some(group => group.protocol.dataset === name));
    options(dataset,names.map(name => [name,name]),names.includes("NYX") ? "NYX" : names[0]);
    if (initial && names.includes(initial.dataset)) dataset.value = initial.dataset;
    const bounds = [...new Set(groups.filter(g => g.protocol.dataset === dataset.value).map(g => g.protocol.alpha))].sort((a,b) => b-a);
    const defaultBound = bounds.includes(0.001) ? "0.001" : String(bounds[0]);
    options(bound,bounds.map(value => [String(value),nameOfBound(value)]),defaultBound);
    if (initial && bounds.some(value => String(value) === initial.bound)) bound.value = initial.bound;
    let group = groups.find(g => g.protocol.dataset === dataset.value && g.protocol.alpha === Number(bound.value));
    if (!group) { showEmpty("No verified results match this selection."); return; }
    if (useReport && cpu.value === "xeon") {
      const entries = group.entries.map(entry => ({
        ...entry,
        metrics: {...entry.metrics,compress_MiB_s:null,decompress_MiB_s:null,...entry.xeon},
      }));
      group = {...group,entries};
    }
    initial = null;
    const isEligible = entry => entry.cohort === group.id && entry.status === (useReport ? "reported" : "verified");
    const available = new Set([...metricColumns.keys()].filter(key =>
      ["higher","lower"].includes(data.metrics[key]?.direction) &&
      group.entries.some(entry => isEligible(entry) && Number.isFinite(entry.metrics[key]))));
    if (!available.size) {
      showEmpty("No rankable metric is available for this cohort."); return;
    }
    if (!available.has(sortMetric)) {
      sortMetric = available.has("ratio") ? "ratio" : available.values().next().value;
      sortOrder = null;
    }
    const selected = data.metrics[sortMetric];
    sortOrder ??= selected.direction === "higher" ? "desc" : "asc";
    for (const [key, button] of metricColumns) {
      button.disabled = !available.has(key);
      if (key === sortMetric) {
        button.parentElement.setAttribute("aria-sort", sortOrder === "desc" ? "descending" : "ascending");
      } else button.parentElement.removeAttribute("aria-sort");
    }
    const valid = [], unranked = [];
    for (const entry of group.entries) {
      if (isEligible(entry) && Number.isFinite(entry.metrics[sortMetric])) valid.push(entry);
      else unranked.push(entry);
    }
    const bestFirst = selected.direction === "higher" ? "desc" : "asc";
    const sign = bestFirst === "desc" ? -1 : 1;
    valid.sort((a,b) => sign * (a.metrics[sortMetric] - b.metrics[sortMetric]) || a.codec.localeCompare(b.codec));
    const ranks = new Map();
    let rank = 0;
    valid.forEach((entry, index) => {
      if (!index || entry.metrics[sortMetric] !== valid[index - 1].metrics[sortMetric]) rank = index + 1;
      ranks.set(entry, rank);
    });
    if (sortOrder !== bestFirst) valid.sort((a, b) => ranks.get(b) - ranks.get(a) || a.codec.localeCompare(b.codec));
    const rows = [...valid, ...unranked];
    const fragment = document.createDocumentFragment();
    for (const entry of rows) {
      const row = document.createElement("tr");
      const rank = ranks.get(entry);
      if (rank !== undefined) {
        if (rank <= 3) row.className = "rank-place-" + rank;
        cell(row,String(rank),rank === 1 ? "rank-first" : "rank-number");
      } else cell(row,"—","rank-number");
      const title = cell(row,entry.display_name || entry.codec,"rank-codec");
      if (entry.source && /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(entry.source.url) && /^[a-f0-9]{40}$/.test(entry.source.commit)) {
        const link = document.createElement("a"); link.href = entry.source.url + "/commit/" + entry.source.commit;
        link.textContent = entry.display_name || entry.codec; title.replaceChildren(link);
      }
      if (useReport) {
        const config = data.report.codecs[entry.codec];
        const notes = [config.variant];
        if (entry.fallback_fields) notes.push(entry.fallback_fields + "/" + group.field_count + " raw fallback");
        if (notes.some(Boolean)) {
          const small = document.createElement("small");
          small.textContent = notes.filter(Boolean).join(" · ");
          title.append(small);
        }
      }
      const m = entry.metrics;
      for (const key of metricColumns.keys()) cell(row,number(m[key],key),key === sortMetric ? "rank-score" : "");
      fragment.append(row);
    }
    get("rank-csv").hidden = false;
    get("rank-citation").hidden = false;
    updateExport(group, rows, ranks);
    get("rank-body").replaceChildren(fragment);
    get("rank-direction").textContent = selected.label + (sortOrder === "desc" ? " · highest first" : " · lowest first");
    get("rank-context").textContent = group.protocol.dataset + " · " + nameOfBound(group.protocol.alpha) +
      " range-relative · " + group.protocol.threads + " CPU thread · " + group.field_count + " fields" +
      (historical ? " · Data revision " + data.benchmark_revision.slice(0, 12) : "");
    updateLinks();
  }
  for (const [name,button] of Object.entries(buttons)) button.addEventListener("click",() => {track=name;render();});
  for (const control of [dataset,bound]) control.addEventListener("change",render);
  for (const [key, button] of metricColumns) {
    button.addEventListener("click", () => {
      if (key === sortMetric) sortOrder = sortOrder === "asc" ? "desc" : "asc";
      else sortOrder = null;
      sortMetric = key;
      render();
    });
  }
  for (const control of [cpu,get("figure-platform")]) {
    control.addEventListener("change",() => {
      cpu.value = control.value;
      render();
    });
  }
  async function readBoard(url) {
    const response = await fetch(url, {cache: "no-cache"});
    if (!response.ok) throw new Error("leaderboard unavailable");
    const value = await response.json();
    if (value.schema_version !== 1) throw new Error("unsupported leaderboard schema");
    return value;
  }

  async function load() {
    if (useReport) {
      data = await readBoard("./data/reports/2026-12-22/leaderboard.json?v=20261222");
      if (query.has("report") && query.get("report") !== data.report.id) throw new Error("Unknown report");
      render();
      return;
    }
    const current = await readBoard("./data/leaderboard.json?v=20261110-hardware-v1");
    const revision = query.get("rank_revision");
    if (!revision || revision === current.benchmark_revision) {
      data = current;
    } else {
      historical = true;
      if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("invalid benchmark revision");
      const archived = await readBoard("https://raw.githubusercontent.com/opensdc-org/OpenSDC-Bench/" + revision + "/docs/data/leaderboard.json");
      data = {...archived, benchmark_revision: revision, archived_leaderboard: true};
    }
    render();
  }
  load().catch(() => showEmpty(query.has("rank_revision") ? "The requested ranking revision could not be loaded."
    : "Leaderboard data could not be loaded. The audited CSV files remain available in Downloads."));
})();

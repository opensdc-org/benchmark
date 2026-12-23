"use strict";

(() => {
  const get = id => document.getElementById(id);
  const dataset = get("rank-dataset");
  const metricColumns = new Map(Array.from(document.querySelectorAll("button[data-rank-metric]"),
    button => [button.dataset.rankMetric, button]));
  const platforms = new Map(Array.from(document.querySelectorAll("button[data-platform]"),
    button => [button.dataset.platform, button]));
  const tracks = {general: get("track-general"), domain_specific: get("track-domain_specific"), particle: get("track-particle")};
  const query = new URLSearchParams(window.location.search);
  const legacy = {compress_MB_s: "compress_MiB_s", decompress_MB_s: "decompress_MiB_s"};
  const figures = {
    ratio: "ratio", bits_per_value: "rd", compress_MiB_s: "throughput", decompress_MiB_s: "throughput",
    psnr_db: "rd", ssim: "ssim_rd", pcc: "pcc_rd", spectral_l1: "spectral_l1_rd", field_acf_delta: "field_acf_rd",
  };
  const reportDate = "2026-12-22";
  const requestedPlatform = query.get("platform");
  const oldRanking = query.has("rank_revision") || query.has("rank_dataset") || query.has("rank_metric");
  let platform = platforms.has(requestedPlatform) ? requestedPlatform : oldRanking ? "reference" : "report";
  let track = Object.hasOwn(tracks, query.get("rank_track")) ? query.get("rank_track") : "general";
  let bound = Number(query.get("rank_bound")) || 0.001;
  let selectedDataset = query.get("rank_dataset") || "NYX";
  let sortMetric = query.get("rank_metric") || "ratio";
  if (Object.hasOwn(legacy, sortMetric)) sortMetric = legacy[sortMetric];
  let sortOrder = ["asc","desc"].includes(query.get("rank_order")) ? query.get("rank_order") : null;
  let data, report, reference, pairedReference;
  let historical = false;

  const boundName = value => Number(value).toExponential().toUpperCase();
  function number(value, key) {
    if (value === "∞") return value;
    if (!Number.isFinite(value)) return "—";
    if (value !== 0 && Math.abs(value) < 0.0001) return value.toExponential(3);
    if (key === "ratio" && value < 1 && value > 0.9999) return "<1";
    const digits = key === "ssim" || key === "pcc" ? (value < 1 && value > 0.999999 ? 10 : 6)
      : key === "spectral_l1" || key === "field_acf_delta" ? 6 : 2;
    return new Intl.NumberFormat("en", {maximumFractionDigits: digits}).format(value);
  }
  function element(tag, text, className) {
    const item = document.createElement(tag);
    item.textContent = text;
    if (className) item.className = className;
    return item;
  }
  function cell(row, value, className) {
    const td = row.insertCell();
    td.textContent = value;
    if (className) td.className = className;
    return td;
  }
  function showDetail(entry, group) {
    const config = data.report?.codecs[entry.codec];
    const protocol = group.protocol;
    get("codec-kicker").textContent = config ? "HPDPS-5 · " + config.batch : "Xeon Gold 6530 · Reference";
    get("codec-title").textContent = entry.display_name || entry.codec;
    get("codec-context").textContent = [protocol.dataset, boundName(protocol.alpha) + " range-relative", group.field_count + " fields"].join(" · ");
    const attributes = get("codec-attributes");
    attributes.replaceChildren();
    function add(label, value) {
      attributes.append(element("dt", label), element("dd", value));
    }
    if (config?.variant) add("Configuration", config.variant);
    if (entry.source?.commit) add("Source revision", entry.source.commit.slice(0,12));
    if (config) {
      add("Raw fallback", entry.fallback_fields + " / " + group.field_count + " fields");
      if (entry.corrected_fields != null) add("Corrected fields", entry.corrected_fields + " / " + group.field_count);
      if (entry.zero_change_fields != null) add("Fields with zero changes", entry.zero_change_fields);
      const rr = data.report.rr1[entry.codec];
      if (rr) {
        add("Direct pass · all datasets", rr.direct);
        add("Correction bytes · all datasets", rr.correction_bytes);
      }
    }
    for (const key of metricColumns.keys()) {
      const {label, unit} = data.metrics[key];
      const values = [entry.metrics[key]];
      if (entry.peer) values.push(entry.peer.metrics[key]);
      add(label + (unit ? " (" + unit + ")" : ""), values.join(" / "));
    }
    const notes = [];
    if (entry.peer) notes.push("Values show HPDPS-5 followed by Xeon Gold 6530.");
    if (entry.status === "raw_fallback") notes.push("All fields were stored as original values. This result is unranked.");
    if (config && entry.codec === "HPEZ") notes.push("QoZ 2.0 uses RD tuning with fixes for tuning workspace and frozen-axis types.");
    if (config?.batch === "RR1") notes.push("The reported time includes decoding, scanning and correcting values.");
    if (entry.zero_change_fields) notes.push("Zero changes include transitions between positive and negative zero.");
    get("codec-description").textContent = notes.join(" ");
    const source = get("codec-source");
    const hasSource = entry.source && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(entry.source.url) && /^[a-f0-9]{40}$/.test(entry.source.commit);
    source.hidden = !config && !hasSource;
    if (config) {
      source.href = "./data/reports/" + reportDate + "/report.json";
      source.textContent = "View report settings ↗";
    } else if (hasSource) {
      source.href = entry.source.url + "/commit/" + entry.source.commit;
      source.textContent = "View source revision ↗";
    }
    get("codec-detail").showModal();
  }

  function rankingURL() {
    const url = new URL(window.location.href);
    url.search = "";
    const params = url.searchParams;
    params.set("platform", platform);
    params.set("rank_track", track);
    params.set("rank_dataset", selectedDataset);
    params.set("rank_bound", String(bound));
    params.set("rank_metric", sortMetric);
    if (sortOrder) params.set("rank_order", sortOrder);
    if (historical && platform === "reference") params.set("rank_revision", reference.benchmark_revision);
    url.hash = "leaderboard";
    return url;
  }
  function updateLinks() {
    const url = rankingURL();
    get("rank-permalink").href = url.href;
    const version = get("rank-version-link");
    version.hidden = !(data.report || data.archived_leaderboard);
    const fixed = new URL(url);
    if (data.report) fixed.searchParams.set("report", data.report.id);
    else fixed.searchParams.set("rank_revision", data.benchmark_revision);
    version.href = fixed.href;
    url.searchParams.set("view_dataset", selectedDataset);
    url.searchParams.set("view_bound", String(bound));
    url.searchParams.set("view_figure", figures[sortMetric]);
    url.hash = "results";
    get("rank-explore-link").href = url.href;
  }

  function updateExport(group, rows, ranks) {
    const comparison = platform === "compare";
    const version = data.report?.id || data.benchmark_revision;
    const label = data.report ? "HPDPS-5 · " + version : "Xeon Gold 6530 · " + version.slice(0,12);
    const title = [label, track, selectedDataset, boundName(bound) + " range-relative",
      group.protocol.threads + " CPU thread", data.metrics[sortMetric].label];
    if (comparison) title.push("Compared with Xeon Gold 6530 at " + data.report.reference_revision.slice(0,12));
    get("rank-citation-text").textContent = "OpenSDC-Bench. " + title.join(" · ") + ".";
    const snapshot = get("rank-source");
    if (data.report) {
      snapshot.href = "https://github.com/opensdc-org/benchmark/tree/" + data.source_revision + "/reports/" + version;
      snapshot.textContent = "Report data · " + version + " ↗";
    } else {
      const repo = "https://github.com/opensdc-org/OpenSDC-Bench/";
      snapshot.href = data.archived_leaderboard ? repo + "blob/" + version + "/docs/data/leaderboard.json"
        : repo + "tree/" + version + "/docs/data";
      snapshot.textContent = "Benchmark data at " + version.slice(0,12) + " ↗";
    }
    const columns = [...metricColumns.keys()];
    const records = [["dataset","track","range_relative_bound","threads","fields","rank_metric","display_order",
      "rank","compressor","status","platform","batch","configuration","fallback_fields","corrected_fields","zero_change_fields",
      ...columns,"benchmark_revision"]];
    if (comparison) records[0].push("reference_platform","reference_revision",...columns.map(key => "reference_" + key));
    for (const entry of rows) {
      const config = data.report?.codecs[entry.codec];
      const row = [selectedDataset,track,bound,group.protocol.threads,group.field_count,sortMetric,sortOrder,
        ranks.get(entry),config ? entry.codec : entry.display_name || entry.codec,entry.status,data.report?.platform || "Xeon Gold 6530",
        config?.batch,config?.variant,entry.fallback_fields,entry.corrected_fields,entry.zero_change_fields,
        ...columns.map(key => entry.metrics[key]),version];
      if (comparison) row.push("Xeon Gold 6530",data.report.reference_revision,...columns.map(key => entry.peer.metrics[key]));
      records.push(row);
    }
    const csv = records.map(row => row.map(value => '"' + String(value ?? "").replaceAll('"','""') + '"').join(",")).join("\r\n") + "\r\n";
    const link = get("rank-csv");
    link.href = "data:text/csv;charset=utf-8," + encodeURIComponent(csv);
    link.download = [platform,selectedDataset,boundName(bound),sortMetric,sortOrder,version.slice(0,12)].join("-") + ".csv";
  }

  function showEmpty(message) {
    get("rank-body").replaceChildren();
    get("rank-empty").hidden = false;
    get("rank-empty").textContent = message;
    get("rank-context").textContent = "No ranking available";
    get("rank-direction").textContent = "";
    for (const id of ["rank-scroll","rank-scroll-hint","rank-explore-link","rank-trend-link","rank-note","rank-csv","rank-citation","trend-panel","experiment-hardware"]) get(id).hidden = true;
    get("trend-context").textContent = message;
    dataset.disabled = true;
    get("bound-buttons").replaceChildren();
    get("rank-permalink").href = rankingURL().href;
  }

  function pairGroups() {
    const paired = [];
    for (const group of report.groups) {
      const {dataset, alpha} = group.protocol;
      const match = pairedReference.groups.find(g => g.protocol.track === "general" && g.protocol.dataset === dataset &&
        g.protocol.alpha === alpha && g.protocol.threads === group.protocol.threads && g.field_count === group.field_count);
      if (!match) continue;
      const entries = [];
      for (const entry of group.entries) {
        if (!report.report.paired_codecs.includes(entry.codec)) continue;
        const peer = match.entries.find(e => e.codec === entry.codec && e.cohort === match.id && e.status === "verified");
        if (peer) entries.push({...entry, peer});
      }
      if (entries.length) paired.push({...group, entries});
    }
    return {...report, groups: paired};
  }

  function chooseBound(groups) {
    const bounds = [...new Set(groups.map(g => g.protocol.alpha))].sort((a,b) => b-a);
    if (!bounds.includes(bound)) bound = bounds.includes(0.001) ? 0.001 : bounds[0];
    const container = get("bound-buttons");
    container.replaceChildren(...bounds.map(value => {
      const button = element("button",boundName(value));
      button.type = "button";
      button.setAttribute("aria-pressed",String(value === bound));
      button.addEventListener("click", () => {
        bound = value;
        render();
        container.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
      });
      return button;
    }));
  }

  function renderRows(group, rows, ranks) {
    const fragment = document.createDocumentFragment();
    const maximum = Math.max(...rows.filter(e => ranks.has(e)).map(e => e.metrics[sortMetric]));
    const bars = platform !== "compare" && ["ratio","compress_MiB_s","decompress_MiB_s"].includes(sortMetric);
    for (const entry of rows) {
      const row = document.createElement("tr");
      const rank = ranks.get(entry);
      if (rank !== undefined && rank <= 3) row.className = "rank-place-" + rank;
      cell(row,rank === undefined ? "—" : String(rank),rank === 1 ? "rank-first" : "rank-number");
      const title = cell(row,"","rank-codec");
      const button = element("button",entry.display_name || entry.codec,"codec-button");
      button.type = "button";
      button.setAttribute("aria-haspopup","dialog");
      button.addEventListener("click", () => showDetail(entry,group));
      title.append(button);
      const config = data.report?.codecs[entry.codec];
      if (config?.variant) title.append(element("small",config.variant));
      if (entry.fallback_fields) title.append(element("small",entry.fallback_fields + "/" + group.field_count + " raw fallback","fallback-text"));
      for (const key of metricColumns.keys()) {
        const value = entry.metrics[key];
        const td = cell(row,number(value,key),key === sortMetric ? "rank-score" : "");
        td.title = String(value ?? "—");
        if (entry.peer) {
          const other = entry.peer.metrics[key];
          td.append(element("small",number(other,key),"peer-score"));
          td.title += " / " + other;
          if (key.endsWith("_MiB_s") && other > 0) {
            const gain = 100 * (value / other - 1);
            td.append(element("small",(gain >= 0 ? "+" : "") + gain.toFixed(1) + "%","peer-delta"));
          }
        } else if (bars && key === sortMetric && rank && maximum > 0) {
          const bar = element("span","","score-bar");
          bar.style.width = (value / maximum * 100) + "%";
          td.append(bar);
        }
      }
      fragment.append(row);
    }
    get("rank-body").replaceChildren(fragment);
  }

  function render() {
    for (const [key,button] of platforms) button.setAttribute("aria-pressed",String(key === platform));
    for (const [key,button] of Object.entries(tracks)) {
      button.classList.toggle("active",key === track);
      button.setAttribute("aria-pressed",String(key === track));
    }
    data = platform === "reference" ? reference : platform === "compare" ? (pairedReference && report && pairGroups()) : report;
    if (!data) {
      showEmpty("This selection could not be loaded. Choose another platform or open Downloads.");
      return;
    }
    const groups = data.groups.filter(g => g.protocol.track === track);
    if (!groups.length) {
      const subject = track === "particle" ? "particle compressors" : "domain-specific compressors";
      showEmpty("No verified " + subject + " have been published yet.");
      return;
    }
    const names = data.datasets.filter(name => groups.some(g => g.protocol.dataset === name));
    if (!names.includes(selectedDataset)) selectedDataset = names.includes("NYX") ? "NYX" : names[0];
    dataset.disabled = false;
    for (const select of [dataset,get("trend-dataset")]) {
      select.replaceChildren(...names.map(name => new Option(name,name)));
      select.value = selectedDataset;
    }
    const series = groups.filter(g => g.protocol.dataset === selectedDataset);
    chooseBound(series);
    const group = series.find(g => g.protocol.alpha === bound);
    const eligible = entry => entry.cohort === group.id && entry.status === (data.report ? "reported" : "verified");
    const available = new Set([...metricColumns.keys()].filter(key =>
      ["higher","lower"].includes(data.metrics[key]?.direction) &&
      group.entries.some(e => eligible(e) && Number.isFinite(e.metrics[key]))));
    if (!available.size) { showEmpty("No rankable measurements for this selection."); return; }
    if (!available.has(sortMetric)) {
      sortMetric = available.has("ratio") ? "ratio" : available.values().next().value;
      sortOrder = null;
    }
    const selected = data.metrics[sortMetric];
    const bestFirst = selected.direction === "higher" ? "desc" : "asc";
    sortOrder ??= bestFirst;
    for (const [key,button] of metricColumns) {
      button.disabled = !available.has(key);
      if (key === sortMetric) button.parentElement.setAttribute("aria-sort",sortOrder === "desc" ? "descending" : "ascending");
      else button.parentElement.removeAttribute("aria-sort");
    }
    const valid = [], unranked = [];
    for (const entry of group.entries) {
      if (eligible(entry) && Number.isFinite(entry.metrics[sortMetric])) valid.push(entry);
      else unranked.push(entry);
    }
    const sign = bestFirst === "desc" ? -1 : 1;
    valid.sort((a,b) => sign * (a.metrics[sortMetric] - b.metrics[sortMetric]) || a.codec.localeCompare(b.codec));
    const ranks = new Map();
    let rank = 0;
    valid.forEach((entry,index) => {
      if (!index || entry.metrics[sortMetric] !== valid[index-1].metrics[sortMetric]) rank = index + 1;
      ranks.set(entry,rank);
    });
    if (sortOrder !== bestFirst) valid.sort((a,b) => ranks.get(b) - ranks.get(a) || a.codec.localeCompare(b.codec));
    const rows = [...valid,...unranked];
    renderRows(group,rows,ranks);
    get("rank-empty").hidden = true;
    for (const id of ["rank-scroll","rank-scroll-hint","rank-csv","rank-citation","rank-trend-link","trend-panel"]) get(id).hidden = false;
    get("experiment-hardware").hidden = historical || platform !== "reference";
    get("rank-explore-link").hidden = historical || platform !== "reference";
    get("rank-direction").textContent = selected.label + (sortOrder === "desc" ? " · highest first" : " · lowest first");
    get("rank-context").textContent = [selectedDataset,boundName(bound),"1 CPU thread",group.field_count + " fields"].join(" · ") +
      (platform === "reference" && historical ? " · Data revision " + data.benchmark_revision.slice(0,12) : "");
    const note = get("rank-note");
    note.hidden = platform === "reference";
    note.textContent = platform === "compare"
      ? "HPDPS-5 above, Xeon Gold 6530 below. Rank uses HPDPS-5. Throughput changes are relative to Xeon. SZ3 versions differ and are excluded."
      : "December 2026 report · Three measurement batches. CPU affinity and system load may differ.";
    if (data.report && selectedDataset === "JHTDB") note.textContent += " JHTDB uses a historical snapshot.";
    if (rows.some(e => e.fallback_fields)) note.textContent += " Raw fields count toward size and time. Full fallback is unranked.";
    if (platform === "report") {
      const methods = element("a","Correction and fallback details ↗");
      methods.href = "#report-methods";
      methods.addEventListener("click", () => { get("report-methods").open = true; });
      note.append(" ",methods);
    }
    updateLinks();
    updateExport(group,rows,ranks);
    window.updateTrends({data, series, selectedDataset, bound, platform, sortMetric, rankingURL, number});
  }

  for (const [key,button] of Object.entries(tracks)) button.addEventListener("click",() => { track = key; render(); });
  for (const [key,button] of platforms) button.addEventListener("click",() => { platform = key; render(); });
  for (const control of [dataset,get("trend-dataset")]) {
    control.addEventListener("change",() => { selectedDataset = control.value; render(); });
  }
  for (const [key,button] of metricColumns) {
    button.addEventListener("click",() => {
      sortOrder = key === sortMetric ? (sortOrder === "asc" ? "desc" : "asc") : null;
      sortMetric = key;
      render();
    });
  }
  async function readBoard(url) {
    const response = await fetch(url,{cache:"no-cache"});
    if (!response.ok) throw new Error("Leaderboard unavailable");
    const value = await response.json();
    if (value.schema_version !== 1) throw new Error("Unsupported leaderboard schema");
    return value;
  }
  async function archivedBoard(revision) {
    if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("Invalid benchmark revision");
    const archived = await readBoard("https://raw.githubusercontent.com/opensdc-org/OpenSDC-Bench/" + revision + "/docs/data/leaderboard.json");
    return {...archived,benchmark_revision:revision,archived_leaderboard:true};
  }
  async function load() {
    const [current, imported] = await Promise.allSettled([
      readBoard("./data/leaderboard.json?v=20261110-hardware-v1"),
      readBoard("./data/reports/" + reportDate + "/leaderboard.json?v=20261222"),
    ]);
    reference = current.value;
    report = imported.value;
    if (report) {
      const summary = get("rr-summary");
      for (const [codec,stats] of Object.entries(report.report.rr1)) {
        const row = document.createElement("tr");
        for (const value of [report.report.codecs[codec].name,stats.passed,stats.direct,stats.corrected_points,stats.correction_bytes]) cell(row,value);
        summary.append(row);
      }
      if (query.has("report") && query.get("report") !== reportDate) report = null;
    }
    const requested = query.get("rank_revision");
    const paired = report?.report.reference_revision;
    const snapshot = revision => revision === current.value?.benchmark_revision ? current.value : archivedBoard(revision);
    historical = Boolean(requested && requested !== reference?.benchmark_revision);
    const [referenceResult, pairedResult] = await Promise.allSettled([
      historical ? snapshot(requested) : reference, paired ? snapshot(paired) : null,
    ]);
    reference = referenceResult.value;
    pairedReference = pairedResult.value;
    render();
  }
  load().catch(error => {
    console.error(error);
    showEmpty("Leaderboard data could not be loaded. See Downloads for the original results.");
  });
})();

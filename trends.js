"use strict";

(() => {
  const get = id => document.getElementById(id);
  const metric = get("trend-metric"), axis = get("trend-axis"), log = get("trend-log");
  const query = new URLSearchParams(window.location.search);
  const palette = {
    Falcons:"#b53b27", SZ3:"#286db0", PFPL:"#ce7600", SPERR:"#7862a8", ZFP:"#374854",
    HPEZ:"#087e73", "MGARD-X":"#a63872", "DCTZ RR1":"#29889e", "TTHRESH v2 RR1":"#685232",
    "ISABELA-exceptions-1 RR1":"#88619b", "Digit Rounding RR1 + zlib 3":"#688329",
    "Bit Grooming RR1 + zlib 3":"#5265ad",
  };
  const hidden = new Set(query.getAll("hide"));
  const fidelity = new Set(["psnr_db","ssim","pcc","spectral_l1","field_acf_delta"]);
  let state;
  const boundName = value => value.toExponential().toUpperCase();
  function svgNode(tag, attrs, text) {
    const node = document.createElementNS("http://www.w3.org/2000/svg",tag);
    for (const [name,value] of Object.entries(attrs)) node.setAttribute(name,String(value));
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function updateControls() {
    const rate = fidelity.has(metric.value);
    for (const option of axis.options) {
      option.disabled = option.value === "rate" ? !rate : option.value !== "bound" && metric.value !== "ratio";
    }
    if (![...axis.options].some(o => o.value === axis.value && !o.disabled)) axis.value = "bound";
  }
  function updateLink() {
    const url = state.rankingURL();
    url.hash = "trends";
    url.searchParams.set("trend_metric",metric.value);
    url.searchParams.set("trend_axis",axis.value);
    url.searchParams.set("trend_log",log.checked ? "1" : "0");
    for (const codec of hidden) url.searchParams.append("hide",codec);
    get("trend-link").href = url.href;
  }

  function draw() {
    const {data,series,platform,bound,selectedDataset,number} = state;
    const key = metric.value;
    const info = data.metrics[key];
    const rate = axis.value === "rate";
    const pareto = ["compress","decompress"].includes(axis.value);
    const throughput = key.endsWith("_MiB_s");
    const xKey = rate ? "bits_per_value" : pareto ? axis.value + "_MiB_s" : null;
    const xLabel = rate ? "Bits per value" : pareto ? data.metrics[xKey].label + " (MiB/s)" : "Range-relative error bound";
    const platformName = platform === "compare" ? "HPDPS-5 vs Xeon Gold 6530"
      : platform === "report" ? "HPDPS-5" : "Xeon Gold 6530";
    const label = info.label + (info.unit ? " (" + info.unit + ")" : "");
    get("trend-context").textContent = [platformName,selectedDataset,pareto ? "1E-3" : "Single thread"].join(" · ");
    const direction = info.direction === "lower" ? (rate ? "↙ Lower left" : "↓ Lower") : pareto ? "↗ Upper right" : rate ? "↖ Upper left" : "↑ Higher";
    get("trend-unit").textContent = label + " · " + direction + " is better";
    const groups = series.filter(({protocol:{alpha}}) => {
      if (pareto) return alpha === 0.001;
      if (throughput) return alpha >= 1e-5 && alpha <= 1e-2;
      return !rate || alpha >= 1e-5;
    }).sort((a,b) => b.protocol.alpha - a.protocol.alpha);
    const entries = series[0].entries;
    if (entries.every(e => hidden.has(e.codec))) hidden.clear();
    const legend = get("trend-legend");
    const focus = document.activeElement;
    legend.replaceChildren();
    const lines = [];
    for (const entry of entries) {
      const codec = entry.codec;
      const color = palette[codec] || "#426a61";
      const name = data.report ? entry.display_name + (data.report.codecs[codec].batch === "RR1" ? " RR1" : codec === "SZ3" ? " 3.4" : "")
        : entry.display_name || codec;
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.codec = codec;
      button.textContent = name;
      button.title = codec;
      button.style.setProperty("--series",color);
      button.setAttribute("aria-pressed",String(!hidden.has(codec)));
      button.addEventListener("click", () => {
        if (hidden.has(codec)) hidden.delete(codec);
        else hidden.add(codec);
        draw();
      });
      legend.append(button);
      if (focus?.dataset?.codec === codec) button.focus({preventScroll:true});
      if (hidden.has(codec)) continue;
      for (const peer of (platform === "compare" ? [false,true] : [false])) {
        const points = [];
        for (const [index,group] of groups.entries()) {
          const row = group.entries.find(e => e.codec === codec);
          const sample = peer ? row?.peer : row;
          if (!sample || row.cohort !== group.id ||
              sample.status !== (peer || !data.report ? "verified" : "reported")) continue;
          const x = xKey ? sample.metrics[xKey] : index;
          const y = sample.metrics[key];
          if (Number.isFinite(x) && Number.isFinite(y)) points.push({x,y,alpha:group.protocol.alpha,index});
        }
        lines.push({color,name,peer,points});
      }
    }
    get("trend-reset").disabled = !hidden.size;
    const points = lines.flatMap(line => line.points);
    const note = get("trend-note");
    const chart = get("trend-chart");
    const download = get("trend-download");
    updateLink();
    download.hidden = !points.length;
    if (!points.length) {
      chart.replaceChildren();
      note.textContent = "No ranked points are available for these settings.";
      return;
    }
    const canLog = points.every(p => p.y > 0);
    log.disabled = !canLog;
    const logarithmic = log.checked && canLog;
    const transform = y => logarithmic ? Math.log10(y) : y;
    const width = 860, height = 358, left = 106, right = 826, top = 24, bottom = 300;
    const xs = points.map(p => p.x), ys = points.map(p => transform(p.y));
    const maxX = xKey ? Math.max(...xs,1e-9) * 1.06 : Math.max(groups.length - 1,1);
    const delta = Math.max(...ys) - Math.min(...ys) || 0.1;
    let minY = Math.min(...ys) - delta * .05, maxY = Math.max(...ys) + delta * .05;
    if (!logarithmic && minY < 0 && Math.min(...ys) >= 0) minY = 0;
    if (["ssim","pcc"].includes(key)) maxY = Math.min(maxY,transform(1));
    const X = x => left + x / maxX * (right-left);
    const Y = y => bottom - (transform(y)-minY) / (maxY-minY) * (bottom-top);
    const span = maxY - minY;
    const magnitude = 10 ** Math.floor(Math.log10(span / 5));
    const step = logarithmic && span > 2 ? Math.ceil(span / 7)
      : [1, 2, 2.5, 5, 10].find(factor => factor * magnitude >= span / 7) * magnitude;
    const svg = svgNode("svg",{xmlns:"http://www.w3.org/2000/svg",viewBox:"0 0 " + width + " " + height,
      role:"img","aria-label":selectedDataset + " · " + label + " by " + xLabel,"font-family":"system-ui,sans-serif","font-size":13,fill:"#3b554e"});
    const add = (tag,attrs,text) => svg.append(svgNode(tag,attrs,text));
    add("rect",{width,height,fill:"white"});
    for (let i = Math.ceil(minY / step); i <= Math.floor(maxY / step); i++) {
      const tick = i * step;
      const value = logarithmic ? 10**tick : tick;
      const y = Y(value);
      const text = Number(value.toPrecision(10)).toLocaleString("en", {maximumSignificantDigits: logarithmic ? 4 : 10});
      add("line",{x1:left,x2:right,y1:y,y2:y,stroke:"#dfe7e0"});
      add("text",{x:left-12,y:y+4,"text-anchor":"end"},text);
    }
    const ticks = xKey ? Array.from({length:6},(_,i) => maxX*i/5) : groups.map((g,i) => i);
    for (const x of ticks) {
      const selected = !xKey && groups[x].protocol.alpha === bound;
      const tick = xKey ? Number(x.toPrecision(3)) : boundName(groups[x].protocol.alpha);
      add("line",{x1:X(x),x2:X(x),y1:top,y2:bottom,stroke:selected ? "#a84931" : "#eff1ed","stroke-dasharray":selected ? "4 4" : "none"});
      add("text",{x:X(x),y:bottom+22,"text-anchor":"middle",fill:selected ? "#a84931" : "#456059","font-weight":selected ? 750 : 500},tick);
    }
    add("text",{x:(left+right)/2,y:349,"text-anchor":"middle","font-weight":650},xLabel);
    if (pareto) {
      for (const peer of [false,true]) {
        const pool = lines.filter(l => l.peer === peer).flatMap(l => l.points);
        const frontier = pool.filter(p => !pool.some(q => q.x >= p.x && q.y >= p.y && (q.x > p.x || q.y > p.y)));
        frontier.sort((a,b) => a.x-b.x);
        add("polyline",{points:frontier.map(p => X(p.x)+","+Y(p.y)).join(" "),fill:"none",stroke:"#364b42","stroke-dasharray":"5 5"});
        for (const p of frontier) add("circle",{cx:X(p.x),cy:Y(p.y),r:8,fill:"none",stroke:"#364b42"});
      }
    }
    for (const {name,points,color,peer} of lines) {
      const path = points.map((p,i) => (i && p.index === points[i-1].index + 1 ? "L" : "M") + X(p.x) + " " + Y(p.y)).join(" ");
      if (!pareto) add("path",{d:path,stroke:color,"stroke-width":2.2,fill:"none","stroke-dasharray":peer ? "6 5" : "none"});
      for (const point of points) {
        const site = peer ? "Xeon Gold 6530" : data.report ? "HPDPS-5" : "Xeon Gold 6530";
        const tip = [name,site,boundName(point.alpha),xKey ? xLabel + " " + number(point.x,xKey) : "",label + " " + point.y].filter(Boolean).join(" · ");
        const circle = svgNode("circle",{cx:X(point.x),cy:Y(point.y),r:point.alpha === bound ? 5 : 3.8,
          fill:peer ? "white" : color,stroke:peer ? color : "white","stroke-width":1.5,"aria-label":tip});
        circle.append(svgNode("title",{},tip));
        circle.addEventListener("pointerenter", () => { note.textContent = tip; });
        circle.addEventListener("pointerleave", () => { note.textContent = caption; });
        svg.append(circle);
      }
    }
    chart.replaceChildren(svg);
    const captions = [];
    if (platform === "compare") captions.push("Solid marks show HPDPS-5. Hollow marks show Xeon Gold 6530.");
    if (pareto) captions.push("Rings mark the Pareto frontier among visible compressors at 1E-3.");
    if ((throughput || pareto) && data.report) captions.push("Throughput spans separate measurement batches.");
    if (!groups.some(g => g.protocol.alpha === bound)) captions.push(boundName(bound) + " is outside this view.");
    if (groups.some(g => g.entries.some(e => e.status === "raw_fallback"))) captions.push("Full-fallback points are omitted.");
    if (!canLog) captions.push("Zero or negative values require a linear scale.");
    if (!captions.length) captions.push("Select a compressor in the legend to hide or restore its curve.");
    const caption = captions.join(" ");
    note.textContent = caption;
    const copy = svg.cloneNode(true);
    const labels = lines.filter(l => !l.peer);
    const footer = height + 58 + Math.ceil(labels.length / 4)*25;
    copy.setAttribute("viewBox","0 -40 " + width + " " + (footer+40));
    copy.setAttribute("width",width);
    copy.setAttribute("height",footer+40);
    copy.append(svgNode("text",{x:22,y:-12,"font-weight":700},selectedDataset + " · " + platformName + " · " + label + (logarithmic ? " (log scale)" : "")));
    labels.forEach(({color,name},i) => {
      const x = 32 + (i%4)*206, y = height + 24 + Math.floor(i/4)*25;
      copy.append(svgNode("circle",{cx:x,cy:y-4,r:4,fill:color}),svgNode("text",{x:x+10,y},name));
    });
    const footerLabel = [pareto ? "Pareto frontier · 1E-3" : "",platform === "compare" ? "Solid HPDPS-5 / Hollow Xeon Gold 6530" : "",
      data.report ? "Report " + data.report.id : data.benchmark_revision.slice(0,12)].filter(Boolean).join(" · ");
    copy.append(svgNode("text",{x:26,y:footer-10},footerLabel));
    download.href = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
    download.download = [platform,selectedDataset,key,axis.value].join("-") + ".svg";
  }
  window.updateTrends = next => {
    const first = !state;
    const changedMetric = first || state.sortMetric !== next.sortMetric;
    state = next;
    if (first) {
      metric.replaceChildren(...Object.entries(state.data.metrics).map(([key,info]) => new Option(info.label,key)));
    }
    if (changedMetric) {
      metric.value = first && Object.hasOwn(state.data.metrics,query.get("trend_metric")) ? query.get("trend_metric") : state.sortMetric;
      axis.value = first && query.has("trend_axis") ? query.get("trend_axis") : fidelity.has(metric.value) ? "rate" : "bound";
      log.checked = first && query.has("trend_log") ? query.get("trend_log") === "1" : metric.value === "ratio";
    }
    updateControls();
    draw();
  };
  get("rank-trend-link").addEventListener("click",() => {
    if (metric.value !== state.sortMetric) {
      metric.value = state.sortMetric;
      metric.dispatchEvent(new Event("change"));
    }
  });
  metric.addEventListener("change",() => {
    axis.value = fidelity.has(metric.value) ? "rate" : "bound";
    log.checked = metric.value === "ratio";
    updateControls();
    draw();
  });
  for (const control of [axis,log]) control.addEventListener("change",draw);
  get("trend-reset").addEventListener("click",() => { hidden.clear(); draw(); });
})();

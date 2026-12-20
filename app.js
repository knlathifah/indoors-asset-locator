/* Indoor Asset Locator — ArcGIS Indoors "Locate and monitor assets" use case (fictional demo data). */
require([
  "esri/Map", "esri/views/MapView", "esri/layers/FeatureLayer", "esri/layers/GraphicsLayer",
  "esri/Graphic", "esri/geometry/Polygon", "esri/geometry/Point", "esri/geometry/Polyline", "esri/Basemap", "esri/layers/VectorTileLayer"
], (Map, MapView, FeatureLayer, GraphicsLayer, Graphic, Polygon, Point, Polyline, Basemap, VectorTileLayer) => {

  const STATUS = {
    "In Use":         { color: "#4c9aff", label: "In use" },
    "Available":      { color: "#35c2a3", label: "Available" },
    "Maintenance":    { color: "#f2b134", label: "Maintenance" },
    "Out of Service": { color: "#ef5a5a", label: "Out of service" }
  };
  const USE_COLORS = {
    "Corridor": [38, 46, 56], "Elevator": [70, 60, 110], "Stairs": [70, 60, 110], "Restroom": [44, 52, 62],
    "Equipment Store": [36, 70, 64], "Biomedical Workshop": [86, 70, 34], "Intensive Care": [40, 58, 92],
    "Emergency": [92, 44, 50], "Operating Room": [58, 52, 92], "Ward": [44, 62, 86], "Nurse Station": [56, 82, 74]
  };
  const DEFAULT_FILL = [48, 56, 68];
  const START_POINTS = ["KGH.L2.NSI", "KGH.L2.NSW", "KGH.L1.IGD", "KGH.L3.IPS", "KGH.L3.REC", "KGH.L1.LOB"];
  const WALK = 1.2;            // m/s
  const LIFT_COST = 25;        // metre-equivalent per floor change (waiting + ride)

  const state = {
    meta: null, assets: [], units: {}, workorders: [], level: "KGH.L2",
    statusOn: new Set(Object.keys(STATUS)), type: "", query: "", selected: null,
    start: START_POINTS[0], route: null, t0: Date.now()
  };
  const $ = (id) => document.getElementById(id);

  // ---------- coordinates (local metres <-> lon/lat), same transform as the data generator ----------
  let toLL;
  function initTransform(m) {
    const r = m.rotation_deg * Math.PI / 180, [lon0, lat0] = m.origin, [mx, my] = m.m_per_deg;
    toLL = (x, y) => [lon0 + (x * Math.cos(r) - y * Math.sin(r)) / mx, lat0 + (x * Math.sin(r) + y * Math.cos(r)) / my];
  }
  const simNow = () => new Date(new Date(state.meta.now).getTime() + (Date.now() - state.t0));
  const ago = (iso) => {
    const min = Math.round((simNow() - new Date(iso)) / 60000);
    if (min < 1) return "just now";
    if (min < 60) return `${min} min ago`;
    if (min < 1440) return `${Math.round(min / 60)} h ago`;
    return `${Math.round(min / 1440)} d ago`;
  };
  const today = () => simNow().toISOString().slice(0, 10);
  const levelShort = (id) => state.meta.levels.find(l => l.id === id).short;

  // ---------- alerts ----------
  function alertsFor(a) {
    const out = [];
    if (a.STATUS === "Out of Service") out.push({ k: "oos", ic: "⛔", t: "Out of service", sev: 3 });
    if (a.NEXT_CALIBRATION && a.NEXT_CALIBRATION < today()) out.push({ k: "cal", ic: "⚖", t: `Calibration overdue (${a.NEXT_CALIBRATION})`, sev: 2 });
    if (a.BATTERY_PCT < 20) out.push({ k: "bat", ic: "🔋", t: `Tag battery ${a.BATTERY_PCT}%`, sev: 1 });
    if ((simNow() - new Date(a.LAST_SEEN)) / 60000 > 60) out.push({ k: "seen", ic: "📡", t: `No signal since ${ago(a.LAST_SEEN)}`, sev: 2 });
    if (a.STATUS === "Available" && a.UNIT_ID !== a.HOME_UNIT_ID) out.push({ k: "zone", ic: "📍", t: `Outside home zone (${a.HOME_UNIT_NAME})`, sev: 1 });
    return out;
  }

  // ---------- map ----------
  // base layer only (no reference labels), so street names do not draw over the floor plan
  const map = new Map({ basemap: new Basemap({ baseLayers: [new VectorTileLayer({ portalItem: { id: "5e9b3685f4c24d8781073dd928ebda50" } })] }) });
  const view = new MapView({
    container: "viewDiv", map, zoom: 19, rotation: 12,
    constraints: { maxZoom: 22, snapToZoom: false },
    popupEnabled: false,
    ui: { components: ["zoom", "compass", "attribution"] }
  });
  view.ui.move("zoom", "top-right");
  view.ui.move("compass", "top-right");

  const footprintLayer = new GraphicsLayer({ title: "Level footprint" });
  let unitsLayer;
  const routeLayer = new GraphicsLayer({ title: "Route" });
  const assetLayer = new GraphicsLayer({ title: "Assets" });
  const selLayer = new GraphicsLayer({ title: "Selection" });

  Promise.all(["meta.json", "levels.geojson", "units.geojson", "assets.geojson", "workorders.json"]
    .map(f => fetch("data/" + f).then(r => r.json())))
    .then(([meta, levels, units, assets, wos]) => {
      state.meta = meta; initTransform(meta);
      state.workorders = wos;
      units.features.forEach(f => state.units[f.properties.UNIT_ID] = f.properties);
      state.assets = assets.features.map(f => ({ ...f.properties }));
      buildLayers(levels, units);
      buildUI();
      setLevel(state.level);
      const [cx, cy] = toLL(60, 30);
      view.center = [cx, cy]; view.zoom = 19;
      view.when(() => view.goTo(footprintLayer.graphics.getItemAt(0).geometry.extent.clone().expand(1.12)).catch(() => {}));
      setInterval(tick, 3000);
      setInterval(() => { $("clock").textContent = simNow().toLocaleString("en-GB", { timeZone: "Asia/Jakarta", weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " WIB"; }, 1000);
    });

  function ringFrom(coords) { return new Polygon({ rings: coords, spatialReference: { wkid: 4326 } }); }

  function buildLayers(levels, units) {
    levels.features.forEach(f => footprintLayer.add(new Graphic({
      geometry: ringFrom(f.geometry.coordinates), attributes: { LEVEL_ID: f.properties.LEVEL_ID },
      symbol: { type: "simple-fill", color: [20, 25, 32, 0.9], outline: { color: [140, 155, 175, 0.9], width: 2 } }
    })));
    const uniqueValueInfos = Object.entries(USE_COLORS).map(([v, c]) => ({
      value: v, symbol: { type: "simple-fill", color: [...c, 0.95], outline: { color: [120, 135, 155, 0.7], width: 0.8 } }
    }));
    unitsLayer = new FeatureLayer({
      title: "Units",
      source: units.features.map((f, i) => new Graphic({ geometry: ringFrom(f.geometry.coordinates), attributes: { OID: i + 1, ...f.properties } })),
      objectIdField: "OID",
      fields: [
        { name: "OID", type: "oid" }, { name: "UNIT_ID", type: "string" }, { name: "NAME", type: "string" },
        { name: "USE_TYPE", type: "string" }, { name: "LEVEL_ID", type: "string" }
      ],
      geometryType: "polygon", spatialReference: { wkid: 4326 },
      renderer: { type: "unique-value", field: "USE_TYPE", uniqueValueInfos,
        defaultSymbol: { type: "simple-fill", color: [...DEFAULT_FILL, 0.95], outline: { color: [120, 135, 155, 0.7], width: 0.8 } } },
      labelingInfo: [{
        labelExpressionInfo: { expression: "IIf($feature.USE_TYPE == 'Corridor', '', $feature.NAME)" },
        symbol: { type: "text", color: [215, 222, 232, 0.95], haloColor: [14, 17, 22, 0.9], haloSize: 1, font: { size: 9, weight: "bold" } },
        minScale: 2500
      }],
      outFields: ["*"]
    });
    map.addMany([footprintLayer, unitsLayer, routeLayer, assetLayer, selLayer]);

    state.assets.forEach(a => {
      a.graphic = new Graphic({ geometry: pointFor(a), attributes: { ASSET_ID: a.ASSET_ID }, symbol: assetSymbol(a) });
      assetLayer.add(a.graphic);
    });

    view.on("click", (e) => {
      view.hitTest(e, { include: [assetLayer] }).then(res => {
        const hit = res.results.find(r => r.graphic && r.graphic.attributes && r.graphic.attributes.ASSET_ID);
        if (hit) select(hit.graphic.attributes.ASSET_ID);
      });
    });
    view.on("pointer-move", (e) => {
      view.hitTest(e, { include: [assetLayer] }).then(res => { view.container.style.cursor = res.results.length ? "pointer" : ""; });
    });
  }

  const pointFor = (a) => { const [x, y] = toLL(a.X_LOCAL, a.Y_LOCAL); return new Point({ longitude: x, latitude: y }); };
  function assetSymbol(a) {
    const flagged = alertsFor(a).some(x => x.sev >= 2);
    return { type: "simple-marker", style: "circle", size: 10, color: STATUS[a.STATUS].color,
      outline: { color: flagged ? [239, 90, 90, 1] : [14, 17, 22, 1], width: flagged ? 2.2 : 1.4 } };
  }

  // ---------- levels ----------
  function setLevel(id) {
    state.level = id;
    footprintLayer.graphics.forEach(g => g.visible = g.attributes.LEVEL_ID === id);
    unitsLayer.definitionExpression = `LEVEL_ID = '${id}'`;
    refreshAssetVisibility();
    drawRoute();
    drawSelection();
    document.querySelectorAll(".floors button").forEach(b => b.classList.toggle("on", b.dataset.id === id));
  }

  function matches(a) {
    if (!state.statusOn.has(a.STATUS)) return false;
    if (state.type && a.ASSET_TYPE !== state.type) return false;
    if (state.query) {
      const q = state.query.toLowerCase();
      return [a.ASSET_ID, a.NAME, a.TAG_ID, a.UNIT_NAME, a.ASSET_TYPE, a.SERIAL_NO].some(v => String(v).toLowerCase().includes(q));
    }
    return true;
  }
  function refreshAssetVisibility() {
    state.assets.forEach(a => a.graphic.visible = a.LEVEL_ID === state.level && matches(a));
  }

  // ---------- routing (corridor graph: room door -> corridor spine -> lift) ----------
  function legsTo(startUid, a) {
    const m = state.meta, cy = m.corridor_y, lx = m.lift_x;
    const su = m.units[startUid];
    const sc = [(su.box[0] + su.box[2]) / 2, (su.box[1] + su.box[3]) / 2];
    const tu = m.units[a.UNIT_ID];
    const tgt = [a.X_LOCAL, a.Y_LOCAL];
    const toSpine = (c, door) => door[1] === cy ? [c, [c[0], cy]] : [c, door, [door[0], cy]];
    const fromSpine = (door, p) => tu.door[1] === cy ? [[p[0], cy], p] : [[door[0], cy], door, p];
    const legs = [];
    if (su.level === tu.level) {
      legs.push({ level: su.level, pts: [...toSpine(sc, su.door), ...fromSpine(tu.door, tgt)] });
    } else {
      legs.push({ level: su.level, pts: [...toSpine(sc, su.door), [lx, cy], [lx, 40]] });
      legs.push({ level: tu.level, pts: [[lx, 40], [lx, cy], ...fromSpine(tu.door, tgt)] });
    }
    const len = legs.reduce((s, l) => s + l.pts.slice(1).reduce((d, p, i) => d + Math.hypot(p[0] - l.pts[i][0], p[1] - l.pts[i][1]), 0), 0);
    const floors = Math.abs(m.levels.find(l => l.id === su.level).order - m.levels.find(l => l.id === tu.level).order);
    return { legs, walk: len, cost: len + floors * LIFT_COST, floors, from: su, fromId: startUid, to: a };
  }

  function showRoute(a) {
    state.route = legsTo(state.start, a);
    setLevel(state.route.from.level);
    renderRouteBar();
  }
  function clearRoute() { state.route = null; routeLayer.removeAll(); $("routebar").hidden = true; }

  function drawRoute() {
    routeLayer.removeAll();
    const r = state.route;
    if (!r) return;
    r.legs.filter(l => l.level === state.level).forEach(l => {
      const path = l.pts.map(p => toLL(p[0], p[1]));
      routeLayer.add(new Graphic({ geometry: new Polyline({ paths: [path], spatialReference: { wkid: 4326 } }),
        symbol: { type: "simple-line", color: [53, 194, 163, 0.35], width: 9, cap: "round", join: "round" } }));
      routeLayer.add(new Graphic({ geometry: new Polyline({ paths: [path], spatialReference: { wkid: 4326 } }),
        symbol: { type: "simple-line", color: [53, 194, 163, 1], width: 3, style: "short-dash", cap: "round", join: "round" } }));
    });
    if (r.from.level === state.level) {
      const b = r.from.box, [x, y] = toLL((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
      routeLayer.add(new Graphic({ geometry: new Point({ longitude: x, latitude: y }),
        symbol: { type: "simple-marker", size: 14, color: [255, 255, 255, 1], outline: { color: [53, 194, 163, 1], width: 4 } } }));
    }
    if (r.legs.length > 1) {
      const [x, y] = toLL(state.meta.lift_x, 40);
      routeLayer.add(new Graphic({ geometry: new Point({ longitude: x, latitude: y }),
        symbol: { type: "text", text: "⇅ LIFT", color: "#ffffff", haloColor: "#0e1116", haloSize: 1.5, font: { size: 11, weight: "bold" } } }));
    }
  }

  function renderRouteBar() {
    const r = state.route, bar = $("routebar");
    if (!r) { bar.hidden = true; return; }
    const secs = Math.round(r.walk / WALK + r.floors * 40);
    const steps = [`From <b>${state.units[r.fromId].NAME}</b> (${levelShort(r.from.level)}), walk to the corridor`];
    if (r.floors) steps.push(`Take the lift to <b>${levelShort(r.to.LEVEL_ID)}</b>`);
    steps.push(`Go to <b>${r.to.UNIT_NAME}</b> — ${r.to.NAME} (${r.to.TAG_ID})`);
    const legBtns = r.legs.length > 1 ? r.legs.map(l => `<button data-lv="${l.level}">${levelShort(l.level)}</button>`).join("") : "";
    bar.innerHTML = `<div><b>${Math.round(r.walk)} m · ~${Math.max(1, Math.round(secs / 60))} min</b></div><ol>${steps.map(s => `<li>${s}</li>`).join("")}</ol>${legBtns}<button id="clearRoute">Clear</button>`;
    bar.hidden = false;
    bar.querySelectorAll("button[data-lv]").forEach(b => b.onclick = () => setLevel(b.dataset.lv));
    $("clearRoute").onclick = clearRoute;
  }

  // ---------- selection & details ----------
  function select(id, opts = {}) {
    const a = state.assets.find(x => x.ASSET_ID === id);
    if (!a) return;
    state.selected = id;
    if (a.LEVEL_ID !== state.level) setLevel(a.LEVEL_ID); else drawSelection();
    if (opts.zoom !== false) view.goTo({ target: a.graphic.geometry, zoom: Math.max(view.zoom, 20) }, { duration: 600 });
    renderDetail();
    renderList();
  }
  function drawSelection() {
    selLayer.removeAll();
    const a = state.assets.find(x => x.ASSET_ID === state.selected);
    if (!a || a.LEVEL_ID !== state.level) return;
    selLayer.add(new Graphic({ geometry: a.graphic.geometry,
      symbol: { type: "simple-marker", size: 26, color: [0, 0, 0, 0], outline: { color: [255, 255, 255, 0.95], width: 2 } } }));
  }

  function renderDetail() {
    const a = state.assets.find(x => x.ASSET_ID === state.selected), el = $("detail");
    if (!a) { el.innerHTML = `<p class="muted">Select an asset on the map or in the list.</p>`; return; }
    const al = alertsFor(a), s = STATUS[a.STATUS];
    const cal = a.NEXT_CALIBRATION ? `<span class="${a.NEXT_CALIBRATION < today() ? "bad" : ""}">${a.NEXT_CALIBRATION}</span>` : "n/a";
    const wos = state.workorders.filter(w => w.ASSET_ID === a.ASSET_ID);
    el.innerHTML = `
      <div class="detail-h"><div><h3>${a.NAME}</h3><div class="id">${a.ASSET_ID} · ${a.ASPAK_GROUP}</div></div>
        <span class="pill" style="background:${s.color}22;color:${s.color};border:1px solid ${s.color}">${s.label}</span></div>
      <dl class="props">
        <dt>Location</dt><dd>${a.UNIT_NAME} · ${levelShort(a.LEVEL_ID)}</dd>
        <dt>Home zone</dt><dd>${a.HOME_UNIT_NAME}${a.UNIT_ID !== a.HOME_UNIT_ID && a.STATUS === "Available" ? ' <span class="warn">(away)</span>' : ""}</dd>
        <dt>Last seen</dt><dd id="lastSeen">${ago(a.LAST_SEEN)}</dd>
        <dt>BLE tag</dt><dd>${a.TAG_ID} · <span class="${a.BATTERY_PCT < 20 ? "bad" : ""}">${a.BATTERY_PCT}%</span></dd>
        <dt>Next calibration</dt><dd>${cal}</dd>
        <dt>Last calibration</dt><dd>${a.LAST_CALIBRATION || "n/a"}</dd>
        <dt>Serial / year</dt><dd>${a.SERIAL_NO} · ${a.YEAR_ACQUIRED}</dd>
      </dl>
      ${al.length ? `<p class="warn" style="font-size:12px;margin:0 0 10px">${al.map(x => x.ic + " " + x.t).join("<br>")}</p>` : ""}
      <div class="actions">
        <button class="primary" id="goBtn">Directions</button>
        <button id="zoomBtn">Zoom to</button>
        <button id="woBtn">New work order</button>
      </div>
      <div class="wo"><h4>Work orders (${wos.length})</h4>
        ${wos.map(w => `<div class="item"><b>${w.WO_ID}</b> · ${w.WO_TYPE} · ${w.PRIORITY} · <i>${w.STATUS}</i><br>${w.DESCRIPTION}<br><span class="muted">${w.ASSIGNED_TO} · ${ago(w.CREATED)}</span></div>`).join("") || '<p class="muted" style="font-size:12px">None open.</p>'}
        <form id="woForm" hidden>
          <select name="type"><option>Corrective</option><option>Preventive</option><option>Calibration</option><option>Relocate</option></select>
          <select name="prio"><option>Medium</option><option>High</option><option>Critical</option><option>Low</option></select>
          <input name="desc" placeholder="Describe the issue" required />
          <button class="primary">Create (this session only)</button>
        </form>
      </div>`;
    $("goBtn").onclick = () => showRoute(a);
    $("zoomBtn").onclick = () => { setLevel(a.LEVEL_ID); view.goTo({ target: a.graphic.geometry, zoom: 21 }); };
    $("woBtn").onclick = () => { $("woForm").hidden = false; $("woForm").desc.focus(); };
    $("woForm").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      state.workorders.unshift({ WO_ID: `WO-NEW-${String(state.workorders.length + 1).padStart(4, "0")}`, ASSET_ID: a.ASSET_ID,
        WO_TYPE: f.type.value, PRIORITY: f.prio.value, STATUS: "Open", CREATED: simNow().toISOString(),
        ASSIGNED_TO: "Unassigned", DESCRIPTION: f.desc.value });
      renderDetail();
    };
  }

  // ---------- side panels ----------
  function buildUI() {
    const lv = $("floors");
    [...state.meta.levels].sort((a, b) => b.order - a.order).forEach(l => {
      const b = document.createElement("button"); b.dataset.id = l.id; b.textContent = l.short; b.title = l.name;
      b.onclick = () => setLevel(l.id); lv.appendChild(b);
    });
    $("legend").innerHTML = Object.values(STATUS).map(s => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join("") +
      `<span><i style="background:transparent;border:2px solid #ef5a5a"></i>Needs attention</span>`;

    $("startSel").innerHTML = START_POINTS.map(u => `<option value="${u}">${state.units[u].NAME} (${levelShort(state.units[u].LEVEL_ID)})</option>`).join("");
    $("startSel").onchange = (e) => { state.start = e.target.value; if (state.route) showRoute(state.route.to); };
    const types = [...new Set(state.assets.map(a => a.ASSET_TYPE))].sort();
    $("needType").innerHTML = types.map(t => `<option ${t === "Infusion Pump" ? "selected" : ""}>${t}</option>`).join("");
    $("typeFilter").innerHTML = `<option value="">All equipment types</option>` + types.map(t => `<option>${t}</option>`).join("");
    $("typeFilter").onchange = (e) => { state.type = e.target.value; refreshAll(); };
    $("search").oninput = (e) => { state.query = e.target.value.trim(); refreshAll(); };
    $("nearestBtn").onclick = findNearest;

    $("statusChips").innerHTML = Object.entries(STATUS).map(([k, s]) => `<button class="chip" data-s="${k}"><i style="background:${s.color}"></i>${s.label}</button>`).join("");
    $("statusChips").querySelectorAll(".chip").forEach(c => c.onclick = () => {
      const k = c.dataset.s; state.statusOn.has(k) ? state.statusOn.delete(k) : state.statusOn.add(k); refreshAll();
    });
    $("aboutBtn").onclick = () => $("about").showModal();
    if (window.AGOL_MAP_URL) { $("agolLink").href = window.AGOL_MAP_URL; $("agolLink").hidden = false; }
    refreshAll();
  }

  function refreshAll() {
    $("statusChips").querySelectorAll(".chip").forEach(c => c.classList.toggle("off", !state.statusOn.has(c.dataset.s)));
    refreshAssetVisibility(); renderKpis(); renderList(); renderAlerts();
  }

  function renderKpis() {
    const c = (f) => state.assets.filter(f).length;
    const k = [
      ["Tracked", state.assets.length, null],
      ["In use", c(a => a.STATUS === "In Use"), ["In Use"]],
      ["Available", c(a => a.STATUS === "Available"), ["Available"]],
      ["Down", c(a => a.STATUS === "Maintenance" || a.STATUS === "Out of Service"), ["Maintenance", "Out of Service"]]
    ];
    const allOn = state.statusOn.size === 4;
    $("kpis").innerHTML = k.map(([l, n, s], i) => {
      const on = s ? (!allOn && s.every(x => state.statusOn.has(x)) && state.statusOn.size === s.length) : allOn;
      return `<div class="kpi ${on ? "on" : ""}" tabindex="0" data-i="${i}"><b>${n}</b><span>${l}</span></div>`;
    }).join("");
    $("kpis").querySelectorAll(".kpi").forEach(el => el.onclick = () => {
      const s = k[el.dataset.i][2]; state.statusOn = new Set(s || Object.keys(STATUS)); refreshAll();
    });
  }

  function renderList() {
    const rows = state.assets.filter(matches).sort((a, b) => (a.LEVEL_ID === state.level ? 0 : 1) - (b.LEVEL_ID === state.level ? 0 : 1) || a.ASSET_ID.localeCompare(b.ASSET_ID));
    $("count").textContent = `(${rows.length})`;
    $("assetList").innerHTML = rows.map(a => `<li tabindex="0" data-id="${a.ASSET_ID}" class="${a.ASSET_ID === state.selected ? "sel" : ""}">
      <span class="s" style="background:${STATUS[a.STATUS].color}"></span>
      <span class="t">${a.NAME}<small>${a.ASSET_ID} · ${a.UNIT_NAME}</small></span><span class="lv">${levelShort(a.LEVEL_ID)}</span></li>`).join("");
    $("assetList").querySelectorAll("li").forEach(li => { li.onclick = () => select(li.dataset.id); li.onkeydown = (e) => { if (e.key === "Enter") select(li.dataset.id); }; });
  }

  function renderAlerts() {
    const rows = [];
    state.assets.forEach(a => alertsFor(a).forEach(x => rows.push({ a, ...x })));
    rows.sort((p, q) => q.sev - p.sev);
    $("alertCount").textContent = `(${rows.length})`;
    $("alerts").innerHTML = rows.map(r => `<li tabindex="0" data-id="${r.a.ASSET_ID}"><span class="ic">${r.ic}</span>
      <span class="t">${r.t}<small>${r.a.NAME} · ${r.a.UNIT_NAME}</small></span><span class="lv">${levelShort(r.a.LEVEL_ID)}</span></li>`).join("");
    $("alerts").querySelectorAll("li").forEach(li => li.onclick = () => select(li.dataset.id));
    const per = {};
    rows.filter(r => r.sev >= 2).forEach(r => per[r.a.LEVEL_ID] = (per[r.a.LEVEL_ID] || 0) + 1);
    document.querySelectorAll(".floors button").forEach(b => {
      b.querySelector(".badge")?.remove();
      if (per[b.dataset.id]) { const s = document.createElement("span"); s.className = "badge"; s.textContent = per[b.dataset.id]; b.appendChild(s); }
    });
  }

  function findNearest() {
    const type = $("needType").value;
    const cands = state.assets.filter(a => a.ASSET_TYPE === type && a.STATUS === "Available" && !(a.NEXT_CALIBRATION && a.NEXT_CALIBRATION < today()));
    if (!cands.length) { clearRoute(); $("nearestMsg").textContent = `No calibrated ${type.toLowerCase()} is available right now.`; return; }
    const best = cands.map(a => legsTo(state.start, a)).sort((p, q) => p.cost - q.cost)[0];
    const skipped = state.assets.filter(a => a.ASSET_TYPE === type && a.STATUS === "Available").length - cands.length;
    $("nearestMsg").textContent = `${best.to.NAME} in ${best.to.UNIT_NAME} (${levelShort(best.to.LEVEL_ID)}), ${Math.round(best.walk)} m away.` +
      (skipped ? ` ${skipped} skipped: calibration overdue.` : "");
    state.selected = best.to.ASSET_ID;
    renderDetail(); renderList();
    showRoute(best.to);
    const ext = best.legs[0].pts.map(p => toLL(p[0], p[1]));
    view.goTo({ target: new Polyline({ paths: [ext], spatialReference: { wkid: 4326 } }), zoom: 19.6 }, { duration: 600 });
  }

  // ---------- simulated BLE / RTLS feed ----------
  function tick() {
    const movers = state.assets.filter(a => a.STATUS === "In Use" && (simNow() - new Date(a.LAST_SEEN)) / 60000 < 30);
    for (let i = 0; i < 6 && movers.length; i++) {
      const a = movers.splice(Math.floor(Math.random() * movers.length), 1)[0];
      const b = state.meta.units[a.UNIT_ID].box, m = 1.4;
      a.X_LOCAL = Math.min(b[2] - m, Math.max(b[0] + m, a.X_LOCAL + (Math.random() - 0.5) * 2.4));
      a.Y_LOCAL = Math.min(b[3] - m, Math.max(b[1] + m, a.Y_LOCAL + (Math.random() - 0.5) * 2.4));
      a.LAST_SEEN = simNow().toISOString();
      a.graphic.geometry = pointFor(a);
    }
    // stationary tags still heartbeat
    state.assets.forEach(a => { if (a.STATUS !== "In Use" && (simNow() - new Date(a.LAST_SEEN)) / 60000 < 30 && Math.random() < 0.3) a.LAST_SEEN = simNow().toISOString(); });
    drawSelection();
    const sel = state.assets.find(x => x.ASSET_ID === state.selected);
    if (sel && $("lastSeen")) $("lastSeen").textContent = ago(sel.LAST_SEEN);
  }
});

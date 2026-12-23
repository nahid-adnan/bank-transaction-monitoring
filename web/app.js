/* report.py writes the data in here. Everything below runs offline, with no libraries. */
const data = /*DATA*/ null;

const el = (id) => document.getElementById(id);
const cash = (cents) =>
  new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 }).format(cents / 100);
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const when = (text) => new Date(text.slice(0, 10) + "T00:00").toLocaleDateString("en-AU", { day: "numeric", month: "short" });
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

const CHECKS = {
  "Split cash deposits": { colour: "var(--split)", short: "Split cash" },
  "Money passed straight on": { colour: "var(--pass)", short: "Passed on" },
  "Quiet account wakes up": { colour: "var(--quiet)", short: "Quiet account" },
  "Income far above profile": { colour: "var(--profile)", short: "High income" },
};
const NAMES = Object.keys(CHECKS);
const TYPES = ["Employee", "Student", "Sole trader", "Retiree"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
const KINDS = {
  salary: "Salary",
  pension: "Pension",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
  card_purchase: "Card purchase",
  cash_deposit: "Cash deposit",
  cash_withdrawal: "Cash withdrawal",
};

const state = {
  check: null,
  also: null,
  type: null,
  month: null,
  search: "",
  open: null,
  group: "all",
  version: "final",
};
let shown = [];

const byId = (id) => data.cases.find((c) => c.id === id);
const isCredit = (kind) => ["salary", "pension", "transfer_in", "cash_deposit"].includes(kind);
const alerts = (c) => c.reasons.map((check, i) => ({ check, month: +c.first[i].slice(5, 7) - 1 }));
const version = (name) => data.versions.find((v) => v.check === name);
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

/* ---------- Tooltips, buttons and linked highlighting ---------- */

const tip = el("tip");
function showTip(html, x, y) {
  tip.innerHTML = html;
  tip.style.opacity = 1;
  tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, x + 14)) + "px";
  tip.style.top = Math.max(8, y - tip.offsetHeight - 12) + "px";
}
const hideTip = () => (tip.style.opacity = 0);

function hover(node, html) {
  const text = () => (typeof html === "function" ? html() : html);
  node.addEventListener("pointermove", (e) => showTip(text(), e.clientX, e.clientY));
  node.addEventListener("pointerleave", hideTip);
  node.addEventListener("focus", () => {
    const r = node.getBoundingClientRect();
    showTip(text(), r.left + r.width / 2, r.top);
  });
  node.addEventListener("blur", hideTip);
}

/* Make a shape inside a chart work like a button, for a mouse, a finger or a keyboard. */
function button(node, label, action) {
  node.setAttribute("tabindex", "0");
  node.setAttribute("role", "button");
  node.setAttribute("aria-label", label);
  node.addEventListener("click", action);
  node.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      action();
    }
  });
}

/* Point at a customer anywhere and the same customer lights up in every chart. */
let linked = null;
function link(id) {
  if (id === linked) return;
  linked = id;
  document.querySelectorAll(".lit").forEach((n) => n.classList.remove("lit"));
  if (id) document.querySelectorAll(`[data-c="${id}"], [data-who~="${id}"]`).forEach((n) => n.classList.add("lit"));
}
document.addEventListener("pointerover", (e) => {
  const node = e.target.closest && e.target.closest("[data-c]");
  link(node ? node.dataset.c : null);
});

/* ---------- Filters ---------- */

/* Each chart ignores its own filter, so you can still see the options you did not pick. */
function pick(skip) {
  return data.cases.filter(
    (c) =>
      c.id.includes(state.search) &&
      (skip === "type" || !state.type || c.segment === state.type) &&
      (skip === "check" || !state.also || c.reasons.includes(state.also)) &&
      alerts(c).some(
        (a) =>
          (skip === "check" || !state.check || a.check === state.check) &&
          (skip === "month" || state.month === null || a.month === state.month),
      ),
  );
}

function set(changes) {
  Object.assign(state, changes);
  draw();
}

function reset() {
  el("search").value = "";
  set({ check: null, also: null, type: null, month: null, search: "" });
}

function openCase(c) {
  if (!shown.includes(c)) reset();
  show(c.id, true);
}

function filterBar() {
  const chip = (name, dot, label) => `<button class="chip" data-check="${name}">${dot}${label}</button>`;
  const options = (list) => list.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  el("bar").innerHTML =
    chip("", "", "All checks") +
    NAMES.map((n) => chip(n, `<i class="dot" style="background:${CHECKS[n].colour}"></i>`, n)).join("") +
    `<select id="type" aria-label="Customer type"><option value="">All customer types</option>${options(TYPES.map((t) => [t, t]))}</select>` +
    `<select id="month" aria-label="Month the alert started"><option value="">All months</option>${options(MONTHS.map((m, i) => [i, m]))}</select>` +
    `<div class="end"><button class="link" id="reset">Reset</button></div>`;
  document.querySelectorAll("[data-check]").forEach((b) => {
    b.onclick = () => set({ check: b.dataset.check === state.check ? null : b.dataset.check || null, also: null });
  });
  el("type").onchange = (e) => set({ type: e.target.value || null });
  el("month").onchange = (e) => set({ month: e.target.value === "" ? null : +e.target.value });
  el("search").oninput = (e) => set({ search: e.target.value.toUpperCase().trim() });
  el("reset").onclick = reset;
}

/* ---------- The opening picture: five deposits and a limit you can move ---------- */

function hero() {
  const c = byId("C020");
  const deposits = c.txns.filter((t) => t[1] === "cash_deposit" && t[4] && t[2] >= 500000);
  const total = deposits.reduce((sum, t) => sum + t[2], 0);
  const floor = 206;
  const scale = 140 / 1000000;
  el("hero").innerHTML =
    `<svg viewBox="0 0 560 236" role="img" aria-label="Five cash deposits under $10,000 that add up to ${cash(total)}">` +
    deposits
      .map((t, i) => {
        const h = t[2] * scale;
        const x = 34 + i * 100;
        return (
          `<rect class="deposit" data-v="${t[2]}" x="${x}" y="${floor - h}" width="64" height="${h}" rx="4" style="animation-delay:${i * 0.12}s"/>` +
          `<text class="big" x="${x + 32}" y="${floor - h + 24}" text-anchor="middle" style="fill:#071421;font-size:15px">${cash(t[2])}</text>` +
          `<text x="${x + 32}" y="${floor + 20}" text-anchor="middle" style="font-size:13.5px">${when(t[0])}</text>`
        );
      })
      .join("") +
    `<path d="M20 ${floor}H560" stroke="var(--muted)"/><g id="line"><path d="M20 0H560" stroke="var(--gold)" stroke-width="2" stroke-dasharray="7 5"/>` +
    `<text id="linename" x="560" y="-9" text-anchor="end" style="fill:var(--gold);font-size:15px;font-weight:600"></text></g></svg>`;

  function move(limit) {
    const over = deposits.filter((t) => t[2] >= limit * 100).length;
    el("line").style.transform = `translateY(${floor - limit * 100 * scale}px)`;
    el("linename").textContent = `$${limit.toLocaleString("en-AU")} ${limit === 10000 ? "report limit" : "if the limit moved"}`;
    document.querySelectorAll(".deposit").forEach((r) => r.classList.toggle("over", +r.dataset.v >= limit * 100));
    el("limitsay").textContent =
      limit === 10000
        ? `Five deposits, ${cash(total)} in total. None reaches the limit.`
        : `${over || "None"} of the 5 deposits would be reported.`;
  }
  el("limit").oninput = (e) => move(+e.target.value);
  el("open020").onclick = () => openCase(c);
  move(10000);
}

/* ---------- Headline numbers ---------- */

function tiles(list) {
  const top = list.reduce((best, c) => (!best || c.largest > best.largest ? c : best), null);
  const before = version("Whole review queue, first version").false_alarms;
  const after = version("Whole review queue, final version").false_alarms;
  const tile = (to, name, value, note) =>
    `<a class="panel kpi" href="#${to}"><small>${name}</small><b>${value}</b><i>${note}</i></a>`;
  el("kpis").innerHTML =
    tile("crowdpanel", "Customers to review", `${list.length} of ${data.customers}`, "Flagged by at least one check") +
    tile("overlappanel", "Alerts on two checks", list.filter((c) => c.reasons.length > 1).length, "Flagged for two reasons") +
    tile("review", "Largest alert", top ? cash(top.largest) : "–", top ? `Customer ${top.id}` : "No customers match") +
    tile("reportspanel", "Cash reports due", data.reports.length, "All customers") +
    tile("everyone", "Fewer false alarms", `${before} → ${after}`, "First version to final, all customers");
  if (top) el("kpis").children[2].addEventListener("click", () => show(top.id));
}

/* ---------- The crowd: bubbles that regroup themselves ---------- */

const GROUPS = {
  all: [["", () => true]],
  check: NAMES.map((n) => [CHECKS[n].short, (c) => c.reasons[0] === n]),
  type: TYPES.map((t) => [t, (c) => c.segment === t]),
  honest: [
    ["Needed a closer look", (c) => c.real],
    ["✓ Honest", (c) => !c.real],
  ],
};

/* Start on a spiral, then pull every bubble to the middle while pushing overlapping bubbles apart. */
function pack(bubbles, squash) {
  bubbles.forEach((b, i) => {
    b.x = Math.cos(i * 2.4) * i * 7;
    b.y = Math.sin(i * 2.4) * i * 5;
  });
  for (let step = 0; step < 300; step++) {
    const pull = 0.07 * Math.max(0, 1 - step / 240);
    for (const b of bubbles) {
      b.x -= b.x * pull * squash;
      b.y -= b.y * pull;
    }
    for (let i = 0; i < bubbles.length; i++) {
      for (let j = i + 1; j < bubbles.length; j++) {
        const a = bubbles[i];
        const b = bubbles[j];
        const gap = Math.hypot(b.x - a.x, b.y - a.y) || 0.01;
        const push = (a.r + b.r + 3 - gap) / 2;
        if (push <= 0) continue;
        const dx = ((b.x - a.x) / gap) * push;
        const dy = ((b.y - a.y) / gap) * push;
        a.x -= dx;
        a.y -= dy;
        b.x += dx;
        b.y += dy;
      }
    }
  }
}

function crowd(list) {
  const box = el("crowd");
  const W = Math.max(300, box.clientWidth);
  const narrow = W < 560;
  const H = !narrow ? 392 : state.group === "all" ? 350 : 480;
  const honest = state.group === "honest";
  if (!box.firstChild) {
    box.innerHTML = `<svg role="group" aria-label="Flagged customers as bubbles"><g id="names"></g></svg>`;
    for (const c of data.cases) {
      const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
      g.setAttribute("class", "bubble");
      g.dataset.c = c.id;
      g.innerHTML = `<circle/><text class="tag" text-anchor="middle"></text><text class="sum" text-anchor="middle"></text>`;
      button(g, `${c.id}, ${cash(c.largest)}`, () => show(c.id, true));
      hover(
        g,
        () =>
          `<b>${cash(c.largest)}</b>${c.id} · ${c.segment}<br>${c.reasons.join("<br>")}` +
          (state.group === "honest" ? `<br>${c.real ? "⚑" : "✓"} ${esc(c.answer)}` : ""),
      );
      box.firstChild.append(g);
    }
  }
  const svg = box.firstChild;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

  const all = data.cases.reduce((sum, c) => sum + c.largest, 0);
  const size = Math.sqrt((W * H * (narrow ? 0.27 : 0.31)) / (Math.PI * all));
  const groups = GROUPS[state.group]
    .map(([name, test]) => ({
      name,
      bubbles: list
        .filter(test)
        .map((c) => ({ c, r: size * Math.sqrt(c.largest) }))
        .sort((a, b) => b.r - a.r),
    }))
    .filter((g) => g.bubbles.length);

  /* Pack each group on its own, then line the groups up: side by side on a wide screen, two rows on a phone. */
  for (const g of groups) {
    pack(g.bubbles, groups.length === 1 ? 0.55 : 1);
    g.left = Math.min(...g.bubbles.map((b) => b.x - b.r));
    g.top = Math.min(...g.bubbles.map((b) => b.y - b.r));
    g.width = Math.max(...g.bubbles.map((b) => b.x + b.r)) - g.left;
    g.height = Math.max(...g.bubbles.map((b) => b.y + b.r)) - g.top;
  }
  const columns = narrow ? Math.ceil(groups.length / 2) : groups.length;
  const lines = [];
  for (let i = 0; i < groups.length; i += columns) lines.push(groups.slice(i, i + columns));
  const label = state.group === "all" ? 0 : 30;
  const room = H / Math.max(1, lines.length);
  /* If the groups do not fit, shrink every bubble by the same amount so the areas can still be compared. */
  const fit = Math.min(
    1,
    ...lines.map((line) => (W - 8 - 16 * (line.length - 1)) / line.reduce((sum, g) => sum + g.width, 0)),
    ...groups.map((g) => (room - label - 8) / g.height),
  );
  const placed = [];
  lines.forEach((line, row) => {
    const spare = (W - line.reduce((sum, g) => sum + g.width * fit, 0)) / (line.length + 1);
    let x = spare;
    for (const g of line) {
      const y = room * row + label + (room - label - g.height * fit) / 2;
      for (const b of g.bubbles) {
        b.x = x + (b.x - g.left) * fit;
        b.y = y + (b.y - g.top) * fit;
        b.r *= fit;
        placed.push(b);
      }
      g.x = x + (g.width * fit) / 2;
      g.y = y - 12;
      x += g.width * fit + spare;
    }
  });
  el("names").innerHTML = groups
    .map(
      (g) =>
        `<text x="${g.x.toFixed(1)}" y="${g.y.toFixed(1)}" text-anchor="middle" class="groupname">${g.name}${g.name ? ` · ${g.bubbles.length}` : ""}</text>`,
    )
    .join("");

  const spot = new Map(placed.map((b) => [b.c.id, b]));
  svg.querySelectorAll(".bubble").forEach((g) => {
    const b = spot.get(g.dataset.c);
    g.classList.toggle("gone", !b);
    g.setAttribute("tabindex", b ? 0 : -1);
    if (!b) return;
    const [circle, tag, sum] = g.children;
    g.style.transform = `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px)`;
    circle.setAttribute("r", b.r.toFixed(1));
    circle.style.fill = honest ? (b.c.real ? "var(--pass)" : "var(--quiet)") : CHECKS[b.c.reasons[0]].colour;
    tag.textContent = b.r > 17 ? (honest && !b.c.real ? "✓ " : "") + b.c.id : honest && !b.c.real ? "✓" : "";
    tag.setAttribute("y", b.r > 33 ? -2 : 4);
    sum.textContent = b.r > 33 ? cash(b.c.largest) : "";
    sum.setAttribute("y", 13);
  });

  document.querySelectorAll("#group button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.g === state.group));
  el("crowdkey").innerHTML = honest
    ? `<span><i class="dot" style="background:var(--pass)"></i>Planted pattern</span><span><i class="dot" style="background:var(--quiet)"></i>✓ Honest customer</span>`
    : NAMES.map((n) => `<span><i class="dot" style="background:${CHECKS[n].colour}"></i>${n}</span>`).join("") +
      `<span>Colour shows the check with the most points</span>`;

  const three = [...list].sort((a, b) => b.largest - a.largest).slice(0, 3);
  const good = list.filter((c) => !c.real).length;
  el("say").textContent = !list.length
    ? "No customers match. Try Reset."
    : !honest
      ? "Which of these would you investigate first?"
      : (three.length === 3 && three.every((c) => !c.real) ? "The three largest are all honest. " : "") +
        `${good} of the ${list.length} customers shown ${good === 1 ? "is" : "are"} honest. The amount alone cannot tell you.`;
}

/* ---------- Where the checks overlap ---------- */

function overlap() {
  const list = pick("check");
  const both = (a, b) => list.filter((c) => c.reasons.includes(a) && c.reasons.includes(b)).length;
  const at = {
    "Income far above profile": [284, 236],
    "Split cash deposits": [88, 92],
    "Money passed straight on": [474, 88],
    "Quiet account wakes up": [466, 396],
  };
  const radius = (n) => 14.5 * Math.sqrt(n);
  let links = "";
  let nodes = "";
  NAMES.forEach((a, i) =>
    NAMES.slice(i + 1).forEach((b) => {
      const n = both(a, b);
      if (!n) return;
      const [x1, y1] = at[a];
      const [x2, y2] = at[b];
      const on = !state.also || (state.check === a && state.also === b);
      links +=
        `<g class="bond${on ? "" : " off"}" data-a="${a}" data-b="${b}"><path d="M${x1} ${y1}L${x2} ${y2}" stroke="${CHECKS[a].colour}" stroke-width="${Math.max(3, n * 2.6)}"/>` +
        `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="transparent" stroke-width="30"/>` +
        `<circle cx="${(x1 * 0.42 + x2 * 0.58).toFixed(0)}" cy="${(y1 * 0.42 + y2 * 0.58).toFixed(0)}" r="14" fill="var(--bg)" stroke="var(--muted)"/>` +
        `<text class="big" x="${(x1 * 0.42 + x2 * 0.58).toFixed(0)}" y="${(y1 * 0.42 + y2 * 0.58 + 5).toFixed(0)}" text-anchor="middle" style="font-size:14px">${n}</text></g>`;
    }),
  );
  NAMES.forEach((name) => {
    const n = list.filter((c) => c.reasons.includes(name)).length;
    const [x, y] = at[name];
    const r = radius(n);
    const off = state.check && state.check !== name && state.also !== name;
    nodes +=
      `<g class="node${off ? " off" : ""}" data-n="${name}"><circle cx="${x}" cy="${y}" r="${Math.max(12, r).toFixed(1)}" fill="${n ? CHECKS[name].colour : "var(--raise)"}"/>` +
      `<text class="big" x="${x}" y="${y + (r > 60 ? 4 : 8)}" text-anchor="middle" style="fill:#071421;font-size:${r > 60 ? 38 : 24}px">${n}</text>` +
      `<text x="${x}" y="${r > 60 ? y + 26 : y + Math.max(12, r) + 20}" text-anchor="middle" style="font-size:14.5px;font-weight:600;fill:${r > 60 ? "#071421" : "var(--ink)"}">${CHECKS[name].short}</text></g>`;
  });
  const two = list.filter((c) => c.reasons.length > 1).length;
  el("overlap").innerHTML =
    `<svg viewBox="0 0 560 480" role="group" aria-label="How many customers each check flagged, and how many were flagged by two">${links}${nodes}` +
    `<text class="big" x="26" y="410" style="font-size:52px">${two}</text><text x="26" y="436" style="font-size:15px">${two === 1 ? "customer" : "customers"} set off two checks.</text>` +
    `<text x="26" y="457" style="font-size:15px">${two ? "High income is in every overlap." : ""}</text></svg>`;

  el("overlap")
    .querySelectorAll(".node")
    .forEach((g) => {
      const name = g.dataset.n;
      const mine = list.filter((c) => c.reasons.includes(name));
      const alone = mine.filter((c) => c.reasons.length === 1).length;
      hover(g, `<b>${plural(mine.length, "customer")}</b>${name}<br>${alone} flagged by this check alone`);
      button(g, `Filter by ${name}`, () => set({ check: state.check === name && !state.also ? null : name, also: null }));
    });
  el("overlap")
    .querySelectorAll(".bond")
    .forEach((g) => {
      const { a, b } = g.dataset;
      hover(g, `<b>${plural(both(a, b), "customer")}</b>${a}<br>and ${b.toLowerCase()}`);
      button(g, `Filter by ${a} and ${b}`, () =>
        set(state.check === a && state.also === b ? { check: null, also: null } : { check: a, also: b }),
      );
    });
}

/* ---------- Everyone at the bank, one square each ---------- */

function squares() {
  const box = el("squares");
  const list = pick("type");
  const first = state.version === "first";
  const W = Math.max(300, box.clientWidth);
  const narrow = W < 560;
  const groups = [...TYPES, "Cash business"].map((name) => ({
    name,
    total: data.types[name],
    flagged: list.filter((c) => c.segment === name),
    extra: first ? data.extra.filter((x) => x.segment === name) : [],
  }));

  /* Ten squares high on a wide screen, or full-width blocks on a phone. */
  const gap = 14;
  let cell = 18;
  const blockWidth = (g) => (narrow ? W : Math.max(g.name.length * 7.8, Math.ceil(g.total / 10) * cell));
  if (narrow) cell = W / 22;
  else while (cell > 9 && groups.reduce((sum, g) => sum + blockWidth(g), 0) + gap * 4 > W) cell -= 0.25;

  let x = 0;
  let y = 0;
  let s = "";
  for (const g of groups) {
    const rows = narrow ? Math.ceil(g.total / 22) : 10;
    const dim = state.type && state.type !== g.name ? " off" : "";
    s +=
      `<g class="type${dim}" data-t="${g.name}"><rect x="${x}" y="${y}" width="${blockWidth(g)}" height="${narrow ? 22 : 40}" fill="transparent"/>` +
      `<text x="${x}" y="${y + 14}" style="font-size:14px;font-weight:600;fill:var(--ink)">${g.name}</text>` +
      `<text x="${narrow ? W : x}" y="${narrow ? y + 14 : y + 32}" text-anchor="${narrow ? "end" : "start"}" style="font-size:13px">${g.flagged.length + g.extra.length} of ${g.total}</text></g><g class="block${dim}">`;
    const top = y + (narrow ? 22 : 42);
    for (let i = 0; i < g.total; i++) {
      const col = narrow ? i % 22 : Math.floor(i / 10);
      const row = narrow ? Math.floor(i / 22) : i % 10;
      const c = g.flagged[i];
      const extra = !c && g.extra[i - g.flagged.length];
      const place = `x="${(x + col * cell).toFixed(1)}" y="${(top + row * cell).toFixed(1)}" width="${(cell - 2.5).toFixed(1)}" height="${(cell - 2.5).toFixed(1)}" rx="3"`;
      if (c) s += `<rect class="one" data-c="${c.id}" ${place} fill="${CHECKS[c.reasons[0]].colour}"/>`;
      else if (extra) s += `<rect class="shop" data-shop="${extra.id}" ${place} style="animation-delay:${i * 45}ms"/>`;
      else s += `<rect class="rest" ${place}/>`;
    }
    s += "</g>";
    if (narrow) y = top + rows * cell + 12;
    else x += blockWidth(g) + gap;
  }
  const H = narrow ? y : 42 + 10 * cell;
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H.toFixed(0)}" role="group" aria-label="All customers by type, with flagged customers in colour">${s}</svg>`;

  box.querySelectorAll(".type").forEach((g) => {
    const name = g.dataset.t;
    if (TYPES.includes(name)) button(g, `Filter by ${name}`, () => set({ type: state.type === name ? null : name }));
  });
  box.querySelectorAll(".one").forEach((r) => {
    const c = byId(r.dataset.c);
    hover(r, `<b>${c.id}</b>${c.reasons.join("<br>")}<br>Largest alert ${cash(c.largest)}`);
    r.addEventListener("click", () => show(c.id, true));
    r.classList.toggle("sel", c.id === state.open);
  });
  box
    .querySelectorAll(".shop")
    .forEach((r) =>
      hover(
        r,
        `<b>${r.dataset.shop}, an honest shop</b>Regular takings, in line with what it told the bank. The final version clears it.`,
      ),
    );

  el("squarekey").innerHTML =
    NAMES.map((n) => `<span><i class="dot" style="background:${CHECKS[n].colour}"></i>${CHECKS[n].short}</span>`).join("") +
    (first ? `<span><i class="dot" style="background:var(--gold)"></i>Honest shop, flagged by mistake</span>` : "");
  const n = groups.reduce((sum, g) => sum + g.flagged.length + g.extra.length, 0);
  const shops = data.extra.length;
  document.querySelectorAll("#version button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === state.version));
  el("squaresay").textContent = first
    ? `${n} of ${data.customers} get a closer look. ${shops} of them are honest shops with regular takings.`
    : `${n} of ${data.customers} get a closer look. Asking what is normal for each customer cleared the ${shops} shops.`;
}

/* ---------- The days behind the alerts ---------- */

let playing = 0;
function calendar() {
  cancelAnimationFrame(playing);
  playing = 0;
  const list = pick("month");
  const box = el("calendar");
  const W = Math.max(300, box.clientWidth);
  /* Six small calendars: three across on a wide panel, two across on a phone. */
  const across = W < 430 ? 2 : 3;
  const space = 22;
  const cell = Math.min(26, (W - space * (across - 1)) / across / 7);
  const days = new Map();
  for (const c of list) {
    if (state.month !== null && !alerts(c).some((a) => a.month === state.month)) continue;
    for (const t of c.txns) {
      if (!t[4]) continue;
      const day = t[0].slice(0, 10);
      const d = days.get(day) || { in: 0, out: 0, who: new Set(), top: null, big: 0 };
      d[isCredit(t[1]) ? "in" : "out"] += t[2];
      d.who.add(c.id);
      if (t[2] > d.big) Object.assign(d, { big: t[2], top: c });
      days.set(day, d);
    }
  }
  const corner = (m) => [(m % across) * (cell * 7 + space), Math.floor(m / across) * (cell * 6 + 40)];
  const level = (d) => {
    const dollars = (d.in + d.out) / 100;
    return dollars > 50000 ? 4 : dollars > 20000 ? 3 : dollars > 5000 ? 2 : 1;
  };
  let s = "";
  let n = 0;
  MONTHS.forEach((name, m) => {
    const [left, top] = corner(m);
    const first = (new Date(Date.UTC(2026, m, 1)).getUTCDay() + 6) % 7; // 0 is Monday
    const length = new Date(Date.UTC(2026, m + 1, 0)).getUTCDate();
    s += `<g class="month${state.month === m ? " on" : ""}" data-m="${m}"><rect x="${left}" y="${top}" width="${(cell * 7 - 3).toFixed(1)}" height="24" rx="6"/><text x="${left + 7}" y="${top + 17}">${name}</text></g>`;
    for (let date = 1; date <= length; date++, n++) {
      const day = `2026-0${m + 1}-${String(date).padStart(2, "0")}`;
      const d = days.get(day);
      const at = first + date - 1;
      const x = left + (at % 7) * cell;
      const y = top + 29 + Math.floor(at / 7) * cell;
      s += `<rect class="day${d ? " l" + level(d) : ""}" data-n="${n}" data-day="${day}"${d ? ` data-who="${[...d.who].join(" ")}"` : ""} x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(cell - 3).toFixed(1)}" height="${(cell - 3).toFixed(1)}" rx="4"/>`;
    }
  });
  const H = Math.ceil(6 / across) * (cell * 6 + 40) - 8;
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H.toFixed(0)}" role="group" aria-label="Alert money by day, January to June 2026">${s}</svg>`;

  box.querySelectorAll(".month").forEach((g) => {
    const m = +g.dataset.m;
    button(g, `Show alerts that started in ${MONTHS[m]}`, () => set({ month: state.month === m ? null : m }));
  });
  box.querySelectorAll(".day").forEach((r) => {
    const d = days.get(r.dataset.day);
    hover(
      r,
      d
        ? `<b>${when(r.dataset.day)}</b>${d.in ? `In ${cash(d.in)}<br>` : ""}${d.out ? `Out ${cash(d.out)}<br>` : ""}${[...d.who].join(", ")}`
        : `<b>${when(r.dataset.day)}</b>No alert money`,
    );
    if (d) r.addEventListener("click", () => openCase(d.top));
  });
  el("daykey").innerHTML =
    "<span>Less</span>" + [1, 2, 3, 4].map((n) => `<i class="day l${n}"></i>`).join("") + "<span>More money in alerts</span>";

  const rest = () => {
    playing = 0;
    el("playdays").textContent = "▶ Play";
    box.querySelectorAll(".day").forEach((r) => r.classList.remove("later", "now"));
    el("daysay").textContent =
      state.month === null
        ? "Select a day to open its case, or a month to filter."
        : `Alerts that started in ${MONTHS[state.month]}. Select it again to clear.`;
  };
  rest();
  el("playdays").onclick = () => {
    if (playing) {
      cancelAnimationFrame(playing);
      return rest();
    }
    const cells = [...box.querySelectorAll(".day")];
    let began = null;
    el("playdays").textContent = "■ Stop";
    const step = (time) => {
      began = began ?? time;
      const part = Math.min(1, (time - began) / 9000);
      const now = Math.min(180, Math.floor((calm ? Math.ceil(part * 6) / 6 : part) * 181));
      let sum = 0;
      cells.forEach((r, n) => {
        r.classList.toggle("later", n > now);
        r.classList.toggle("now", n === now);
        const d = n <= now && days.get(r.dataset.day);
        if (d) sum += d.in + d.out;
      });
      el("daysay").textContent = `${when(cells[now].dataset.day)}: ${cash(sum)} has moved through alerts so far.`;
      if (part < 1) playing = requestAnimationFrame(step);
      else setTimeout(() => playing && document.contains(cells[0]) && rest(), 2200);
    };
    playing = requestAnimationFrame(step);
  };
}

/* ---------- Review queue and case file ---------- */

function table(list) {
  el("rows").innerHTML = "";
  for (const c of list) {
    const row = document.createElement("tr");
    row.dataset.id = row.dataset.c = c.id;
    row.title = c.reasons.join(" + ");
    row.innerHTML =
      `<td><button>${c.id}</button></td><td class="wide">${c.segment}</td>` +
      `<td><span class="tags">${c.reasons.map((r) => `<i class="dot" style="background:${CHECKS[r].colour}"></i>`).join("")}</span> <span class="wide">${c.reasons.map((r) => CHECKS[r].short).join(" + ")}</span></td>` +
      `<td class="n">${c.points}</td><td class="n">${cash(c.largest)}</td>`;
    row.onclick = () => show(c.id);
    el("rows").append(row);
  }
}

function plot(c) {
  const box = el("plot");
  const W = Math.max(330, box.clientWidth);
  const H = 250;
  const split = c.reasons.includes("Split cash deposits");
  const middle = c.reasons.includes("Money passed straight on") ? 128 : 158;
  const start = Date.parse("2026-01-01T00:00Z");
  const x = (time) => 8 + ((Date.parse(time.replace(" ", "T") + "Z") - start) / (181 * 864e5)) * (W - 20);
  const biggest = (credit) => Math.max(1, ...c.txns.filter((t) => isCredit(t[1]) === credit).map((t) => t[2]));
  const scale = Math.min((middle - 18) / Math.max(split ? 1100000 : 0, biggest(true)), (226 - middle) / biggest(false));
  let s = "";
  MONTHS.forEach((name, i) => {
    const p = x(`2026-0${i + 1}-01 00:00`);
    s += `<path d="M${p} 12V232" stroke="#1d3a53"/><text x="${p + 4}" y="246">${name}</text>`;
  });
  if (split) {
    const p = middle - 1000000 * scale;
    s += `<path d="M8 ${p}H${W - 10}" stroke="var(--gold)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${W - 10}" y="${p - 6}" text-anchor="end" style="fill:var(--gold);font-weight:600">$10,000</text>`;
  }
  for (const flagged of [0, 1]) {
    c.txns.forEach((t, i) => {
      if (t[4] !== flagged) return;
      const h = Math.max(2, t[2] * scale);
      const up = isCredit(t[1]);
      s += `<rect data-i="${i}" x="${(x(t[0]) - 3.5).toFixed(1)}" y="${(up ? middle - h : middle).toFixed(1)}" width="7" height="${h.toFixed(1)}" rx="2" fill="var(--${up ? "in" : "out"})" opacity="${flagged ? 1 : 0.3}"/>`;
    });
  }
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Money in and out for ${c.id}, January to June 2026">${s}<path d="M8 ${middle}H${W - 10}" stroke="#7f9ab0"/></svg>`;

  /* Find the nearest transaction, so thin columns are easy to point at. */
  const svg = box.firstChild;
  svg.onpointermove = (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) * W) / r.width;
    const py = ((e.clientY - r.top) * W) / r.width;
    let best = null;
    let nearest = 15;
    svg.querySelectorAll("rect").forEach((bar) => {
      const above = +bar.getAttribute("y") < middle - 0.1;
      const d =
        Math.abs(+bar.getAttribute("x") + 3.5 - px) + (above === py < middle ? 0 : 20) - (c.txns[bar.dataset.i][4] ? 2 : 0);
      if (d < nearest) [nearest, best] = [d, bar];
    });
    if (!best) return hideTip();
    const t = c.txns[best.dataset.i];
    showTip(`<b>${cash(t[2])}</b>${when(t[0])} · ${KINDS[t[1]]}${t[3] ? " · " + t[3] : ""}`, e.clientX, e.clientY);
  };
  svg.onpointerleave = hideTip;
}

function show(id, jump) {
  const c = byId(id);
  if (!c) return;
  state.open = id;
  const at = shown.indexOf(c);
  const note = (n) =>
    `<div class="note" style="--c:${CHECKS[n.check].colour}"><b>${n.check}</b><p>${esc(n.seen)}</p>` +
    `<p><em>Could be innocent:</em> ${esc(n.innocent)}</p><p><em>Check next:</em> ${esc(n.next)}</p></div>`;
  el("case").innerHTML =
    `<div class="top"><div><span class="id">${c.id}</span> <span class="meta">${c.segment} · ${cash(c.declared)} a month on file · ${c.points} points</span></div>` +
    `<div class="nav"><button id="prev">← Previous</button> <button id="next">Next →</button></div></div>` +
    `<div class="key" style="margin:10px 0 4px"><span><i class="dot" style="background:var(--in)"></i>Money in</span><span><i class="dot" style="background:var(--out)"></i>Money out</span><span>Strong colour: part of an alert. Pale: everything else.</span></div>` +
    `<div id="plot"></div>${c.notes.map(note).join("")}<p style="margin-top:14px"><button id="reveal" aria-expanded="false">Show the answer</button></p><div id="answer" hidden></div>`;
  plot(c);
  const move = (by) => shown.length && show(shown[(at + by + shown.length) % shown.length].id);
  el("prev").onclick = () => move(-1);
  el("next").onclick = () => move(1);
  el("reveal").onclick = () => {
    const answer = el("answer");
    answer.hidden = !answer.hidden;
    answer.textContent = `${c.real ? "⚑ Planted pattern: " : "✓ Honest customer: "}${c.answer}.`;
    el("reveal").textContent = answer.hidden ? "Show the answer" : "Hide the answer";
    el("reveal").setAttribute("aria-expanded", String(!answer.hidden));
  };
  document.querySelectorAll("#rows tr").forEach((r) => r.classList.toggle("active", r.dataset.id === id));
  document.querySelectorAll(".bubble, .one").forEach((n) => n.classList.toggle("sel", n.dataset.c === id));
  if (jump) el("case").scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
}

/* ---------- Choose the window yourself ---------- */

function chooser() {
  const days = (s) => +s.version.match(/\d+/)[0];
  const chosen = data.settings.findIndex((s) => days(s) === 21);
  const people = data.settings[0].found + data.settings[0].missed;
  const alarms = Math.max(...data.settings.map((s) => s.false));
  const first = data.settings[0];
  const say = [
    `The first version used the same limits for everyone. All ${first.false} busy shops set it off, and it still missed ${first.missed} people.`,
    `Comparing the cash with what each customer told the bank to expect helps a little. Seven days is too short for deposits spread five days apart, so ${data.settings[1].missed} people are still missed.`,
    `Everyone is found now, but ${data.settings[2].false} cash businesses still set off a false alarm.`,
    `Everyone is found, with ${data.settings[3].false} false alarm. This is the window I chose.`,
    "No false alarms at all, but a longer window makes it easier for regular takings to hide a short burst of extra cash.",
  ];
  const dots = (n) => Array.from({ length: n }, (_, i) => `<i style="transition-delay:${(i % 40) * 6}ms"></i>`).join("");
  el("total").textContent = people;
  el("found").innerHTML = dots(people);
  el("false").innerHTML = dots(alarms);
  el("days").max = data.settings.length - 1;
  el("stops").innerHTML = data.settings
    .map(
      (s, i) =>
        `<button data-i="${i}"><b>${days(s)} days</b>${i === 0 ? "First version" : i === chosen ? "Chosen" : ""}</button>`,
    )
    .join("");

  function choose(i) {
    const s = data.settings[i];
    el("days").value = i;
    el("days").setAttribute("aria-valuetext", s.version);
    el("days").style.setProperty("--p", (i / (data.settings.length - 1)) * 100 + "%");
    [...el("found").children].forEach((d, n) => (d.className = n < s.found ? "yes" : "miss"));
    [...el("false").children].forEach((d, n) => (d.className = n < s.false ? "alarm" : ""));
    el("foundn").innerHTML = `${s.found}${s.missed ? ` <small>${s.missed} missed</small>` : ""}`;
    el("falsen").textContent = s.false;
    el("verdict").textContent = say[i];
    el("stops")
      .querySelectorAll("button")
      .forEach((b) => b.setAttribute("aria-pressed", +b.dataset.i === i));
  }
  el("days").oninput = (e) => choose(+e.target.value);
  el("stops")
    .querySelectorAll("button")
    .forEach((b) => (b.onclick = () => choose(+b.dataset.i)));
  choose(chosen);
}

/* ---------- Tables that never change ---------- */

function tables() {
  const row = (cells) => `<tr>${cells.map(([text, right]) => `<td${right ? ' class="n"' : ""}>${text}</td>`).join("")}</tr>`;
  el("versions").innerHTML = data.versions
    .map((v) => row([[v.check], [v.flagged, 1], [v.found, 1], [v.missed, 1], [v.false_alarms, 1]]))
    .join("");
  el("reports").innerHTML = data.reports
    .map((r) => row([[r.customer_id], [when(r.txn_time)], [KINDS[r.kind]], [cash(r.amount_cents), 1]]))
    .join("");
}

/* ---------- Draw everything ---------- */

function draw() {
  shown = pick();
  el("count").textContent = `${shown.length} of ${data.cases.length} customers`;
  document
    .querySelectorAll(".chip[data-check]")
    .forEach((b) => b.setAttribute("aria-pressed", (b.dataset.check || null) === state.check));
  el("type").value = state.type || "";
  el("month").value = state.month === null ? "" : state.month;
  tiles(shown);
  crowd(shown);
  overlap();
  squares();
  calendar();
  table(shown);
  if (shown.length) show(shown.some((c) => c.id === state.open) ? state.open : shown[0].id);
  else {
    state.open = null;
    el("case").innerHTML = "<p>No customers match. Try another ID or press Reset.</p>";
  }
}

el("lead").textContent =
  `${data.customers} fictional customers · ${data.transactions.toLocaleString("en-AU")} transactions · January to June 2026 · No real bank data`;
document.querySelectorAll("#group button").forEach((b) => (b.onclick = () => ((state.group = b.dataset.g), crowd(shown))));
document.querySelectorAll("#version button").forEach((b) => (b.onclick = () => ((state.version = b.dataset.v), squares())));
filterBar();
hero();
tables();
chooser();
draw();

let width = innerWidth;
addEventListener("resize", () => {
  if (innerWidth === width) return;
  width = innerWidth;
  draw();
});

import { sample, parseCsv, localPlan, execute } from "./analysis.mjs";
import { dshResultCommand } from "./shared/command.ts";
import { chartCalendarOrdinal } from "./shared/chart.ts";

const $ = (selector) => document.querySelector(selector);
const fmt = (n) => n.toLocaleString("zh-CN", { maximumFractionDigits: 6 });
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function action(text, fn) {
  const button = el("button", text);
  button.type = "button";
  button.onclick = fn;
  return button;
}
function table(headers, rows) {
  const grid = el("table"),
    head = grid.createTHead().insertRow(),
    body = grid.createTBody();
  for (const name of headers) head.append(el("th", name));
  for (const row of rows) {
    const tr = body.insertRow();
    for (const value of row) tr.insertCell().append(value);
  }
  return grid;
}

const config = await fetch("/config").then((r) => r.json());
if (config.domain !== "unclassified") throw Error("请检查数据域配置。");
let source,
  last,
  pending,
  generation = 0;
const ai = $("#ai"),
  question = $("#question"),
  status = $("#status");
ai.checked = false;
ai.disabled = !config.model;
$("#model").textContent = config.model || "未配置 API 密钥，可离线提问。";
ai.onchange = () => {
  $("#mode").textContent = ai.checked ? "DeepSeek · 本地计算" : "本地计算";
};
function clear() {
  pending?.abort();
  pending = last = null;
  $("#answers").replaceChildren();
  $("#intro").hidden = false;
  status.textContent = question.value = "";
  $(".primary").disabled = false;
  ai.disabled = !config.model;
}
$("#clear").onclick = clear;
function suggestions(fields) {
  const key = fields.findIndex((f) => f.numeric);
  const groups = fields.filter((f, i) => i !== key).slice(0, 2);
  const examples = groups.map((g) => "按" + g.name + "汇总" + fields[key]?.name + "，画图");
  if (key === -1) examples.length = 0;
  examples.push("按" + (groups.at(-1) ?? fields[0]).name + "计数");
  question.placeholder = "例如，" + examples[0];
  $("#suggestions").replaceChildren(
    ...examples.map((q) =>
      action(q, () => {
        question.value = q;
        question.focus();
      }),
    ),
  );
}
async function load(name, file) {
  const seq = ++generation;
  try {
    if (file?.size > 2_000_000) throw Error("文件超过 2 MB，请选用较小的 CSV。");
    const text = file ? await file.text() : sample;
    const data = parseCsv(text);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    if (seq !== generation) return;
    clear();
    const fingerprint = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(
      "",
    );
    source = { ...data, name, fingerprint, workspace: "local-tab", sourceRun: crypto.randomUUID() };
    ai.checked = false;
    ai.onchange();
    $("#name").textContent = name;
    $("#info").textContent = data.rows.length + " 行 · " + data.fields.length + " 列 · UTF-8";
    $("#fields").replaceChildren(
      ...data.fields.map((f) => {
        const item = el("li");
        item.append(el("b", f.name), f.numeric ? "数值" : "文本");
        return item;
      }),
    );
    $("#columns").open = innerWidth > 850 && data.fields.length <= 10;
    suggestions(data.fields);
  } catch (e) {
    if (seq === generation) status.textContent = e.message + " 当前数据未切换。";
  }
}
$("#file").onchange = (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file) load(file.name, file);
};
$("#open").onclick = () => $("#file").click();
$("#reset").onclick = () => load("站点访问 · 合成示例");
$("#preview").onclick = () =>
  inspect(
    "原表",
    source.rows.map((_, i) => i),
  );
$("#close").onclick = () => $("dialog").close();
$("dialog").onclose = () => {
  $("#raw").replaceChildren();
  $("#next").onclick = $("#prev").onclick = null;
};
function inspect(title, indices) {
  let page = 0;
  const pages = Math.ceil(indices.length / 50);
  function render() {
    $("#page").textContent = page + 1 + " / " + pages;
    $("#prev").disabled = page === 0;
    $("#next").disabled = page === pages - 1;
    $("#raw").replaceChildren(
      table(
        ["记录序号", ...source.fields.map((f) => f.name)],
        indices.slice(50 * page, 50 * page + 50).map((i) => [String(i + 1), ...source.rows[i]]),
      ),
    );
    $("#raw").scrollTop = 0;
  }
  $("#prev").onclick = () => {
    page--;
    render();
  };
  $("#next").onclick = () => {
    page++;
    render();
  };
  $("#caption").textContent = title + " · " + indices.length + " 条记录";
  $("#proof").textContent = source.name + " · 文本 SHA-256 " + source.fingerprint;
  render();
  $("dialog").showModal();
}

function trend(rows, metric) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const add = (name, attrs, text) => {
    const elem = document.createElementNS(svg.namespaceURI, name);
    for (const [key, value] of Object.entries(attrs)) elem.setAttribute(key, value);
    if (text) elem.textContent = text;
    svg.append(elem);
  };
  svg.setAttribute("viewBox", "0 0 840 270");
  svg.setAttribute("class", "line");
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    metric + "：" + rows.map((r) => r.label + " " + fmt(r.value)).join("，"),
  );
  const values = rows.map((r) => r.value),
    max = Math.max(...values),
    min = Math.min(...values);
  const day = rows.map((r) => chartCalendarOrdinal(r.label)),
    span = day.at(-1) - day[0];
  for (let i = 0; i < 5; i++) {
    const y = 26 + 47 * i;
    add("line", { x1: 84, y1: y, x2: 785, y2: y, stroke: "#dbe7e6", "stroke-dasharray": "4 4" });
  }
  let previous;
  for (const [i, row] of rows.entries()) {
    const x = 84 + ((day[i] - day[0]) / span) * 701;
    const y = max === min ? 120 : 26 + (188 * (max - row.value)) / (max - min);
    if (previous && day[i] === day[i - 1] + 1)
      add("line", { x1: previous.x, y1: previous.y, x2: x, y2: y, stroke: "#078476", "stroke-width": 3 });
    previous = { x, y };
    add("circle", { cx: x, cy: y, r: 5, fill: "#078476" });
    if (rows.length <= 7 || i === 0 || i === rows.length - 1) {
      add("text", { x, y: y - 11, "text-anchor": "middle" }, fmt(row.value));
      add("text", { x, y: 250, "text-anchor": "middle" }, row.label);
    }
  }
  return svg;
}

function answer(q, result, engine, plan) {
  const { dimension, metric, rows, groups, chart } = result;
  const root = el("article"),
    nav = el("nav"),
    panel = el("div");
  const proof = (label) => inspect(dimension + " · " + label, groups.get(label).indices);
  const chartButton = action("图表", () => switchTo("chart")),
    gridButton = action("表格", () => switchTo("table"));
  chartButton.disabled = !chart;
  function save() {
    const { workspace, sourceRun, fingerprint } = source;
    const blob = new Blob(
      [
        JSON.stringify(
          {
            workspace,
            sourceRun,
            fingerprint,
            question: q,
            engine,
            plan,
            dimension,
            metric,
            rows,
            chart,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const a = el("a");
    a.href = URL.createObjectURL(blob);
    a.download = "ABI-" + sourceRun + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  nav.append(chartButton, gridButton, action("导出结果", save));
  function switchTo(view) {
    if (view === "chart" && !chart) {
      status.textContent = "当前结果不适合绘图，请核对完整表格。";
      return;
    }
    status.textContent = "";
    gridButton.setAttribute("aria-pressed", view === "table");
    chartButton.setAttribute("aria-pressed", view === "chart");
    panel.replaceChildren();
    if (view === "table") {
      let start = 0;
      function draw() {
        const area = el("div", null, "scroll");
        area.tabIndex = 0;
        area.append(
          table(
            [dimension, metric, "来源记录"],
            rows
              .slice(start, start + 100)
              .map(({ label, value }) => [
                action(label, () => proof(label)),
                fmt(value),
                String(groups.get(label).indices.length),
              ]),
          ),
        );
        panel.replaceChildren(area);
        if (rows.length > 100) {
          const pager = el("div", null, "row pager");
          const prev = action("上一页", () => {
              start -= 100;
              draw();
            }),
            next = action("下一页", () => {
              start += 100;
              draw();
            });
          prev.disabled = start === 0;
          next.disabled = start + 100 >= rows.length;
          pager.append(prev, start + 1 + " – " + Math.min(start + 100, rows.length), next);
          panel.append(pager);
        }
      }
      draw();
    } else if (chart.chartType === "line") {
      const area = el("div", null, "scroll");
      area.append(trend(rows, metric));
      panel.append(area, el("p", "缺失日期不连线。切换到表格可查看各组原始记录。"));
    } else {
      const bars = el("div", null, "bars");
      for (const { label, value } of rows) {
        const meter = el("meter");
        meter.max = rows[0].value || 1;
        meter.value = value;
        meter.setAttribute("aria-label", label);
        bars.append(
          action(label, () => proof(label)),
          meter,
          el("b", fmt(value)),
        );
      }
      panel.append(bars, el("p", "点击分组名称查看原始记录。"));
    }
  }
  $("#intro").hidden = true;
  root.append(
    el("h2", metric + " · 按" + dimension + "分组"),
    el(
      "p",
      engine +
        " · " +
        source.name +
        " · 全表 " +
        source.rows.length +
        " 条记录 · " +
        rows.length +
        " 组 · 批次 " +
        source.sourceRun.slice(0, 8),
    ),
    nav,
    panel,
  );
  if (!chart)
    root.append(el("p", "为避免误读，图表仅展示 2–12 组简短标签的完整结果，分类柱状图要求非负值。"));
  $("#answers").append(el("p", q, "ask"), root);
  switchTo(result.view);
  last = { root, switchTo, save };
  root.scrollIntoView({ block: "nearest" });
}

$("form").onsubmit = async (event) => {
  event.preventDefault();
  const q = question.value.trim();
  if (!q || pending || !source) return;
  status.textContent = "";
  const command = dshResultCommand(q);
  if (command) {
    if (!last) {
      status.textContent = "请先完成一次分组查询。";
      return;
    }
    if (command === "save") last.save();
    else last.switchTo(command);
    last.root.scrollIntoView({ block: "nearest" });
    question.value = "";
    return;
  }
  const current = source,
    controller = new AbortController();
  pending = controller;
  $(".primary").disabled = ai.disabled = true;
  try {
    let plan,
      engine = "离线解析";
    if (ai.checked) {
      status.textContent = "DeepSeek 正在选择计算方式…";
      const res = await fetch("/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, fields: current.fields }),
        signal: controller.signal,
      });
      const reply = await res.json();
      if (!res.ok) throw Error(reply.error || "无法获取模型计划。");
      plan = reply.plan;
      engine = reply.model;
    } else plan = localPlan(q, current.fields);
    if (pending !== controller || current !== source) return;
    answer(q, execute(current, plan), engine, plan);
    if (question.value.trim() === q) question.value = "";
  } catch (e) {
    if (pending === controller) status.textContent = e.message;
  } finally {
    if (pending === controller) {
      pending = null;
      $(".primary").disabled = false;
      ai.disabled = !config.model;
      question.focus();
    }
  }
};
await load("站点访问 · 合成示例");

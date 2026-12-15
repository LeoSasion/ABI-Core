import { projectChart, chartCalendarOrdinal } from "./shared/chart.ts";

export const operations = { sum: "合计", mean: "平均值", count: "记录数" };
export const sample = [
  "日期,站点,访问次数",
  "2026-06-01,南站,120",
  "2026-06-01,北站,95",
  "2026-06-02,西站,160",
  "2026-06-02,南站,102",
  "2026-06-03,北站,178",
  "2026-06-03,西站,125",
  "2026-06-04,南站,168",
  "2026-06-04,西站,104",
  "2026-06-05,北站,128",
  "2026-06-05,西站,242",
  "2026-06-06,南站,203",
  "2026-06-06,北站,159",
].join("\n");

const decimal = /^-?(?:0|[1-9]\d*)(?:\.\d{1,6})?$/;
export function parseCsv(text) {
  if (!text || text.length > 2_000_000 || /[\0\uFFFD]/u.test(text))
    throw Error("请选择 2 MB 以内的 UTF-8 CSV。");
  const records = [];
  let row = [],
    field = "",
    quoted = false,
    closed = false;
  text = text.replace(/^\uFEFF/u, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? "\n";
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === "," || ch === "\n") {
      row.push(field.trim());
      if (row.length > 48) throw Error("单表最多支持 48 列、20,000 条记录。");
      if (ch === "\n") {
        if (row.length > 1 || row[0]) {
          if (records.length - 1 >= 20_000) throw Error("单表最多支持 48 列、20,000 条记录。");
          records.push(row);
        }
        row = [];
      }
      closed = false;
      field = "";
    } else if (ch === '"' && !field && !closed) quoted = true;
    else if (closed || ch === '"') throw Error("请核对 CSV 引号和分隔符。");
    else field += ch;
  }
  if (quoted || records.length < 2) throw Error("请检查表头、引号和数据行。");
  const [names, ...rows] = records;
  if (new Set(names).size !== names.length || names.some((n) => !n || n.length > 64 || /[\r\n]/.test(n)))
    throw Error("表头请使用不同的非空列名，每列不超过 64 字。");
  if (rows.some((r) => r.length !== names.length)) throw Error("部分记录的列数与表头不一致。");
  const fields = names.map((name, i) => ({
    name,
    numeric: rows.every((r) => r[i].length <= 24 && decimal.test(r[i])),
  }));
  return { fields, rows };
}

export function validatePlan(plan, fields) {
  const { group, measure, operation, view } = plan ?? {};
  if (
    !Number.isInteger(group) ||
    !fields[group] ||
    typeof operation !== "string" ||
    !Object.hasOwn(operations, operation) ||
    !["chart", "table"].includes(view) ||
    Object.keys(plan).some((k) => !["group", "measure", "operation", "view"].includes(k)) ||
    (operation === "count"
      ? measure !== -1
      : !Number.isInteger(measure) || !fields[measure]?.numeric || measure === group)
  )
    throw Error("无法确定分组与数值列。请明确写出列名及合计、平均或计数。");
  return { group, measure, operation, view };
}

// A narrow grammar keeps offline questions from silently dropping filters.
export function localPlan(question, fields) {
  const q = question.trim().replace(/[。！?!？]$/u, "");
  const suffix = /[，, ]?(用表格展示|表格|画柱状图|画折线图|画图|用图表展示|看趋势)$/u.exec(q);
  const view = suffix?.[1].includes("表格") ? "table" : "chart";
  const text = suffix ? q.slice(0, suffix.index) : q;
  const matches = [];
  for (const [group, f] of fields.entries()) {
    for (const prefix of ["按" + f.name, "按" + f.name + "分组"]) {
      if (!text.startsWith(prefix)) continue;
      const task = text.slice(prefix.length).replace(/^[，, ]/u, "");
      if (["计数", "统计记录数", "统计行数"].includes(task))
        matches.push({ group, measure: -1, operation: "count", view });
      for (const [measure, m] of fields.entries()) {
        if (!m.numeric || group === measure) continue;
        for (const [operation, phrases] of [
          ["sum", ["汇总" + m.name, "合计" + m.name, m.name + "合计", "求" + m.name + "总和"]],
          ["mean", ["平均" + m.name, "求" + m.name + "平均值", m.name + "平均值"]],
        ])
          if (phrases.includes(task)) matches.push({ group, measure, operation, view });
      }
    }
  }
  if (matches.length !== 1)
    throw Error("离线模式支持按一列汇总、求平均或计数。可选下方示例，或开启 DeepSeek。");
  return matches[0];
}

export function execute(data, input) {
  const { group, measure, operation, view } = validatePlan(input, data.fields);
  const groups = new Map();
  for (const [i, r] of data.rows.entries()) {
    const key = r[group];
    if (!key) throw Error("分组列有空值，请补全后重新载入。");
    if (!groups.has(key)) groups.set(key, { total: 0n, indices: [] });
    const bucket = groups.get(key);
    bucket.indices.push(i);
    if (measure === -1) continue;
    // Exact fixed-point accumulation, including negative values below one.
    const [whole, fraction = ""] = r[measure].split(".");
    bucket.total += BigInt(whole + fraction.padEnd(6, "0"));
  }
  const rows = Array.from(groups, ([label, { total, indices }]) => {
    if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER))
      throw Error("合计超出精确显示范围，请调整原表单位。");
    const value =
      operation === "count"
        ? indices.length
        : Number(total) / 1e6 / (operation === "mean" ? indices.length : 1);
    return { label, value };
  });
  const dates = rows.every(
    (r) => r.label.length === rows[0].label.length && chartCalendarOrdinal(r.label) !== null,
  );
  if (dates) rows.sort((a, b) => a.label.localeCompare(b.label));
  else rows.sort((a, b) => b.value - a.value);
  const chart = projectChart(
    { type: dates ? "line" : "bar", x: "label", y: "value" },
    {
      rows,
      sourceRowCount: groups.size,
      fieldUnits: { value: measure === -1 ? "行" : "数值" },
    },
    true,
  );
  const metric = (data.fields[measure]?.name ?? "") + operations[operation];
  return {
    dimension: data.fields[group].name,
    metric,
    rows,
    groups,
    chart,
    view: chart ? view : "table",
  };
}

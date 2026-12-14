const millisecondsPerDay = 86_400_000;

export function chartCalendarOrdinal(value: string): number | null {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u.test(value)) return null;
  if (value.length === 7) return Number(value.slice(0, 4)) * 12 + Number(value.slice(5)) - 1;
  const day = new Date(value);
  return Number.isFinite(day.valueOf()) && day.toISOString().slice(0, 10) === value
    ? day.valueOf() / millisecondsPerDay
    : null;
}

export function isCnyUnit(unit: string | null | undefined) {
  return /^(?:元|人民币|人民币元|CNY|RMB|¥|￥)$/i.test(unit?.trim() ?? "");
}

export type ChartSpec = {
  chartType: "line" | "bar";
  xField: string;
  yField: string;
  unit: string;
  period?: { from: string; through: string };
};

type Snapshot = {
  rows: Array<Record<string, string | number | boolean | null>>;
  sourceRowCount: number;
  fieldUnits?: Record<string, string>;
};

/** Only complete, unambiguous groups may be charted. Never take plotted values from the model. */
export function projectChart(
  hint: Record<string, unknown> | undefined,
  block: Snapshot,
  allowUnitless = false,
): ChartSpec | undefined {
  if (
    !hint ||
    !["line", "bar", "leaderboard"].includes(String(hint.type)) ||
    hint.series ||
    hint.seriesField ||
    hint.grainField
  )
    return;
  const xField = hint.x;
  const yField = hint.y ?? hint.resultField;
  if (typeof xField !== "string" || typeof yField !== "string" || xField === yField) return;
  if (Array.isArray(hint.dimensions) && hint.dimensions.some((field) => field !== xField)) return;
  const unit =
    block.fieldUnits && Object.hasOwn(block.fieldUnits, yField) ? block.fieldUnits[yField] : undefined;
  if (
    !unit ||
    !(
      (allowUnitless && unit === "数值") ||
      isCnyUnit(unit) ||
      /^(?:count|rows|件|次|人|笔|单|个|行|款|家|天|倍)$/i.test(unit)
    )
  )
    return;
  const { rows, sourceRowCount } = block;
  // Leave dense and possibly cut-off results in the table, including capped
  // category results whose returned order cannot establish a global ranking.
  if (
    rows.length < 2 ||
    rows.length > 12 ||
    rows.length !== sourceRowCount ||
    (typeof hint.rowLimit === "number" && rows.length >= hint.rowLimit)
  )
    return;
  const dimensions = new Set<string>();
  let numericCount = 0;
  for (const row of rows) {
    const x = row[xField],
      y = row[yField];
    if (
      !Object.hasOwn(row, xField) ||
      !Object.hasOwn(row, yField) ||
      typeof x !== "string" ||
      !x.trim() ||
      x !== x.trim() ||
      x.length > 60 ||
      dimensions.has(x) ||
      (y !== null && (typeof y !== "number" || !Number.isFinite(y)))
    )
      return;
    dimensions.add(x);
    if (y !== null) numericCount += 1;
  }
  if (numericCount < 2) return;
  const labels = [...dimensions];
  if (
    labels.every((value) => value.length === labels[0].length && chartCalendarOrdinal(value) !== null)
  ) {
    if (numericCount !== rows.length && (labels[0].length !== 7 || !isCnyUnit(unit))) return;
    labels.sort();
    const period = { from: labels[0], through: labels[labels.length - 1] };
    return { chartType: "line", xField, yField, unit, period };
  }
  if (numericCount !== rows.length || hint.type === "line" || rows.some((row) => Number(row[yField]) < 0))
    return;
  return { chartType: "bar", xField, yField, unit };
}

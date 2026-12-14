export type DshResultCommand = "save" | "table" | "chart";

/** Closed display/review requests over the preceding verified result. */
export function dshResultCommand(text: string): DshResultCommand | null {
  const request = text.trim().replace(/\s*[。！.!]+$/u, "");
  if (["保存这次结果", "保存本次结果", "保存这次成果"].includes(request)) return "save";
  if (["用表格展示", "用表格看下", "看表格", "查看表格", "查看数据"].includes(request)) return "table";
  if (["用图表展示", "画个图给我看", "画个图", "看图表", "查看图表"].includes(request)) return "chart";
  return null;
}

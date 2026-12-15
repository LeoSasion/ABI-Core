import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { execute, localPlan, parseCsv, sample } from "../analysis.mjs";
import { createApp } from "../server.mjs";
import { unclassifiedDomainPack } from "../shared/domain.ts";
import { dshResultCommand } from "../shared/command.ts";

const data = parseCsv(sample);
const query = "按站点汇总访问次数，画图";
const sum = localPlan(query, data.fields);

test("CSV limit counts data records, excluding the header and trailing empty lines", () => {
  const csv = "站点,读数\n" + "甲,1\n".repeat(19_999) + "乙,2";
  for (const suffix of ["", "\n", "\r\n\r\n", "\n  \n"]) {
    assert.equal(parseCsv(csv + suffix).rows.length, 20_000);
  }
  for (const suffix of ["\n丙,3", "\n\n丙,3\n"]) {
    assert.throws(() => parseCsv(csv + suffix), /20,000/);
  }
});

test("a display suffix selects the view without changing the calculation", () => {
  for (const [suffix, view] of [
    ["，用表格展示", "table"], [" 表格。", "table"], ["，用图表展示", "chart"], ["", "chart"],
  ]) {
    const plan = localPlan("按站点汇总访问次数" + suffix, data.fields);
    assert.deepEqual(plan, { ...sum, view });
    assert.equal(execute(data, plan).view, view);
  }
});

test("empty domain, deterministic group values and source indices", () => {
  assert.equal(unclassifiedDomainPack.id, "unclassified");
  for (const k of ["objectTypes", "semanticFields", "linkKeys", "functionContracts", "actionGates"])
    assert.deepEqual(unclassifiedDomainPack[k], []);
  const result = execute(data, sum);
  assert.equal(result.chart.chartType, "bar");
  assert.deepEqual(
    result.rows.map((r) => r.value),
    [631, 593, 560],
  );
  assert.deepEqual(result.groups.get("西站").indices, [2, 5, 7, 9]);
  assert.equal(dshResultCommand("用表格展示"), "table");
  assert.equal(dshResultCommand("画个图"), "chart");
  assert.equal(dshResultCommand("重新查询并画个图"), null);
  assert.throws(() => localPlan("只要北站，" + query, data.fields));
});

test("calendar sort, mean, row count and no partial charts", () => {
  const result = execute(data, localPlan("按日期求访问次数平均值", data.fields));
  assert.equal(result.chart.chartType, "line");
  assert.equal(result.rows[0].value, 107.5);
  const count = execute(data, localPlan("按日期计数，表格", data.fields));
  assert.equal(count.view, "table");
  assert.equal(count.rows[0].value, 2);
  const large = parseCsv("组,值\n" + Array.from({ length: 13 }, (_, i) => i + ",1").join("\n"));
  assert.equal(execute(large, { ...sum, group: 0, measure: 1 }).view, "table");
  assert.throws(() => execute(data, { ...sum, measure: 99 }));
  assert.throws(() => execute(data, { ...sum, rows: [] }));
  assert.throws(() => execute(data, { ...sum, operation: "filter" }));
});

test("CSV syntax, exact signed sum, missing values and safe numeric limits", () => {
  const input = parseCsv('\uFEFF组,值\r\n"A,""B",0.3\r\n"A,""B",-0.1\r\n"C\nD",-1');
  const plan = { ...sum, group: 0, measure: 1 };
  const result = execute(input, plan);
  assert.deepEqual(result.rows, [
    { label: 'A,"B', value: 0.2 },
    { label: "C\nD", value: -1 },
  ]);
  assert.equal(result.chart, undefined);
  for (const invalid of ["x,x\n1,2", "x,y\n1", 'x,y\n1,"bad', 'x,y\n1,"a"z'])
    assert.throws(() => parseCsv(invalid));
  for (const invalid of ["x,y\n,1", "x,y\ns,", "x,y\ns,12345678912345", "x,y\ns,1e10"])
    assert.throws(() => execute(parseCsv(invalid), plan));
});

test("only the question and field metadata reach the model, tool text cannot supply answers", async (t) => {
  let calls = 0;
  const app = createApp({
    key: "test",
    model: "stub",
    request: async (url, options) => {
      calls++;
      const payload = JSON.parse(options.body);
      const user = JSON.parse(payload.messages[1].content);
      assert.deepEqual(user, {
        columns: data.fields.map((f, index) => ({ index, ...f })),
        question: query,
      });
      assert.equal(payload.tools[0].function.name, "group_rows");
      return Response.json({
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              content: "Incomplete response",
              tool_calls: [
                {
                  function: {
                    name: "group_rows",
                    arguments: JSON.stringify(calls === 1 ? sum : { ...sum, measure: 100 }),
                  },
                },
              ],
            },
          },
        ],
      });
    },
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => app.close());
  const origin = "http://127.0.0.1:" + app.address().port;
  const post = () =>
    fetch(origin + "/plan", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ question: query, ...data }),
    });
  const response = await post();
  assert.deepEqual((await response.json()).plan, sum);
  assert.equal((await post()).status, 422);
  assert.equal(calls, 2);
  assert.equal((await fetch(origin + "/package.json")).status, 404);
  assert.equal((await fetch(origin + "/config").then((r) => r.json())).domain, "unclassified");
});

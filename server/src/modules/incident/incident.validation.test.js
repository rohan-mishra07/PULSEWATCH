import test from "node:test";
import assert from "node:assert/strict";

import {
  resourceIdSchema,
  workspaceParamsSchema,
  incidentParamsSchema,
  listIncidentsQuerySchema,
} from "./incident.validation.js";

test("accepts valid workspace and incident IDs", () => {
  const workspaceResult = workspaceParamsSchema.safeParse({
    workspaceId: "cm9workspace_123-abc",
  });
  const incidentResult = incidentParamsSchema.safeParse({
    workspaceId: "  ws-123  ",
    incidentId: "inc_456-XYZ",
  });

  assert.equal(workspaceResult.success, true);
  assert.equal(workspaceResult.data.workspaceId, "cm9workspace_123-abc");
  assert.equal(incidentResult.success, true);
  assert.equal(incidentResult.data.workspaceId, "ws-123");
  assert.equal(incidentResult.data.incidentId, "inc_456-XYZ");
});

test("accepts an ID at the 128-character boundary", () => {
  const id = "a".repeat(128);
  const result = resourceIdSchema.safeParse(id);

  assert.equal(result.success, true);
  assert.equal(result.data, id);
});

test("rejects empty and whitespace-only IDs", () => {
  assert.equal(
    workspaceParamsSchema.safeParse({ workspaceId: "" }).success,
    false
  );
  assert.equal(
    workspaceParamsSchema.safeParse({ workspaceId: "   " }).success,
    false
  );
  assert.equal(
    incidentParamsSchema.safeParse({ workspaceId: "ws-1", incidentId: "" })
      .success,
    false
  );
});

test("rejects malformed resource IDs", () => {
  const invalidIds = [
    "id with spaces",
    "../escape",
    "id/slash",
    "id?query=1",
    "id;drop",
    "id.dot",
    "id@mail",
    123,
  ];

  for (const invalidId of invalidIds) {
    assert.equal(resourceIdSchema.safeParse(invalidId).success, false);
  }
});

test("rejects IDs longer than 128 characters", () => {
  const tooLong = "a".repeat(129);

  assert.equal(
    workspaceParamsSchema.safeParse({ workspaceId: tooLong }).success,
    false
  );
  assert.equal(
    incidentParamsSchema.safeParse({
      workspaceId: "ws-1",
      incidentId: tooLong,
    }).success,
    false
  );
});

test("rejects unknown parameter fields", () => {
  assert.equal(
    workspaceParamsSchema.safeParse({ workspaceId: "ws-1", extra: "1" })
      .success,
    false
  );
  assert.equal(
    incidentParamsSchema.safeParse({
      workspaceId: "ws-1",
      incidentId: "inc-1",
      extra: "1",
    }).success,
    false
  );
});

test("accepts valid OPEN and RESOLVED statuses", () => {
  const openResult = listIncidentsQuerySchema.safeParse({ status: "OPEN" });
  const resolvedResult = listIncidentsQuerySchema.safeParse({
    status: "RESOLVED",
  });

  assert.equal(openResult.success, true);
  assert.equal(openResult.data.status, "OPEN");
  assert.equal(resolvedResult.success, true);
  assert.equal(resolvedResult.data.status, "RESOLVED");
});

test("rejects invalid status values", () => {
  const invalidStatuses = ["open", "resolved", "CLOSED", "PENDING", ""];

  for (const status of invalidStatuses) {
    assert.equal(
      listIncidentsQuerySchema.safeParse({ status }).success,
      false
    );
  }
});

test("accepts valid monitorId filter and rejects invalid monitorId", () => {
  const valid = listIncidentsQuerySchema.safeParse({
    monitorId: "monitor_123-abc",
  });
  assert.equal(valid.success, true);
  assert.equal(valid.data.monitorId, "monitor_123-abc");

  assert.equal(
    listIncidentsQuerySchema.safeParse({ monitorId: "" }).success,
    false
  );
  assert.equal(
    listIncidentsQuerySchema.safeParse({ monitorId: "bad id!" }).success,
    false
  );
  assert.equal(
    listIncidentsQuerySchema.safeParse({ monitorId: "m".repeat(129) }).success,
    false
  );
});

test("applies default integer page and limit when omitted", () => {
  const result = listIncidentsQuerySchema.safeParse({});

  assert.equal(result.success, true);
  assert.strictEqual(result.data.page, 1);
  assert.strictEqual(result.data.limit, 20);
  assert.equal(result.data.status, undefined);
  assert.equal(result.data.monitorId, undefined);
});

test("accepts minimum and maximum pagination boundaries as integers", () => {
  const minResult = listIncidentsQuerySchema.safeParse({
    page: "1",
    limit: "1",
  });
  const maxResult = listIncidentsQuerySchema.safeParse({
    page: "10000",
    limit: "100",
  });

  assert.equal(minResult.success, true);
  assert.strictEqual(minResult.data.page, 1);
  assert.strictEqual(minResult.data.limit, 1);

  assert.equal(maxResult.success, true);
  assert.strictEqual(maxResult.data.page, 10000);
  assert.strictEqual(maxResult.data.limit, 100);
});

test("rejects zero and values above maximum pagination limits", () => {
  assert.equal(listIncidentsQuerySchema.safeParse({ page: "0" }).success, false);
  assert.equal(
    listIncidentsQuerySchema.safeParse({ page: "10001" }).success,
    false
  );
  assert.equal(
    listIncidentsQuerySchema.safeParse({ limit: "0" }).success,
    false
  );
  assert.equal(
    listIncidentsQuerySchema.safeParse({ limit: "101" }).success,
    false
  );
});

test("rejects decimal, negative, signed, whitespace, scientific notation, and non-string pagination values", () => {
  const invalidValues = [
    "1.5",
    "-1",
    "+1",
    "1e2",
    "1E2",
    "   ",
    " 1 ",
    "",
    "abc",
    "true",
    ["1", "2"],
    1,
  ];

  for (const value of invalidValues) {
    assert.equal(
      listIncidentsQuerySchema.safeParse({ page: value }).success,
      false,
      `expected page=${JSON.stringify(value)} to fail`
    );
    assert.equal(
      listIncidentsQuerySchema.safeParse({ limit: value }).success,
      false,
      `expected limit=${JSON.stringify(value)} to fail`
    );
  }
});

test("rejects unknown query parameters", () => {
  const result = listIncidentsQuerySchema.safeParse({
    status: "OPEN",
    sort: "asc",
  });

  assert.equal(result.success, false);
});

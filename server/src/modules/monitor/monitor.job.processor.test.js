import test from "node:test";
import assert from "node:assert/strict";

import { processMonitorJob } from "./monitor.job.processor.js";

function createDependencies(overrides = {}) {
  const calls = {
    findUnique: [],
    checker: [],
    persist: [],
  };

  const monitor = {
    id: "monitor-123",
    url: "https://example.com",
    method: "GET",
    timeoutMs: 5000,
    isActive: true,
  };

  const prismaClient = {
    monitor: {
      findUnique: async (args) => {
        calls.findUnique.push(args);
        return overrides.monitor === undefined
          ? monitor
          : overrides.monitor;
      },
    },
  };

  const checker = async (args) => {
    calls.checker.push(args);

    return overrides.result ?? {
      status: "SUCCESS",
      statusCode: 200,
      responseTimeMs: 120,
      errorMessage: null,
    };
  };

  const persistCheck = async (args) => {
    calls.persist.push(args);
    return { check: { id: "check-123" } };
  };

  return {
    calls,
    prismaClient,
    checker: overrides.checker ?? checker,
    persistCheck: overrides.persistCheck ?? persistCheck,
  };
}

test("processes an active monitor and persists its result", async () => {
  const deps = createDependencies();

  const result = await processMonitorJob(
    { data: { monitorId: "monitor-123" } },
    deps
  );

  assert.equal(result.monitorId, "monitor-123");
  assert.equal(result.status, "SUCCESS");
  assert.equal(result.statusCode, 200);
  assert.equal(deps.calls.checker.length, 1);
  assert.equal(deps.calls.persist.length, 1);
});

test("rejects a missing monitor ID", async () => {
  const deps = createDependencies();

  await assert.rejects(
    processMonitorJob({ data: {} }, deps),
    { message: "A valid monitor ID is required" }
  );

  assert.equal(deps.calls.findUnique.length, 0);
});

test("rejects a monitor that does not exist", async () => {
  const deps = createDependencies({ monitor: null });

  await assert.rejects(
    processMonitorJob(
      { data: { monitorId: "missing" } },
      deps
    ),
    { message: "Monitor not found" }
  );

  assert.equal(deps.calls.checker.length, 0);
});

test("does not check an inactive monitor", async () => {
  const deps = createDependencies({
    monitor: {
      id: "monitor-123",
      isActive: false,
    },
  });

  await assert.rejects(
    processMonitorJob(
      { data: { monitorId: "monitor-123" } },
      deps
    ),
    { message: "Monitor is inactive" }
  );

  assert.equal(deps.calls.checker.length, 0);
  assert.equal(deps.calls.persist.length, 0);
});

test("uses monitor configuration from the database", async () => {
  const deps = createDependencies();

  await processMonitorJob(
    {
      data: {
        monitorId: "monitor-123",
        url: "http://untrusted.example",
      },
    },
    deps
  );

  assert.deepEqual(deps.calls.checker[0], {
    url: "https://example.com",
    method: "GET",
    timeoutMs: 5000,
  });
});

test("does not persist when the HTTP checker fails", async () => {
  const deps = createDependencies({
    checker: async () => {
      throw new Error("Checker failed");
    },
  });

  await assert.rejects(
    processMonitorJob(
      { data: { monitorId: "monitor-123" } },
      deps
    ),
    { message: "Checker failed" }
  );

  assert.equal(deps.calls.persist.length, 0);
});

test("captures checkedAt before checking and passes it to persistCheck", async () => {
  let timeDuringCheck = null;
  const before = new Date();

  const deps = createDependencies({
    checker: async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      timeDuringCheck = new Date();
      return {
        status: "SUCCESS",
        statusCode: 200,
        responseTimeMs: 10,
        errorMessage: null,
      };
    },
  });

  await processMonitorJob(
    { data: { monitorId: "monitor-123" } },
    deps
  );

  assert.equal(deps.calls.persist.length, 1);
  const { checkedAt } = deps.calls.persist[0];
  assert.ok(checkedAt instanceof Date);
  assert.ok(!Number.isNaN(checkedAt.getTime()));
  assert.ok(checkedAt.getTime() >= before.getTime());
  assert.ok(checkedAt.getTime() <= timeDuringCheck.getTime());
});
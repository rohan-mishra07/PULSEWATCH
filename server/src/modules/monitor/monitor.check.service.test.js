
import test from "node:test";
import assert from "node:assert/strict";

import { persistMonitorCheck } from "./monitor.check.service.js";

function createMockPrisma(monitor = { id: "monitor-1", isActive: true }) {
  const calls = {
    findUnique: [],
    create: [],
    update: [],
  };

  const tx = {
    monitor: {
      findUnique: async (args) => {
        calls.findUnique.push(args);
        return monitor;
      },
      update: async (args) => {
        calls.update.push(args);
        return { id: "monitor-1", ...args.data };
      },
    },
    monitorCheck: {
      create: async (args) => {
        calls.create.push(args);
        return { id: "check-1", ...args.data };
      },
    },
  };

  const prismaClient = {
    $transaction: async (callback) => callback(tx),
  };

  return { prismaClient, calls };
}

test("saves a successful check and updates monitor to UP", async () => {
  const { prismaClient, calls } = createMockPrisma();

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: {
      status: "SUCCESS",
      statusCode: 200,
      responseTimeMs: 120,
    },
    prismaClient,
  });

  assert.equal(result.check.status, "SUCCESS");
  assert.equal(result.monitor.status, "UP");
  assert.equal(calls.create.length, 1);
  assert.equal(calls.update.length, 1);
});

test("updates monitor to DOWN after a failed check", async () => {
  const { prismaClient, calls } = createMockPrisma();

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: {
      status: "FAILURE",
      statusCode: 500,
      responseTimeMs: 250,
      errorMessage: "Server error",
    },
    prismaClient,
  });

  assert.equal(result.monitor.status, "DOWN");
  assert.equal(calls.create[0].data.status, "FAILURE");
});

test("rejects a monitor that does not exist", async () => {
  const { prismaClient, calls } = createMockPrisma(null);

  await assert.rejects(
    persistMonitorCheck({
      monitorId: "missing-monitor",
      result: { status: "SUCCESS" },
      prismaClient,
    }),
    { message: "Monitor not found" }
  );

  assert.equal(calls.create.length, 0);
  assert.equal(calls.update.length, 0);
});

test("rejects an inactive monitor", async () => {
  const { prismaClient, calls } = createMockPrisma({
    id: "monitor-1",
    isActive: false,
  });

  await assert.rejects(
    persistMonitorCheck({
      monitorId: "monitor-1",
      result: { status: "SUCCESS" },
      prismaClient,
    }),
    { message: "Monitor is inactive" }
  );

  assert.equal(calls.create.length, 0);
  assert.equal(calls.update.length, 0);
});

test("rejects an invalid HTTP status code", async () => {
  const { prismaClient } = createMockPrisma();

  await assert.rejects(
    persistMonitorCheck({
      monitorId: "monitor-1",
      result: { status: "SUCCESS", statusCode: 99 },
      prismaClient,
    }),
    { message: "Invalid HTTP status code" }
  );
});

test("rejects a negative response time", async () => {
  const { prismaClient } = createMockPrisma();

  await assert.rejects(
    persistMonitorCheck({
      monitorId: "monitor-1",
      result: { status: "SUCCESS", responseTimeMs: -1 },
      prismaClient,
    }),
    { message: "Invalid response time" }
  );
});



test("rejects an empty monitor ID", async () => {
  const { prismaClient } = createMockPrisma();

  await assert.rejects(
    persistMonitorCheck({
      monitorId: "",
      result: { status: "SUCCESS" },
      prismaClient,
    }),
    { message: "A valid monitor ID is required" }
  );
});

test("rejects an unsupported check status", async () => {
  const { prismaClient } = createMockPrisma();

  await assert.rejects(
    persistMonitorCheck({
      monitorId: "monitor-1",
      result: { status: "PENDING" },
      prismaClient,
    }),
    { message: "A valid check status is required" }
  );
});

test("rejects a non-string error message", async () => {
  const { prismaClient } = createMockPrisma();

  await assert.rejects(
    persistMonitorCheck({
      monitorId: "monitor-1",
      result: {
        status: "FAILURE",
        errorMessage: 123,
      },
      prismaClient,
    }),
    { message: "Invalid error message" }
  );
});

test("updates monitor to DOWN after a timeout", async () => {
  const { prismaClient, calls } = createMockPrisma();

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: {
      status: "TIMEOUT",
      responseTimeMs: 30000,
    },
    prismaClient,
  });

  assert.equal(result.check.status, "TIMEOUT");
  assert.equal(result.monitor.status, "DOWN");
  assert.equal(calls.update.length, 1);
});

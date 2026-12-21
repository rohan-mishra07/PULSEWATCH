
import test from "node:test";
import assert from "node:assert/strict";

import { persistMonitorCheck } from "./monitor.check.service.js";

function createMockPrisma(
  monitor = { id: "monitor-1", isActive: true, status: "UNKNOWN" },
  {
    latestCheck = null,
    openIncidents = [],
    incidentCreateError = null,
    incidentUpdateManyError = null,
  } = {}
) {
  const calls = {
    lock: [],
    findUnique: [],
    findLatestCheck: [],
    create: [],
    update: [],
    incidentFindFirst: [],
    incidentCreate: [],
    incidentUpdateMany: [],
    sequence: [],
    transactionCount: 0,
  };

  let state = {
    monitor: monitor ? { ...monitor } : null,
    checks: latestCheck ? [{ ...latestCheck }] : [],
    incidents: openIncidents.map((incident) => ({ ...incident })),
  };

  const makeTx = (draft) => ({
    $queryRaw: async (strings, ...values) => {
      calls.lock.push({ query: strings.join("?"), values });
      calls.sequence.push("lock");
      return draft.monitor ? [{ id: draft.monitor.id }] : [];
    },
    monitor: {
      findUnique: async (args) => {
        calls.findUnique.push(args);
        calls.sequence.push("monitor.findUnique");
        return draft.monitor ? { ...draft.monitor } : null;
      },
      update: async (args) => {
        calls.update.push(args);
        calls.sequence.push("monitor.update");
        draft.monitor = { ...draft.monitor, ...args.data };
        return { ...draft.monitor };
      },
    },
    monitorCheck: {
      findFirst: async (args) => {
        calls.findLatestCheck.push(args);
        calls.sequence.push("monitorCheck.findFirst");
        if (draft.checks.length === 0) return null;
        const sorted = [...draft.checks].sort(
          (a, b) => b.checkedAt.getTime() - a.checkedAt.getTime()
        );
        return { checkedAt: sorted[0].checkedAt };
      },
      create: async (args) => {
        calls.create.push(args);
        calls.sequence.push("monitorCheck.create");
        const created = { id: `check-${draft.checks.length + 1}`, ...args.data };
        draft.checks.push(created);
        return { ...created };
      },
    },
    incident: {
      findFirst: async (args) => {
        calls.incidentFindFirst.push(args);
        calls.sequence.push("incident.findFirst");
        const found = draft.incidents.find(
          (incident) =>
            incident.monitorId === args.where.monitorId &&
            incident.status === args.where.status
        );
        return found ? { id: found.id } : null;
      },
      create: async (args) => {
        calls.incidentCreate.push(args);
        calls.sequence.push("incident.create");
        if (incidentCreateError) throw incidentCreateError;
        const created = {
          id: `incident-${draft.incidents.length + 1}`,
          ...args.data,
        };
        draft.incidents.push(created);
        return { ...created };
      },
      updateMany: async (args) => {
        calls.incidentUpdateMany.push(args);
        calls.sequence.push("incident.updateMany");
        if (incidentUpdateManyError) throw incidentUpdateManyError;
        let count = 0;
        for (const incident of draft.incidents) {
          if (
            incident.monitorId === args.where.monitorId &&
            incident.status === args.where.status
          ) {
            Object.assign(incident, args.data);
            count += 1;
          }
        }
        return { count };
      },
    },
  });

  const prismaClient = {
    $transaction: async (callback) => {
      calls.transactionCount += 1;
      const draft = {
        monitor: state.monitor ? { ...state.monitor } : null,
        checks: state.checks.map((c) => ({ ...c })),
        incidents: state.incidents.map((i) => ({ ...i })),
      };
      const result = await callback(makeTx(draft));
      state = draft;
      return result;
    },
  };

  return { prismaClient, calls, getState: () => state };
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
  const checkedAt = new Date("2026-12-21T10:00:00.000Z");
  const { prismaClient, calls } = createMockPrisma();

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: {
      status: "TIMEOUT",
      responseTimeMs: 30000,
    },
    checkedAt,
    prismaClient,
  });

  assert.equal(result.check.status, "TIMEOUT");
  assert.equal(result.monitor.status, "DOWN");
  assert.equal(calls.update.length, 1);
  assert.equal(result.incidentEvent, "OPENED");
  assert.equal(result.incident.status, "OPEN");
  assert.equal(result.incident.summary, "Monitor request timed out");
  assert.deepEqual(result.incident.startedAt, checkedAt);
});

test("UNKNOWN -> DOWN creates an OPEN incident", async () => {
  const checkedAt = new Date("2026-12-21T10:00:00.000Z");
  const { prismaClient, calls } = createMockPrisma({
    id: "monitor-1",
    isActive: true,
    status: "UNKNOWN",
  });

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: {
      status: "FAILURE",
      statusCode: 503,
      errorMessage: "Service unavailable",
    },
    checkedAt,
    prismaClient,
  });

  assert.equal(result.monitor.status, "DOWN");
  assert.equal(result.incidentEvent, "OPENED");
  assert.equal(result.incident.status, "OPEN");
  assert.equal(result.incident.summary, "Service unavailable");
  assert.deepEqual(result.incident.startedAt, checkedAt);
  assert.equal(calls.incidentCreate.length, 1);
});

test("UP -> DOWN creates an OPEN incident", async () => {
  const checkedAt = new Date("2026-12-21T10:05:00.000Z");
  const { prismaClient, calls } = createMockPrisma({
    id: "monitor-1",
    isActive: true,
    status: "UP",
  });

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: {
      status: "FAILURE",
      statusCode: 500,
    },
    checkedAt,
    prismaClient,
  });

  assert.equal(result.monitor.status, "DOWN");
  assert.equal(result.incidentEvent, "OPENED");
  assert.equal(result.incident.summary, "HTTP status 500");
  assert.equal(calls.incidentCreate.length, 1);
});

test("DOWN -> DOWN does not create a duplicate OPEN incident", async () => {
  const checkedAt = new Date("2026-12-21T10:10:00.000Z");
  const { prismaClient, calls } = createMockPrisma(
    { id: "monitor-1", isActive: true, status: "DOWN" },
    {
      openIncidents: [
        {
          id: "incident-existing",
          monitorId: "monitor-1",
          status: "OPEN",
          summary: "Initial failure",
        },
      ],
    }
  );

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: { status: "FAILURE", statusCode: 502 },
    checkedAt,
    prismaClient,
  });

  assert.equal(result.monitor.status, "DOWN");
  assert.equal(result.incident, null);
  assert.equal(result.incidentEvent, null);
  assert.equal(calls.incidentCreate.length, 0);
});

test("DOWN -> UP resolves the OPEN incident", async () => {
  const checkedAt = new Date("2026-12-21T10:15:00.000Z");
  const { prismaClient, calls, getState } = createMockPrisma(
    { id: "monitor-1", isActive: true, status: "DOWN" },
    {
      openIncidents: [
        {
          id: "incident-1",
          monitorId: "monitor-1",
          status: "OPEN",
          summary: "HTTP status 500",
          startedAt: new Date("2026-12-21T10:05:00.000Z"),
          resolvedAt: null,
        },
      ],
    }
  );

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: { status: "SUCCESS", statusCode: 200, responseTimeMs: 95 },
    checkedAt,
    prismaClient,
  });

  assert.equal(result.monitor.status, "UP");
  assert.equal(result.incident, null);
  assert.equal(result.incidentEvent, "RESOLVED");
  assert.equal(calls.incidentUpdateMany.length, 1);
  assert.equal(getState().incidents[0].status, "RESOLVED");
  assert.deepEqual(getState().incidents[0].resolvedAt, checkedAt);
});

test("UP -> UP does not report an incident event", async () => {
  const checkedAt = new Date("2026-12-21T10:20:00.000Z");
  const { prismaClient, calls } = createMockPrisma({
    id: "monitor-1",
    isActive: true,
    status: "UP",
  });

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: { status: "SUCCESS", statusCode: 200, responseTimeMs: 80 },
    checkedAt,
    prismaClient,
  });

  assert.equal(result.monitor.status, "UP");
  assert.equal(result.incident, null);
  assert.equal(result.incidentEvent, null);
  assert.equal(calls.incidentCreate.length, 0);
  assert.equal(calls.incidentUpdateMany.length, 1);
});

test("stale check persists check history without changing monitor or incident state", async () => {
  const newerCheckedAt = new Date("2026-12-21T10:05:00.000Z");
  const staleCheckedAt = new Date("2026-12-21T10:00:00.000Z");
  const { prismaClient, calls } = createMockPrisma(
    { id: "monitor-1", isActive: true, status: "UP" },
    { latestCheck: { id: "check-latest", checkedAt: newerCheckedAt } }
  );

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: { status: "TIMEOUT", responseTimeMs: 10000 },
    checkedAt: staleCheckedAt,
    prismaClient,
  });

  assert.equal(calls.create.length, 1);
  assert.deepEqual(calls.create[0].data.checkedAt, staleCheckedAt);
  assert.equal(calls.update.length, 0);
  assert.equal(calls.incidentFindFirst.length, 0);
  assert.equal(calls.incidentCreate.length, 0);
  assert.equal(calls.incidentUpdateMany.length, 0);
  assert.equal(result.monitor.status, "UP");
  assert.equal(result.incident, null);
  assert.equal(result.incidentEvent, null);
});

test("equal timestamp check is treated as stale and preserves current state", async () => {
  const sameTimestamp = new Date("2026-12-21T10:05:00.000Z");
  const { prismaClient, calls } = createMockPrisma(
    { id: "monitor-1", isActive: true, status: "UP" },
    { latestCheck: { id: "check-latest", checkedAt: sameTimestamp } }
  );

  const result = await persistMonitorCheck({
    monitorId: "monitor-1",
    result: { status: "FAILURE", statusCode: 500 },
    checkedAt: sameTimestamp,
    prismaClient,
  });

  assert.equal(calls.create.length, 1);
  assert.deepEqual(calls.create[0].data.checkedAt, sameTimestamp);
  assert.equal(calls.update.length, 0);
  assert.equal(calls.incidentFindFirst.length, 0);
  assert.equal(calls.incidentCreate.length, 0);
  assert.equal(calls.incidentUpdateMany.length, 0);
  assert.equal(result.monitor.status, "UP");
  assert.equal(result.incident, null);
  assert.equal(result.incidentEvent, null);
});

test("acquires per-monitor row lock before reading monitor or modifying state", async () => {
  const { prismaClient, calls } = createMockPrisma({
    id: "monitor-1",
    isActive: true,
    status: "UP",
  });

  await persistMonitorCheck({
    monitorId: "monitor-1",
    result: { status: "FAILURE", statusCode: 500 },
    checkedAt: new Date("2026-12-21T10:00:00.000Z"),
    prismaClient,
  });

  assert.equal(calls.lock.length, 1);
  assert.match(calls.lock[0].query, /FOR UPDATE/);
  assert.deepEqual(calls.lock[0].values, ["monitor-1"]);
  assert.deepEqual(calls.sequence, [
    "lock",
    "monitor.findUnique",
    "monitorCheck.findFirst",
    "monitorCheck.create",
    "monitor.update",
    "incident.findFirst",
    "incident.create",
  ]);
});

test("rejects invalid checkedAt timestamps before starting a transaction", async () => {
  const { prismaClient, calls } = createMockPrisma();

  await assert.rejects(
    persistMonitorCheck({
      monitorId: "monitor-1",
      result: { status: "SUCCESS" },
      checkedAt: new Date("not-a-date"),
      prismaClient,
    }),
    { message: "Invalid check timestamp" }
  );

  await assert.rejects(
    persistMonitorCheck({
      monitorId: "monitor-1",
      result: { status: "SUCCESS" },
      checkedAt: "2026-12-21T10:00:00.000Z",
      prismaClient,
    }),
    { message: "Invalid check timestamp" }
  );

  assert.equal(calls.transactionCount, 0);
});

test("rolls back check and monitor status when incident creation fails", async () => {
  const dbError = new Error("Incident insert failed");
  const { prismaClient, getState } = createMockPrisma(
    { id: "monitor-1", isActive: true, status: "UP" },
    { incidentCreateError: dbError }
  );

  await assert.rejects(
    persistMonitorCheck({
      monitorId: "monitor-1",
      result: { status: "FAILURE", statusCode: 500 },
      checkedAt: new Date("2026-12-21T10:00:00.000Z"),
      prismaClient,
    }),
    (error) => error === dbError
  );

  assert.equal(getState().monitor.status, "UP");
  assert.equal(getState().checks.length, 0);
  assert.equal(getState().incidents.length, 0);
});

test("missing and inactive monitors do not modify incidents", async () => {
  const missing = createMockPrisma(null);
  await assert.rejects(
    persistMonitorCheck({
      monitorId: "missing",
      result: { status: "FAILURE" },
      prismaClient: missing.prismaClient,
    }),
    { message: "Monitor not found" }
  );
  assert.equal(missing.calls.incidentCreate.length, 0);
  assert.equal(missing.calls.incidentUpdateMany.length, 0);

  const inactive = createMockPrisma({
    id: "monitor-1",
    isActive: false,
    status: "UP",
  });
  await assert.rejects(
    persistMonitorCheck({
      monitorId: "monitor-1",
      result: { status: "FAILURE" },
      prismaClient: inactive.prismaClient,
    }),
    { message: "Monitor is inactive" }
  );
  assert.equal(inactive.calls.incidentCreate.length, 0);
  assert.equal(inactive.calls.incidentUpdateMany.length, 0);
});

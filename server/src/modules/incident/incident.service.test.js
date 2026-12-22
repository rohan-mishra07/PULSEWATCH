import test from "node:test";
import assert from "node:assert/strict";

import {
  getWorkspaceMembership,
  listWorkspaceIncidents,
  getWorkspaceIncidentById,
} from "./incident.service.js";

const EXPECTED_INCIDENT_SELECT = {
  id: true,
  monitorId: true,
  status: true,
  summary: true,
  startedAt: true,
  resolvedAt: true,
  monitor: {
    select: {
      id: true,
      name: true,
      url: true,
      method: true,
      status: true,
      isActive: true,
    },
  },
};

function matchesWhere(incident, where = {}) {
  if (where.id !== undefined && incident.id !== where.id) return false;
  if (where.status !== undefined && incident.status !== where.status) {
    return false;
  }
  if (where.monitorId !== undefined && incident.monitorId !== where.monitorId) {
    return false;
  }
  if (
    where.monitor?.workspaceId !== undefined &&
    incident.monitor.workspaceId !== where.monitor.workspaceId
  ) {
    return false;
  }
  return true;
}

function projectIncident(incident) {
  return {
    id: incident.id,
    monitorId: incident.monitorId,
    status: incident.status,
    summary: incident.summary,
    startedAt: incident.startedAt,
    resolvedAt: incident.resolvedAt,
    monitor: {
      id: incident.monitor.id,
      name: incident.monitor.name,
      url: incident.monitor.url,
      method: incident.monitor.method,
      status: incident.monitor.status,
      isActive: incident.monitor.isActive,
    },
  };
}

function createMockPrisma({
  memberships = [],
  incidents = [],
  errors = {},
} = {}) {
  const calls = {
    membershipFindUnique: [],
    transactions: [],
    incidentFindMany: [],
    incidentCount: [],
    incidentFindFirst: [],
  };

  const incidentModel = {
    findMany: async (args) => {
      calls.incidentFindMany.push(args);
      if (errors.findMany) throw errors.findMany;

      const filtered = incidents
        .filter((incident) => matchesWhere(incident, args.where))
        .sort((a, b) => {
          const timeDiff = b.startedAt.getTime() - a.startedAt.getTime();
          if (timeDiff !== 0) return timeDiff;
          return b.id.localeCompare(a.id);
        });

      const start = args.skip ?? 0;
      const end = args.take !== undefined ? start + args.take : undefined;
      return filtered.slice(start, end).map(projectIncident);
    },
    count: async (args) => {
      calls.incidentCount.push(args);
      if (errors.count) throw errors.count;
      return incidents.filter((incident) => matchesWhere(incident, args.where))
        .length;
    },
    findFirst: async (args) => {
      calls.incidentFindFirst.push(args);
      if (errors.findFirst) throw errors.findFirst;
      const found = incidents.find((incident) =>
        matchesWhere(incident, args.where)
      );
      return found ? projectIncident(found) : null;
    },
  };

  const prismaClient = {
    workspaceMember: {
      findUnique: async (args) => {
        calls.membershipFindUnique.push(args);
        if (errors.membershipFindUnique) throw errors.membershipFindUnique;
        const { userId, workspaceId } = args.where.userId_workspaceId;
        return (
          memberships.find(
            (m) => m.userId === userId && m.workspaceId === workspaceId
          ) ?? null
        );
      },
    },
    incident: incidentModel,
    $transaction: async (callback, options) => {
      calls.transactions.push({ options });
      if (errors.transaction) throw errors.transaction;
      return callback({ incident: incidentModel });
    },
  };

  return { prismaClient, calls };
}

function makeIncident({
  id,
  workspaceId = "ws-1",
  monitorId = "mon-1",
  status = "OPEN",
  startedAt = new Date("2026-12-21T10:00:00.000Z"),
  resolvedAt = null,
}) {
  return {
    id,
    monitorId,
    status,
    summary: `Summary for ${id}`,
    startedAt,
    resolvedAt,
    monitor: {
      id: monitorId,
      workspaceId,
      name: `Monitor ${monitorId}`,
      url: "https://example.com/health",
      method: "GET",
      status: status === "OPEN" ? "DOWN" : "UP",
      isActive: true,
    },
  };
}

// --- Membership tests ---

test("returns existing workspace membership using compound unique key", async () => {
  const membership = {
    id: "mem-1",
    userId: "user-1",
    workspaceId: "ws-1",
    role: "MEMBER",
    joinedAt: new Date("2026-12-01T00:00:00.000Z"),
  };
  const { prismaClient, calls } = createMockPrisma({
    memberships: [membership],
  });

  const result = await getWorkspaceMembership({
    workspaceId: "ws-1",
    userId: "user-1",
    prismaClient,
  });

  assert.deepEqual(result, membership);
  assert.deepEqual(calls.membershipFindUnique, [
    {
      where: {
        userId_workspaceId: {
          userId: "user-1",
          workspaceId: "ws-1",
        },
      },
      select: {
        id: true,
        userId: true,
        workspaceId: true,
        role: true,
        joinedAt: true,
      },
    },
  ]);
});

test("returns null when workspace membership does not exist", async () => {
  const { prismaClient } = createMockPrisma({ memberships: [] });

  const result = await getWorkspaceMembership({
    workspaceId: "ws-1",
    userId: "unknown-user",
    prismaClient,
  });

  assert.equal(result, null);
});

// --- Incident listing tests ---

test("lists workspace-scoped incidents with explicit select, sorting, and RepeatableRead transaction", async () => {
  const incidents = [
    makeIncident({
      id: "inc-a",
      workspaceId: "ws-1",
      startedAt: new Date("2026-12-21T10:00:00.000Z"),
    }),
    makeIncident({
      id: "inc-b",
      workspaceId: "ws-1",
      startedAt: new Date("2026-12-21T10:00:00.000Z"),
    }),
    makeIncident({
      id: "inc-newest",
      workspaceId: "ws-1",
      startedAt: new Date("2026-12-21T12:00:00.000Z"),
    }),
    makeIncident({
      id: "inc-other-ws",
      workspaceId: "ws-2",
      startedAt: new Date("2026-12-21T15:00:00.000Z"),
    }),
  ];
  const { prismaClient, calls } = createMockPrisma({ incidents });

  const result = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    prismaClient,
  });

  assert.deepEqual(
    result.incidents.map((i) => i.id),
    ["inc-newest", "inc-b", "inc-a"]
  );
  assert.deepEqual(result.pagination, {
    page: 1,
    limit: 20,
    total: 3,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  });

  assert.equal(calls.transactions.length, 1);
  assert.deepEqual(calls.transactions[0].options, {
    isolationLevel: "RepeatableRead",
  });
  assert.equal(calls.incidentFindMany.length, 1);
  assert.equal(calls.incidentCount.length, 1);
  assert.deepEqual(calls.incidentFindMany[0].where, {
    monitor: { workspaceId: "ws-1" },
  });
  assert.deepEqual(calls.incidentCount[0].where, {
    monitor: { workspaceId: "ws-1" },
  });
  assert.deepEqual(calls.incidentFindMany[0].orderBy, [
    { startedAt: "desc" },
    { id: "desc" },
  ]);
  assert.equal(calls.incidentFindMany[0].skip, 0);
  assert.equal(calls.incidentFindMany[0].take, 20);
  assert.deepEqual(calls.incidentFindMany[0].select, EXPECTED_INCIDENT_SELECT);
});

test("filters incidents by OPEN and RESOLVED status", async () => {
  const incidents = [
    makeIncident({ id: "inc-open", status: "OPEN" }),
    makeIncident({
      id: "inc-resolved",
      status: "RESOLVED",
      resolvedAt: new Date("2026-12-21T11:00:00.000Z"),
    }),
  ];
  const { prismaClient } = createMockPrisma({ incidents });

  const openResult = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    status: "OPEN",
    prismaClient,
  });
  const resolvedResult = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    status: "RESOLVED",
    prismaClient,
  });

  assert.deepEqual(
    openResult.incidents.map((i) => i.id),
    ["inc-open"]
  );
  assert.equal(openResult.pagination.total, 1);

  assert.deepEqual(
    resolvedResult.incidents.map((i) => i.id),
    ["inc-resolved"]
  );
  assert.equal(resolvedResult.pagination.total, 1);
});

test("filters incidents by monitorId and combined status + monitorId", async () => {
  const incidents = [
    makeIncident({ id: "inc-1", monitorId: "mon-1", status: "OPEN" }),
    makeIncident({ id: "inc-2", monitorId: "mon-1", status: "RESOLVED" }),
    makeIncident({ id: "inc-3", monitorId: "mon-2", status: "OPEN" }),
  ];
  const { prismaClient, calls } = createMockPrisma({ incidents });

  const byMonitor = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    monitorId: "mon-1",
    prismaClient,
  });
  assert.deepEqual(
    byMonitor.incidents.map((i) => i.id),
    ["inc-2", "inc-1"]
  );

  const combined = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    monitorId: "mon-1",
    status: "OPEN",
    prismaClient,
  });
  assert.deepEqual(
    combined.incidents.map((i) => i.id),
    ["inc-1"]
  );
  assert.deepEqual(calls.incidentFindMany[1].where, {
    monitor: { workspaceId: "ws-1" },
    status: "OPEN",
    monitorId: "mon-1",
  });
});

test("computes pagination skip, take, totalPages, hasNextPage, and hasPreviousPage", async () => {
  const incidents = Array.from({ length: 5 }, (_, index) =>
    makeIncident({
      id: `inc-${index + 1}`,
      startedAt: new Date(Date.UTC(2026, 11, 21, 10, index)),
    })
  );
  const { prismaClient, calls } = createMockPrisma({ incidents });

  const page1 = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    page: 1,
    limit: 2,
    prismaClient,
  });
  const page2 = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    page: 2,
    limit: 2,
    prismaClient,
  });
  const page3 = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    page: 3,
    limit: 2,
    prismaClient,
  });

  assert.equal(calls.incidentFindMany[0].skip, 0);
  assert.equal(calls.incidentFindMany[0].take, 2);
  assert.deepEqual(page1.pagination, {
    page: 1,
    limit: 2,
    total: 5,
    totalPages: 3,
    hasNextPage: true,
    hasPreviousPage: false,
  });

  assert.equal(calls.incidentFindMany[1].skip, 2);
  assert.equal(calls.incidentFindMany[1].take, 2);
  assert.deepEqual(page2.pagination, {
    page: 2,
    limit: 2,
    total: 5,
    totalPages: 3,
    hasNextPage: true,
    hasPreviousPage: true,
  });

  assert.equal(calls.incidentFindMany[2].skip, 4);
  assert.equal(calls.incidentFindMany[2].take, 2);
  assert.deepEqual(page3.pagination, {
    page: 3,
    limit: 2,
    total: 5,
    totalPages: 3,
    hasNextPage: false,
    hasPreviousPage: true,
  });
  assert.equal(page3.incidents.length, 1);
});

test("returns totalPages 0 for empty results and preserves requested page when out of range", async () => {
  const emptyMock = createMockPrisma({ incidents: [] });
  const emptyResult = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    page: 1,
    limit: 20,
    prismaClient: emptyMock.prismaClient,
  });

  assert.deepEqual(emptyResult.incidents, []);
  assert.deepEqual(emptyResult.pagination, {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  });

  const nonEmptyMock = createMockPrisma({
    incidents: [makeIncident({ id: "inc-1" })],
  });
  const outOfRange = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    page: 5,
    limit: 10,
    prismaClient: nonEmptyMock.prismaClient,
  });

  assert.deepEqual(outOfRange.incidents, []);
  assert.deepEqual(outOfRange.pagination, {
    page: 5,
    limit: 10,
    total: 1,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: true,
  });
});

test("returns no incidents when filtering by a monitorId belonging to another workspace", async () => {
  const { prismaClient } = createMockPrisma({
    incidents: [
      makeIncident({
        id: "inc-other",
        workspaceId: "ws-2",
        monitorId: "mon-secret",
      }),
    ],
  });

  const result = await listWorkspaceIncidents({
    workspaceId: "ws-1",
    monitorId: "mon-secret",
    prismaClient,
  });

  assert.deepEqual(result.incidents, []);
  assert.equal(result.pagination.total, 0);
  assert.equal(result.pagination.totalPages, 0);
});

// --- Incident details tests ---

test("returns incident details with workspace-scoped where clause and explicit select", async () => {
  const incident = makeIncident({ id: "inc-1", workspaceId: "ws-1" });
  const { prismaClient, calls } = createMockPrisma({ incidents: [incident] });

  const result = await getWorkspaceIncidentById({
    workspaceId: "ws-1",
    incidentId: "inc-1",
    prismaClient,
  });

  assert.equal(result.id, "inc-1");
  assert.equal(result.monitor.id, "mon-1");
  assert.equal("workspaceId" in result.monitor, false);
  assert.deepEqual(calls.incidentFindFirst, [
    {
      where: {
        id: "inc-1",
        monitor: { workspaceId: "ws-1" },
      },
      select: EXPECTED_INCIDENT_SELECT,
    },
  ]);
});

test("returns null for missing incident or incident belonging to another workspace", async () => {
  const { prismaClient } = createMockPrisma({
    incidents: [makeIncident({ id: "inc-other", workspaceId: "ws-2" })],
  });

  const missing = await getWorkspaceIncidentById({
    workspaceId: "ws-1",
    incidentId: "does-not-exist",
    prismaClient,
  });
  const otherWorkspace = await getWorkspaceIncidentById({
    workspaceId: "ws-1",
    incidentId: "inc-other",
    prismaClient,
  });

  assert.equal(missing, null);
  assert.equal(otherWorkspace, null);
});

// --- Error propagation tests ---

test("propagates Prisma errors from membership, listing, and detail queries", async () => {
  const membershipError = new Error("DB membership failure");
  await assert.rejects(
    getWorkspaceMembership({
      workspaceId: "ws-1",
      userId: "user-1",
      prismaClient: createMockPrisma({
        errors: { membershipFindUnique: membershipError },
      }).prismaClient,
    }),
    (error) => error === membershipError
  );

  const txError = new Error("DB transaction failure");
  await assert.rejects(
    listWorkspaceIncidents({
      workspaceId: "ws-1",
      prismaClient: createMockPrisma({ errors: { transaction: txError } })
        .prismaClient,
    }),
    (error) => error === txError
  );

  const findManyError = new Error("DB findMany failure");
  await assert.rejects(
    listWorkspaceIncidents({
      workspaceId: "ws-1",
      prismaClient: createMockPrisma({ errors: { findMany: findManyError } })
        .prismaClient,
    }),
    (error) => error === findManyError
  );

  const countError = new Error("DB count failure");
  await assert.rejects(
    listWorkspaceIncidents({
      workspaceId: "ws-1",
      prismaClient: createMockPrisma({ errors: { count: countError } })
        .prismaClient,
    }),
    (error) => error === countError
  );

  const findFirstError = new Error("DB findFirst failure");
  await assert.rejects(
    getWorkspaceIncidentById({
      workspaceId: "ws-1",
      incidentId: "inc-1",
      prismaClient: createMockPrisma({ errors: { findFirst: findFirstError } })
        .prismaClient,
    }),
    (error) => error === findFirstError
  );
});

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";

import app from "../../app.js";
import { authenticate } from "../auth/auth.middleware.js";
import { generateAccessToken } from "../../utils/token.js";
import {
  getWorkspaceMembership,
  listWorkspaceIncidents,
  getWorkspaceIncidentById,
} from "./incident.service.js";
import { createIncidentController } from "./incident.controller.js";
import { createIncidentRouter } from "./incident.routes.js";

let originalAccessSecret;
let originalRefreshSecret;

before(() => {
  originalAccessSecret = process.env.JWT_ACCESS_SECRET;
  originalRefreshSecret = process.env.JWT_REFRESH_SECRET;
  process.env.JWT_ACCESS_SECRET = "integration-test-access-secret";
  process.env.JWT_REFRESH_SECRET = "integration-test-refresh-secret";
});

after(() => {
  if (originalAccessSecret === undefined) {
    delete process.env.JWT_ACCESS_SECRET;
  } else {
    process.env.JWT_ACCESS_SECRET = originalAccessSecret;
  }

  if (originalRefreshSecret === undefined) {
    delete process.env.JWT_REFRESH_SECRET;
  } else {
    process.env.JWT_REFRESH_SECRET = originalRefreshSecret;
  }
});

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
      url: `https://api.example.com/${monitorId}`,
      method: "GET",
      status: status === "OPEN" ? "DOWN" : "UP",
      isActive: true,
    },
  };
}

function createInMemoryPrisma({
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

function createIntegrationApp(seed = {}) {
  const { prismaClient, calls } = createInMemoryPrisma(seed);

  const controller = createIncidentController({
    getMembership: (args) => getWorkspaceMembership({ ...args, prismaClient }),
    listIncidents: (args) => listWorkspaceIncidents({ ...args, prismaClient }),
    getIncidentById: (args) =>
      getWorkspaceIncidentById({ ...args, prismaClient }),
  });

  const testApp = express();
  testApp.use(
    "/api/v1/incidents",
    createIncidentRouter({
      authMiddleware: authenticate,
      handlers: controller,
    })
  );

  return { app: testApp, calls };
}

async function withSilencedConsoleError(fn) {
  const original = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = original;
  }
}

const DEFAULT_MEMBERSHIPS = [
  { id: "m-owner", userId: "user-owner", workspaceId: "ws-1", role: "OWNER" },
  { id: "m-admin", userId: "user-admin", workspaceId: "ws-1", role: "ADMIN" },
  {
    id: "m-member",
    userId: "user-member",
    workspaceId: "ws-1",
    role: "MEMBER",
  },
  { id: "m-other", userId: "user-other", workspaceId: "ws-2", role: "OWNER" },
];

const DEFAULT_INCIDENTS = [
  makeIncident({
    id: "inc-1",
    workspaceId: "ws-1",
    monitorId: "mon-1",
    status: "OPEN",
    startedAt: new Date("2026-12-21T10:00:00.000Z"),
  }),
  makeIncident({
    id: "inc-2",
    workspaceId: "ws-1",
    monitorId: "mon-1",
    status: "RESOLVED",
    startedAt: new Date("2026-12-21T11:00:00.000Z"),
    resolvedAt: new Date("2026-12-21T11:05:00.000Z"),
  }),
  makeIncident({
    id: "inc-3",
    workspaceId: "ws-1",
    monitorId: "mon-2",
    status: "OPEN",
    startedAt: new Date("2026-12-21T12:00:00.000Z"),
  }),
  makeIncident({
    id: "inc-ws2",
    workspaceId: "ws-2",
    monitorId: "mon-ws2",
    status: "OPEN",
    startedAt: new Date("2026-12-21T13:00:00.000Z"),
  }),
];

// --- Full app mount check ---

test("main app mounts /api/v1/incidents with authentication enforced", async () => {
  const healthRes = await request(app).get("/api/v1/health");
  assert.equal(healthRes.status, 200);

  const listRes = await request(app).get("/api/v1/incidents/ws-1");
  assert.equal(listRes.status, 401);
  assert.equal(listRes.body.success, false);

  const detailRes = await request(app).get("/api/v1/incidents/ws-1/inc-1");
  assert.equal(detailRes.status, 401);
  assert.equal(detailRes.body.success, false);
});

// --- List endpoint end-to-end tests ---

test("GET /api/v1/incidents/:workspaceId returns newest-first workspace incidents with default pagination", async () => {
  const { app: testApp, calls } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });
  const token = generateAccessToken("user-member");

  const res = await request(testApp)
    .get("/api/v1/incidents/ws-1")
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.deepEqual(
    res.body.incidents.map((i) => i.id),
    ["inc-3", "inc-2", "inc-1"]
  );
  assert.deepEqual(res.body.pagination, {
    page: 1,
    limit: 20,
    total: 3,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  assert.deepEqual(calls.transactions[0].options, {
    isolationLevel: "RepeatableRead",
  });
  assert.equal("workspaceId" in res.body.incidents[0].monitor, false);
});

test("GET /api/v1/incidents/:workspaceId supports OWNER, ADMIN, and MEMBER read access", async () => {
  const { app: testApp } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });

  for (const userId of ["user-owner", "user-admin", "user-member"]) {
    const token = generateAccessToken(userId);
    const res = await request(testApp)
      .get("/api/v1/incidents/ws-1")
      .set("Authorization", `Bearer ${token}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.incidents.length, 3);
  }
});

test("GET /api/v1/incidents/:workspaceId filters by OPEN and RESOLVED status", async () => {
  const { app: testApp } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });
  const token = generateAccessToken("user-member");

  const openRes = await request(testApp)
    .get("/api/v1/incidents/ws-1?status=OPEN")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(openRes.status, 200);
  assert.deepEqual(
    openRes.body.incidents.map((i) => i.id),
    ["inc-3", "inc-1"]
  );
  assert.equal(openRes.body.pagination.total, 2);

  const resolvedRes = await request(testApp)
    .get("/api/v1/incidents/ws-1?status=RESOLVED")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(resolvedRes.status, 200);
  assert.deepEqual(
    resolvedRes.body.incidents.map((i) => i.id),
    ["inc-2"]
  );
  assert.equal(resolvedRes.body.pagination.total, 1);
});

test("GET /api/v1/incidents/:workspaceId filters by monitorId and isolates cross-workspace monitors", async () => {
  const { app: testApp } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });
  const token = generateAccessToken("user-member");

  const ownMonitorRes = await request(testApp)
    .get("/api/v1/incidents/ws-1?monitorId=mon-1")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(ownMonitorRes.status, 200);
  assert.deepEqual(
    ownMonitorRes.body.incidents.map((i) => i.id),
    ["inc-2", "inc-1"]
  );

  const combinedRes = await request(testApp)
    .get("/api/v1/incidents/ws-1?monitorId=mon-1&status=OPEN")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(combinedRes.status, 200);
  assert.deepEqual(
    combinedRes.body.incidents.map((i) => i.id),
    ["inc-1"]
  );

  const otherMonitorRes = await request(testApp)
    .get("/api/v1/incidents/ws-1?monitorId=mon-ws2")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(otherMonitorRes.status, 200);
  assert.deepEqual(otherMonitorRes.body.incidents, []);
  assert.equal(otherMonitorRes.body.pagination.total, 0);
  assert.equal(otherMonitorRes.body.pagination.totalPages, 0);
});

test("GET /api/v1/incidents/:workspaceId supports custom page and limit and out-of-range pages", async () => {
  const { app: testApp } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });
  const token = generateAccessToken("user-member");

  const page2Res = await request(testApp)
    .get("/api/v1/incidents/ws-1?page=2&limit=2")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(page2Res.status, 200);
  assert.deepEqual(
    page2Res.body.incidents.map((i) => i.id),
    ["inc-1"]
  );
  assert.deepEqual(page2Res.body.pagination, {
    page: 2,
    limit: 2,
    total: 3,
    totalPages: 2,
    hasNextPage: false,
    hasPreviousPage: true,
  });

  const outOfRangeRes = await request(testApp)
    .get("/api/v1/incidents/ws-1?page=4&limit=2")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(outOfRangeRes.status, 200);
  assert.deepEqual(outOfRangeRes.body.incidents, []);
  assert.deepEqual(outOfRangeRes.body.pagination, {
    page: 4,
    limit: 2,
    total: 3,
    totalPages: 2,
    hasNextPage: false,
    hasPreviousPage: true,
  });
});

test("GET /api/v1/incidents/:workspaceId returns empty list and totalPages 0 when workspace has no incidents", async () => {
  const { app: testApp } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: [],
  });
  const token = generateAccessToken("user-member");

  const res = await request(testApp)
    .get("/api/v1/incidents/ws-1")
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 200);
  assert.deepEqual(res.body.incidents, []);
  assert.deepEqual(res.body.pagination, {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  });
});

test("GET /api/v1/incidents/:workspaceId returns 400 for invalid workspaceId and query params", async () => {
  const { app: testApp, calls } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });
  const token = generateAccessToken("user-member");

  const urls = [
    "/api/v1/incidents/bad%20id!",
    "/api/v1/incidents/ws-1?status=CLOSED",
    "/api/v1/incidents/ws-1?page=0",
    "/api/v1/incidents/ws-1?page=1.5",
    "/api/v1/incidents/ws-1?limit=101",
    "/api/v1/incidents/ws-1?monitorId=invalid!id",
    "/api/v1/incidents/ws-1?unexpected=true",
  ];

  for (const url of urls) {
    const res = await request(testApp)
      .get(url)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(res.status, 400, `expected 400 for ${url}`);
    assert.equal(res.body.success, false);
  }

  assert.equal(calls.membershipFindUnique.length, 0);
  assert.equal(calls.transactions.length, 0);
});

test("GET /api/v1/incidents/:workspaceId returns 403 for non-members without querying incidents", async () => {
  const { app: testApp, calls } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });
  const token = generateAccessToken("user-other");

  const res = await request(testApp)
    .get("/api/v1/incidents/ws-1")
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 403);
  assert.deepEqual(res.body, {
    success: false,
    message: "You are not a member of this workspace",
  });
  assert.equal(calls.transactions.length, 0);
});

// --- Detail endpoint end-to-end tests ---

test("GET /api/v1/incidents/:workspaceId/:incidentId returns incident details with monitor info", async () => {
  const { app: testApp, calls } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });
  const token = generateAccessToken("user-member");

  const res = await request(testApp)
    .get("/api/v1/incidents/ws-1/inc-2")
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.incident.id, "inc-2");
  assert.equal(res.body.incident.status, "RESOLVED");
  assert.equal(res.body.incident.monitor.id, "mon-1");
  assert.equal("workspaceId" in res.body.incident.monitor, false);
  assert.deepEqual(calls.incidentFindFirst[0].where, {
    id: "inc-2",
    monitor: { workspaceId: "ws-1" },
  });
});

test("GET /api/v1/incidents/:workspaceId/:incidentId returns 400, 403, and 404 appropriately", async () => {
  const { app: testApp, calls } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });
  const memberToken = generateAccessToken("user-member");
  const outsiderToken = generateAccessToken("user-other");

  const badWorkspace = await request(testApp)
    .get("/api/v1/incidents/bad!ws/inc-1")
    .set("Authorization", `Bearer ${memberToken}`);
  assert.equal(badWorkspace.status, 400);

  const badIncident = await request(testApp)
    .get("/api/v1/incidents/ws-1/bad!inc")
    .set("Authorization", `Bearer ${memberToken}`);
  assert.equal(badIncident.status, 400);

  const forbidden = await request(testApp)
    .get("/api/v1/incidents/ws-1/inc-1")
    .set("Authorization", `Bearer ${outsiderToken}`);
  assert.equal(forbidden.status, 403);

  const missing = await request(testApp)
    .get("/api/v1/incidents/ws-1/nonexistent")
    .set("Authorization", `Bearer ${memberToken}`);
  assert.equal(missing.status, 404);
  assert.deepEqual(missing.body, {
    success: false,
    message: "Incident not found",
  });

  const crossWorkspace = await request(testApp)
    .get("/api/v1/incidents/ws-1/inc-ws2")
    .set("Authorization", `Bearer ${memberToken}`);
  assert.equal(crossWorkspace.status, 404);
  assert.deepEqual(crossWorkspace.body, {
    success: false,
    message: "Incident not found",
  });

  assert.equal(calls.incidentFindFirst.length, 2);
});

// --- Security regression checks ---

test("rejects invalid, expired, and refresh tokens and unsupported HTTP methods", async () => {
  const { app: testApp, calls } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });

  const expiredToken = jwt.sign(
    { sub: "user-member", type: "access" },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: -5 }
  );
  const refreshToken = jwt.sign(
    { sub: "user-member", type: "refresh" },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "15m" }
  );

  for (const header of [
    "Bearer malformed",
    `Bearer ${expiredToken}`,
    `Bearer ${refreshToken}`,
  ]) {
    const res = await request(testApp)
      .get("/api/v1/incidents/ws-1")
      .set("Authorization", header);
    assert.equal(res.status, 401);
  }

  const validToken = generateAccessToken("user-member");
  for (const method of ["post", "put", "patch", "delete"]) {
    const target =
      method === "post"
        ? "/api/v1/incidents/ws-1"
        : "/api/v1/incidents/ws-1/inc-1";
    const res = await request(testApp)
      [method](target)
      .set("Authorization", `Bearer ${validToken}`);
    assert.equal(res.status, 404, `expected 404 for ${method.toUpperCase()}`);
  }

  assert.equal(calls.membershipFindUnique.length, 0);
  assert.equal(calls.transactions.length, 0);
  assert.equal(calls.incidentFindFirst.length, 0);
});

test("does not expose internal database errors in HTTP responses", async () => {
  const dbError = new Error(
    "SELECT * FROM prisma Incident failed: password=supersecret"
  );
  const { app: testApp } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
    errors: {
      findMany: dbError,
      findFirst: dbError,
    },
  });
  const token = generateAccessToken("user-member");

  await withSilencedConsoleError(async () => {
    const listRes = await request(testApp)
      .get("/api/v1/incidents/ws-1")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(listRes.status, 500);
    assert.deepEqual(listRes.body, {
      success: false,
      message: "Failed to fetch incidents",
    });
    assert.equal(JSON.stringify(listRes.body).includes("supersecret"), false);
    assert.equal(JSON.stringify(listRes.body).includes("SELECT"), false);

    const detailRes = await request(testApp)
      .get("/api/v1/incidents/ws-1/inc-1")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(detailRes.status, 500);
    assert.deepEqual(detailRes.body, {
      success: false,
      message: "Failed to fetch incident",
    });
    assert.equal(JSON.stringify(detailRes.body).includes("supersecret"), false);
    assert.equal(JSON.stringify(detailRes.body).includes("SELECT"), false);
  });
});

// --- Day 6 edge-case & security tests ---

test("handles maximum allowed page=10000 and limit=100 boundary over HTTP and rejects overflow", async () => {
  const { app: testApp, calls } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });
  const token = generateAccessToken("user-member");

  const maxRes = await request(testApp)
    .get("/api/v1/incidents/ws-1?page=10000&limit=100")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(maxRes.status, 200);
  assert.deepEqual(maxRes.body.incidents, []);
  assert.deepEqual(maxRes.body.pagination, {
    page: 10000,
    limit: 100,
    total: 3,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: true,
  });
  assert.equal(calls.incidentFindMany[0].skip, 999900);
  assert.equal(calls.incidentFindMany[0].take, 100);

  const overflowPageRes = await request(testApp)
    .get("/api/v1/incidents/ws-1?page=10001")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(overflowPageRes.status, 400);
  assert.equal(overflowPageRes.body.success, false);
});

test("rejects duplicate query parameters (HPP) with 400", async () => {
  const { app: testApp, calls } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
  });
  const token = generateAccessToken("user-member");

  const urls = [
    "/api/v1/incidents/ws-1?status=OPEN&status=RESOLVED",
    "/api/v1/incidents/ws-1?page=1&page=2",
    "/api/v1/incidents/ws-1?limit=10&limit=20",
    "/api/v1/incidents/ws-1?monitorId=mon-1&monitorId=mon-2",
  ];

  for (const url of urls) {
    const res = await request(testApp)
      .get(url)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(res.status, 400, `expected 400 for ${url}`);
    assert.equal(res.body.success, false);
  }

  assert.equal(calls.membershipFindUnique.length, 0);
  assert.equal(calls.transactions.length, 0);
});

test("allows OWNER, ADMIN, and MEMBER detail access and breaks startedAt ties deterministically", async () => {
  const sameTime = new Date("2026-12-21T14:00:00.000Z");
  const { app: testApp, calls } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: [
      makeIncident({ id: "inc-a", workspaceId: "ws-1", startedAt: sameTime }),
      makeIncident({ id: "inc-b", workspaceId: "ws-1", startedAt: sameTime }),
    ],
  });

  for (const userId of ["user-owner", "user-admin", "user-member"]) {
    const token = generateAccessToken(userId);
    const detailRes = await request(testApp)
      .get("/api/v1/incidents/ws-1/inc-a")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.incident.id, "inc-a");
  }

  const listRes = await request(testApp)
    .get("/api/v1/incidents/ws-1")
    .set("Authorization", `Bearer ${generateAccessToken("user-member")}`);
  assert.equal(listRes.status, 200);
  assert.deepEqual(
    listRes.body.incidents.map((i) => i.id),
    ["inc-b", "inc-a"]
  );
  assert.deepEqual(calls.incidentFindMany[0].orderBy, [
    { startedAt: "desc" },
    { id: "desc" },
  ]);
});

test("accepts 128-character IDs and rejects 129-character IDs on detail endpoint", async () => {
  const longWsId = "w".repeat(128);
  const longIncId = "i".repeat(128);
  const { app: testApp, calls } = createIntegrationApp({
    memberships: [
      { id: "m-long", userId: "user-member", workspaceId: longWsId, role: "MEMBER" },
    ],
    incidents: [
      makeIncident({ id: longIncId, workspaceId: longWsId, monitorId: "mon-long" }),
    ],
  });
  const token = generateAccessToken("user-member");

  const validRes = await request(testApp)
    .get(`/api/v1/incidents/${longWsId}/${longIncId}`)
    .set("Authorization", `Bearer ${token}`);
  assert.equal(validRes.status, 200);
  assert.equal(validRes.body.incident.id, longIncId);

  const tooLongWsRes = await request(testApp)
    .get(`/api/v1/incidents/${"w".repeat(129)}/${longIncId}`)
    .set("Authorization", `Bearer ${token}`);
  assert.equal(tooLongWsRes.status, 400);

  const tooLongIncRes = await request(testApp)
    .get(`/api/v1/incidents/${longWsId}/${"i".repeat(129)}`)
    .set("Authorization", `Bearer ${token}`);
  assert.equal(tooLongIncRes.status, 400);

  assert.equal(calls.incidentFindFirst.length, 1);
});

test("rejects malformed bearer token on detail endpoint and sanitizes membership DB errors", async () => {
  const { app: testApp, calls } = createIntegrationApp({
    memberships: DEFAULT_MEMBERSHIPS,
    incidents: DEFAULT_INCIDENTS,
    errors: {
      membershipFindUnique: new Error("prisma connection failed: password=leak"),
    },
  });

  const badTokenRes = await request(testApp)
    .get("/api/v1/incidents/ws-1/inc-1")
    .set("Authorization", "Bearer bad-token");
  assert.equal(badTokenRes.status, 401);
  assert.equal(calls.membershipFindUnique.length, 0);

  const validToken = generateAccessToken("user-member");
  await withSilencedConsoleError(async () => {
    const res = await request(testApp)
      .get("/api/v1/incidents/ws-1/inc-1")
      .set("Authorization", `Bearer ${validToken}`);
    assert.equal(res.status, 500);
    assert.deepEqual(res.body, {
      success: false,
      message: "Failed to fetch incident",
    });
    assert.equal(JSON.stringify(res.body).includes("password"), false);
    assert.equal(JSON.stringify(res.body).includes("prisma"), false);
    assert.equal(calls.incidentFindFirst.length, 0);
  });
});

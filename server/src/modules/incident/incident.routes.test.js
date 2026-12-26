import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";

import { authenticate } from "../auth/auth.middleware.js";
import { generateAccessToken } from "../../utils/token.js";
import { createIncidentController } from "./incident.controller.js";
import defaultIncidentRoutes, {
  createIncidentRouter,
} from "./incident.routes.js";

let originalAccessSecret;
let originalRefreshSecret;

before(() => {
  originalAccessSecret = process.env.JWT_ACCESS_SECRET;
  originalRefreshSecret = process.env.JWT_REFRESH_SECRET;
  process.env.JWT_ACCESS_SECRET = "test-access-secret";
  process.env.JWT_REFRESH_SECRET = "test-refresh-secret";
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

function createTestApp(overrides = {}) {
  const calls = {
    getMembership: [],
    listIncidents: [],
    getIncidentById: [],
  };

  const defaultIncident = {
    id: "inc-1",
    monitorId: "mon-1",
    status: "OPEN",
    summary: "HTTP status 500",
    startedAt: "2026-12-21T10:00:00.000Z",
    resolvedAt: null,
    monitor: {
      id: "mon-1",
      name: "Production API",
      url: "https://api.example.com/health",
      method: "GET",
      status: "DOWN",
      isActive: true,
    },
  };

  const defaultPagination = {
    page: 1,
    limit: 20,
    total: 1,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  };

  const controller = createIncidentController({
    getMembership: async (args) => {
      calls.getMembership.push(args);
      return overrides.membership === undefined
        ? { id: "mem-1", userId: args.userId, workspaceId: args.workspaceId, role: "MEMBER" }
        : overrides.membership;
    },
    listIncidents: async (args) => {
      calls.listIncidents.push(args);
      return {
        incidents: overrides.incidents ?? [defaultIncident],
        pagination: overrides.pagination ?? defaultPagination,
      };
    },
    getIncidentById: async (args) => {
      calls.getIncidentById.push(args);
      return overrides.incident === undefined
        ? defaultIncident
        : overrides.incident;
    },
  });

  const app = express();
  app.use(
    "/api/v1/incidents",
    createIncidentRouter({
      authMiddleware: authenticate,
      handlers: controller,
    })
  );

  return { app, calls, defaultIncident, defaultPagination };
}

function createDefaultRouterApp() {
  const app = express();
  app.use("/api/v1/incidents", defaultIncidentRoutes);
  return app;
}

// --- Authentication tests ---

test("rejects unauthenticated list and detail requests with 401", async () => {
  const { app, calls } = createTestApp();

  const listRes = await request(app).get("/api/v1/incidents/ws-1");
  assert.equal(listRes.status, 401);
  assert.deepEqual(listRes.body, {
    success: false,
    message: "Authentication required",
  });

  const detailRes = await request(app).get("/api/v1/incidents/ws-1/inc-1");
  assert.equal(detailRes.status, 401);
  assert.deepEqual(detailRes.body, {
    success: false,
    message: "Authentication required",
  });

  assert.equal(calls.getMembership.length, 0);
  assert.equal(calls.listIncidents.length, 0);
  assert.equal(calls.getIncidentById.length, 0);
});

test("default exported router rejects unauthenticated requests with 401", async () => {
  const app = createDefaultRouterApp();

  const res = await request(app).get("/api/v1/incidents/ws-1");
  assert.equal(res.status, 401);
  assert.equal(res.body.success, false);
});

test("rejects invalid, malformed, expired, and wrong-type bearer tokens with 401", async () => {
  const { app, calls } = createTestApp();

  const expiredToken = jwt.sign(
    { sub: "user-1", type: "access" },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: -10 }
  );
  const wrongTypeToken = jwt.sign(
    { sub: "user-1", type: "refresh" },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "15m" }
  );

  const badAuthHeaders = [
    "Basic abcdef",
    "Bearer not-a-jwt",
    `Bearer ${expiredToken}`,
    `Bearer ${wrongTypeToken}`,
  ];

  for (const header of badAuthHeaders) {
    const res = await request(app)
      .get("/api/v1/incidents/ws-1")
      .set("Authorization", header);

    assert.equal(res.status, 401);
    assert.equal(res.body.success, false);
  }

  assert.equal(calls.getMembership.length, 0);
  assert.equal(calls.listIncidents.length, 0);
});

// --- Authenticated routing tests ---

test("routes authenticated list requests to getWorkspaceIncidents with query params", async () => {
  const { app, calls, defaultIncident, defaultPagination } = createTestApp();
  const token = generateAccessToken("user-99");

  const res = await request(app)
    .get("/api/v1/incidents/ws-1?status=OPEN&monitorId=mon-1&page=2&limit=10")
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    success: true,
    incidents: [defaultIncident],
    pagination: defaultPagination,
  });
  assert.deepEqual(calls.getMembership, [
    { workspaceId: "ws-1", userId: "user-99" },
  ]);
  assert.deepEqual(calls.listIncidents, [
    {
      workspaceId: "ws-1",
      status: "OPEN",
      monitorId: "mon-1",
      page: 2,
      limit: 10,
    },
  ]);
  assert.equal(calls.getIncidentById.length, 0);
});

test("routes authenticated detail requests to getIncidentById", async () => {
  const { app, calls, defaultIncident } = createTestApp();
  const token = generateAccessToken("user-77");

  const res = await request(app)
    .get("/api/v1/incidents/ws-1/inc-1")
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    success: true,
    incident: defaultIncident,
  });
  assert.deepEqual(calls.getMembership, [
    { workspaceId: "ws-1", userId: "user-77" },
  ]);
  assert.deepEqual(calls.getIncidentById, [
    { workspaceId: "ws-1", incidentId: "inc-1" },
  ]);
  assert.equal(calls.listIncidents.length, 0);
});

test("passes invalid params and query parameters to controller validation (400)", async () => {
  const { app, calls } = createTestApp();
  const token = generateAccessToken("user-1");

  const badWorkspaceRes = await request(app)
    .get("/api/v1/incidents/bad%20id!")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(badWorkspaceRes.status, 400);
  assert.equal(badWorkspaceRes.body.success, false);

  const badIncidentRes = await request(app)
    .get("/api/v1/incidents/ws-1/bad!id")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(badIncidentRes.status, 400);
  assert.equal(badIncidentRes.body.success, false);

  const badQueryRes = await request(app)
    .get("/api/v1/incidents/ws-1?status=CLOSED&extra=1")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(badQueryRes.status, 400);
  assert.equal(badQueryRes.body.success, false);

  assert.equal(calls.getMembership.length, 0);
  assert.equal(calls.listIncidents.length, 0);
  assert.equal(calls.getIncidentById.length, 0);
});

test("preserves 403 and 404 responses through the router", async () => {
  const token = generateAccessToken("user-1");

  const nonMemberApp = createTestApp({ membership: null }).app;
  const forbiddenRes = await request(nonMemberApp)
    .get("/api/v1/incidents/ws-1")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(forbiddenRes.status, 403);

  const missingApp = createTestApp({ incident: null }).app;
  const notFoundRes = await request(missingApp)
    .get("/api/v1/incidents/ws-1/missing")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(notFoundRes.status, 404);
});

test("does not register POST, PATCH, or DELETE routes on the incident router", async () => {
  const { app, calls } = createTestApp();
  const token = generateAccessToken("user-1");

  const postRes = await request(app)
    .post("/api/v1/incidents/ws-1")
    .set("Authorization", `Bearer ${token}`);
  const patchRes = await request(app)
    .patch("/api/v1/incidents/ws-1/inc-1")
    .set("Authorization", `Bearer ${token}`);
  const deleteRes = await request(app)
    .delete("/api/v1/incidents/ws-1/inc-1")
    .set("Authorization", `Bearer ${token}`);

  assert.equal(postRes.status, 404);
  assert.equal(patchRes.status, 404);
  assert.equal(deleteRes.status, 404);
  assert.equal(calls.getMembership.length, 0);
  assert.equal(calls.listIncidents.length, 0);
  assert.equal(calls.getIncidentById.length, 0);
});

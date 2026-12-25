import test from "node:test";
import assert from "node:assert/strict";

import { createIncidentController } from "./incident.controller.js";

function createMockRes() {
  const res = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };

  return res;
}

function createDeps(overrides = {}) {
  const calls = {
    getMembership: [],
    listIncidents: [],
    getIncidentById: [],
  };

  const defaultMembership = {
    id: "mem-1",
    userId: "user-1",
    workspaceId: "ws-1",
    role: "MEMBER",
  };

  const defaultIncident = {
    id: "inc-1",
    monitorId: "mon-1",
    status: "OPEN",
    summary: "HTTP status 500",
    startedAt: new Date("2026-12-21T10:00:00.000Z"),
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

  const deps = {
    getMembership: async (args) => {
      calls.getMembership.push(args);
      if (overrides.membershipError) throw overrides.membershipError;
      return overrides.membership === undefined
        ? defaultMembership
        : overrides.membership;
    },
    listIncidents: async (args) => {
      calls.listIncidents.push(args);
      if (overrides.listError) throw overrides.listError;
      return {
        incidents: overrides.incidents ?? [defaultIncident],
        pagination: overrides.pagination ?? defaultPagination,
      };
    },
    getIncidentById: async (args) => {
      calls.getIncidentById.push(args);
      if (overrides.detailError) throw overrides.detailError;
      return overrides.incident === undefined
        ? defaultIncident
        : overrides.incident;
    },
  };

  return {
    controller: createIncidentController(deps),
    calls,
    defaultIncident,
    defaultPagination,
  };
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

function assertNoSensitiveLeak(body) {
  const serialized = JSON.stringify(body);
  assert.equal(serialized.includes("SELECT"), false);
  assert.equal(serialized.includes("prisma"), false);
  assert.equal(serialized.includes("secret-token"), false);
  assert.equal(serialized.includes("stack"), false);
  assert.equal("error" in body, false);
}

// --- List workspace incidents handler ---

test("lists workspace incidents with default pagination and correct service args", async () => {
  const { controller, calls, defaultIncident, defaultPagination } =
    createDeps();
  const req = {
    user: { id: "user-1" },
    params: { workspaceId: "ws-1" },
    query: {},
  };
  const res = createMockRes();

  await controller.getWorkspaceIncidents(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    success: true,
    incidents: [defaultIncident],
    pagination: defaultPagination,
  });
  assert.deepEqual(calls.getMembership, [
    { workspaceId: "ws-1", userId: "user-1" },
  ]);
  assert.deepEqual(calls.listIncidents, [
    {
      workspaceId: "ws-1",
      status: undefined,
      monitorId: undefined,
      page: 1,
      limit: 20,
    },
  ]);
});

test("forwards status, monitorId, page, and limit filters to listIncidents", async () => {
  const { controller, calls } = createDeps();
  const req = {
    user: { id: "user-42" },
    params: { workspaceId: "  ws-1  " },
    query: {
      status: "OPEN",
      monitorId: "mon-9",
      page: "2",
      limit: "10",
    },
  };
  const res = createMockRes();

  await controller.getWorkspaceIncidents(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls.getMembership, [
    { workspaceId: "ws-1", userId: "user-42" },
  ]);
  assert.deepEqual(calls.listIncidents, [
    {
      workspaceId: "ws-1",
      status: "OPEN",
      monitorId: "mon-9",
      page: 2,
      limit: 10,
    },
  ]);
});

test("returns 400 for invalid workspaceId when listing incidents", async () => {
  const { controller, calls } = createDeps();
  const req = {
    user: { id: "user-1" },
    params: { workspaceId: "bad workspace!" },
    query: {},
  };
  const res = createMockRes();

  await controller.getWorkspaceIncidents(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
  assert.ok(res.body.errors);
  assert.equal(calls.getMembership.length, 0);
  assert.equal(calls.listIncidents.length, 0);
});

test("returns 400 for invalid query parameters when listing incidents", async () => {
  const invalidQueries = [
    { status: "INVALID" },
    { page: "0" },
    { page: "1.5" },
    { limit: "101" },
    { monitorId: "bad id!" },
    { unknownKey: "value" },
  ];

  for (const query of invalidQueries) {
    const { controller, calls } = createDeps();
    const req = {
      user: { id: "user-1" },
      params: { workspaceId: "ws-1" },
      query,
    };
    const res = createMockRes();

    await controller.getWorkspaceIncidents(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.success, false);
    assert.ok(res.body.errors);
    assert.equal(calls.getMembership.length, 0);
    assert.equal(calls.listIncidents.length, 0);
  }
});

test("returns 403 and does not call listIncidents when membership is missing", async () => {
  const { controller, calls } = createDeps({ membership: null });
  const req = {
    user: { id: "outsider" },
    params: { workspaceId: "ws-1" },
    query: {},
  };
  const res = createMockRes();

  await controller.getWorkspaceIncidents(req, res);

  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, {
    success: false,
    message: "You are not a member of this workspace",
  });
  assert.deepEqual(calls.getMembership, [
    { workspaceId: "ws-1", userId: "outsider" },
  ]);
  assert.equal(calls.listIncidents.length, 0);
});

test("returns sanitized 500 when membership or listIncidents throws", async () => {
  const sensitiveError = new Error(
    "SELECT * FROM prisma Incident failed with secret-token"
  );

  await withSilencedConsoleError(async () => {
    const memDeps = createDeps({ membershipError: sensitiveError });
    const memRes = createMockRes();
    await memDeps.controller.getWorkspaceIncidents(
      { user: { id: "user-1" }, params: { workspaceId: "ws-1" }, query: {} },
      memRes
    );

    assert.equal(memRes.statusCode, 500);
    assert.deepEqual(memRes.body, {
      success: false,
      message: "Failed to fetch incidents",
    });
    assertNoSensitiveLeak(memRes.body);
    assert.equal(memDeps.calls.listIncidents.length, 0);

    const listDeps = createDeps({ listError: sensitiveError });
    const listRes = createMockRes();
    await listDeps.controller.getWorkspaceIncidents(
      { user: { id: "user-1" }, params: { workspaceId: "ws-1" }, query: {} },
      listRes
    );

    assert.equal(listRes.statusCode, 500);
    assert.deepEqual(listRes.body, {
      success: false,
      message: "Failed to fetch incidents",
    });
    assertNoSensitiveLeak(listRes.body);
  });
});

// --- Get incident detail handler ---

test("returns incident details with correct membership and service arguments", async () => {
  const { controller, calls, defaultIncident } = createDeps();
  const req = {
    user: { id: "user-1" },
    params: { workspaceId: "ws-1", incidentId: "inc-1" },
  };
  const res = createMockRes();

  await controller.getIncidentById(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    success: true,
    incident: defaultIncident,
  });
  assert.deepEqual(calls.getMembership, [
    { workspaceId: "ws-1", userId: "user-1" },
  ]);
  assert.deepEqual(calls.getIncidentById, [
    { workspaceId: "ws-1", incidentId: "inc-1" },
  ]);
});

test("returns 400 for invalid workspaceId or incidentId on detail handler", async () => {
  const invalidParams = [
    { workspaceId: "bad id!", incidentId: "inc-1" },
    { workspaceId: "ws-1", incidentId: "../other" },
    { workspaceId: "", incidentId: "inc-1" },
    { workspaceId: "ws-1", incidentId: "" },
  ];

  for (const params of invalidParams) {
    const { controller, calls } = createDeps();
    const res = createMockRes();

    await controller.getIncidentById({ user: { id: "user-1" }, params }, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.success, false);
    assert.ok(res.body.errors);
    assert.equal(calls.getMembership.length, 0);
    assert.equal(calls.getIncidentById.length, 0);
  }
});

test("returns 403 and does not call getIncidentById when membership is missing", async () => {
  const { controller, calls } = createDeps({ membership: null });
  const req = {
    user: { id: "outsider" },
    params: { workspaceId: "ws-1", incidentId: "inc-1" },
  };
  const res = createMockRes();

  await controller.getIncidentById(req, res);

  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, {
    success: false,
    message: "You are not a member of this workspace",
  });
  assert.deepEqual(calls.getMembership, [
    { workspaceId: "ws-1", userId: "outsider" },
  ]);
  assert.equal(calls.getIncidentById.length, 0);
});

test("returns 404 when incident is missing or belongs to another workspace", async () => {
  const { controller, calls } = createDeps({ incident: null });
  const req = {
    user: { id: "user-1" },
    params: { workspaceId: "ws-1", incidentId: "inc-other-ws" },
  };
  const res = createMockRes();

  await controller.getIncidentById(req, res);

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, {
    success: false,
    message: "Incident not found",
  });
  assert.deepEqual(calls.getIncidentById, [
    { workspaceId: "ws-1", incidentId: "inc-other-ws" },
  ]);
});

test("returns sanitized 500 when membership or detail lookup throws", async () => {
  const sensitiveError = new Error(
    "SELECT * FROM prisma Incident failed with secret-token"
  );

  await withSilencedConsoleError(async () => {
    const memDeps = createDeps({ membershipError: sensitiveError });
    const memRes = createMockRes();
    await memDeps.controller.getIncidentById(
      {
        user: { id: "user-1" },
        params: { workspaceId: "ws-1", incidentId: "inc-1" },
      },
      memRes
    );

    assert.equal(memRes.statusCode, 500);
    assert.deepEqual(memRes.body, {
      success: false,
      message: "Failed to fetch incident",
    });
    assertNoSensitiveLeak(memRes.body);
    assert.equal(memDeps.calls.getIncidentById.length, 0);

    const detailDeps = createDeps({ detailError: sensitiveError });
    const detailRes = createMockRes();
    await detailDeps.controller.getIncidentById(
      {
        user: { id: "user-1" },
        params: { workspaceId: "ws-1", incidentId: "inc-1" },
      },
      detailRes
    );

    assert.equal(detailRes.statusCode, 500);
    assert.deepEqual(detailRes.body, {
      success: false,
      message: "Failed to fetch incident",
    });
    assertNoSensitiveLeak(detailRes.body);
  });
});

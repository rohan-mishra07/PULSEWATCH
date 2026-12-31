import test from "node:test";
import assert from "node:assert/strict";

import { createMonitorController } from "./monitor.controller.js";

function createMockRes() {
  return {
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
}

function createDeps({ memberships = [], monitors = [] } = {}) {
  const calls = {
    memberFindUnique: [],
    monitorFindMany: [],
    monitorFindFirst: [],
    monitorCreate: [],
    monitorUpdate: [],
    monitorDelete: [],
    schedule: [],
    removeSchedule: [],
  };

  const prismaClient = {
    workspaceMember: {
      findUnique: async (args) => {
        calls.memberFindUnique.push(args);
        const { userId, workspaceId } = args.where.userId_workspaceId;
        return (
          memberships.find(
            (m) => m.userId === userId && m.workspaceId === workspaceId
          ) ?? null
        );
      },
    },
    monitor: {
      findMany: async (args) => {
        calls.monitorFindMany.push(args);
        return monitors.filter((m) => m.workspaceId === args.where.workspaceId);
      },
      findFirst: async (args) => {
        calls.monitorFindFirst.push(args);
        return (
          monitors.find(
            (m) =>
              m.id === args.where.id &&
              m.workspaceId === args.where.workspaceId
          ) ?? null
        );
      },
      create: async (args) => {
        calls.monitorCreate.push(args);
        return { id: "mon-new", ...args.data };
      },
      update: async (args) => {
        calls.monitorUpdate.push(args);
        const existing = monitors.find((m) => m.id === args.where.id);
        return { ...existing, ...args.data };
      },
      delete: async (args) => {
        calls.monitorDelete.push(args);
        return { id: args.where.id };
      },
    },
  };

  const schedule = async (monitor) => {
    calls.schedule.push(monitor);
  };

  const removeSchedule = async (monitorId) => {
    calls.removeSchedule.push(monitorId);
  };

  return {
    controller: createMonitorController({
      prismaClient,
      schedule,
      removeSchedule,
    }),
    calls,
  };
}

const DEFAULT_MEMBERSHIPS = [
  { id: "m-owner", userId: "u-owner", workspaceId: "ws-1", role: "OWNER" },
  { id: "m-admin", userId: "u-admin", workspaceId: "ws-1", role: "ADMIN" },
  { id: "m-member", userId: "u-member", workspaceId: "ws-1", role: "MEMBER" },
  { id: "m-other", userId: "u-other", workspaceId: "ws-2", role: "OWNER" },
];

const DEFAULT_MONITORS = [
  {
    id: "mon-1",
    workspaceId: "ws-1",
    name: "API Health",
    url: "https://api.example.com/health",
    method: "GET",
    intervalSeconds: 60,
    timeoutMs: 10000,
    isActive: true,
  },
  {
    id: "mon-ws2",
    workspaceId: "ws-2",
    name: "Other WS API",
    url: "https://other.example.com/health",
    method: "GET",
    intervalSeconds: 60,
    timeoutMs: 10000,
    isActive: true,
  },
];

const VALID_CREATE_BODY = {
  name: "New Monitor",
  url: "https://service.example.com/health",
};

test("all workspace members can read monitors and non-members are denied", async () => {
  for (const userId of ["u-owner", "u-admin", "u-member"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
      monitors: DEFAULT_MONITORS,
    });

    const listRes = createMockRes();
    await controller.getWorkspaceMonitors(
      { user: { id: userId }, params: { workspaceId: "ws-1" } },
      listRes
    );
    assert.equal(listRes.statusCode, 200);
    assert.equal(listRes.body.count, 1);
    assert.equal(listRes.body.monitors[0].id, "mon-1");
    assert.deepEqual(calls.monitorFindMany[0].where, { workspaceId: "ws-1" });

    const detailRes = createMockRes();
    await controller.getMonitorById(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1", monitorId: "mon-1" },
      },
      detailRes
    );
    assert.equal(detailRes.statusCode, 200);
    assert.equal(detailRes.body.monitor.id, "mon-1");
  }

  const { controller, calls } = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
    monitors: DEFAULT_MONITORS,
  });

  const listRes = createMockRes();
  await controller.getWorkspaceMonitors(
    { user: { id: "u-other" }, params: { workspaceId: "ws-1" } },
    listRes
  );
  assert.equal(listRes.statusCode, 403);
  assert.equal(calls.monitorFindMany.length, 0);

  const detailRes = createMockRes();
  await controller.getMonitorById(
    {
      user: { id: "u-other" },
      params: { workspaceId: "ws-1", monitorId: "mon-1" },
    },
    detailRes
  );
  assert.equal(detailRes.statusCode, 403);
  assert.equal(calls.monitorFindFirst.length, 0);
});

test("OWNER and ADMIN can create monitors and schedule them", async () => {
  for (const userId of ["u-owner", "u-admin"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
    });
    const res = createMockRes();

    await controller.createMonitor(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1" },
        body: VALID_CREATE_BODY,
      },
      res
    );

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.success, true);
    assert.equal(calls.monitorCreate.length, 1);
    assert.equal(calls.monitorCreate[0].data.workspaceId, "ws-1");
    assert.equal(calls.schedule.length, 1);
    assert.equal(calls.schedule[0].id, "mon-new");
  }
});

test("MEMBER and non-members cannot create monitors or trigger scheduler", async () => {
  for (const userId of ["u-member", "u-other"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
    });
    const res = createMockRes();

    await controller.createMonitor(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1" },
        body: VALID_CREATE_BODY,
      },
      res
    );

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.success, false);
    assert.equal(calls.monitorCreate.length, 0);
    assert.equal(calls.schedule.length, 0);
  }
});

test("OWNER and ADMIN can update monitors and refresh schedule", async () => {
  for (const userId of ["u-owner", "u-admin"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
      monitors: DEFAULT_MONITORS,
    });
    const res = createMockRes();

    await controller.updateMonitor(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1", monitorId: "mon-1" },
        body: { intervalSeconds: 120 },
      },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(calls.monitorUpdate.length, 1);
    assert.equal(calls.schedule.length, 1);
    assert.equal(calls.schedule[0].intervalSeconds, 120);
  }
});

test("MEMBER and non-members cannot update monitors or trigger scheduler", async () => {
  for (const userId of ["u-member", "u-other"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
      monitors: DEFAULT_MONITORS,
    });
    const res = createMockRes();

    await controller.updateMonitor(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1", monitorId: "mon-1" },
        body: { intervalSeconds: 120 },
      },
      res
    );

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.success, false);
    assert.equal(calls.monitorFindFirst.length, 0);
    assert.equal(calls.monitorUpdate.length, 0);
    assert.equal(calls.schedule.length, 0);
  }
});

test("OWNER and ADMIN can delete monitors and remove schedule", async () => {
  for (const userId of ["u-owner", "u-admin"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
      monitors: DEFAULT_MONITORS,
    });
    const res = createMockRes();

    await controller.deleteMonitor(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1", monitorId: "mon-1" },
      },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(calls.monitorDelete.length, 1);
    assert.deepEqual(calls.removeSchedule, ["mon-1"]);
  }
});

test("MEMBER and non-members cannot delete monitors or remove schedule", async () => {
  for (const userId of ["u-member", "u-other"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
      monitors: DEFAULT_MONITORS,
    });
    const res = createMockRes();

    await controller.deleteMonitor(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1", monitorId: "mon-1" },
      },
      res
    );

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.success, false);
    assert.equal(calls.monitorFindFirst.length, 0);
    assert.equal(calls.monitorDelete.length, 0);
    assert.equal(calls.removeSchedule.length, 0);
  }
});

test("cross-workspace monitor read, update, and delete return 404 without mutating or scheduling", async () => {
  const { controller, calls } = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
    monitors: DEFAULT_MONITORS,
  });

  const getRes = createMockRes();
  await controller.getMonitorById(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1", monitorId: "mon-ws2" },
    },
    getRes
  );
  assert.equal(getRes.statusCode, 404);
  assert.deepEqual(getRes.body, {
    success: false,
    message: "Monitor not found",
  });

  const updateRes = createMockRes();
  await controller.updateMonitor(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1", monitorId: "mon-ws2" },
      body: { name: "Hijack" },
    },
    updateRes
  );
  assert.equal(updateRes.statusCode, 404);

  const deleteRes = createMockRes();
  await controller.deleteMonitor(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1", monitorId: "mon-ws2" },
    },
    deleteRes
  );
  assert.equal(deleteRes.statusCode, 404);

  assert.equal(calls.monitorUpdate.length, 0);
  assert.equal(calls.monitorDelete.length, 0);
  assert.equal(calls.schedule.length, 0);
  assert.equal(calls.removeSchedule.length, 0);
});

const INVALID_RESOURCE_IDS = [
  "",
  "   ",
  "monitor/123",
  "monitor@123",
  "a".repeat(129),
];

function assertNoMonitorSideEffects(calls) {
  assert.equal(calls.memberFindUnique.length, 0);
  assert.equal(calls.monitorFindMany.length, 0);
  assert.equal(calls.monitorFindFirst.length, 0);
  assert.equal(calls.monitorCreate.length, 0);
  assert.equal(calls.monitorUpdate.length, 0);
  assert.equal(calls.monitorDelete.length, 0);
  assert.equal(calls.schedule.length, 0);
  assert.equal(calls.removeSchedule.length, 0);
}

test("rejects invalid workspace parameters before Prisma or scheduling", async () => {
  for (const workspaceId of INVALID_RESOURCE_IDS) {
    const { controller, calls } = createDeps();

    const createRes = createMockRes();

    await controller.createMonitor(
      {
        user: { id: "u-owner" },
        params: { workspaceId },
        body: VALID_CREATE_BODY,
      },
      createRes
    );

    assert.equal(createRes.statusCode, 400);
    assert.equal(createRes.body.message, "Invalid monitor parameters");
    assertNoMonitorSideEffects(calls);

    const listRes = createMockRes();

    await controller.getWorkspaceMonitors(
      {
        user: { id: "u-owner" },
        params: { workspaceId },
      },
      listRes
    );

    assert.equal(listRes.statusCode, 400);
    assert.equal(listRes.body.message, "Invalid monitor parameters");
    assertNoMonitorSideEffects(calls);
  }
});

test("rejects invalid monitor parameters before Prisma or scheduling", async () => {
  for (const invalidId of INVALID_RESOURCE_IDS) {
    for (const invalidField of ["workspaceId", "monitorId"]) {
      const { controller, calls } = createDeps();

      const params = {
        workspaceId: "ws-1",
        monitorId: "mon-1",
        [invalidField]: invalidId,
      };

      const getRes = createMockRes();

      await controller.getMonitorById(
        { user: { id: "u-owner" }, params },
        getRes
      );

      assert.equal(getRes.statusCode, 400);
      assert.equal(getRes.body.message, "Invalid monitor parameters");
      assertNoMonitorSideEffects(calls);

      const updateRes = createMockRes();

      await controller.updateMonitor(
        {
          user: { id: "u-owner" },
          params,
          body: { intervalSeconds: 120 },
        },
        updateRes
      );

      assert.equal(updateRes.statusCode, 400);
      assert.equal(updateRes.body.message, "Invalid monitor parameters");
      assertNoMonitorSideEffects(calls);

      const deleteRes = createMockRes();

      await controller.deleteMonitor(
        { user: { id: "u-owner" }, params },
        deleteRes
      );

      assert.equal(deleteRes.statusCode, 400);
      assert.equal(deleteRes.body.message, "Invalid monitor parameters");
      assertNoMonitorSideEffects(calls);
    }
  }
});
import test from "node:test";
import assert from "node:assert/strict";

import { createWorkspaceController } from "./workspace.controller.js";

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

function createDeps({
  memberships = [],
  workspaces = [],
  users = [],
  errors = {},
} = {}) {
  const calls = {
    workspaceCreate: [],
    workspaceFindUnique: [],
    workspaceUpdate: [],
    workspaceDelete: [],
    memberFindUnique: [],
    memberFindFirst: [],
    memberCreate: [],
    memberUpdate: [],
    memberDelete: [],
    userFindUnique: [],
  };

  const prismaClient = {
    workspace: {
      create: async (args) => {
        calls.workspaceCreate.push(args);
        if (errors.workspaceCreate) throw errors.workspaceCreate;
        return {
          id: "ws-new",
          name: args.data.name,
          slug: args.data.slug,
          _count: { members: 1, monitors: 0 },
        };
      },
      findUnique: async (args) => {
        calls.workspaceFindUnique.push(args);
        if (errors.workspaceFindUnique) throw errors.workspaceFindUnique;
        return workspaces.find((w) => w.id === args.where.id) ?? null;
      },
      update: async (args) => {
        calls.workspaceUpdate.push(args);
        if (errors.workspaceUpdate) throw errors.workspaceUpdate;
        return { id: args.where.id, ...args.data };
      },
      delete: async (args) => {
        calls.workspaceDelete.push(args);
        if (errors.workspaceDelete) throw errors.workspaceDelete;
        return { id: args.where.id };
      },
    },
    workspaceMember: {
      findUnique: async (args) => {
        calls.memberFindUnique.push(args);
        if (errors.memberFindUnique) throw errors.memberFindUnique;
        const { userId, workspaceId } = args.where.userId_workspaceId;
        return (
          memberships.find(
            (m) => m.userId === userId && m.workspaceId === workspaceId
          ) ?? null
        );
      },
      findFirst: async (args) => {
        calls.memberFindFirst.push(args);
        if (errors.memberFindFirst) throw errors.memberFindFirst;
        return (
          memberships.find(
            (m) =>
              m.id === args.where.id &&
              m.workspaceId === args.where.workspaceId
          ) ?? null
        );
      },
      findMany: async () => {
        if (errors.memberFindMany) throw errors.memberFindMany;
        return [];
      },
      create: async (args) => {
        calls.memberCreate.push(args);
        if (errors.memberCreate) throw errors.memberCreate;
        return { id: "mem-new", ...args.data };
      },
      update: async (args) => {
        calls.memberUpdate.push(args);
        if (errors.memberUpdate) throw errors.memberUpdate;
        return { id: args.where.id, ...args.data };
      },
      delete: async (args) => {
        calls.memberDelete.push(args);
        if (errors.memberDelete) throw errors.memberDelete;
        return { id: args.where.id };
      },
    },
    user: {
      findUnique: async (args) => {
        calls.userFindUnique.push(args);
        if (errors.userFindUnique) throw errors.userFindUnique;
        return users.find((u) => u.email === args.where.email) ?? null;
      },
    },
  };

  return {
    controller: createWorkspaceController({ prismaClient }),
    calls,
  };
}

const DEFAULT_MEMBERSHIPS = [
  { id: "mem-owner", userId: "u-owner", workspaceId: "ws-1", role: "OWNER" },
  { id: "mem-admin", userId: "u-admin", workspaceId: "ws-1", role: "ADMIN" },
  { id: "mem-admin2", userId: "u-admin2", workspaceId: "ws-1", role: "ADMIN" },
  { id: "mem-member", userId: "u-member", workspaceId: "ws-1", role: "MEMBER" },
  { id: "mem-ws2", userId: "u-other", workspaceId: "ws-2", role: "OWNER" },
];

const DEFAULT_WORKSPACES = [{ id: "ws-1", name: "Primary", slug: "primary-1" }];

const DEFAULT_USERS = [
  { id: "u-invitee", name: "Invitee", email: "invitee@example.com" },
];

test("any authenticated user can create a workspace as OWNER", async () => {
  const { controller, calls } = createDeps();
  const res = createMockRes();

  await controller.createWorkspace(
    { user: { id: "u-new" }, body: { name: "New Team" } },
    res
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  assert.equal(calls.workspaceCreate.length, 1);
  assert.deepEqual(calls.workspaceCreate[0].data.members.create, {
    userId: "u-new",
    role: "OWNER",
  });
});

test("allows OWNER, ADMIN, and MEMBER to read workspace and blocks non-members", async () => {
  for (const userId of ["u-owner", "u-admin", "u-member"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
      workspaces: DEFAULT_WORKSPACES,
    });
    const res = createMockRes();

    await controller.getWorkspaceById(
      { user: { id: userId }, params: { workspaceId: "ws-1" } },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(calls.workspaceFindUnique.length, 1);
  }

  const { controller, calls } = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
    workspaces: DEFAULT_WORKSPACES,
  });
  const res = createMockRes();

  await controller.getWorkspaceById(
    { user: { id: "u-other" }, params: { workspaceId: "ws-1" } },
    res
  );

  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, {
    success: false,
    message: "You are not a member of this workspace",
  });
  assert.equal(calls.workspaceFindUnique.length, 0);
});

test("OWNER can update and delete a workspace", async () => {
  const { controller, calls } = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
  });

  const updateRes = createMockRes();
  await controller.updateWorkspace(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1" },
      body: { name: "Renamed" },
    },
    updateRes
  );
  assert.equal(updateRes.statusCode, 200);
  assert.equal(updateRes.body.success, true);
  assert.equal(calls.workspaceUpdate.length, 1);
  assert.deepEqual(calls.workspaceUpdate[0].where, { id: "ws-1" });

  const deleteRes = createMockRes();
  await controller.deleteWorkspace(
    { user: { id: "u-owner" }, params: { workspaceId: "ws-1" } },
    deleteRes
  );
  assert.equal(deleteRes.statusCode, 200);
  assert.equal(deleteRes.body.success, true);
  assert.equal(calls.workspaceDelete.length, 1);
  assert.deepEqual(calls.workspaceDelete[0].where, { id: "ws-1" });
});

test("ADMIN can update but cannot delete a workspace", async () => {
  const { controller, calls } = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
  });

  const updateRes = createMockRes();
  await controller.updateWorkspace(
    {
      user: { id: "u-admin" },
      params: { workspaceId: "ws-1" },
      body: { name: "Admin Rename" },
    },
    updateRes
  );
  assert.equal(updateRes.statusCode, 200);
  assert.equal(calls.workspaceUpdate.length, 1);

  const deleteRes = createMockRes();
  await controller.deleteWorkspace(
    { user: { id: "u-admin" }, params: { workspaceId: "ws-1" } },
    deleteRes
  );
  assert.equal(deleteRes.statusCode, 403);
  assert.deepEqual(deleteRes.body, {
    success: false,
    message: "Only the workspace OWNER can delete it",
  });
  assert.equal(calls.workspaceDelete.length, 0);
});

test("MEMBER and non-members cannot update or delete a workspace", async () => {
  for (const userId of ["u-member", "u-other"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
    });

    const updateRes = createMockRes();
    await controller.updateWorkspace(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1" },
        body: { name: "Nope" },
      },
      updateRes
    );
    assert.equal(updateRes.statusCode, 403);
    assert.equal(calls.workspaceUpdate.length, 0);

    const deleteRes = createMockRes();
    await controller.deleteWorkspace(
      { user: { id: userId }, params: { workspaceId: "ws-1" } },
      deleteRes
    );
    assert.equal(deleteRes.statusCode, 403);
    assert.equal(calls.workspaceDelete.length, 0);
  }
});

test("OWNER and ADMIN can add members, while MEMBER and non-members cannot", async () => {
  for (const userId of ["u-owner", "u-admin"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
      users: DEFAULT_USERS,
    });
    const res = createMockRes();

    await controller.addWorkspaceMember(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1" },
        body: { email: "invitee@example.com", role: "MEMBER" },
      },
      res
    );

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.success, true);
    assert.equal(calls.memberCreate.length, 1);
    assert.deepEqual(calls.memberCreate[0].data, {
      userId: "u-invitee",
      workspaceId: "ws-1",
      role: "MEMBER",
    });
  }

  for (const userId of ["u-member", "u-other"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
      users: DEFAULT_USERS,
    });
    const res = createMockRes();

    await controller.addWorkspaceMember(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1" },
        body: { email: "invitee@example.com", role: "MEMBER" },
      },
      res
    );

    assert.equal(res.statusCode, 403);
    assert.equal(calls.userFindUnique.length, 0);
    assert.equal(calls.memberCreate.length, 0);
  }
});

test("only OWNER can change member roles and cannot modify OWNER role", async () => {
  const ownerDeps = createDeps({ memberships: DEFAULT_MEMBERSHIPS });
  const okRes = createMockRes();
  await ownerDeps.controller.updateWorkspaceMemberRole(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1", memberId: "mem-member" },
      body: { role: "ADMIN" },
    },
    okRes
  );
  assert.equal(okRes.statusCode, 200);
  assert.equal(ownerDeps.calls.memberUpdate.length, 1);

  const ownerTargetRes = createMockRes();
  await ownerDeps.controller.updateWorkspaceMemberRole(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1", memberId: "mem-owner" },
      body: { role: "ADMIN" },
    },
    ownerTargetRes
  );
  assert.equal(ownerTargetRes.statusCode, 400);
  assert.deepEqual(ownerTargetRes.body, {
    success: false,
    message: "The OWNER role cannot be changed here",
  });
  assert.equal(ownerDeps.calls.memberUpdate.length, 1);

  for (const userId of ["u-admin", "u-member", "u-other"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
    });
    const res = createMockRes();

    await controller.updateWorkspaceMemberRole(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1", memberId: "mem-member" },
        body: { role: "ADMIN" },
      },
      res
    );

    assert.equal(res.statusCode, 403);
    assert.equal(calls.memberFindFirst.length, 0);
    assert.equal(calls.memberUpdate.length, 0);
  }
});

test("enforces member removal rules for OWNER, ADMIN, and MEMBER", async () => {
  // OWNER can remove ADMIN
  const ownerRemove = createDeps({ memberships: DEFAULT_MEMBERSHIPS });
  const ownerRes = createMockRes();
  await ownerRemove.controller.removeWorkspaceMember(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1", memberId: "mem-admin" },
    },
    ownerRes
  );
  assert.equal(ownerRes.statusCode, 200);
  assert.equal(ownerRemove.calls.memberDelete.length, 1);

  // ADMIN can remove MEMBER
  const adminRemoveMember = createDeps({ memberships: DEFAULT_MEMBERSHIPS });
  const adminMemberRes = createMockRes();
  await adminRemoveMember.controller.removeWorkspaceMember(
    {
      user: { id: "u-admin" },
      params: { workspaceId: "ws-1", memberId: "mem-member" },
    },
    adminMemberRes
  );
  assert.equal(adminMemberRes.statusCode, 200);
  assert.equal(adminRemoveMember.calls.memberDelete.length, 1);

  // ADMIN cannot remove another ADMIN
  const adminRemoveAdmin = createDeps({ memberships: DEFAULT_MEMBERSHIPS });
  const adminAdminRes = createMockRes();
  await adminRemoveAdmin.controller.removeWorkspaceMember(
    {
      user: { id: "u-admin" },
      params: { workspaceId: "ws-1", memberId: "mem-admin2" },
    },
    adminAdminRes
  );
  assert.equal(adminAdminRes.statusCode, 403);
  assert.deepEqual(adminAdminRes.body, {
    success: false,
    message: "ADMIN cannot remove another ADMIN",
  });
  assert.equal(adminRemoveAdmin.calls.memberDelete.length, 0);

  // No role can remove an OWNER
  for (const userId of ["u-owner", "u-admin"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
    });
    const res = createMockRes();

    await controller.removeWorkspaceMember(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1", memberId: "mem-owner" },
      },
      res
    );

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      success: false,
      message: "The workspace OWNER cannot be removed",
    });
    assert.equal(calls.memberDelete.length, 0);
  }

  // MEMBER and non-member cannot remove anyone
  for (const userId of ["u-member", "u-other"]) {
    const { controller, calls } = createDeps({
      memberships: DEFAULT_MEMBERSHIPS,
    });
    const res = createMockRes();

    await controller.removeWorkspaceMember(
      {
        user: { id: userId },
        params: { workspaceId: "ws-1", memberId: "mem-member" },
      },
      res
    );

    assert.equal(res.statusCode, 403);
    assert.equal(calls.memberDelete.length, 0);
  }
});

test("rejects cross-workspace member role update and removal with 404", async () => {
  const { controller, calls } = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
  });

  const roleRes = createMockRes();
  await controller.updateWorkspaceMemberRole(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1", memberId: "mem-ws2" },
      body: { role: "MEMBER" },
    },
    roleRes
  );
  assert.equal(roleRes.statusCode, 404);
  assert.deepEqual(calls.memberFindFirst[0].where, {
    id: "mem-ws2",
    workspaceId: "ws-1",
  });
  assert.equal(calls.memberUpdate.length, 0);

  const removeRes = createMockRes();
  await controller.removeWorkspaceMember(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1", memberId: "mem-ws2" },
    },
    removeRes
  );
  assert.equal(removeRes.statusCode, 404);
  assert.deepEqual(calls.memberFindFirst[1].where, {
    id: "mem-ws2",
    workspaceId: "ws-1",
  });
  assert.equal(calls.memberDelete.length, 0);
});


test("rejects invalid workspace parameters before Prisma operations", async () => {
  const invalidWorkspaceIds = [
    "",
    "   ",
    "workspace/123",
    "workspace@123",
    "a".repeat(129),
  ];

  for (const workspaceId of invalidWorkspaceIds) {
    const { controller, calls } = createDeps();

    const res = createMockRes();

    await controller.getWorkspaceById(
      {
        user: { id: "u-owner" },
        params: { workspaceId },
      },
      res
    );

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.success, false);
    assert.equal(
      res.body.message,
      "Invalid workspace parameters"
    );

    assert.equal(calls.workspaceFindUnique.length, 0);
    assert.equal(calls.memberFindUnique.length, 0);
  }
});

test("rejects invalid member parameters before Prisma operations", async () => {
  const invalidMemberIds = [
    "",
    "   ",
    "member/123",
    "member@123",
    "a".repeat(129),
  ];

  for (const memberId of invalidMemberIds) {
    const { controller, calls } = createDeps();

    const res = createMockRes();

    await controller.updateWorkspaceMemberRole(
      {
        user: { id: "u-owner" },
        params: {
          workspaceId: "ws-1",
          memberId,
        },
        body: { role: "ADMIN" },
      },
      res
    );

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.success, false);
    assert.equal(
      res.body.message,
      "Invalid workspace member parameters"
    );

    assert.equal(calls.memberFindUnique.length, 0);
    assert.equal(calls.memberFindFirst.length, 0);
    assert.equal(calls.memberUpdate.length, 0);
  }
});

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
  assert.equal(serialized.includes("secret-password"), false);
  assert.equal(serialized.includes("stack"), false);
  assert.equal("error" in body, false);
}

test("returns sanitized 500 responses for unexpected Prisma errors in all workspace handlers", async () => {
  const sensitiveError = new Error(
    "SELECT * FROM prisma Workspace failed: secret-password"
  );

  const cases = [
    {
      name: "createWorkspace",
      errorKey: "workspaceCreate",
      message: "Failed to create workspace",
      req: { user: { id: "u-owner" }, body: { name: "Acme" } },
    },
    {
      name: "getMyWorkspaces",
      errorKey: "memberFindMany",
      message: "Failed to fetch workspaces",
      req: { user: { id: "u-owner" } },
    },
    {
      name: "getWorkspaceById",
      errorKey: "workspaceFindUnique",
      message: "Failed to fetch workspace",
      req: { user: { id: "u-owner" }, params: { workspaceId: "ws-1" } },
    },
    {
      name: "updateWorkspace",
      errorKey: "workspaceUpdate",
      message: "Failed to update workspace",
      req: {
        user: { id: "u-owner" },
        params: { workspaceId: "ws-1" },
        body: { name: "Updated" },
      },
    },
    {
      name: "deleteWorkspace",
      errorKey: "workspaceDelete",
      message: "Failed to delete workspace",
      req: { user: { id: "u-owner" }, params: { workspaceId: "ws-1" } },
    },
    {
      name: "addWorkspaceMember",
      errorKey: "memberCreate",
      message: "Failed to add member",
      req: {
        user: { id: "u-owner" },
        params: { workspaceId: "ws-1" },
        body: { email: "invitee@example.com", role: "MEMBER" },
      },
    },
    {
      name: "updateWorkspaceMemberRole",
      errorKey: "memberUpdate",
      message: "Failed to update member role",
      req: {
        user: { id: "u-owner" },
        params: { workspaceId: "ws-1", memberId: "mem-member" },
        body: { role: "ADMIN" },
      },
    },
    {
      name: "removeWorkspaceMember",
      errorKey: "memberDelete",
      message: "Failed to remove member",
      req: {
        user: { id: "u-owner" },
        params: { workspaceId: "ws-1", memberId: "mem-member" },
      },
    },
  ];

  await withSilencedConsoleError(async () => {
    for (const testCase of cases) {
      const { controller } = createDeps({
        memberships: DEFAULT_MEMBERSHIPS,
        workspaces: DEFAULT_WORKSPACES,
        users: DEFAULT_USERS,
        errors: { [testCase.errorKey]: sensitiveError },
      });
      const res = createMockRes();

      await controller[testCase.name](testCase.req, res);

      assert.equal(
        res.statusCode,
        500,
        `expected 500 for ${testCase.name}`
      );
      assert.deepEqual(res.body, {
        success: false,
        message: testCase.message,
      });
      assertNoSensitiveLeak(res.body);
    }
  });
});

test("returns 409 when addWorkspaceMember hits a unique constraint conflict (P2002)", async () => {
  const conflictError = Object.assign(new Error("Unique constraint failed"), {
    code: "P2002",
  });
  const { controller } = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
    users: DEFAULT_USERS,
    errors: { memberCreate: conflictError },
  });
  const res = createMockRes();

  await controller.addWorkspaceMember(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1" },
      body: { email: "invitee@example.com", role: "MEMBER" },
    },
    res
  );

  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body, {
    success: false,
    message: "User is already a workspace member",
  });
});

test("returns 404 when update or delete hits a missing record (P2025)", async () => {
  const notFoundError = Object.assign(new Error("Record to delete not found"), {
    code: "P2025",
  });

  const updateWs = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
    errors: { workspaceUpdate: notFoundError },
  });
  const updateWsRes = createMockRes();
  await updateWs.controller.updateWorkspace(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1" },
      body: { name: "Updated" },
    },
    updateWsRes
  );
  assert.equal(updateWsRes.statusCode, 404);
  assert.deepEqual(updateWsRes.body, {
    success: false,
    message: "Workspace not found",
  });

  const deleteWs = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
    errors: { workspaceDelete: notFoundError },
  });
  const deleteWsRes = createMockRes();
  await deleteWs.controller.deleteWorkspace(
    { user: { id: "u-owner" }, params: { workspaceId: "ws-1" } },
    deleteWsRes
  );
  assert.equal(deleteWsRes.statusCode, 404);
  assert.deepEqual(deleteWsRes.body, {
    success: false,
    message: "Workspace not found",
  });

  const updateRole = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
    errors: { memberUpdate: notFoundError },
  });
  const updateRoleRes = createMockRes();
  await updateRole.controller.updateWorkspaceMemberRole(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1", memberId: "mem-member" },
      body: { role: "ADMIN" },
    },
    updateRoleRes
  );
  assert.equal(updateRoleRes.statusCode, 404);
  assert.deepEqual(updateRoleRes.body, {
    success: false,
    message: "Workspace member not found",
  });

  const removeMember = createDeps({
    memberships: DEFAULT_MEMBERSHIPS,
    errors: { memberDelete: notFoundError },
  });
  const removeMemberRes = createMockRes();
  await removeMember.controller.removeWorkspaceMember(
    {
      user: { id: "u-owner" },
      params: { workspaceId: "ws-1", memberId: "mem-member" },
    },
    removeMemberRes
  );
  assert.equal(removeMemberRes.statusCode, 404);
  assert.deepEqual(removeMemberRes.body, {
    success: false,
    message: "Workspace member not found",
  });
});

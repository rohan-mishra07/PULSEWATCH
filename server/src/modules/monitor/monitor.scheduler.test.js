import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";

import {
  scheduleMonitor,
  removeMonitorSchedule,
  syncMonitorSchedules,
  registerScheduleReconciliation,
} from "./monitor.scheduler.js";

function createFakeQueue({
  existingSchedulers = [],
  upsertError = null,
  getSchedulersError = null,
  removeError = null,
} = {}) {
  const calls = {
    upsert: [],
    remove: [],
    getJobSchedulers: [],
  };

  return {
    calls,

    async upsertJobScheduler(...args) {
      calls.upsert.push(args);
      if (upsertError) throw upsertError;
      return { id: args[0] };
    },

    async removeJobScheduler(...args) {
      calls.remove.push(args);
      if (removeError) throw removeError;
      return true;
    },

    async getJobSchedulers(...args) {
      calls.getJobSchedulers.push(args);
      if (getSchedulersError) throw getSchedulersError;
      return existingSchedulers;
    },
  };
}

function createFakePrisma(monitors = [], { findManyError = null } = {}) {
  const calls = {
    findMany: [],
  };

  return {
    calls,
    monitor: {
      async findMany(args) {
        calls.findMany.push(args);
        if (findManyError) throw findManyError;
        return monitors;
      },
    },
  };
}

test("schedules an active monitor", async () => {
  const queue = createFakeQueue();

  await scheduleMonitor(
    { id: "monitor-1", intervalSeconds: 60, isActive: true },
    { queue }
  );

  assert.equal(queue.calls.upsert.length, 1);
  assert.equal(queue.calls.upsert[0][0], "monitor-monitor-1");
  assert.equal(queue.calls.upsert[0][1].every, 60000);
  assert.equal(queue.calls.upsert[0][2].data.monitorId, "monitor-1");
});

test("removes schedule for an inactive monitor", async () => {
  const queue = createFakeQueue();

  await scheduleMonitor(
    { id: "monitor-2", intervalSeconds: 60, isActive: false },
    { queue }
  );

  assert.deepEqual(queue.calls.remove, [["monitor-monitor-2"]]);
  assert.equal(queue.calls.upsert.length, 0);
});

test("rejects a missing monitor ID", async () => {
  const queue = createFakeQueue();

  await assert.rejects(
    scheduleMonitor({ intervalSeconds: 60 }, { queue }),
    /valid monitor/
  );
});

test("rejects intervals below 30 seconds", async () => {
  const queue = createFakeQueue();

  await assert.rejects(
    scheduleMonitor(
      { id: "monitor-3", intervalSeconds: 29 },
      { queue }
    ),
    /Invalid monitor interval/
  );
});

test("rejects intervals above 3600 seconds", async () => {
  const queue = createFakeQueue();

  await assert.rejects(
    scheduleMonitor(
      { id: "monitor-4", intervalSeconds: 3601 },
      { queue }
    ),
    /Invalid monitor interval/
  );
});

test("removes a monitor schedule", async () => {
  const queue = createFakeQueue();

  await removeMonitorSchedule("monitor-5", { queue });

  assert.deepEqual(queue.calls.remove, [["monitor-monitor-5"]]);
});

test("rejects an invalid monitor ID when removing a schedule", async () => {
  const queue = createFakeQueue();

  await assert.rejects(
    removeMonitorSchedule("", { queue }),
    /valid monitor ID/
  );
});

test("syncs schedules for active monitors", async () => {
  const prisma = createFakePrisma([
    { id: "monitor-1", intervalSeconds: 60, isActive: true },
    { id: "monitor-2", intervalSeconds: 120, isActive: true },
  ]);
  const queue = createFakeQueue();

  const result = await syncMonitorSchedules({ prisma, queue });

  assert.deepEqual(prisma.calls.findMany, [{ where: { isActive: true } }]);
  assert.equal(queue.calls.upsert.length, 2);
  assert.equal(queue.calls.upsert[0][0], "monitor-monitor-1");
  assert.equal(queue.calls.upsert[0][1].every, 60000);
  assert.equal(queue.calls.upsert[1][0], "monitor-monitor-2");
  assert.equal(queue.calls.upsert[1][1].every, 120000);
  assert.deepEqual(queue.calls.getJobSchedulers, [[0, -1]]);
  assert.deepEqual(queue.calls.remove, []);
  assert.deepEqual(result, { scheduled: 2, removed: 0 });
});

test("removes existing schedules for deleted or inactive monitors", async () => {
  const prisma = createFakePrisma([
    { id: "active-1", intervalSeconds: 60, isActive: true },
  ]);
  const queue = createFakeQueue({
    existingSchedulers: [
      { key: "monitor-active-1" },
      { key: "monitor-deleted-1" },
      { key: "monitor-inactive-1" },
    ],
  });

  const result = await syncMonitorSchedules({ prisma, queue });

  assert.deepEqual(queue.calls.remove, [
    ["monitor-deleted-1"],
    ["monitor-inactive-1"],
  ]);
  assert.deepEqual(result, { scheduled: 1, removed: 2 });
});

test("does not remove unrelated BullMQ schedulers", async () => {
  const prisma = createFakePrisma([
    { id: "active-1", intervalSeconds: 60, isActive: true },
  ]);
  const queue = createFakeQueue({
    existingSchedulers: [
      { key: "monitor-active-1" },
      { key: "cleanup-old-checks" },
      { key: "report-daily" },
    ],
  });

  const result = await syncMonitorSchedules({ prisma, queue });

  assert.deepEqual(queue.calls.remove, []);
  assert.deepEqual(result, { scheduled: 1, removed: 0 });
});

test("removes all obsolete monitor schedules when active list is empty", async () => {
  const prisma = createFakePrisma([]);
  const queue = createFakeQueue({
    existingSchedulers: [
      { key: "monitor-1" },
      { key: "monitor-2" },
      { key: "unrelated-scheduler" },
    ],
  });

  const result = await syncMonitorSchedules({ prisma, queue });

  assert.equal(queue.calls.upsert.length, 0);
  assert.deepEqual(queue.calls.remove, [["monitor-1"], ["monitor-2"]]);
  assert.deepEqual(result, { scheduled: 0, removed: 2 });
});

test("propagates Prisma errors without touching queue schedules", async () => {
  const prismaError = new Error("Database unavailable");
  const prisma = createFakePrisma([], { findManyError: prismaError });
  const queue = createFakeQueue({
    existingSchedulers: [{ key: "monitor-1" }],
  });

  await assert.rejects(
    syncMonitorSchedules({ prisma, queue }),
    (error) => error === prismaError
  );

  assert.equal(queue.calls.upsert.length, 0);
  assert.equal(queue.calls.getJobSchedulers.length, 0);
  assert.equal(queue.calls.remove.length, 0);
});

test("propagates queue errors during upsert without removing existing schedules", async () => {
  const queueError = new Error("Redis unavailable");
  const prisma = createFakePrisma([
    { id: "monitor-1", intervalSeconds: 60, isActive: true },
  ]);
  const queue = createFakeQueue({
    existingSchedulers: [{ key: "monitor-1" }, { key: "monitor-2" }],
    upsertError: queueError,
  });

  await assert.rejects(
    syncMonitorSchedules({ prisma, queue }),
    (error) => error === queueError
  );

  assert.equal(queue.calls.getJobSchedulers.length, 0);
  assert.equal(queue.calls.remove.length, 0);
});

test("propagates queue errors when listing or removing schedulers", async () => {
  const listError = new Error("Redis read failed");
  const prisma = createFakePrisma([]);
  const failingListQueue = createFakeQueue({ getSchedulersError: listError });

  await assert.rejects(
    syncMonitorSchedules({ prisma, queue: failingListQueue }),
    (error) => error === listError
  );
  assert.equal(failingListQueue.calls.remove.length, 0);

  const removeError = new Error("Redis delete failed");
  const failingRemoveQueue = createFakeQueue({
    existingSchedulers: [{ key: "monitor-obsolete" }],
    removeError,
  });

  await assert.rejects(
    syncMonitorSchedules({ prisma, queue: failingRemoveQueue }),
    (error) => error === removeError
  );
});

function createFakeLogger() {
  const logs = [];
  const errors = [];

  return {
    logs,
    errors,
    log(...args) {
      logs.push(args.join(" "));
    },
    error(...args) {
      errors.push(args.join(" "));
    },
  };
}

const flushAsync = () => new Promise((resolve) => setImmediate(resolve));

test("runs reconciliation once on startup", async () => {
  const connection = new EventEmitter();
  const logger = createFakeLogger();
  let calls = 0;

  registerScheduleReconciliation({
    connection,
    logger,
    syncSchedules: async () => {
      calls += 1;
      return { scheduled: 2, removed: 1 };
    },
  });

  await flushAsync();

  assert.equal(calls, 1);
  assert.deepEqual(logger.logs, [
    "Synced monitor schedules (startup): 2 active, 1 removed",
  ]);
  assert.deepEqual(logger.errors, []);
});

test("runs reconciliation on Redis ready event", async () => {
  const connection = new EventEmitter();
  const logger = createFakeLogger();
  let calls = 0;

  registerScheduleReconciliation({
    connection,
    logger,
    syncSchedules: async () => {
      calls += 1;
      return { scheduled: 1, removed: 0 };
    },
  });

  await flushAsync();
  connection.emit("ready");
  await flushAsync();

  assert.equal(calls, 2);
  assert.deepEqual(logger.logs, [
    "Synced monitor schedules (startup): 1 active, 0 removed",
    "Synced monitor schedules (redis ready): 1 active, 0 removed",
  ]);
  assert.deepEqual(logger.errors, []);
});

test("triggers reconciliation on multiple Redis reconnect ready events", async () => {
  const connection = new EventEmitter();
  const logger = createFakeLogger();
  let calls = 0;

  registerScheduleReconciliation({
    connection,
    logger,
    syncSchedules: async () => {
      calls += 1;
      return { scheduled: calls, removed: 0 };
    },
  });

  await flushAsync();
  connection.emit("ready");
  await flushAsync();
  connection.emit("ready");
  await flushAsync();
  connection.emit("ready");
  await flushAsync();

  assert.equal(calls, 4);
  assert.equal(logger.logs.length, 4);
  assert.deepEqual(logger.errors, []);
});

test("logs reconciliation errors without crashing and continues on future ready events", async () => {
  const connection = new EventEmitter();
  const logger = createFakeLogger();
  let calls = 0;

  registerScheduleReconciliation({
    connection,
    logger,
    syncSchedules: async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error("Redis offline");
      }
      if (calls === 2) {
        throw new Error("Database timeout");
      }
      return { scheduled: 3, removed: 1 };
    },
  });

  await flushAsync();
  connection.emit("ready");
  await flushAsync();
  connection.emit("ready");
  await flushAsync();

  assert.equal(calls, 3);
  assert.deepEqual(logger.errors, [
    "Failed to sync monitor schedules (startup): Redis offline",
    "Failed to sync monitor schedules (redis ready): Database timeout",
  ]);
  assert.deepEqual(logger.logs, [
    "Synced monitor schedules (redis ready): 3 active, 1 removed",
  ]);
});

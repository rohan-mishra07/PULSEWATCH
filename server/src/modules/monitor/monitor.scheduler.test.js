import test from "node:test";
import assert from "node:assert/strict";

import {
  scheduleMonitor,
  removeMonitorSchedule,
} from "./monitor.scheduler.js";

function createFakeQueue() {
  const calls = {
    upsert: [],
    remove: [],
  };

  return {
    calls,

    async upsertJobScheduler(...args) {
      calls.upsert.push(args);
      return { id: args[0] };
    },

    async removeJobScheduler(...args) {
      calls.remove.push(args);
      return true;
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

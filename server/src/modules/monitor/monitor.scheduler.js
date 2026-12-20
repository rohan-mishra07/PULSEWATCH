
async function getQueue(queue) {
  if (queue) return queue;

  const { default: monitorQueue } = await import(
    "../../jobs/monitor.queue.js"
  );

  return monitorQueue;
}

export async function scheduleMonitor(monitor, { queue } = {}) {
  if (!monitor?.id) {
    throw new Error("A valid monitor is required");
  }

  if (
    !Number.isInteger(monitor.intervalSeconds) ||
    monitor.intervalSeconds < 30 ||
    monitor.intervalSeconds > 3600
  ) {
    throw new Error("Invalid monitor interval");
  }

  const activeQueue = await getQueue(queue);

  if (monitor.isActive === false) {
    return activeQueue.removeJobScheduler(`monitor-${monitor.id}`);
  }

  return activeQueue.upsertJobScheduler(
    `monitor-${monitor.id}`,
    {
      every: monitor.intervalSeconds * 1000,
    },
    {
      name: "monitor-check",
      data: {
        monitorId: monitor.id,
      },
    }
  );
}

export async function removeMonitorSchedule(monitorId, { queue } = {}) {
  if (!monitorId || typeof monitorId !== "string") {
    throw new Error("A valid monitor ID is required");
  }

  const activeQueue = await getQueue(queue);

  return activeQueue.removeJobScheduler(`monitor-${monitorId}`);
}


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

async function getPrismaClient(prisma) {
  if (prisma) return prisma;

  const { default: prismaClient } = await import("../../config/prisma.js");

  return prismaClient;
}

export async function removeMonitorSchedule(monitorId, { queue } = {}) {
  if (!monitorId || typeof monitorId !== "string") {
    throw new Error("A valid monitor ID is required");
  }

  const activeQueue = await getQueue(queue);

  return activeQueue.removeJobScheduler(`monitor-${monitorId}`);
}

export async function syncMonitorSchedules({ prisma, queue } = {}) {
  const activePrisma = await getPrismaClient(prisma);
  const activeQueue = await getQueue(queue);

  const activeMonitors = await activePrisma.monitor.findMany({
    where: { isActive: true },
  });

  const activeSchedulerIds = new Set();

  for (const monitor of activeMonitors) {
    await scheduleMonitor(monitor, { queue: activeQueue });
    activeSchedulerIds.add(`monitor-${monitor.id}`);
  }

  const existingSchedulers = await activeQueue.getJobSchedulers(0, -1);
  let removed = 0;

  for (const scheduler of existingSchedulers) {
    if (
      scheduler?.key?.startsWith("monitor-") &&
      !activeSchedulerIds.has(scheduler.key)
    ) {
      await activeQueue.removeJobScheduler(scheduler.key);
      removed += 1;
    }
  }

  return {
    scheduled: activeMonitors.length,
    removed,
  };
}

export function registerScheduleReconciliation({
  connection,
  syncSchedules = syncMonitorSchedules,
  logger = console,
}) {
  const reconcileMonitorSchedules = async (trigger) => {
    try {
      const { scheduled, removed } = await syncSchedules();
      logger.log(
        `Synced monitor schedules (${trigger}): ${scheduled} active, ${removed} removed`
      );
    } catch (error) {
      logger.error(
        `Failed to sync monitor schedules (${trigger}):`,
        error.message
      );
    }
  };

  reconcileMonitorSchedules("startup");

  connection.on("ready", () => {
    reconcileMonitorSchedules("redis ready");
  });

  return reconcileMonitorSchedules;
}

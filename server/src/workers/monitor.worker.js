import { Worker } from "bullmq";
import redisConnection from "../config/redis.js";
import prisma from "../config/prisma.js";
import { processMonitorJob } from "../modules/monitor/monitor.job.processor.js";
import { syncMonitorSchedules } from "../modules/monitor/monitor.scheduler.js";

const monitorWorker = new Worker(
  "monitor-checks",
  async (job) => {
    console.log(`Processing monitor job: ${job.id}`);

    const result = await processMonitorJob(job);

    console.log(
      `Monitor ${result.monitorId}: ${result.status}`
    );

    return result;
  },
  {
    connection: redisConnection,
    concurrency: 5,
  }
);

monitorWorker.on("completed", (job) => {
  console.log(`Monitor job ${job.id} completed`);
});

monitorWorker.on("failed", (job, error) => {
  console.error(`Monitor job ${job?.id} failed:`, error.message);
});

const reconcileMonitorSchedules = async (trigger) => {
  try {
    const { scheduled, removed } = await syncMonitorSchedules();
    console.log(
      `Synced monitor schedules (${trigger}): ${scheduled} active, ${removed} removed`
    );
  } catch (error) {
    console.error(
      `Failed to sync monitor schedules (${trigger}):`,
      error.message
    );
  }
};

reconcileMonitorSchedules("startup");

redisConnection.on("ready", () => {
  reconcileMonitorSchedules("redis ready");
});

export default monitorWorker;

const shutdown = async (signal) => {
  console.log(`\n${signal} received. Shutting down monitor worker...`);

  try {
    await monitorWorker.close();
    await prisma.$disconnect();
    await redisConnection.quit();

    console.log("Monitor worker shut down successfully.");
    process.exit(0);
  } catch (error) {
    console.error("Worker shutdown failed:", error.message);
    process.exit(1);
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

import { Worker } from "bullmq";
import redisConnection from "../config/redis.js";

const monitorWorker = new Worker(
  "monitor-checks",
  async (job) => {
    console.log("Processing monitor job:", job.id);
    console.log("Job data:", job.data);

    return {
      success: true,
      processedAt: new Date().toISOString(),
    };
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

export default monitorWorker;


const shutdown = async (signal) => {
  console.log(`\n${signal} received. Shutting down monitor worker...`);

  try {
    await monitorWorker.close();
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
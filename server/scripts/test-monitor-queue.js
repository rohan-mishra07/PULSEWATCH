
import { Queue, Worker, QueueEvents } from "bullmq";
import IORedis from "ioredis";
import { randomUUID } from "node:crypto";

const connection = new IORedis({
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: Number(process.env.REDIS_PORT || 6379),
  maxRetriesPerRequest: null,
});

const queueName = `monitor-check-test-${randomUUID()}`;

const queue = new Queue(queueName, { connection });

const workerConnection = new IORedis({
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: Number(process.env.REDIS_PORT || 6379),
  maxRetriesPerRequest: null,
});

const worker = new Worker(
  queueName,
  async (job) => {
    console.log("Processing test job:", job.data);

    return {
      success: true,
      message: "BullMQ test completed",
    };
  },
  { connection: workerConnection }
);

const events = new QueueEvents(queueName, { connection });

try {
  await events.waitUntilReady();

  const job = await queue.add("test-monitor-job", {
    monitorId: "test-monitor-001",
    url: "https://example.com",
  });

  const result = await job.waitUntilFinished(events, 10000);

  console.log("Job ID:", job.id);
  console.log("Job result:", result);
  console.log("Redis + BullMQ test passed!");
} catch (error) {
  console.error("Queue test failed:", error.message);
  process.exitCode = 1;
} finally {
  await worker.close();
  await events.close();
  await queue.close();
  await connection.quit();
  await workerConnection.quit();
}

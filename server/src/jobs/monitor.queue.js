
import { Queue } from "bullmq";
import redisConnection from "../config/redis.js";

const monitorQueue = new Queue("monitor-checks", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 2000,
    },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});

export default monitorQueue;

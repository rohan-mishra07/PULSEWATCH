import prisma from "../../config/prisma.js";
import { checkMonitor } from "./monitor.http.js";
import { persistMonitorCheck } from "./monitor.check.service.js";

export async function processMonitorJob(
  job,
  {
    prismaClient = prisma,
    checker = checkMonitor,
    persistCheck = persistMonitorCheck,
  } = {}
) {
  const monitorId = job?.data?.monitorId;

  if (!monitorId || typeof monitorId !== "string") {
    throw new Error("A valid monitor ID is required");
  }

  // Always load trusted monitor configuration from the database.
  const monitor = await prismaClient.monitor.findUnique({
    where: { id: monitorId },
    select: {
      id: true,
      url: true,
      method: true,
      timeoutMs: true,
      isActive: true,
    },
  });

  if (!monitor) {
    throw new Error("Monitor not found");
  }

  if (!monitor.isActive) {
    throw new Error("Monitor is inactive");
  }

  const checkedAt = new Date();

  const result = await checker({
    url: monitor.url,
    method: monitor.method,
    timeoutMs: monitor.timeoutMs,
  });

  await persistCheck({
    monitorId: monitor.id,
    result,
    checkedAt,
    prismaClient,
  });

  return {
    monitorId: monitor.id,
    status: result.status,
    statusCode: result.statusCode,
    responseTimeMs: result.responseTimeMs,
  };
}
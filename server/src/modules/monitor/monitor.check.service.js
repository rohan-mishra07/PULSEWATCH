
import prisma from "../../config/prisma.js";

const VALID_CHECK_STATUSES = new Set([
  "SUCCESS",
  "FAILURE",
  "TIMEOUT",
]);

// Save a monitor check and update its current status atomically.
export async function persistMonitorCheck({
  monitorId,
  result,
  prismaClient = prisma,
}) {
  if (!monitorId || typeof monitorId !== "string") {
    throw new Error("A valid monitor ID is required");
  }

  if (!result || !VALID_CHECK_STATUSES.has(result.status)) {
    throw new Error("A valid check status is required");
  }

  const statusCode = result.statusCode ?? null;
  const responseTimeMs = result.responseTimeMs ?? null;
  const errorMessage = result.errorMessage ?? null;

  if (
    statusCode !== null &&
    (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599)
  ) {
    throw new Error("Invalid HTTP status code");
  }

  if (
    responseTimeMs !== null &&
    (!Number.isInteger(responseTimeMs) || responseTimeMs < 0)
  ) {
    throw new Error("Invalid response time");
  }

  if (
    errorMessage !== null &&
    typeof errorMessage !== "string"
  ) {
    throw new Error("Invalid error message");
  }

  const monitorStatus =
    result.status === "SUCCESS" ? "UP" : "DOWN";

  return prismaClient.$transaction(async (tx) => {
    const monitor = await tx.monitor.findUnique({
      where: { id: monitorId },
      select: { id: true, isActive: true },
    });

    if (!monitor) {
      throw new Error("Monitor not found");
    }

    if (!monitor.isActive) {
      throw new Error("Monitor is inactive");
    }

    const check = await tx.monitorCheck.create({
      data: {
        monitorId,
        status: result.status,
        statusCode,
        responseTimeMs,
        errorMessage,
      },
    });

    const updatedMonitor = await tx.monitor.update({
      where: { id: monitorId },
      data: { status: monitorStatus },
    });

    return {
      check,
      monitor: updatedMonitor,
    };
  });
}

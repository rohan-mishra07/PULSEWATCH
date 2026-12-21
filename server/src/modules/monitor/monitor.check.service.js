
import prisma from "../../config/prisma.js";

const VALID_CHECK_STATUSES = new Set([
  "SUCCESS",
  "FAILURE",
  "TIMEOUT",
]);

function buildIncidentSummary(result) {
  if (result.errorMessage) {
    return result.errorMessage.slice(0, 500);
  }

  if (result.status === "TIMEOUT") {
    return "Monitor request timed out";
  }

  if (result.statusCode !== null && result.statusCode !== undefined) {
    return `HTTP status ${result.statusCode}`;
  }

  return "Monitor check failed";
}

// Save a monitor check and update status and incidents atomically.
export async function persistMonitorCheck({
  monitorId,
  result,
  checkedAt = new Date(),
  prismaClient = prisma,
}) {
  if (!monitorId || typeof monitorId !== "string") {
    throw new Error("A valid monitor ID is required");
  }

  if (!result || !VALID_CHECK_STATUSES.has(result.status)) {
    throw new Error("A valid check status is required");
  }

  if (!(checkedAt instanceof Date) || Number.isNaN(checkedAt.getTime())) {
    throw new Error("Invalid check timestamp");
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
    // Serialize check persistence and incident transitions per monitor.
    await tx.$queryRaw`
      SELECT "id" FROM "Monitor" WHERE "id" = ${monitorId} FOR UPDATE
    `;

    const monitor = await tx.monitor.findUnique({
      where: { id: monitorId },
    });

    if (!monitor) {
      throw new Error("Monitor not found");
    }

    if (!monitor.isActive) {
      throw new Error("Monitor is inactive");
    }

    const latestCheck = await tx.monitorCheck.findFirst({
      where: { monitorId },
      orderBy: { checkedAt: "desc" },
      select: { checkedAt: true },
    });

    const isStale =
      latestCheck !== null &&
      checkedAt.getTime() <= latestCheck.checkedAt.getTime();

    const check = await tx.monitorCheck.create({
      data: {
        monitorId,
        status: result.status,
        statusCode,
        responseTimeMs,
        errorMessage,
        checkedAt,
      },
    });

    if (isStale) {
      return {
        check,
        monitor,
        incident: null,
        incidentEvent: null,
      };
    }

    const updatedMonitor = await tx.monitor.update({
      where: { id: monitorId },
      data: { status: monitorStatus },
    });

    let incident = null;
    let incidentEvent = null;

    if (monitorStatus === "DOWN") {
      const existingOpenIncident = await tx.incident.findFirst({
        where: { monitorId, status: "OPEN" },
        select: { id: true },
      });

      if (!existingOpenIncident) {
        incident = await tx.incident.create({
          data: {
            monitorId,
            status: "OPEN",
            summary: buildIncidentSummary(result),
            startedAt: checkedAt,
          },
        });
        incidentEvent = "OPENED";
      }
    } else {
      const resolved = await tx.incident.updateMany({
        where: { monitorId, status: "OPEN" },
        data: {
          status: "RESOLVED",
          resolvedAt: checkedAt,
        },
      });

      if (resolved.count > 0) {
        incidentEvent = "RESOLVED";
      }
    }

    return {
      check,
      monitor: updatedMonitor,
      incident,
      incidentEvent,
    };
  });
}

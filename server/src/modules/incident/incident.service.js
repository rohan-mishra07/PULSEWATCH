import prisma from "../../config/prisma.js";

const INCIDENT_SELECT = {
  id: true,
  monitorId: true,
  status: true,
  summary: true,
  startedAt: true,
  resolvedAt: true,
  monitor: {
    select: {
      id: true,
      name: true,
      url: true,
      method: true,
      status: true,
      isActive: true,
    },
  },
};

export async function getWorkspaceMembership({
  workspaceId,
  userId,
  prismaClient = prisma,
}) {
  return prismaClient.workspaceMember.findUnique({
    where: {
      userId_workspaceId: {
        userId,
        workspaceId,
      },
    },
    select: {
      id: true,
      userId: true,
      workspaceId: true,
      role: true,
      joinedAt: true,
    },
  });
}

export async function listWorkspaceIncidents({
  workspaceId,
  status,
  monitorId,
  page = 1,
  limit = 20,
  prismaClient = prisma,
}) {
  const where = {
    monitor: {
      workspaceId,
    },
    ...(status !== undefined ? { status } : {}),
    ...(monitorId !== undefined ? { monitorId } : {}),
  };

  const skip = (page - 1) * limit;

  const [incidents, total] = await prismaClient.$transaction(
    async (tx) => {
      const records = await tx.incident.findMany({
        where,
        orderBy: [{ startedAt: "desc" }, { id: "desc" }],
        skip,
        take: limit,
        select: INCIDENT_SELECT,
      });

      const count = await tx.incident.count({ where });

      return [records, count];
    },
    { isolationLevel: "RepeatableRead" }
  );

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    incidents,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

export async function getWorkspaceIncidentById({
  workspaceId,
  incidentId,
  prismaClient = prisma,
}) {
  return prismaClient.incident.findFirst({
    where: {
      id: incidentId,
      monitor: {
        workspaceId,
      },
    },
    select: INCIDENT_SELECT,
  });
}

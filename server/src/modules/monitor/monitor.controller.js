
import prisma from "../../config/prisma.js";

import {
  createMonitorSchema,
  updateMonitorSchema,
  monitorWorkspaceParamsSchema,
  monitorParamsSchema,
} from "./monitor.validation.js";

import {
  scheduleMonitor,
  removeMonitorSchedule,
} from "./monitor.scheduler.js";

// Only OWNER and ADMIN can manage monitors.
const canManageMonitors = (role) =>
  role === "OWNER" || role === "ADMIN";

export function createMonitorController({
  prismaClient = prisma,
  schedule = scheduleMonitor,
  removeSchedule = removeMonitorSchedule,
} = {}) {
  // Find the current user's workspace membership.
  const getMembership = (workspaceId, userId) =>
    prismaClient.workspaceMember.findUnique({
      where: {
        userId_workspaceId: {
          userId,
          workspaceId,
        },
      },
    });

  // 1. CREATE MONITOR
  const createMonitor = async (req, res) => {
    try {
      const validation = createMonitorSchema.safeParse(req.body);

      if (!validation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid monitor details",
          errors: validation.error.flatten(),
        });
      }

      // Validate workspace parameters before database operations.
      const paramsValidation =
        monitorWorkspaceParamsSchema.safeParse(req.params);

      if (!paramsValidation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid monitor parameters",
          errors: paramsValidation.error.flatten(),
        });
      }

      const { workspaceId } = paramsValidation.data;

      const membership = await getMembership(
        workspaceId,
        req.user.id
      );

      if (!membership) {
        return res.status(403).json({
          success: false,
          message: "You are not a member of this workspace",
        });
      }

      if (!canManageMonitors(membership.role)) {
        return res.status(403).json({
          success: false,
          message: "Only OWNER or ADMIN can create monitors",
        });
      }

      const monitor = await prismaClient.monitor.create({
        data: {
          ...validation.data,
          workspaceId,
        },
      });

      // Register recurring monitor checks.
      await schedule(monitor);

      return res.status(201).json({
        success: true,
        message: "Monitor created successfully",
        monitor,
      });
    } catch (error) {
      console.error("Create monitor error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to create monitor",
      });
    }
  };

  // 2. GET ALL WORKSPACE MONITORS
  const getWorkspaceMonitors = async (req, res) => {
    try {
      // Validate workspace parameters before database operations.
      const paramsValidation =
        monitorWorkspaceParamsSchema.safeParse(req.params);

      if (!paramsValidation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid monitor parameters",
          errors: paramsValidation.error.flatten(),
        });
      }

      const { workspaceId } = paramsValidation.data;

      const membership = await getMembership(
        workspaceId,
        req.user.id
      );

      if (!membership) {
        return res.status(403).json({
          success: false,
          message: "You are not a member of this workspace",
        });
      }

      const monitors = await prismaClient.monitor.findMany({
        where: { workspaceId },
        orderBy: { createdAt: "desc" },
      });

      return res.status(200).json({
        success: true,
        count: monitors.length,
        monitors,
      });
    } catch (error) {
      console.error("Get monitors error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to fetch monitors",
      });
    }
  };

  // 3. GET SINGLE MONITOR
  const getMonitorById = async (req, res) => {
    try {
      // Validate workspace and monitor parameters.
      const paramsValidation =
        monitorParamsSchema.safeParse(req.params);

      if (!paramsValidation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid monitor parameters",
          errors: paramsValidation.error.flatten(),
        });
      }

      const { workspaceId, monitorId } = paramsValidation.data;

      const membership = await getMembership(
        workspaceId,
        req.user.id
      );

      if (!membership) {
        return res.status(403).json({
          success: false,
          message: "You are not a member of this workspace",
        });
      }

      const monitor = await prismaClient.monitor.findFirst({
        where: {
          id: monitorId,
          workspaceId,
        },
      });

      if (!monitor) {
        return res.status(404).json({
          success: false,
          message: "Monitor not found",
        });
      }

      return res.status(200).json({
        success: true,
        monitor,
      });
    } catch (error) {
      console.error("Get monitor error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to fetch monitor",
      });
    }
  };

  // 4. UPDATE MONITOR
  const updateMonitor = async (req, res) => {
    try {
      const validation = updateMonitorSchema.safeParse(req.body);

      if (!validation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid monitor details",
          errors: validation.error.flatten(),
        });
      }

      // Validate parameters before database or scheduler operations.
      const paramsValidation =
        monitorParamsSchema.safeParse(req.params);

      if (!paramsValidation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid monitor parameters",
          errors: paramsValidation.error.flatten(),
        });
      }

      const { workspaceId, monitorId } = paramsValidation.data;

      const membership = await getMembership(
        workspaceId,
        req.user.id
      );

      if (!membership || !canManageMonitors(membership.role)) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to update monitors",
        });
      }

      const existingMonitor = await prismaClient.monitor.findFirst({
        where: {
          id: monitorId,
          workspaceId,
        },
      });

      if (!existingMonitor) {
        return res.status(404).json({
          success: false,
          message: "Monitor not found",
        });
      }

      const monitor = await prismaClient.monitor.update({
        where: { id: monitorId },
        data: validation.data,
      });

      // Refresh the recurring schedule.
      await schedule(monitor);

      return res.status(200).json({
        success: true,
        message: "Monitor updated successfully",
        monitor,
      });
    } catch (error) {
      if (error?.code === "P2025") {
        return res.status(404).json({
          success: false,
          message: "Monitor not found",
        });
      }

      console.error("Update monitor error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to update monitor",
      });
    }
  };

  // 5. DELETE MONITOR
  const deleteMonitor = async (req, res) => {
    try {
      // Validate parameters before database or scheduler operations.
      const paramsValidation =
        monitorParamsSchema.safeParse(req.params);

      if (!paramsValidation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid monitor parameters",
          errors: paramsValidation.error.flatten(),
        });
      }

      const { workspaceId, monitorId } = paramsValidation.data;

      const membership = await getMembership(
        workspaceId,
        req.user.id
      );

      if (!membership || !canManageMonitors(membership.role)) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to delete monitors",
        });
      }

      const existingMonitor = await prismaClient.monitor.findFirst({
        where: {
          id: monitorId,
          workspaceId,
        },
      });

      if (!existingMonitor) {
        return res.status(404).json({
          success: false,
          message: "Monitor not found",
        });
      }

      await prismaClient.monitor.delete({
        where: { id: monitorId },
      });

      // Remove the recurring schedule.
      await removeSchedule(monitorId);

      return res.status(200).json({
        success: true,
        message: "Monitor deleted successfully",
      });
    } catch (error) {
      if (error?.code === "P2025") {
        return res.status(404).json({
          success: false,
          message: "Monitor not found",
        });
      }

      console.error("Delete monitor error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to delete monitor",
      });
    }
  };

  return {
    createMonitor,
    getWorkspaceMonitors,
    getMonitorById,
    updateMonitor,
    deleteMonitor,
  };
}

const defaultController = createMonitorController();

export const {
  createMonitor,
  getWorkspaceMonitors,
  getMonitorById,
  updateMonitor,
  deleteMonitor,
} = defaultController;

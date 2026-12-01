import express from "express";
import { authenticate } from "../auth/auth.middleware.js";

import {
  createMonitor,
  getWorkspaceMonitors,
  getMonitorById,
  updateMonitor,
  deleteMonitor,
} from "./monitor.controller.js";

const router = express.Router();

router.use(authenticate);

router.post("/:workspaceId", createMonitor);
router.get("/:workspaceId", getWorkspaceMonitors);
router.get("/:workspaceId/:monitorId", getMonitorById);
router.patch("/:workspaceId/:monitorId", updateMonitor);
router.delete("/:workspaceId/:monitorId", deleteMonitor);

export default router;

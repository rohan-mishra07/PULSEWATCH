import express from "express";
import { authenticate } from "../auth/auth.middleware.js";

import {
  getWorkspaceIncidents,
  getIncidentById,
} from "./incident.controller.js";

export function createIncidentRouter({
  authMiddleware = authenticate,
  handlers = {
    getWorkspaceIncidents,
    getIncidentById,
  },
} = {}) {
  const router = express.Router();

  router.use(authMiddleware);

  router.get("/:workspaceId", handlers.getWorkspaceIncidents);
  router.get("/:workspaceId/:incidentId", handlers.getIncidentById);

  return router;
}

const incidentRoutes = createIncidentRouter();

export default incidentRoutes;

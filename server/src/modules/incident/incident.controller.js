import {
  workspaceParamsSchema,
  incidentParamsSchema,
  listIncidentsQuerySchema,
} from "./incident.validation.js";

import {
  getWorkspaceMembership,
  listWorkspaceIncidents,
  getWorkspaceIncidentById,
} from "./incident.service.js";

export function createIncidentController({
  getMembership = getWorkspaceMembership,
  listIncidents = listWorkspaceIncidents,
  getIncidentById = getWorkspaceIncidentById,
} = {}) {
  const ensureMembership = async (workspaceId, userId, res) => {
    const membership = await getMembership({
      workspaceId,
      userId,
    });

    if (!membership) {
      res.status(403).json({
        success: false,
        message: "You are not a member of this workspace",
      });
      return null;
    }

    return membership;
  };

  // 1. LIST WORKSPACE INCIDENTS
  const getWorkspaceIncidents = async (req, res) => {
    try {
      const paramsValidation = workspaceParamsSchema.safeParse(req.params);

      if (!paramsValidation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid request parameters",
          errors: paramsValidation.error.flatten(),
        });
      }

      const queryValidation = listIncidentsQuerySchema.safeParse(req.query);

      if (!queryValidation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid incident query parameters",
          errors: queryValidation.error.flatten(),
        });
      }

      const { workspaceId } = paramsValidation.data;
      const { status, monitorId, page, limit } = queryValidation.data;

      const membership = await ensureMembership(
        workspaceId,
        req.user.id,
        res
      );

      if (!membership) {
        return;
      }

      const { incidents, pagination } = await listIncidents({
        workspaceId,
        status,
        monitorId,
        page,
        limit,
      });

      return res.status(200).json({
        success: true,
        incidents,
        pagination,
      });
    } catch (error) {
      console.error("Get incidents error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to fetch incidents",
      });
    }
  };

  // 2. GET SINGLE INCIDENT
  const getIncidentDetails = async (req, res) => {
    try {
      const paramsValidation = incidentParamsSchema.safeParse(req.params);

      if (!paramsValidation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid request parameters",
          errors: paramsValidation.error.flatten(),
        });
      }

      const { workspaceId, incidentId } = paramsValidation.data;

      const membership = await ensureMembership(
        workspaceId,
        req.user.id,
        res
      );

      if (!membership) {
        return;
      }

      const incident = await getIncidentById({
        workspaceId,
        incidentId,
      });

      if (!incident) {
        return res.status(404).json({
          success: false,
          message: "Incident not found",
        });
      }

      return res.status(200).json({
        success: true,
        incident,
      });
    } catch (error) {
      console.error("Get incident error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to fetch incident",
      });
    }
  };

  return {
    getWorkspaceIncidents,
    getIncidentById: getIncidentDetails,
  };
}

const defaultController = createIncidentController();

export const {
  getWorkspaceIncidents,
  getIncidentById,
} = defaultController;


import { z } from "zod";

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(80),
});

export const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(80),
});

export const addMemberSchema = z.object({
  email: z.string().trim().email().transform((value) => value.toLowerCase()),
  role: z.enum(["ADMIN", "MEMBER"]).default("MEMBER"),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(["ADMIN", "MEMBER"]),
});

const RESOURCE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const workspaceParamsSchema = z
  .object({
    workspaceId: z
      .string()
      .trim()
      .min(1, "ID is required")
      .max(128, "ID must be at most 128 characters")
      .regex(
        RESOURCE_ID_PATTERN,
        "ID may only contain letters, numbers, underscores, and hyphens"
      ),
  })
  .strict();

export const workspaceMemberParamsSchema = z
  .object({
    workspaceId: workspaceParamsSchema.shape.workspaceId,
    memberId: workspaceParamsSchema.shape.workspaceId,
  })
  .strict();
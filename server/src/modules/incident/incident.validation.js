import { z } from "zod";

const incidentStatuses = ["OPEN", "RESOLVED"];

const RESOURCE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const UNSIGNED_INT_PATTERN = /^\d+$/;

export const resourceIdSchema = z
  .string()
  .trim()
  .min(1, "ID is required")
  .max(128, "ID must be at most 128 characters")
  .regex(
    RESOURCE_ID_PATTERN,
    "ID may only contain letters, numbers, underscores, and hyphens"
  );

const createPaginationParamSchema = ({ defaultValue, min, max, label }) =>
  z
    .string()
    .regex(UNSIGNED_INT_PATTERN, `${label} must be an unsigned integer`)
    .transform((value) => Number(value))
    .pipe(z.number().int().min(min).max(max))
    .default(defaultValue);

export const workspaceParamsSchema = z
  .object({
    workspaceId: resourceIdSchema,
  })
  .strict();

export const incidentParamsSchema = z
  .object({
    workspaceId: resourceIdSchema,
    incidentId: resourceIdSchema,
  })
  .strict();

export const listIncidentsQuerySchema = z
  .object({
    status: z.enum(incidentStatuses).optional(),
    monitorId: resourceIdSchema.optional(),
    page: createPaginationParamSchema({
      defaultValue: 1,
      min: 1,
      max: 10000,
      label: "page",
    }),
    limit: createPaginationParamSchema({
      defaultValue: 20,
      min: 1,
      max: 100,
      label: "limit",
    }),
  })
  .strict();

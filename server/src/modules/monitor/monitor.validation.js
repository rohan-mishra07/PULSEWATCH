import { z } from "zod";

const monitorMethods = [
  "GET", "HEAD", "POST", "PUT", "PATCH", "DELETE",
];

const monitorUrlSchema = z.string()
  .url("Please enter a valid URL")
  .refine((value) => {
    try {
      const url = new URL(value);

      return (
        (url.protocol === "https:" || url.protocol === "http:") &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }, "Only HTTP and HTTPS URLs without credentials are allowed");

export const createMonitorSchema = z.object({
  name: z.string().trim().min(2).max(100),
  url: monitorUrlSchema,
  method: z.enum(monitorMethods).default("GET"),
  intervalSeconds: z.number().int().min(30).max(3600).default(60),
  timeoutMs: z.number().int().min(1000).max(30000).default(10000),
}).strict();

export const updateMonitorSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  url: monitorUrlSchema.optional(),
  method: z.enum(monitorMethods).optional(),
  intervalSeconds: z.number().int().min(30).max(3600).optional(),
  timeoutMs: z.number().int().min(1000).max(30000).optional(),
}).strict().refine((data) => Object.keys(data).length > 0, {
  message: "At least one field is required",
});

const RESOURCE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

const resourceIdSchema = z
  .string()
  .trim()
  .min(1, "ID is required")
  .max(128, "ID must be at most 128 characters")
  .regex(
    RESOURCE_ID_PATTERN,
    "ID may only contain letters, numbers, underscores, and hyphens"
  );

export const monitorWorkspaceParamsSchema = z
  .object({
    workspaceId: resourceIdSchema,
  })
  .strict();

export const monitorParamsSchema = z
  .object({
    workspaceId: resourceIdSchema,
    monitorId: resourceIdSchema,
  })
  .strict();

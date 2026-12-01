import test from "node:test";
import assert from "node:assert/strict";

import {
  createMonitorSchema,
  updateMonitorSchema,
} from "./monitor.validation.js";

test("accepts a valid monitor configuration", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "https://example.com",
  });

  assert.equal(result.success, true);
});

test("applies default monitor settings", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "https://example.com",
  });

  assert.equal(result.data.method, "GET");
  assert.equal(result.data.intervalSeconds, 60);
  assert.equal(result.data.timeoutMs, 10000);
});

test("rejects FTP URLs", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "ftp://example.com",
  });

  assert.equal(result.success, false);
});

test("rejects URLs containing credentials", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "https://user:pass@example.com",
  });

  assert.equal(result.success, false);
});

test("rejects unsupported HTTP methods", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "https://example.com",
    method: "TRACE",
  });

  assert.equal(result.success, false);
});

test("rejects intervals below 30 seconds", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "https://example.com",
    intervalSeconds: 10,
  });

  assert.equal(result.success, false);
});

test("rejects timeouts below 1000 milliseconds", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "https://example.com",
    timeoutMs: 500,
  });

  assert.equal(result.success, false);
});

test("rejects an empty monitor update", () => {
  const result = updateMonitorSchema.safeParse({});

  assert.equal(result.success, false);
});

test("accepts a partial monitor update", () => {
  const result = updateMonitorSchema.safeParse({
    name: "Updated Website",
  });

  assert.equal(result.success, true);
});

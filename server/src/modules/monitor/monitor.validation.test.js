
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

test("rejects monitor names shorter than 2 characters", () => {
  const result = createMonitorSchema.safeParse({
    name: "A",
    url: "https://example.com",
  });

  assert.equal(result.success, false);
});

test("rejects monitor names longer than 100 characters", () => {
  const result = createMonitorSchema.safeParse({
    name: "A".repeat(101),
    url: "https://example.com",
  });

  assert.equal(result.success, false);
});

test("rejects intervals above 3600 seconds", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "https://example.com",
    intervalSeconds: 3601,
  });

  assert.equal(result.success, false);
});

test("rejects timeouts above 30000 milliseconds", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "https://example.com",
    timeoutMs: 30001,
  });

  assert.equal(result.success, false);
});

test("rejects invalid URL formats", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "not-a-valid-url",
  });

  assert.equal(result.success, false);
});

test("rejects an empty monitor name", () => {
  const result = createMonitorSchema.safeParse({
    name: "",
    url: "https://example.com",
  });

  assert.equal(result.success, false);
});

test("rejects unknown fields when creating a monitor", () => {
  const result = createMonitorSchema.safeParse({
    name: "Example Website",
    url: "https://example.com",
    admin: true,
  });

  assert.equal(result.success, false);
});

test("rejects unknown fields when updating a monitor", () => {
  const result = updateMonitorSchema.safeParse({
    name: "Updated Website",
    admin: true,
  });

  assert.equal(result.success, false);
});

// Contribution 1: Monitor update validation tests

test("rejects whitespace-only names during monitor updates", () => {
  const result = updateMonitorSchema.safeParse({
    name: "   ",
  });

  assert.equal(result.success, false);
});

test("rejects monitor update names longer than 100 characters", () => {
  const result = updateMonitorSchema.safeParse({
    name: "A".repeat(101),
  });

  assert.equal(result.success, false);
});

test("rejects unsupported methods during monitor updates", () => {
  const result = updateMonitorSchema.safeParse({
    method: "TRACE",
  });

  assert.equal(result.success, false);
});

// Contribution 2: Numeric monitor update validation tests

test("rejects decimal monitor intervals during updates", () => {
  const result = updateMonitorSchema.safeParse({
    intervalSeconds: 30.5,
  });

  assert.equal(result.success, false);
});

test("rejects string timeouts during monitor updates", () => {
  const result = updateMonitorSchema.safeParse({
    timeoutMs: "5000",
  });

  assert.equal(result.success, false);
});

test("rejects monitor update timeouts above 30000 milliseconds", () => {
  const result = updateMonitorSchema.safeParse({
    timeoutMs: 30001,
  });

  assert.equal(result.success, false);
});

// Contribution 3: Monitor update numeric boundary tests

test("rejects monitor update intervals below 30 seconds", () => {
  const result = updateMonitorSchema.safeParse({
    intervalSeconds: 29,
  });

  assert.equal(result.success, false);
});

test("rejects monitor update intervals above 3600 seconds", () => {
  const result = updateMonitorSchema.safeParse({
    intervalSeconds: 3601,
  });

  assert.equal(result.success, false);
});

test("rejects monitor update timeouts below 1000 milliseconds", () => {
  const result = updateMonitorSchema.safeParse({
    timeoutMs: 999,
  });

  assert.equal(result.success, false);
});

test("accepts minimum and maximum numeric update boundaries", () => {
  const result = updateMonitorSchema.safeParse({
    intervalSeconds: 30,
    timeoutMs: 1000,
  });

  assert.equal(result.success, true);
});

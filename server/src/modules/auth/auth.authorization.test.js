import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import jwt from "jsonwebtoken";

import app from "../../app.js";
import {
  generateAccessToken,
  generateRefreshToken,
} from "../../utils/token.js";

const TEST_ACCESS_SECRET = "auth-audit-test-access-secret";
const TEST_REFRESH_SECRET = "auth-audit-test-refresh-secret";

let originalAccessSecret;
let originalRefreshSecret;

before(() => {
  originalAccessSecret = process.env.JWT_ACCESS_SECRET;
  originalRefreshSecret = process.env.JWT_REFRESH_SECRET;
  process.env.JWT_ACCESS_SECRET = TEST_ACCESS_SECRET;
  process.env.JWT_REFRESH_SECRET = TEST_REFRESH_SECRET;
});

after(() => {
  if (originalAccessSecret === undefined) {
    delete process.env.JWT_ACCESS_SECRET;
  } else {
    process.env.JWT_ACCESS_SECRET = originalAccessSecret;
  }

  if (originalRefreshSecret === undefined) {
    delete process.env.JWT_REFRESH_SECRET;
  } else {
    process.env.JWT_REFRESH_SECRET = originalRefreshSecret;
  }
});

const PROTECTED_ENDPOINTS = [
  ["get", "/api/v1/auth/me"],
  ["post", "/api/v1/workspaces"],
  ["get", "/api/v1/workspaces"],
  ["get", "/api/v1/workspaces/ws-1"],
  ["patch", "/api/v1/workspaces/ws-1"],
  ["delete", "/api/v1/workspaces/ws-1"],
  ["post", "/api/v1/workspaces/ws-1/members"],
  ["patch", "/api/v1/workspaces/ws-1/members/mem-1/role"],
  ["delete", "/api/v1/workspaces/ws-1/members/mem-1"],
  ["post", "/api/v1/monitors/ws-1"],
  ["get", "/api/v1/monitors/ws-1"],
  ["get", "/api/v1/monitors/ws-1/mon-1"],
  ["patch", "/api/v1/monitors/ws-1/mon-1"],
  ["delete", "/api/v1/monitors/ws-1/mon-1"],
  ["get", "/api/v1/incidents/ws-1"],
  ["get", "/api/v1/incidents/ws-1/inc-1"],
];

const REPRESENTATIVE_ENDPOINTS = [
  ["get", "/api/v1/auth/me"],
  ["get", "/api/v1/workspaces"],
  ["get", "/api/v1/monitors/ws-1"],
  ["get", "/api/v1/incidents/ws-1"],
];

test("requires authentication on every protected endpoint across all modules", async () => {
  for (const [method, path] of PROTECTED_ENDPOINTS) {
    const res = await request(app)[method](path);
    assert.equal(
      res.status,
      401,
      `expected 401 without token for ${method.toUpperCase()} ${path}`
    );
    assert.deepEqual(res.body, {
      success: false,
      message: "Authentication required",
    });
  }
});

test("rejects malformed Authorization headers across all protected modules", async () => {
  const malformedHeaders = ["Basic dXNlcjpwYXNz", "Bearer ", "Bearer not-a-jwt"];

  for (const [method, path] of REPRESENTATIVE_ENDPOINTS) {
    for (const header of malformedHeaders) {
      const res = await request(app)
        [method](path)
        .set("Authorization", header);
      assert.equal(
        res.status,
        401,
        `expected 401 for header ${JSON.stringify(header)} on ${path}`
      );
      assert.equal(res.body.success, false);
    }
  }
});

test("rejects expired, invalid-signature, and refresh tokens across all protected modules", async () => {
  const expiredToken = jwt.sign(
    { sub: "user-1", type: "access" },
    TEST_ACCESS_SECRET,
    { expiresIn: -10 }
  );
  const wrongSecretToken = jwt.sign(
    { sub: "user-1", type: "access" },
    "wrong-secret",
    { expiresIn: "15m" }
  );
  const refreshToken = generateRefreshToken("user-1");
  const sameSecretRefreshToken = jwt.sign(
    { sub: "user-1", type: "refresh" },
    TEST_ACCESS_SECRET,
    { expiresIn: "15m" }
  );

  for (const token of [
    expiredToken,
    wrongSecretToken,
    refreshToken,
    sameSecretRefreshToken,
  ]) {
    for (const [method, path] of REPRESENTATIVE_ENDPOINTS) {
      const res = await request(app)
        [method](path)
        .set("Authorization", `Bearer ${token}`);
      assert.equal(res.status, 401, `expected 401 on ${path}`);
      assert.deepEqual(res.body, {
        success: false,
        message: "Invalid or expired access token",
      });
    }
  }
});

test("blocks invalid JWT subjects before reaching downstream handlers or database queries", async () => {
  const invalidSubjectTokens = [
    jwt.sign({ type: "access" }, TEST_ACCESS_SECRET, { expiresIn: "15m" }),
    jwt.sign({ sub: "", type: "access" }, TEST_ACCESS_SECRET, {
      expiresIn: "15m",
    }),
    jwt.sign({ sub: "   ", type: "access" }, TEST_ACCESS_SECRET, {
      expiresIn: "15m",
    }),
    jwt.sign({ sub: 12345, type: "access" }, TEST_ACCESS_SECRET, {
      expiresIn: "15m",
    }),
  ];

  for (const token of invalidSubjectTokens) {
    for (const [method, path] of REPRESENTATIVE_ENDPOINTS) {
      const res = await request(app)
        [method](path)
        .set("Authorization", `Bearer ${token}`);
      assert.equal(res.status, 401, `expected 401 for bad sub on ${path}`);
      assert.deepEqual(res.body, {
        success: false,
        message: "Invalid or expired access token",
      });
    }
  }
});

test("allows valid access token on /api/v1/auth/me and keeps /api/v1/health public", async () => {
  const healthRes = await request(app).get("/api/v1/health");
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.body.success, true);

  const token = generateAccessToken("user-123");
  const meRes = await request(app)
    .get("/api/v1/auth/me")
    .set("Authorization", `Bearer ${token}`);

  assert.equal(meRes.status, 200);
  assert.deepEqual(meRes.body, {
    success: true,
    message: "Authentication successful",
    userId: "user-123",
  });
});

test("does not expose unintended HTTP methods on protected routes", async () => {
  const token = generateAccessToken("user-123");
  const unsupported = [
    ["post", "/api/v1/auth/me"],
    ["delete", "/api/v1/auth/me"],
    ["put", "/api/v1/monitors/ws-1/mon-1"],
    ["post", "/api/v1/incidents/ws-1"],
    ["patch", "/api/v1/incidents/ws-1/inc-1"],
    ["delete", "/api/v1/incidents/ws-1/inc-1"],
  ];

  for (const [method, path] of unsupported) {
    const res = await request(app)
      [method](path)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(res.status, 404, `expected 404 for ${method.toUpperCase()} ${path}`);
  }
});

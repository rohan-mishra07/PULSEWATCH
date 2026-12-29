import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

import {
  generateAccessToken,
  generateRefreshToken,
} from "../../utils/token.js";
import { authenticate } from "./auth.middleware.js";

const TEST_ACCESS_SECRET = "auth-middleware-test-access-secret";
const TEST_REFRESH_SECRET = "auth-middleware-test-refresh-secret";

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

function createMockRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function invokeAuthenticate(authorization) {
  const req = {
    headers: authorization === undefined ? {} : { authorization },
  };
  const res = createMockRes();
  let nextCalled = false;

  authenticate(req, res, () => {
    nextCalled = true;
  });

  return { req, res, nextCalled };
}

function assertUnauthorized(result, token) {
  assert.equal(result.nextCalled, false);
  assert.equal(result.req.user, undefined);
  assert.equal(result.res.statusCode, 401);
  assert.deepEqual(result.res.body, {
    success: false,
    message: "Invalid or expired access token",
  });

  const serialized = JSON.stringify(result.res.body);
  assert.equal(serialized.includes(TEST_ACCESS_SECRET), false);
  assert.equal(serialized.includes(TEST_REFRESH_SECRET), false);
  if (token) {
    assert.equal(serialized.includes(token), false);
  }
}

test("accepts a valid access token with a valid subject", () => {
  const token = generateAccessToken("user-123");
  const result = invokeAuthenticate(`Bearer ${token}`);

  assert.equal(result.nextCalled, true);
  assert.deepEqual(result.req.user, { id: "user-123" });
  assert.equal(result.res.statusCode, null);
});

test("rejects an access token with a missing subject", () => {
  const token = jwt.sign({ type: "access" }, TEST_ACCESS_SECRET, {
    expiresIn: "15m",
  });

  assertUnauthorized(invokeAuthenticate(`Bearer ${token}`), token);
});

test("rejects an access token with an empty subject", () => {
  const token = jwt.sign({ sub: "", type: "access" }, TEST_ACCESS_SECRET, {
    expiresIn: "15m",
  });

  assertUnauthorized(invokeAuthenticate(`Bearer ${token}`), token);
});

test("rejects an access token with a whitespace-only subject", () => {
  const token = jwt.sign({ sub: "   ", type: "access" }, TEST_ACCESS_SECRET, {
    expiresIn: "15m",
  });

  assertUnauthorized(invokeAuthenticate(`Bearer ${token}`), token);
});

test("rejects an access token with a non-string subject", () => {
  const invalidSubjects = [123, null, true, { id: "user-1" }, ["user-1"]];

  for (const sub of invalidSubjects) {
    const token = jwt.sign({ sub, type: "access" }, TEST_ACCESS_SECRET, {
      expiresIn: "15m",
    });

    assertUnauthorized(invokeAuthenticate(`Bearer ${token}`), token);
  }
});

test("rejects an access token with an invalid signature", () => {
  const token = jwt.sign(
    { sub: "user-123", type: "access" },
    "wrong-signing-secret",
    { expiresIn: "15m" }
  );

  assertUnauthorized(invokeAuthenticate(`Bearer ${token}`), token);
});

test("rejects an expired access token", () => {
  const token = jwt.sign(
    { sub: "user-123", type: "access" },
    TEST_ACCESS_SECRET,
    { expiresIn: -10 }
  );

  assertUnauthorized(invokeAuthenticate(`Bearer ${token}`), token);
});

test("rejects a refresh token used as an access token", () => {
  const refreshToken = generateRefreshToken("user-123");
  assertUnauthorized(
    invokeAuthenticate(`Bearer ${refreshToken}`),
    refreshToken
  );

  const sameSecretRefreshToken = jwt.sign(
    { sub: "user-123", type: "refresh" },
    TEST_ACCESS_SECRET,
    { expiresIn: "15m" }
  );
  assertUnauthorized(
    invokeAuthenticate(`Bearer ${sameSecretRefreshToken}`),
    sameSecretRefreshToken
  );
});

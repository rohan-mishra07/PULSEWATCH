
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";

import { checkMonitor } from "./monitor.http.js";

const PUBLIC_IP = "93.184.216.34";

const safeDnsLookup = async () => [
  { address: PUBLIC_IP, family: 4 },
];

function createMockClient(statusCode = 200) {
  const calls = [];

  const client = {
    request: (target, options, callback) => {
      calls.push({ target, options });

      const request = new EventEmitter();

      request.setTimeout = () => {};
      request.end = () => {
        queueMicrotask(() => {
          const response = {
            statusCode,
            resume() {},
          };

          callback(response);
        });
      };

      request.destroy = (error) => {
        queueMicrotask(() => request.emit("error", error));
      };

      return request;
    },
  };

  return { client, calls };
}

test("returns SUCCESS for HTTP 200", async () => {
  const { client } = createMockClient(200);

  const result = await checkMonitor(
    { url: "https://example.com", timeoutMs: 5000 },
    { dnsLookup: safeDnsLookup, httpsClient: client }
  );

  assert.equal(result.status, "SUCCESS");
  assert.equal(result.statusCode, 200);
  assert.equal(result.errorMessage, null);
  assert.ok(result.responseTimeMs >= 0);
});

test("returns FAILURE for HTTP 500", async () => {
  const { client } = createMockClient(500);

  const result = await checkMonitor(
    { url: "https://example.com" },
    { dnsLookup: safeDnsLookup, httpsClient: client }
  );

  assert.equal(result.status, "FAILURE");
  assert.equal(result.statusCode, 500);
});

test("rejects redirect responses as failures", async () => {
  const { client } = createMockClient(302);

  const result = await checkMonitor(
    { url: "https://example.com" },
    { dnsLookup: safeDnsLookup, httpsClient: client }
  );

  assert.equal(result.status, "FAILURE");
  assert.equal(result.statusCode, 302);
  assert.match(result.errorMessage, /Redirect/);
});

test("rejects unsafe monitor URLs", async () => {
  const { client } = createMockClient();

  await assert.rejects(
    checkMonitor(
      { url: "http://localhost" },
      { dnsLookup: safeDnsLookup, httpClient: client }
    ),
    { message: "Unsafe monitor URL" }
  );
});

test("rejects unsupported HTTP methods", async () => {
  await assert.rejects(
    checkMonitor(
      {
        url: "https://example.com",
        method: "TRACE",
      },
      { dnsLookup: safeDnsLookup }
    ),
    { message: "Unsupported HTTP method" }
  );
});

test("rejects timeout values outside the allowed range", async () => {
  await assert.rejects(
    checkMonitor(
      {
        url: "https://example.com",
        timeoutMs: 500,
      },
      { dnsLookup: safeDnsLookup }
    ),
    { message: "Invalid monitor timeout" }
  );
});

test("rejects DNS lookup failures", async () => {
  const failedDnsLookup = async () => {
    throw new Error("DNS unavailable");
  };

  await assert.rejects(
    checkMonitor(
      { url: "https://example.com" },
      { dnsLookup: failedDnsLookup }
    ),
    { message: "DNS lookup failed for hostname" }
  );
});

test("pins the request to the validated DNS address", async () => {
  const { client, calls } = createMockClient(200);

  await checkMonitor(
    { url: "https://example.com" },
    { dnsLookup: safeDnsLookup, httpsClient: client }
  );

  assert.equal(calls.length, 1);

  const lookup = calls[0].options.lookup;

  const resolved = await new Promise((resolve, reject) => {
    lookup("example.com", {}, (error, address, family) => {
      if (error) return reject(error);
      resolve({ address, family });
    });
  });

  assert.deepEqual(resolved, {
    address: PUBLIC_IP,
    family: 4,
  });
});

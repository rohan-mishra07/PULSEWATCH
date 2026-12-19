import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { performance } from "node:perf_hooks";

import { isSafeMonitorUrl } from "./monitor.security.js";
import { resolveSafeHostname } from "./monitor.dns.js";

const ALLOWED_METHODS = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

const MAX_ERROR_LENGTH = 500;

function normalizeError(error) {
  return String(error?.message || "Monitor request failed")
    .slice(0, MAX_ERROR_LENGTH);
}

export async function checkMonitor(
  {
    url,
    method = "GET",
    timeoutMs = 10000,
  },
  {
  dnsLookup = lookup,
  httpClient = http,
  httpsClient = https,
} = {}
) {
  if (!isSafeMonitorUrl(url)) {
    throw new Error("Unsafe monitor URL");
  }

  if (!ALLOWED_METHODS.has(method)) {
    throw new Error("Unsupported HTTP method");
  }

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1000 ||
    timeoutMs > 30000
  ) {
    throw new Error("Invalid monitor timeout");
  }

  const target = new URL(url);

  // Fail closed for IP literals. Hostnames must pass DNS validation.
  if (isIP(target.hostname)) {
    throw new Error("IP literal monitor URLs are not supported");
  }

  const addresses = await resolveSafeHostname(
    target.hostname,
    dnsLookup
  );

  // Every DNS record has already been validated.
  // Pin the connection to one validated IPv4 address.
  const pinnedAddress = addresses[0].address;

  const client =
  target.protocol === "https:" ? httpsClient : httpClient;

  const startTime = performance.now();

  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const request = client.request(
      target,
      {
        method,
        servername: target.hostname,
        lookup: (_hostname, options, callback) => {
          if (options?.all) {
            callback(null, [
              { address: pinnedAddress, family: 4 },
            ]);
          } else {
            callback(null, pinnedAddress, 4);
          }
        },
      },
      (response) => {
        // Do not follow redirects automatically.
        // Consume the response without storing its body.
        response.resume();

        const statusCode = response.statusCode ?? null;
        const responseTimeMs = Math.round(
          performance.now() - startTime
        );

        const successful =
          statusCode !== null &&
          statusCode >= 200 &&
          statusCode < 300;

        finish({
          status: successful ? "SUCCESS" : "FAILURE",
          statusCode,
          responseTimeMs,
          errorMessage: successful
            ? null
            : statusCode >= 300 && statusCode < 400
              ? "Redirect responses are not followed"
              : `HTTP status ${statusCode}`,
        });
      }
    );

    request.setTimeout(timeoutMs, () => {
      timedOut = true;
      request.destroy(new Error("Monitor request timed out"));
    });

    request.on("error", (error) => {
      finish({
        status: timedOut ? "TIMEOUT" : "FAILURE",
        statusCode: null,
        responseTimeMs: Math.round(
          performance.now() - startTime
        ),
        errorMessage: normalizeError(error),
      });
    });

    request.end();
  });
}

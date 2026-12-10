
import test from "node:test";
import assert from "node:assert/strict";

import { resolveSafeHostname } from "./monitor.dns.js";

test("accepts a hostname resolving to a public IPv4 address", async () => {
  const fakeLookup = async () => [
    { address: "93.184.216.34", family: 4 },
  ];

  const result = await resolveSafeHostname(
    "example.com",
    fakeLookup
  );

  assert.equal(result.length, 1);
  assert.equal(result[0].address, "93.184.216.34");
});

test("rejects a hostname resolving to a private IPv4 address", async () => {
  const fakeLookup = async () => [
    { address: "192.168.1.10", family: 4 },
  ];

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    /blocked IP address/
  );
});

test("rejects a hostname if any result is blocked", async () => {
  const fakeLookup = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "127.0.0.1", family: 4 },
  ];

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    /blocked IP address/
  );
});

test("rejects IPv6 DNS results until supported", async () => {
  const fakeLookup = async () => [
    { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
  ];

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    /IPv6 DNS results are not supported/
  );
});

test("rejects empty DNS results", async () => {
  const fakeLookup = async () => [];

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    /did not resolve/
  );
});

test("rejects IP literals as DNS hostnames", async () => {
  const fakeLookup = async () => [];

  await assert.rejects(
    resolveSafeHostname("127.0.0.1", fakeLookup),
    /valid DNS hostname/
  );
});

test("normalizes hostname before DNS lookup", async () => {
  let receivedHostname;

  const fakeLookup = async (hostname) => {
    receivedHostname = hostname;

    return [
      { address: "93.184.216.34", family: 4 },
    ];
  };

  await resolveSafeHostname("EXAMPLE.COM.", fakeLookup);

  assert.equal(receivedHostname, "example.com");
});

test("wraps DNS lookup failures with a clear error", async () => {
  const dnsError = new Error("Network unavailable");

  const fakeLookup = async () => {
    throw dnsError;
  };

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    (error) => {
      assert.equal(error.message, "DNS lookup failed for hostname");
      assert.equal(error.cause, dnsError);
      return true;
    }
  );
});

test("rejects DNS results with an unsupported address family", async () => {
  const fakeLookup = async () => [
    { address: "93.184.216.34", family: 0 },
  ];

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    /unsupported address family/
  );
});

test("rejects invalid DNS lookup responses", async () => {
  const fakeLookup = async () => null;

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    /DNS lookup returned an invalid response/
  );
});

test("rejects invalid hostname inputs", async () => {
  const fakeLookup = async () => [];

  const invalidHostnames = [
    null,
    123,
    "",
    " example.com",
    "example.com ",
  ];

  for (const hostname of invalidHostnames) {
    await assert.rejects(
      resolveSafeHostname(hostname, fakeLookup),
      /A valid DNS hostname is required/
    );
  }
});

test("rejects null DNS address records", async () => {
  const fakeLookup = async () => [null];

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    /invalid address record/
  );
});

test("rejects DNS records with missing addresses", async () => {
  const fakeLookup = async () => [
    { family: 4 },
  ];

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    /invalid address record/
  );
});

test("rejects DNS records with invalid IP addresses", async () => {
  const fakeLookup = async () => [
    { address: "not-an-ip", family: 4 },
  ];

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    /invalid address record/
  );
});

test("rejects DNS records with mismatched IP families", async () => {
  const fakeLookup = async () => [
    { address: "93.184.216.34", family: 6 },
  ];

  await assert.rejects(
    resolveSafeHostname("example.com", fakeLookup),
    /invalid address record/
  );
});

test("requests all DNS records without reordering results", async () => {
  let receivedOptions;

  const fakeLookup = async (hostname, options) => {
    receivedOptions = options;

    return [
      { address: "93.184.216.34", family: 4 },
    ];
  };

  await resolveSafeHostname("example.com", fakeLookup);

  assert.deepEqual(receivedOptions, {
    all: true,
    verbatim: true,
  });
});


test("rejects hostnames with empty labels", async () => {
  await assert.rejects(
    resolveSafeHostname("example..com", async () => []),
    /valid DNS hostname/
  );
});

test("rejects DNS labels longer than 63 characters", async () => {
  const hostname = `${"a".repeat(64)}.com`;

  await assert.rejects(
    resolveSafeHostname(hostname, async () => []),
    /valid DNS hostname/
  );
});

test("rejects hostnames longer than 253 characters", async () => {
  const hostname = [
    "a".repeat(63),
    "b".repeat(63),
    "c".repeat(63),
    "d".repeat(63),
  ].join(".");

  await assert.rejects(
    resolveSafeHostname(hostname, async () => []),
    /valid DNS hostname/
  );
});

test("rejects DNS labels starting or ending with hyphens", async () => {
  for (const hostname of ["-bad.example.com", "bad-.example.com"]) {
    await assert.rejects(
      resolveSafeHostname(hostname, async () => []),
      /valid DNS hostname/
    );
  }
});
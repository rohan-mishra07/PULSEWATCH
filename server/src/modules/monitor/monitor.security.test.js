
import test from "node:test";
import assert from "node:assert/strict";

import { isSafeMonitorUrl } from "./monitor.security.js";

test("accepts a public HTTPS URL", () => {
  assert.equal(
    isSafeMonitorUrl("https://example.com"),
    true
  );
});

test("accepts a public HTTP URL", () => {
  assert.equal(
    isSafeMonitorUrl("http://example.com"),
    true
  );
});

test("rejects localhost", () => {
  assert.equal(
    isSafeMonitorUrl("http://localhost"),
    false
  );
});

test("rejects localhost subdomains", () => {
  assert.equal(
    isSafeMonitorUrl("http://api.localhost"),
    false
  );
});

test("rejects IPv4 loopback addresses", () => {
  assert.equal(
    isSafeMonitorUrl("http://127.0.0.1"),
    false
  );
});

test("rejects private IPv4 addresses", () => {
  assert.equal(
    isSafeMonitorUrl("http://192.168.1.10"),
    false
  );
});

test("rejects private 10.x IPv4 addresses", () => {
  assert.equal(
    isSafeMonitorUrl("http://10.0.0.5"),
    false
  );
});

test("rejects private 172.16.x IPv4 addresses", () => {
  assert.equal(
    isSafeMonitorUrl("http://172.16.0.1"),
    false
  );
});

test("rejects link-local IPv4 addresses", () => {
  assert.equal(
    isSafeMonitorUrl("http://169.254.10.20"),
    false
  );
});

test("rejects IPv6 literals until fully supported", () => {
  assert.equal(
    isSafeMonitorUrl("http://[::1]"),
    false
  );
});

test("rejects FTP URLs", () => {
  assert.equal(
    isSafeMonitorUrl("ftp://example.com"),
    false
  );
});

test("rejects URLs containing credentials", () => {
  assert.equal(
    isSafeMonitorUrl("https://user:pass@example.com"),
    false
  );
});

test("rejects malformed URLs", () => {
  assert.equal(
    isSafeMonitorUrl("not-a-valid-url"),
    false
  );
});

test("rejects reserved local hostnames", () => {
  const blockedUrls = [
    "http://localhost.localdomain",
    "http://printer.local",
    "http://api.LOCALHOST",
  ];

  for (const url of blockedUrls) {
    assert.equal(isSafeMonitorUrl(url), false, url);
  }
});

test("rejects additional reserved IPv4 address ranges", () => {
  const blockedAddresses = [
    "100.64.0.1",
    "100.127.255.254",
    "198.18.0.1",
    "198.19.255.254",
    "192.0.2.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "240.0.0.1",
  ];

  for (const address of blockedAddresses) {
    assert.equal(
      isSafeMonitorUrl(`http://${address}`),
      false,
      address
    );
  }
});

test("rejects alternative IPv4 representations of loopback", () => {
  const loopbackUrls = [
    "http://127.1",
    "http://0177.0.0.1",
    "http://0x7f000001",
  ];

  for (const url of loopbackUrls) {
    assert.equal(isSafeMonitorUrl(url), false, url);
  }
});


test("rejects non-string URL inputs", () => {
  const invalidInputs = [
    null,
    123,
    { toString: () => "https://example.com" },
    new String("https://example.com"),
  ];

  for (const value of invalidInputs) {
    assert.equal(isSafeMonitorUrl(value), false);
  }
});

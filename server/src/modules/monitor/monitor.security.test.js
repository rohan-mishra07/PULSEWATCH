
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

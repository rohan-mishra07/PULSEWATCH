
import { isIP } from "node:net";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
]);

// Convert an IPv4 address into a 32-bit integer.
function ipv4ToNumber(address) {
  const parts = address.split(".").map(Number);

  return (
    ((parts[0] << 24) >>> 0) +
    (parts[1] << 16) +
    (parts[2] << 8) +
    parts[3]
  ) >>> 0;
}

// Check whether an IPv4 address belongs to a blocked range.
export function isBlockedIPv4(address) {
  const ip = ipv4ToNumber(address);

  const blockedRanges = [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ];

  return blockedRanges.some(([base, prefix]) => {
    const network = ipv4ToNumber(base);
    const mask = (0xffffffff << (32 - prefix)) >>> 0;

    return (ip & mask) === (network & mask);
  });
}

function isBlockedHostname(hostname) {
  const normalized = hostname.toLowerCase().replace(/\.$/, "");

  return (
    BLOCKED_HOSTNAMES.has(normalized) ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local")
  );
}

export function isSafeMonitorUrl(value) {
  if (typeof value !== "string") {
    return false;
  }

  let url;

  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    return false;
  }

  if (url.username || url.password) {
    return false;
  }

  const hostname = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "");

  if (!hostname || isBlockedHostname(hostname)) {
    return false;
  }

  const ipVersion = isIP(hostname);

  if (ipVersion === 4) {
    return !isBlockedIPv4(hostname);
  }

  // Fail closed for IPv6 literals until a complete IPv6
  // address-range classifier is implemented.
  if (ipVersion === 6) {
    return false;
  }

  return true;
}

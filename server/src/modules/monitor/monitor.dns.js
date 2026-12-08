import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { isBlockedIPv4 } from "./monitor.security.js";

// Resolve a hostname and reject blocked IP addresses.
export async function resolveSafeHostname(hostname, dnsLookup = lookup) {
  if (
    typeof hostname !== "string" ||
    hostname.length === 0 ||
    hostname.trim() !== hostname
  ) {
    throw new Error("A valid DNS hostname is required");
  }

  const normalized = hostname.toLowerCase().replace(/\.$/, "");

  if (!normalized || isIP(normalized)) {
    throw new Error("A valid DNS hostname is required");
  }

  let addresses;

  try {
    addresses = await dnsLookup(normalized, {
      all: true,
      verbatim: true,
    });
  } catch (error) {
    throw new Error("DNS lookup failed for hostname", {
      cause: error,
    });
  }

  if (!Array.isArray(addresses)) {
    throw new Error("DNS lookup returned an invalid response");
  }

  if (addresses.length === 0) {
    throw new Error("Hostname did not resolve to any IP address");
  }

  for (const address of addresses) {
    if (
      !address ||
      typeof address !== "object" ||
      typeof address.address !== "string"
    ) {
      throw new Error("DNS result contains an invalid address record");
    }

    if (address.family !== 4 && address.family !== 6) {
      throw new Error("DNS result has an unsupported address family");
    }

    if (isIP(address.address) !== address.family) {
      throw new Error("DNS result contains an invalid address record");
    }

    if (
      address.family === 4 &&
      isBlockedIPv4(address.address)
    ) {
      throw new Error("Hostname resolves to a blocked IP address");
    }

    if (address.family === 6) {
      throw new Error("IPv6 DNS results are not supported yet");
    }
  }

  return addresses;
}

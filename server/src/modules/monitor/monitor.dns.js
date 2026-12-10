import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { isBlockedIPv4 } from "./monitor.security.js";

// Validate DNS hostname label structure and length.
function isValidDnsHostname(hostname) {
  if (hostname.length > 253) {
    return false;
  }

  const labels = hostname.split(".");

  return labels.every((label) => {
    return (
      label.length >= 1 &&
      label.length <= 63 &&
      /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)
    );
  });
}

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

  if (
    !normalized ||
    isIP(normalized) ||
    !isValidDnsHostname(normalized)
  ) {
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

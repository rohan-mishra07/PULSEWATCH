# PulseWatch Monitor Worker Security Design

## 1. Purpose

The Monitor Worker will periodically send HTTP requests to configured website URLs and record their availability.

Before implementing outbound requests, PulseWatch must enforce network security protections to prevent Server-Side Request Forgery (SSRF).

## 2. URL Validation

Every monitor URL must:

- Use only HTTP or HTTPS.
- Reject URLs containing usernames or passwords.
- Reject malformed URLs.
- Restrict ports to an explicitly approved set.
- Reject unsupported URL schemes.

## 3. IP Address Protection

The worker must reject destinations that resolve to:

- Localhost addresses.
- Private IPv4 networks.
- Private IPv6 networks.
- Link-local addresses.
- Loopback addresses.
- Cloud metadata service addresses.
- Other reserved or non-public IP ranges.

Both IPv4 and IPv6 addresses must be checked.

## 4. DNS Resolution Protection

- Resolve the hostname before making a request.
- Validate every resolved IP address.
- Do not trust DNS results without validation.
- Protect against DNS rebinding by ensuring the actual connection uses a validated address.
- Revalidate destinations when DNS results change.

## 5. Redirect Protection

- Do not automatically follow redirects without validation.
- Validate every redirect destination.
- Reject redirects to private or restricted network addresses.
- Limit the number of redirects.

## 6. Request Limits

Every monitoring request must have:

- A configurable timeout.
- A maximum response body size.
- A limited number of retries.
- A supported HTTP method.
- Controlled concurrency.

## 7. Error Handling

The worker should handle:

- DNS resolution failures.
- Connection timeouts.
- Connection errors.
- Invalid responses.
- HTTP error status codes.

Errors should be recorded without exposing sensitive server information.

## 8. Logging and Data Protection

- Never log authentication tokens or passwords.
- Avoid logging sensitive URL query parameters.
- Store monitor results with their timestamps.
- Keep worker logs separate from application authentication logs.

## 9. Infrastructure Protection

Application-level validation should be supported by network-level restrictions.

The worker should run with limited network permissions and should not have unrestricted access to internal services.

## 10. Implementation Checklist

Before enabling production monitoring:

- [ ] Implement URL and hostname validation.
- [ ] Implement IPv4 and IPv6 address checks.
- [ ] Add DNS resolution validation.
- [ ] Prevent DNS rebinding.
- [ ] Validate redirect destinations.
- [ ] Configure request timeouts.
- [ ] Limit response sizes and concurrency.
- [ ] Add security-focused automated tests.
- [ ] Verify network-level restrictions.

## 11. Current Status

This document defines the security requirements for the planned PulseWatch Background Monitor Worker.

The protections listed here are design requirements, not yet implemented features.

Implementation and testing must be completed before enabling outbound monitoring requests.

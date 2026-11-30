# PulseWatch Monitor API

## Overview
The Monitor API allows workspace members to manage API monitoring configurations.

## Authentication
All endpoints require a JWT access token.

Header:
Authorization: Bearer <accessToken>

## Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | /api/v1/monitors/:workspaceId | Create monitor |
| GET | /api/v1/monitors/:workspaceId | Get all monitors |
| GET | /api/v1/monitors/:workspaceId/:monitorId | Get monitor |
| PATCH | /api/v1/monitors/:workspaceId/:monitorId | Update monitor |
| DELETE | /api/v1/monitors/:workspaceId/:monitorId | Delete monitor |

## Create Monitor

Example request:

{
  "name": "Example Website",
  "url": "https://example.com",
  "method": "GET",
  "intervalSeconds": 60,
  "timeoutMs": 10000
}

## Permissions

- OWNER: Full monitor management.
- ADMIN: Full monitor management.
- MEMBER: Can view monitors.

## Current Status

Monitor configurations are stored in PostgreSQL.

Automatic health checks and background scheduling
will be implemented in a future development milestone.
# PulseWatch - Workspace API

All workspace endpoints require JWT authentication.

Header:
Authorization: Bearer <access_token>

Base URL:
http://localhost:5000/api/v1/workspaces

## Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | / | Create workspace |
| GET | / | List my workspaces |
| GET | /:workspaceId | Get workspace details |
| PATCH | /:workspaceId | Update workspace |
| DELETE | /:workspaceId | Delete workspace |
| POST | /:workspaceId/members | Add workspace member |
| PATCH | /:workspaceId/members/:memberId/role | Update member role |
| DELETE | /:workspaceId/members/:memberId | Remove member |

## Roles

- OWNER: Workspace owner.
- ADMIN: Workspace administrator.
- MEMBER: Regular workspace member.

## Create workspace example

POST /api/v1/workspaces

Request:
{
  "name": "My Workspace"
}


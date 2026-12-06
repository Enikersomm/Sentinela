# Security Specification — Sentinela Portaria Industrial & Frota

## 1. Data Invariants
1. **Verified Identity & Active Operator Gate**: Every read and write on operational collections (`employees`, `machines`, `parts`, `visitors`, `system/guarita`) requires `request.auth != null && request.auth.token.email_verified == true` AND either the bootstrapped admin (`connectaaioguiacomercial@gmail.com`) or an active `operators/{uid}` document (`ativo == true`).
2. **No Self-Assigned Roles**: A user cannot create `operators/{uid}` with `role: "admin"` or `ativo: true` unless they match the verified bootstrapped admin email OR present a matching, active `operator_invites/{inviteId}` document whose `email` strictly equals `request.auth.token.email.lower()` and whose `role` matches the claimed role.
3. **PII Isolation**: `operators/{uid}` (containing personal email and CPF) can only be read by its owner (`uid == request.auth.uid`) or `isAdmin()`. `operator_invites` can only be read/listed by `isAdmin()` or the exact invitee matching `resource.data.email == request.auth.token.email.lower()`.
4. **Immutable Audit Trail**: `audit_logs/{logId}` supports `create` by verified active operators (with `operadorId == request.auth.uid` and `timestamp == request.time`), `get`/`list` by `isAdmin()` only, and strictly denies `update` and `delete`.
5. **Terminal State Locking & State Transition Integrity**:
   - `parts/{partId}` cannot transition out of `status == "liberado"` (non-admins are blocked once `liberado`).
   - `visitors/{visitorId}` transitions linearly (`aguardando -> dentro -> saiu`, or walk-in `dentro -> saiu`); non-admins cannot revert or modify once `status == "saiu"`.
6. **Temporal & Field Immutability**: `createdAt`, `criadoEm`, `createdBy`, and `qrCode` cannot be mutated after creation. All server timestamps (`createdAt`, `updatedAt`, `timestamp`, transition timestamps) must equal `request.time`.
7. **Anti-Shadow-Field & Size Bounds**: Every document enforces `keys().hasAll(...) && keys().hasOnly(...)` on write, regex validation on IDs (`^[a-zA-Z0-9_\-]+$`), and strict `.size()` bounds on every string.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Promotion Admin**: Uninvited user creates `operators/{uid}` with `role: "admin", ativo: true`. -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: User with `email: "connectaaioguiacomercial@gmail.com"` and `email_verified: false` tries to create `operators/{uid}`. -> `PERMISSION_DENIED`.
3. **Shadow Ghost Field Injection**: Operator updates `employees/{id}` adding `{ isAdminBypass: true }` alongside valid status toggle. -> `PERMISSION_DENIED`.
4. **Deactivated Guard Operation**: Operator with `operators/{uid}.ativo == false` attempts to toggle an employee gate status or read `employees`. -> `PERMISSION_DENIED`.
5. **Audit Log Tampering / Deletion**: Even an Admin attempts `update` or `delete` on `audit_logs/{logId}`. -> `PERMISSION_DENIED`.
6. **Audit Log Identity Spoofing**: Porteiro creates an `audit_logs/{logId}` with `operadorId: "someone-else"`. -> `PERMISSION_DENIED`.
7. **Part Release Terminal Lock Bypass**: Porteiro attempts to revert `parts/{partId}` from `status: "liberado"` back to `"pendente"`. -> `PERMISSION_DENIED`.
8. **Visitor State Shortcutting**: Porteiro tries to jump `visitors/{visitorId}` directly from `status: "aguardando"` to `status: "saiu"` or edit a `"saiu"` visitor. -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Operator creates or updates a record with `createdAt` or `updatedAt` backdated to `Timestamp.fromDate(new Date('2020-01-01'))`. -> `PERMISSION_DENIED`.
10. **ID Poisoning / Resource Exhaustion**: Admin creates `employees/{invalid@id!}` or injects a 5000-char string into `nome`. -> `PERMISSION_DENIED`.
11. **PII Cross-User Snooping**: Non-admin authenticated user tries `get` or `list` on another user's `operators/{otherUid}` or `operator_invites`. -> `PERMISSION_DENIED`.
12. **Privilege Escalation via Fleet Update**: Porteiro updates `machines/{id}` modifying `createdBy`, `qrCode`, or `codigo` instead of only movement fields. -> `PERMISSION_DENIED`.

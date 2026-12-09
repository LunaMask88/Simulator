# Security Specification — FlowSim Saved Models

## 1. Data Invariants
1. Every document in `/savedModels/{savedModelId}` belongs exclusively to a single authenticated owner (`ownerId == request.auth.uid`).
2. `savedModelId` and `id` must match (`data.id == savedModelId`) and strictly conform to `^[a-zA-Z0-9_\-]+$` (1..128 chars).
3. Only email-verified Firebase Auth users (`request.auth.token.email_verified == true`) can create, update, or delete saved models.
4. `list` queries are strictly constrained on the rule side (`resource.data.ownerId == request.auth.uid`), never delegating filtering to the client.
5. `id`, `ownerId`, and `createdAt` are immutable after creation; `createdAt` (on create) and `updatedAt` (on create/update) must equal `request.time`.
6. No unvalidated shadow keys or oversized strings/lists are permitted (`hasOnly`, `.size()` bounds on every string/list, and count synchronization `nodeCount == model.nodes.size()`).
7. No PII (`email`, `phone`, `address`) is stored in `/savedModels`.

## 2. "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: Read or write `/savedModels/{id}` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: Authenticated user with `email_verified == false` attempts `create` / `update` / `delete` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User A sets `ownerId: "userB"` -> `PERMISSION_DENIED`.
4. **Cross-Tenant Get/Delete**: User A tries to `get` or `delete` User B's `/savedModels/{id}` -> `PERMISSION_DENIED`.
5. **Unbounded List Scraping**: User runs collection query without `where('ownerId', '==', uid)` -> rule evaluates `resource.data.ownerId == request.auth.uid` on every doc and rejects -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: Create/Update includes `{ isPublic: true }` or `{ role: "admin" }` -> rejected by `keys().hasOnly(...)` / `affectedKeys().hasOnly(...)` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Document ID contains `/` or >128 chars or spaces (`"../admin"`) -> rejected by `isValidId(savedModelId)` -> `PERMISSION_DENIED`.
8. **Doc-ID Mismatch**: `savedModelId == "abc"` while `data.id == "xyz"` -> `PERMISSION_DENIED`.
9. **Immutable Owner / Timestamp Tampering**: Update attempts to change `ownerId` or `createdAt`, or supplies client-forged `updatedAt != request.time` -> `PERMISSION_DENIED`.
10. **Value / Type Poisoning**: Update `source` to `"imported"` (not in `['manual', 'ai']`) or `name` to empty string `""` or 500-char string -> `PERMISSION_DENIED`.
11. **Count Desync / Payload Bloat**: `nodes.size() == 2` while `nodeCount == 99`, or `nodes.size() > 200` -> `PERMISSION_DENIED`.
12. **JSON String Anti-Pattern / Malformed Model Map**: `model` passed as a JSON string instead of a native Firestore Map, or missing required keys -> `PERMISSION_DENIED`.

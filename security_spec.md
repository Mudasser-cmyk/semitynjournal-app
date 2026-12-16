# Security Specification — SemitynJournal

## 1. Data Invariants
1. Every document under `/users/{userId}/...` belongs strictly to `{userId}` (`request.auth.uid == userId` and `request.auth.token.email_verified == true`).
2. `UserIntegrationSecrets` (`/users/{userId}/private/secrets`) is strictly owner-only read/write; no cross-user reads or unauthenticated access are permitted.
3. Subcollections (`sites`, `platforms`, `campaigns`, `platformSites`) require the parent `/users/{userId}` document to exist via `exists(...)` (Master Gate).
4. `CampaignQueueItem` (`/users/{userId}/campaigns/{campaignId}/items/{itemId}`) requires the parent campaign document to exist and belong to `request.auth.uid`.
5. Once a `CampaignRun` reaches `status == 'completed'`, it is terminal and cannot be modified. Once a `CampaignQueueItem` reaches a terminal execution status (`added`, `updated`, `skipped`), it cannot be modified.
6. All `createdAt`, `updatedAt`, and `lastCheckedAt` timestamps must equal `request.time`.
7. All document IDs (`userId`, `siteId`, `platformId`, `campaignId`, `itemId`, `recordId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` characters.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on `/users/u1/sites/s1`**: Fails because `request.auth == null`.
2. **Unverified email write on `/users/u1/sites/s1`**: Fails because `request.auth.token.email_verified == false`.
3. **Cross-user read on `/users/u2/private/secrets` as `u1`**: Fails because `request.auth.uid != 'u2'`.
4. **Shadow field on site create**: `{ ownerId: 'u1', ..., isAdmin: true }` — fails `keys().hasOnly(...)`.
5. **Owner ID spoofing on site create**: `{ ownerId: 'u2', ... }` under `/users/u1/sites/s1` — fails `data.ownerId == request.auth.uid`.
6. **Client-forged timestamp**: `{ createdAt: Timestamp.fromDate(new Date('2020-01-01')) }` — fails `createdAt == request.time`.
7. **Oversized domain string (100KB)**: Fails `data.domain.size() <= 200`.
8. **Invalid ID poisoning (`../../../evil`)**: Fails `isValidId(siteId)`.
9. **Mutating immutable `ownerId` or `createdAt` on update**: Fails `incoming().ownerId == existing().ownerId && incoming().createdAt == existing().createdAt`.
10. **Mutating completed campaign (`status == 'completed'`)**: Fails Terminal State Locking (`existing().status != 'completed'`).
11. **Mutating already-added queue item (`status == 'added'`)**: Fails Terminal State Locking.
12. **Blanket list query on `/users/u2/sites` by `u1`**: Fails `allow list` owner check (`isOwner(userId) && resource.data.ownerId == request.auth.uid`).

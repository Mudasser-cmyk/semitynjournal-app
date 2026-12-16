/**
 * Firestore Security Rules Test Spec (Dirty Dozen Verification)
 * Run with @firebase/rules-unit-testing against Firestore Emulator if configured.
 */

export const dirtyDozenCases = [
  { id: 1, name: 'Unauthenticated read on sites', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email write on sites', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-user read on private/secrets', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Shadow field injection (isAdmin: true)', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'OwnerId spoofing on create', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Forged createdAt timestamp', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Oversized domain string (> 200 chars)', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Path variable ID poisoning', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Immutable ownerId/createdAt mutation on update', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Update after campaign completed terminal lock', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Update after queue item added terminal lock', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Cross-user list query on sites', expected: 'PERMISSION_DENIED' },
];

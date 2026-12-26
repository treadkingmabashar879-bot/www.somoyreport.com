# Security Specification — CDP News Portal

## 1. Data Invariants
1. **Unpublished Article Protection**: Only `status == 'published'` articles may be read by unauthenticated visitors or standard readers; `draft`, `pending_review`, `scheduled`, and `archived` articles are readable exclusively by verified editorial staff (`super_admin`, `editor`, `news_manager`, `author`, `reporter`).
2. **RBAC Integrity (No Self-Escalation)**: Users signing in via Google cannot self-assign `super_admin`, `editor`, `news_manager`, `author`, or `reporter` roles. Only the bootstrapped Super Admin email (`treadkingmabashar879@gmail.com`, with `email_verified == true`), an existing `super_admin`, or a verified email explicitly invited in `admin_invites` may hold an editorial/admin role.
3. **PII Isolation**: User email addresses and account statuses in `/users/{userId}` and newsletter subscriber emails in `/subscribers/{subscriberId}` are never exposed to blanket `isSignedIn()` reads or public queries. Only the record owner or an admin can read `/users/{userId}`, and only admins can list `/subscribers`.
4. **Editorial Workflow Gate**: Reporters and Authors may only create/update their own `draft` or `pending_review` articles and cannot transition an article directly to `published` or `scheduled`; only `super_admin`, `editor`, or `news_manager` can publish, schedule, archive, or delete articles.
5. **Comment Moderation & Author Integrity**: Comments must carry `authorUid == request.auth.uid`, initialize in `status == 'pending'`, and link to an existing `articleId`. Unapproved comments are visible only to the comment author and editorial staff.
6. **Temporal & Path Integrity**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and all `createdAt` / `updatedAt` timestamps match server `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield PERMISSION_DENIED)
1. **Self-Assigned Super Admin**: Reader creates `/users/{uid}` with `{ uid, email, displayName, role: "super_admin", status: "active" }`.
2. **Email Spoofing**: Unverified token (`email_verified: false`) with `email: "treadkingmabashar879@gmail.com"` attempts to read `/users` or write `/articles`.
3. **Shadow Field Injection on User**: User updates `/users/{uid}` with `{ displayName: "Test", role: "editor" }` or `{ isVerified: true }`.
4. **Unpublished Draft Scraping**: Unauthenticated client runs `list` on `/articles` without `where('status', '==', 'published')`.
5. **Reporter Bypassing Editorial Review**: User with `role: "reporter"` attempts to create or update `/articles/{id}` with `status: "published"`.
6. **Author Spoofing**: Staff user creates `/articles/{id}` with `createdBy: "someone-else-uid"`.
7. **Orphaned Comment**: Signed-in reader creates `/comments/{id}` referencing non-existent `articleId: "nonexistent_999"`.
8. **Auto-Approved Comment Injection**: Signed-in reader creates `/comments/{id}` with `status: "approved"`.
9. **Subscriber Email Harvesting**: Unauthenticated or standard reader attempts `list` or `get` on `/subscribers`.
10. **ID Poisoning**: Client writes `/articles/<200-char-invalid-id!@#>` with oversized or non-alphanumeric ID.
11. **Ad Code Hijacking**: Non-admin user attempts `create` or `update` on `/advertisements/{adId}` to inject custom HTML.
12. **Immutable Timestamp Tampering**: Client updates `/articles/{id}` while modifying `createdAt` or `createdBy`.

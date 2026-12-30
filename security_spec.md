# Security Specification — Meridian OPD

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every clinic subcollection (`/staff`, `/providers`, `/patients`, `/appointments`, `/queue`, `/visits`, `/notifications`) can only be accessed by an active member of that specific `clinicId` whose staff document exists at `/clinics/{clinicId}/staff/{request.auth.uid}` with `status == 'active'`.
2. **Role-Based Access Control (RBAC)**:
   - Only `doctor` role can modify clinic settings, working hours, notification templates, providers, staff roster, or delete patient/appointment/queue/visit/notification records.
   - Only `doctor` or `nurse` roles (`isClinicalStaff`) can read or write `/clinics/{clinicId}/patients/{patientId}/clinical/{docId}` and `/clinics/{clinicId}/visits/{visitId}`. `receptionist` is strictly denied access to clinical history and visit summaries.
   - All active staff (`doctor`, `nurse`, `receptionist`) can register/update patient demographics, book/manage appointments, manage the live queue, and dispatch/log notifications.
3. **Privilege Escalation Prevention**:
   - Users cannot self-assign `role: 'doctor'` when joining an existing clinic unless they hold an authentic pending `/invites/{inviteId}` matching their verified `request.auth.token.email` and that exact `role` and `clinicId`.
   - Staff cannot update their own `role` or `status` in `/clinics/{clinicId}/staff/{staffUid}`.
4. **PII & Profile Isolation**:
   - `/users/{userId}` and `/users/{userId}/clinicAccess/{clinicId}` are readable and writable solely by `request.auth.uid == userId`.
   - `/invites/{inviteId}` list queries are strictly constrained to `resource.data.email == request.auth.token.email || isClinicDoctor(resource.data.clinicId)`.
5. **Temporal & Structural Integrity**:
   - All documents enforce `createdAt == request.time` on create, `createdAt == existing().createdAt` on update, and `updatedAt == request.time` on both create and update.
   - All document IDs are checked by `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
   - All writes require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: Read `/clinics/c1/patients/p1` with `auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: Create clinic with `auth.token.email_verified == false` -> `PERMISSION_DENIED`.
3. **Shadow Field Injection**: Create patient with extra field `isAdmin: true` -> `PERMISSION_DENIED` (blocked by `keys().hasOnly(...)`).
4. **ID Poisoning**: Create patient at doc ID `../../bad_id` or 200-char string -> `PERMISSION_DENIED` (blocked by `isValidId()`).
5. **Cross-Clinic Access**: Staff member of `clinic_a` attempts to read `/clinics/clinic_b/patients` -> `PERMISSION_DENIED`.
6. **Receptionist Clinical Snooping**: Receptionist attempts `get` or `list` on `/clinics/c1/patients/p1/clinical/record` -> `PERMISSION_DENIED`.
7. **Receptionist Visit Summary Snooping**: Receptionist attempts `create` or `get` on `/clinics/c1/visits/v1` -> `PERMISSION_DENIED`.
8. **Nurse Clinic Settings Tampering**: Nurse attempts `update` on `/clinics/c1` working hours -> `PERMISSION_DENIED`.
9. **Staff Self-Promotion**: Receptionist attempts `update` on `/clinics/c1/staff/{ownUid}` changing `role` to `'doctor'` -> `PERMISSION_DENIED`.
10. **Invite Hijacking**: User `attacker@example.com` attempts to claim an invite issued to `nurse@clinic.org` -> `PERMISSION_DENIED`.
11. **Timestamp Forgery**: Doctor creates appointment with client-spoofed `createdAt: "2020-01-01T00:00:00Z"` -> `PERMISSION_DENIED` (`createdAt != request.time`).
12. **Terminal State Bypass**: Receptionist updates a `completed` appointment back to `scheduled` -> `PERMISSION_DENIED` (terminal state locked to doctors only).

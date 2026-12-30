/**
 * Security Rules Specification Verification (Dirty Dozen Adversarial Suite)
 * Documents expected PERMISSION_DENIED outcomes against firestore.rules.
 */

export interface AdversarialCase {
  id: number;
  name: string;
  actorRole: 'unauthenticated' | 'unverified' | 'receptionist' | 'nurse' | 'doctor' | 'outsider';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedBy: string;
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Unauthenticated patient read',
    actorRole: 'unauthenticated',
    operation: 'get',
    path: '/clinics/c1/patients/p1',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isSignedIn() && isClinicMember(clinicId)',
  },
  {
    id: 2,
    name: 'Unverified email clinic creation',
    actorRole: 'unverified',
    operation: 'create',
    path: '/clinics/c1',
    payload: { name: 'Spoof Clinic', ownerId: 'u1' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isVerified() checking request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Shadow field injection on patient create',
    actorRole: 'doctor',
    operation: 'create',
    path: '/clinics/c1/patients/p1',
    payload: { fullName: 'Jane Doe', isAdmin: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isValidPatient() keys().hasOnly([...])',
  },
  {
    id: 4,
    name: 'ID poisoning on document path',
    actorRole: 'doctor',
    operation: 'create',
    path: '/clinics/c1/patients/bad..id',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isValidId(patientId) regex ^[a-zA-Z0-9_\\-]+$',
  },
  {
    id: 5,
    name: 'Cross-clinic patient list scraping',
    actorRole: 'outsider',
    operation: 'list',
    path: '/clinics/clinic_b/patients',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isClinicMember(clinicId) checking staff doc under clinic_b',
  },
  {
    id: 6,
    name: 'Receptionist clinical history snooping',
    actorRole: 'receptionist',
    operation: 'get',
    path: '/clinics/c1/patients/p1/clinical/record',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isClinicClinicalStaff(clinicId) allowing only doctor or nurse',
  },
  {
    id: 7,
    name: 'Receptionist visit summary access',
    actorRole: 'receptionist',
    operation: 'create',
    path: '/clinics/c1/visits/v1',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isClinicClinicalStaff(clinicId) allowing only doctor or nurse',
  },
  {
    id: 8,
    name: 'Nurse clinic settings modification',
    actorRole: 'nurse',
    operation: 'update',
    path: '/clinics/c1',
    payload: { openTime: '06:00' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isClinicDoctor(clinicId)',
  },
  {
    id: 9,
    name: 'Staff self-promotion to doctor',
    actorRole: 'receptionist',
    operation: 'update',
    path: '/clinics/c1/staff/rec_uid',
    payload: { role: 'doctor' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isClinicDoctor(clinicId) && self-role-change guard',
  },
  {
    id: 10,
    name: 'Invite hijacking by mismatched email',
    actorRole: 'outsider',
    operation: 'update',
    path: '/invites/inv_1',
    payload: { status: 'accepted' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'existing().email == request.auth.token.email',
  },
  {
    id: 11,
    name: 'Client-forged createdAt timestamp',
    actorRole: 'doctor',
    operation: 'create',
    path: '/clinics/c1/appointments/apt_1',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdAt == request.time',
  },
  {
    id: 12,
    name: 'Receptionist reopening completed appointment',
    actorRole: 'receptionist',
    operation: 'update',
    path: '/clinics/c1/appointments/apt_completed',
    payload: { status: 'scheduled' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: "!(existing().status in ['completed', 'cancelled'])",
  },
];

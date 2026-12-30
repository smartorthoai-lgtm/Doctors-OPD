import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { clampStr, generateId, VALIDATION_LIMITS } from './validation';

export interface CreateClinicInput {
  name: string;
  specialty: string;
  address: string;
  phone: string;
  slotDurationMinutes: number;
  workingDays: string;
  openTime: string;
  closeTime: string;
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
}

export const DEFAULT_CONFIRMATION_TEMPLATE =
  'Hello {{patient}}, your appointment with {{doctor}} at {{clinic}} is confirmed for {{date}} at {{time}}. Reply if you need to reschedule.';
export const DEFAULT_REMINDER_TEMPLATE =
  'Reminder from {{clinic}}: Your visit with {{doctor}} is scheduled for {{date}} at {{time}}. Please arrive 10 minutes early.';
export const DEFAULT_QUEUE_TEMPLATE =
  '{{clinic}} Queue Update: Ticket {{queueNumber}} for {{patient}} is now called. Please proceed to {{room}} with {{doctor}}.';

export async function createClinicWithOwner(input: CreateClinicInput): Promise<string> {
  const clinicId = generateId('cln');
  const clinicName = clampStr(input.name, VALIDATION_LIMITS.CLINIC_NAME_MAX);

  // Batch 1: Create clinic, owner staff record, and user clinicAccess index
  const batch1 = writeBatch(db);

  const clinicRef = doc(db, 'clinics', clinicId);
  batch1.set(clinicRef, {
    name: clinicName,
    specialty: clampStr(input.specialty, VALIDATION_LIMITS.CLINIC_SPECIALTY_MAX),
    address: clampStr(input.address, VALIDATION_LIMITS.CLINIC_ADDRESS_MAX),
    phone: clampStr(input.phone, VALIDATION_LIMITS.CLINIC_PHONE_MAX),
    slotDurationMinutes: Math.max(10, Math.min(120, input.slotDurationMinutes || 20)),
    workingDays: clampStr(input.workingDays, VALIDATION_LIMITS.WORKING_DAYS_MAX),
    openTime: input.openTime,
    closeTime: input.closeTime,
    defaultChannel: 'whatsapp',
    smsFallbackEnabled: true,
    confirmationTemplate: DEFAULT_CONFIRMATION_TEMPLATE,
    reminderTemplate: DEFAULT_REMINDER_TEMPLATE,
    queueTemplate: DEFAULT_QUEUE_TEMPLATE,
    ownerId: input.ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const staffRef = doc(db, 'clinics', clinicId, 'staff', input.ownerUid);
  batch1.set(staffRef, {
    uid: input.ownerUid,
    fullName: clampStr(input.ownerName || 'Clinic Physician', VALIDATION_LIMITS.FULL_NAME_MAX),
    email: clampStr(input.ownerEmail.toLowerCase(), VALIDATION_LIMITS.EMAIL_MAX),
    role: 'doctor',
    title: 'Lead Physician',
    status: 'active',
    inviteId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const accessRef = doc(db, 'users', input.ownerUid, 'clinicAccess', clinicId);
  batch1.set(accessRef, {
    clinicId,
    clinicName,
    role: 'doctor',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch1.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}`);
  }

  // Batch 2: Register the clinic owner as the initial consulting doctor on the schedule
  const batch2 = writeBatch(db);
  const leadProviderId = generateId('prv');
  const trimmedOwner = (input.ownerName || 'Lead Physician').trim();
  const leadProviderName = trimmedOwner.startsWith('Dr.') ? trimmedOwner : `Dr. ${trimmedOwner}`;

  batch2.set(doc(db, 'clinics', clinicId, 'providers', leadProviderId), {
    fullName: clampStr(leadProviderName, VALIDATION_LIMITS.FULL_NAME_MAX),
    specialty: clampStr(input.specialty, VALIDATION_LIMITS.CLINIC_SPECIALTY_MAX),
    roomLabel: 'Room 1',
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch2.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}/providers`);
  }

  return clinicId;
}

const DEMO_PATIENT_SIGNATURES = new Set([
  'clara mendoza|+1 555-248-9012',
  'david okafor|+1 555-391-4420',
  'hannah lindqvist|+1 555-614-0000',
  'samuel alvarez|+1 555-822-3109',
  'priya nair|+1 555-703-5591',
]);

export function isDemoPatientRecord(fullName: string, phone: string): boolean {
  return DEMO_PATIENT_SIGNATURES.has(`${fullName.trim().toLowerCase()}|${phone.trim()}`);
}

/**
 * Deletes previously seeded demo records (or all operational records if clearAll=true)
 * from the active clinic in Firestore in chunked batches.
 */
export async function clearClinicOperationalRecords(
  clinicId: string,
  options: { demoOnly: boolean },
): Promise<{ deletedCount: number }> {
  const base = `clinics/${clinicId}`;
  const [patientsSnap, appointmentsSnap, queueSnap, visitsSnap, notificationsSnap, providersSnap] =
    await Promise.all([
      getDocs(collection(db, `${base}/patients`)),
      getDocs(collection(db, `${base}/appointments`)),
      getDocs(collection(db, `${base}/queue`)),
      getDocs(collection(db, `${base}/visits`)),
      getDocs(collection(db, `${base}/notifications`)),
      getDocs(collection(db, `${base}/providers`)),
    ]);

  const demoPatientIds = new Set<string>();
  const refsToDelete: Array<ReturnType<typeof doc>> = [];

  patientsSnap.docs.forEach((d) => {
    const data = d.data() as { fullName?: string; phone?: string };
    const matches = options.demoOnly
      ? isDemoPatientRecord(data.fullName || '', data.phone || '')
      : true;
    if (matches) {
      demoPatientIds.add(d.id);
      refsToDelete.push(doc(db, `${base}/patients/${d.id}/clinical/record`));
      refsToDelete.push(d.ref);
    }
  });

  appointmentsSnap.docs.forEach((d) => {
    const data = d.data() as { patientId?: string };
    if (!options.demoOnly || (data.patientId && demoPatientIds.has(data.patientId))) {
      refsToDelete.push(d.ref);
    }
  });

  queueSnap.docs.forEach((d) => {
    const data = d.data() as { patientId?: string };
    if (!options.demoOnly || (data.patientId && demoPatientIds.has(data.patientId))) {
      refsToDelete.push(d.ref);
    }
  });

  visitsSnap.docs.forEach((d) => {
    const data = d.data() as { patientId?: string };
    if (!options.demoOnly || (data.patientId && demoPatientIds.has(data.patientId))) {
      refsToDelete.push(d.ref);
    }
  });

  notificationsSnap.docs.forEach((d) => {
    const data = d.data() as { patientId?: string };
    if (!options.demoOnly || (data.patientId && demoPatientIds.has(data.patientId))) {
      refsToDelete.push(d.ref);
    }
  });

  if (options.demoOnly && providersSnap.docs.length > 1) {
    providersSnap.docs.forEach((d) => {
      const data = d.data() as { fullName?: string; specialty?: string };
      if (
        data.fullName === 'Dr. Marcus Chen' &&
        data.specialty === 'Family & Preventive Care'
      ) {
        refsToDelete.push(d.ref);
      }
    });
  }

  // Commit in chunks of 400 (Firestore batch limit is 500)
  for (let i = 0; i < refsToDelete.length; i += 400) {
    const chunk = refsToDelete.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((ref) => batch.delete(ref));
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${base}/cleanup`);
    }
  }

  return { deletedCount: refsToDelete.length };
}

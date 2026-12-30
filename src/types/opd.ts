export type StaffRole = 'doctor' | 'nurse' | 'receptionist';

export type MessagingChannel = 'whatsapp' | 'viber' | 'sms';

export type GenderOption = 'female' | 'male' | 'other' | 'prefer_not_to_say';

export type AppointmentVisitType = 'consultation' | 'follow_up' | 'procedure' | 'walk_in';

export type AppointmentStatus =
  | 'scheduled'
  | 'checked_in'
  | 'in_consultation'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type QueueStatus =
  | 'checked_in'
  | 'waiting'
  | 'called'
  | 'in_consultation'
  | 'completed'
  | 'cancelled';

export type QueuePriority = 'standard' | 'priority';

export type NotificationTemplateType = 'confirmation' | 'reminder' | 'queue_update' | 'custom';

export type NotificationStatus = 'sent' | 'failed' | 'fallback_sent';

export interface Clinic {
  id: string;
  name: string;
  specialty: string;
  address: string;
  phone: string;
  slotDurationMinutes: number;
  workingDays: string;
  openTime: string;
  closeTime: string;
  defaultChannel: MessagingChannel;
  smsFallbackEnabled: boolean;
  confirmationTemplate: string;
  reminderTemplate: string;
  queueTemplate: string;
  ownerId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClinicAccess {
  clinicId: string;
  clinicName: string;
  role: StaffRole;
}

export interface StaffMember {
  uid: string;
  fullName: string;
  email: string;
  role: StaffRole;
  title: string;
  status: 'active' | 'disabled';
  inviteId: string;
}

export interface StaffInvite {
  id: string;
  clinicId: string;
  clinicName: string;
  email: string;
  fullName: string;
  role: StaffRole;
  title: string;
  invitedByUid: string;
  status: 'pending' | 'accepted' | 'revoked';
}

export interface Provider {
  id: string;
  fullName: string;
  specialty: string;
  roomLabel: string;
  active: boolean;
}

export interface Patient {
  id: string;
  fullName: string;
  dateOfBirth: string;
  gender: GenderOption;
  phone: string;
  preferredChannel: MessagingChannel;
  email: string;
  emergencyContact: string;
  reasonForVisit: string;
  lastVisitDate: string;
  createdByUid: string;
}

export interface ClinicalRecord {
  allergies: string;
  chronicConditions: string;
  currentMedications: string;
  clinicalNotes: string;
  bp: string;
  tempC: string;
  pulseBpm: string;
  spo2: string;
  weightKg: string;
  updatedByUid: string;
  updatedByName: string;
}

export interface Appointment {
  id: string;
  patientId: string;
  patientName: string;
  patientPhone: string;
  preferredChannel: MessagingChannel;
  providerId: string;
  providerName: string;
  date: string;
  timeSlot: string;
  visitType: AppointmentVisitType;
  reason: string;
  status: AppointmentStatus;
  queueEntryId: string;
  createdByUid: string;
}

export interface QueueEntry {
  id: string;
  queueNumber: string;
  sequenceNumber: number;
  queueDate: string;
  patientId: string;
  patientName: string;
  patientPhone: string;
  preferredChannel: MessagingChannel;
  providerId: string;
  providerName: string;
  appointmentId: string;
  isWalkIn: boolean;
  priority: QueuePriority;
  reason: string;
  roomLabel: string;
  status: QueueStatus;
  checkedInTime: string;
  calledTime: string;
  createdByUid: string;
}

export interface VisitSummary {
  id: string;
  patientId: string;
  patientName: string;
  providerId: string;
  providerName: string;
  visitDate: string;
  chiefComplaint: string;
  vitalsSnapshot: string;
  visitNotes: string;
  followUpInstructions: string;
  nextFollowUpDate: string;
  recordedByUid: string;
  recordedByName: string;
}

export interface NotificationLog {
  id: string;
  patientId: string;
  patientName: string;
  recipientPhone: string;
  channel: MessagingChannel;
  fallbackChannel: 'sms' | 'none';
  templateType: NotificationTemplateType;
  messageBody: string;
  status: NotificationStatus;
  failureReason: string;
  sentByUid: string;
  sentByName: string;
  createdAt?: unknown;
}

export interface RolePermissions {
  canManageClinicSettings: boolean;
  canManageStaff: boolean;
  canManageProviders: boolean;
  canDeleteRecords: boolean;
  canViewClinicalHistory: boolean;
  canEditClinicalHistory: boolean;
  canManageVisitSummaries: boolean;
  canManagePatients: boolean;
  canManageAppointments: boolean;
  canManageQueue: boolean;
  canSendNotifications: boolean;
}

export const ROLE_PERMISSIONS: Record<StaffRole, RolePermissions> = {
  doctor: {
    canManageClinicSettings: true,
    canManageStaff: true,
    canManageProviders: true,
    canDeleteRecords: true,
    canViewClinicalHistory: true,
    canEditClinicalHistory: true,
    canManageVisitSummaries: true,
    canManagePatients: true,
    canManageAppointments: true,
    canManageQueue: true,
    canSendNotifications: true,
  },
  nurse: {
    canManageClinicSettings: false,
    canManageStaff: false,
    canManageProviders: false,
    canDeleteRecords: false,
    canViewClinicalHistory: true,
    canEditClinicalHistory: true,
    canManageVisitSummaries: true,
    canManagePatients: true,
    canManageAppointments: true,
    canManageQueue: true,
    canSendNotifications: true,
  },
  receptionist: {
    canManageClinicSettings: false,
    canManageStaff: false,
    canManageProviders: false,
    canDeleteRecords: false,
    canViewClinicalHistory: false,
    canEditClinicalHistory: false,
    canManageVisitSummaries: false,
    canManagePatients: true,
    canManageAppointments: true,
    canManageQueue: true,
    canSendNotifications: true,
  },
};

export type AppSection =
  | 'dashboard'
  | 'queue'
  | 'appointments'
  | 'patients'
  | 'notifications'
  | 'clinic_settings'
  | 'staff';

export type SettingsTab = 'clinics' | 'doctors' | 'staff' | 'notifications' | 'workspace';

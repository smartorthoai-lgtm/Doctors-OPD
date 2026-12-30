import { useEffect, useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Building2,
  Check,
  Clock,
  Copy,
  Database,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Stethoscope,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { renderNotificationTemplate } from '../lib/notifications';
import {
  clearClinicOperationalRecords,
  DEFAULT_CONFIRMATION_TEMPLATE,
  DEFAULT_QUEUE_TEMPLATE,
  DEFAULT_REMINDER_TEMPLATE,
} from '../lib/clinicSetup';
import {
  clampStr,
  generateId,
  generateTimeSlots,
  getTodayIsoDate,
  isValidPhone,
  VALIDATION_LIMITS,
} from '../lib/validation';
import {
  Clinic,
  MessagingChannel,
  Provider,
  RolePermissions,
  SettingsTab,
  StaffInvite,
  StaffMember,
  StaffRole,
} from '../types/opd';
import { ConfirmDialog } from './ConfirmDialog';
import { StaffManagementView } from './StaffManagementView';

interface ClinicSettingsViewProps {
  clinic: Clinic;
  clinics: Clinic[];
  providers: Provider[];
  staff: StaffMember[];
  invites: StaffInvite[];
  permissions: RolePermissions;
  realRole: StaffRole;
  previewRole: StaffRole | null;
  onChangePreviewRole: (role: StaffRole | null) => void;
  stats: {
    patientsCount: number;
    appointmentsCount: number;
    queueTodayCount: number;
    notificationsCount: number;
    demoRecordsCount: number;
  };
  activeTab: SettingsTab;
  onChangeTab: (tab: SettingsTab) => void;
  userUid: string;
  userName: string;
  userEmail: string;
  onSelectClinic: (clinicId: string) => void;
  onOpenCreateClinic: () => void;
  onClinicUpdated: () => void;
  onSignOut: () => void;
  onNotifyToast: (tone: 'success' | 'warning' | 'error' | 'info', text: string) => void;
}

const TEMPLATE_VARIABLES = [
  '{{patient}}',
  '{{clinic}}',
  '{{doctor}}',
  '{{date}}',
  '{{time}}',
  '{{queueNumber}}',
  '{{room}}',
] as const;

const WORKING_DAY_PRESETS = [
  'Mon – Fri',
  'Mon – Sat',
  'Daily (Mon – Sun)',
] as const;

export function ClinicSettingsView({
  clinic,
  clinics,
  providers,
  staff,
  invites,
  permissions,
  realRole,
  previewRole,
  onChangePreviewRole,
  stats,
  activeTab,
  onChangeTab,
  userUid,
  userName,
  userEmail,
  onSelectClinic,
  onOpenCreateClinic,
  onClinicUpdated,
  onSignOut,
  onNotifyToast,
}: ClinicSettingsViewProps) {
  // Clinic Profile & Hours form state
  const [name, setName] = useState(clinic.name);
  const [specialty, setSpecialty] = useState(clinic.specialty);
  const [address, setAddress] = useState(clinic.address);
  const [phone, setPhone] = useState(clinic.phone);
  const [workingDays, setWorkingDays] = useState(clinic.workingDays);
  const [openTime, setOpenTime] = useState(clinic.openTime);
  const [closeTime, setCloseTime] = useState(clinic.closeTime);
  const [slotDurationMinutes, setSlotDurationMinutes] = useState(clinic.slotDurationMinutes);

  // Messaging & Templates state
  const [defaultChannel, setDefaultChannel] = useState<MessagingChannel>(clinic.defaultChannel);
  const [smsFallbackEnabled, setSmsFallbackEnabled] = useState(clinic.smsFallbackEnabled);
  const [confirmationTemplate, setConfirmationTemplate] = useState(clinic.confirmationTemplate);
  const [reminderTemplate, setReminderTemplate] = useState(clinic.reminderTemplate);
  const [queueTemplate, setQueueTemplate] = useState(clinic.queueTemplate);
  const [focusedTemplate, setFocusedTemplate] = useState<'confirmation' | 'reminder' | 'queue'>('confirmation');
  const [savingSettings, setSavingSettings] = useState(false);

  // Consulting Doctors (Providers) state
  const [newProvName, setNewProvName] = useState('');
  const [newProvSpecialty, setNewProvSpecialty] = useState('');
  const [newProvRoom, setNewProvRoom] = useState('Room 3');
  const [addingProvider, setAddingProvider] = useState(false);

  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [editProvName, setEditProvName] = useState('');
  const [editProvSpecialty, setEditProvSpecialty] = useState('');
  const [editProvRoom, setEditProvRoom] = useState('');
  const [savingProviderEdit, setSavingProviderEdit] = useState(false);

  // Workspace cleanup & Confirm dialogs
  const [cleaningData, setCleaningData] = useState(false);
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false);
  const [deleteProviderTarget, setDeleteProviderTarget] = useState<Provider | null>(null);
  const [deleteClinicConfirm, setDeleteClinicConfirm] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);

  useEffect(() => {
    setName(clinic.name);
    setSpecialty(clinic.specialty);
    setAddress(clinic.address);
    setPhone(clinic.phone);
    setWorkingDays(clinic.workingDays);
    setOpenTime(clinic.openTime);
    setCloseTime(clinic.closeTime);
    setSlotDurationMinutes(clinic.slotDurationMinutes);
    setDefaultChannel(clinic.defaultChannel);
    setSmsFallbackEnabled(clinic.smsFallbackEnabled);
    setConfirmationTemplate(clinic.confirmationTemplate);
    setReminderTemplate(clinic.reminderTemplate);
    setQueueTemplate(clinic.queueTemplate);
    setEditingProviderId(null);
  }, [clinic]);

  const dailySlotsCount = useMemo(
    () => generateTimeSlots(openTime, closeTime, slotDurationMinutes).length,
    [openTime, closeTime, slotDurationMinutes],
  );

  const livePreviewBody = useMemo(() => {
    const raw =
      focusedTemplate === 'confirmation'
        ? confirmationTemplate
        : focusedTemplate === 'reminder'
          ? reminderTemplate
          : queueTemplate;
    return renderNotificationTemplate(raw, {
      patientName: 'Patient Name',
      clinicName: name || clinic.name,
      doctorName: providers[0]?.fullName || 'Dr. Smith',
      date: getTodayIsoDate(),
      time: openTime || '09:00',
      queueNumber: 'Q-001',
      roomLabel: providers[0]?.roomLabel || 'Room 1',
    });
  }, [
    focusedTemplate,
    confirmationTemplate,
    reminderTemplate,
    queueTemplate,
    name,
    clinic.name,
    providers,
    openTime,
  ]);

  if (!permissions.canManageClinicSettings) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="text-base font-semibold text-slate-900">Restricted Settings</h2>
        <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto">
          Hospital/clinic settings, doctors, staff permissions, and messaging templates can only be modified by an assigned Doctor.
        </p>
      </div>
    );
  }

  async function saveClinicDocument(successMessage: string) {
    if (name.trim().length < 2) {
      onNotifyToast('error', 'Hospital or clinic name must be at least 2 characters.');
      return;
    }
    if (!isValidPhone(phone)) {
      onNotifyToast('error', 'Please enter a valid clinic phone number.');
      return;
    }
    if (openTime >= closeTime) {
      onNotifyToast('error', 'Closing time must be later than opening time.');
      return;
    }

    setSavingSettings(true);
    const path = `clinics/${clinic.id}`;
    try {
      await updateDoc(doc(db, path), {
        name: clampStr(name, VALIDATION_LIMITS.CLINIC_NAME_MAX),
        specialty: clampStr(specialty, VALIDATION_LIMITS.CLINIC_SPECIALTY_MAX),
        address: clampStr(address, VALIDATION_LIMITS.CLINIC_ADDRESS_MAX),
        phone: clampStr(phone, VALIDATION_LIMITS.CLINIC_PHONE_MAX),
        workingDays: clampStr(workingDays, VALIDATION_LIMITS.WORKING_DAYS_MAX),
        openTime,
        closeTime,
        slotDurationMinutes: Math.max(10, Math.min(120, Number(slotDurationMinutes) || 20)),
        defaultChannel,
        smsFallbackEnabled,
        confirmationTemplate:
          clampStr(confirmationTemplate, VALIDATION_LIMITS.TEMPLATE_MAX) ||
          clinic.confirmationTemplate,
        reminderTemplate:
          clampStr(reminderTemplate, VALIDATION_LIMITS.TEMPLATE_MAX) ||
          clinic.reminderTemplate,
        queueTemplate:
          clampStr(queueTemplate, VALIDATION_LIMITS.TEMPLATE_MAX) ||
          clinic.queueTemplate,
        updatedAt: serverTimestamp(),
      });
      try {
        await updateDoc(doc(db, 'users', userUid, 'clinicAccess', clinic.id), {
          clinicName: clampStr(name, VALIDATION_LIMITS.CLINIC_NAME_MAX),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking if access index is absent for legacy records
      }
      onClinicUpdated();
      onNotifyToast('success', successMessage);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveClinicProfile(e: React.FormEvent) {
    e.preventDefault();
    await saveClinicDocument('Hospital / clinic profile and operating hours saved.');
  }

  async function handleSaveMessagingSettings(e: React.FormEvent) {
    e.preventDefault();
    await saveClinicDocument('Messaging channels and templates saved.');
  }

  function handleResetDefaultTemplates() {
    setConfirmationTemplate(DEFAULT_CONFIRMATION_TEMPLATE);
    setReminderTemplate(DEFAULT_REMINDER_TEMPLATE);
    setQueueTemplate(DEFAULT_QUEUE_TEMPLATE);
    onNotifyToast('info', 'Restored default templates. Click Save to apply.');
  }

  function handleInsertVariable(token: string) {
    if (focusedTemplate === 'confirmation') {
      setConfirmationTemplate((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`);
    } else if (focusedTemplate === 'reminder') {
      setReminderTemplate((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`);
    } else {
      setQueueTemplate((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`);
    }
  }

  async function handleAddProvider(e: React.FormEvent) {
    e.preventDefault();
    if (newProvName.trim().length < 2 || newProvSpecialty.trim().length < 2) {
      onNotifyToast('error', 'Enter the doctor name and specialty.');
      return;
    }
    setAddingProvider(true);
    const provId = generateId('prv');
    const path = `clinics/${clinic.id}/providers/${provId}`;
    try {
      await setDoc(doc(db, path), {
        fullName: clampStr(newProvName, VALIDATION_LIMITS.FULL_NAME_MAX),
        specialty: clampStr(newProvSpecialty, VALIDATION_LIMITS.CLINIC_SPECIALTY_MAX),
        roomLabel: clampStr(newProvRoom || 'Room 1', VALIDATION_LIMITS.ROOM_LABEL_MAX),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewProvName('');
      setNewProvSpecialty('');
      setNewProvRoom(`Room ${providers.length + 2}`);
      onNotifyToast('success', 'Consulting doctor added to schedule.');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    } finally {
      setAddingProvider(false);
    }
  }

  async function handleSaveProviderEdit(provider: Provider) {
    if (editProvName.trim().length < 2 || editProvSpecialty.trim().length < 2) {
      onNotifyToast('error', 'Doctor name and specialty must be at least 2 characters.');
      return;
    }
    setSavingProviderEdit(true);
    const path = `clinics/${clinic.id}/providers/${provider.id}`;
    try {
      await updateDoc(doc(db, path), {
        fullName: clampStr(editProvName, VALIDATION_LIMITS.FULL_NAME_MAX),
        specialty: clampStr(editProvSpecialty, VALIDATION_LIMITS.CLINIC_SPECIALTY_MAX),
        roomLabel: clampStr(editProvRoom || 'Room 1', VALIDATION_LIMITS.ROOM_LABEL_MAX),
        updatedAt: serverTimestamp(),
      });
      setEditingProviderId(null);
      onNotifyToast('success', `Updated ${editProvName}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      setSavingProviderEdit(false);
    }
  }

  async function handleToggleProvider(provider: Provider) {
    const path = `clinics/${clinic.id}/providers/${provider.id}`;
    try {
      await updateDoc(doc(db, path), {
        active: !provider.active,
        updatedAt: serverTimestamp(),
      });
      onNotifyToast('info', `${provider.fullName} marked ${!provider.active ? 'active' : 'paused'}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async function handleDeleteProvider() {
    if (!deleteProviderTarget) return;
    setDeletingBusy(true);
    const path = `clinics/${clinic.id}/providers/${deleteProviderTarget.id}`;
    try {
      await deleteDoc(doc(db, path));
      setDeleteProviderTarget(null);
      onNotifyToast('success', 'Consulting doctor removed from clinic.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    } finally {
      setDeletingBusy(false);
    }
  }

  async function handleDeleteClinic() {
    setDeletingBusy(true);
    const path = `clinics/${clinic.id}`;
    try {
      await deleteDoc(doc(db, path));
      await deleteDoc(doc(db, 'users', userUid, 'clinicAccess', clinic.id));
      setDeleteClinicConfirm(false);
      onClinicUpdated();
      onNotifyToast('success', 'Hospital / clinic workspace deleted.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    } finally {
      setDeletingBusy(false);
    }
  }

  async function handleRemoveDemoRecords() {
    setCleaningData(true);
    try {
      const res = await clearClinicOperationalRecords(clinic.id, { demoOnly: true });
      onNotifyToast(
        'success',
        res.deletedCount > 0
          ? 'Removed all seeded demo records from this clinic.'
          : 'No seeded demo records found.',
      );
    } catch (error) {
      onNotifyToast(
        'error',
        error instanceof Error ? error.message : 'Unable to remove demo records.',
      );
    } finally {
      setCleaningData(false);
    }
  }

  async function handleClearAllClinicData() {
    setCleaningData(true);
    try {
      await clearClinicOperationalRecords(clinic.id, { demoOnly: false });
      setConfirmClearAllOpen(false);
      onNotifyToast('success', `Cleared all patient and schedule records in ${clinic.name}.`);
    } catch (error) {
      onNotifyToast(
        'error',
        error instanceof Error ? error.message : 'Unable to clear clinic records.',
      );
    } finally {
      setCleaningData(false);
    }
  }

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof Building2; badge?: number }> = [
    { id: 'clinics', label: 'Hospitals & Clinics', icon: Building2, badge: clinics.length },
    { id: 'doctors', label: 'Doctors & Rooms', icon: Stethoscope, badge: providers.length },
    { id: 'staff', label: 'Staff & Roles', icon: Users, badge: staff.length },
    { id: 'notifications', label: 'Messages & Templates', icon: MessageSquare },
    { id: 'workspace', label: 'Workspace & Data', icon: Database },
  ];

  const pendingInvitesCount = invites.filter((i) => i.status === 'pending').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Settings</h1>
          <p className="text-sm text-slate-600 mt-1">
            Manage hospitals and clinics, consulting doctors, staff roles, notification templates, and workspace tools for{' '}
            <span className="font-medium text-slate-900">{clinic.name}</span>.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCreateClinic}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Hospital / Clinic
        </button>
      </div>

      {/* Unified Settings Navigation Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-teal-50 text-teal-800'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && (
                <span className="text-xs text-slate-500 tabular-nums">({tab.badge})</span>
              )}
              {tab.id === 'staff' && pendingInvitesCount > 0 && (
                <span className="text-xs text-teal-700 font-semibold tabular-nums">
                  · {pendingInvitesCount} pending
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: HOSPITALS & CLINICS */}
      {activeTab === 'clinics' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Your Hospitals &amp; Clinics ({clinics.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Select a location below to configure its hours, assign staff, and view its patients.
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {clinics.map((c) => {
                const isSelected = c.id === clinic.id;
                return (
                  <div
                    key={c.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {c.name}
                        {isSelected && (
                          <span className="ml-2 text-xs font-medium text-teal-700">
                            · Currently Managing
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {c.specialty} · {c.workingDays} ({c.openTime}–{c.closeTime}) ·{' '}
                        <span className="tabular-nums">{c.slotDurationMinutes}m slots</span> · {c.phone}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isSelected}
                      onClick={() => onSelectClinic(c.id)}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-teal-50 border-teal-200 text-teal-800 cursor-default'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {isSelected ? 'Selected' : 'Manage This Clinic'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <form onSubmit={handleSaveClinicProfile} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div className="flex items-center gap-2.5">
              <Building2 className="w-4 h-4 text-teal-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Profile, Working Days &amp; Slot Schedule
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Hospital / Clinic Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.CLINIC_NAME_MAX}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Department / Specialty
                </label>
                <input
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.CLINIC_SPECIALTY_MAX}
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Phone</label>
                <input
                  type="tel"
                  required
                  maxLength={VALIDATION_LIMITS.CLINIC_PHONE_MAX}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Working Days
                </label>
                <input
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.WORKING_DAYS_MAX}
                  value={workingDays}
                  onChange={(e) => setWorkingDays(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {WORKING_DAY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setWorkingDays(preset)}
                      className={`px-2 py-0.5 text-xs rounded border transition-colors ${
                        workingDays === preset
                          ? 'bg-teal-50 border-teal-300 text-teal-800'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Address</label>
                <input
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.CLINIC_ADDRESS_MAX}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  Opening Time
                </label>
                <input
                  type="time"
                  required
                  value={openTime}
                  onChange={(e) => setOpenTime(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Closing Time</label>
                <input
                  type="time"
                  required
                  value={closeTime}
                  onChange={(e) => setCloseTime(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Default Slot Duration
                </label>
                <select
                  value={slotDurationMinutes}
                  onChange={(e) => setSlotDurationMinutes(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value={10}>10 minutes</option>
                  <option value={15}>15 minutes</option>
                  <option value={20}>20 minutes</option>
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                  <option value={60}>60 minutes</option>
                </select>
              </div>

              <div className="flex items-end pb-1">
                <p className="text-xs text-slate-600">
                  Generates{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {dailySlotsCount}
                  </span>{' '}
                  bookable slots per doctor each day ({openTime} – {closeTime}).
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 pt-4 border-t border-slate-100">
              {clinic.ownerId === userUid && clinics.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setDeleteClinicConfirm(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete Hospital / Clinic
                </button>
              ) : (
                <span className="text-xs text-slate-400">
                  {clinics.length === 1
                    ? 'At least one active clinic is required.'
                    : 'Only the clinic owner can delete this workspace.'}
                </span>
              )}

              <button
                type="submit"
                disabled={savingSettings}
                className="px-5 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {savingSettings ? 'Saving...' : 'Save Clinic Settings'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 2: DOCTORS & ROOMS */}
      {activeTab === 'doctors' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <div className="flex items-center gap-2.5 mb-1">
              <Stethoscope className="w-4 h-4 text-teal-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Consulting Doctors &amp; Consultation Rooms
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Doctors listed here appear in appointment booking and walk-in queue assignment for {clinic.name}.
            </p>
          </div>

          <form onSubmit={handleAddProvider} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Dr. Full Name"
              maxLength={VALIDATION_LIMITS.FULL_NAME_MAX}
              value={newProvName}
              onChange={(e) => setNewProvName(e.target.value)}
              className="px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <input
              type="text"
              required
              placeholder="Specialty"
              maxLength={VALIDATION_LIMITS.CLINIC_SPECIALTY_MAX}
              value={newProvSpecialty}
              onChange={(e) => setNewProvSpecialty(e.target.value)}
              className="px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <input
              type="text"
              required
              placeholder="Room (e.g. Room 3)"
              maxLength={VALIDATION_LIMITS.ROOM_LABEL_MAX}
              value={newProvRoom}
              onChange={(e) => setNewProvRoom(e.target.value)}
              className="px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <button
              type="submit"
              disabled={addingProvider}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {addingProvider ? 'Adding...' : 'Add Doctor'}
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-4">Doctor</th>
                  <th className="py-2.5 pr-4">Specialty</th>
                  <th className="py-2.5 pr-4">Room</th>
                  <th className="py-2.5 pr-4">Availability</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {providers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      No consulting doctors added yet. Add a doctor above to start booking slots.
                    </td>
                  </tr>
                ) : (
                  providers.map((prov) => {
                    const isEditing = editingProviderId === prov.id;
                    return (
                      <tr key={prov.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-4 font-medium text-slate-900">
                          {isEditing ? (
                            <input
                              type="text"
                              maxLength={VALIDATION_LIMITS.FULL_NAME_MAX}
                              value={editProvName}
                              onChange={(e) => setEditProvName(e.target.value)}
                              className="w-full px-2.5 py-1 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                            />
                          ) : (
                            prov.fullName
                          )}
                        </td>
                        <td className="py-3 pr-4 text-slate-600">
                          {isEditing ? (
                            <input
                              type="text"
                              maxLength={VALIDATION_LIMITS.CLINIC_SPECIALTY_MAX}
                              value={editProvSpecialty}
                              onChange={(e) => setEditProvSpecialty(e.target.value)}
                              className="w-full px-2.5 py-1 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                            />
                          ) : (
                            prov.specialty
                          )}
                        </td>
                        <td className="py-3 pr-4 text-slate-600">
                          {isEditing ? (
                            <input
                              type="text"
                              maxLength={VALIDATION_LIMITS.ROOM_LABEL_MAX}
                              value={editProvRoom}
                              onChange={(e) => setEditProvRoom(e.target.value)}
                              className="w-32 px-2.5 py-1 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                            />
                          ) : (
                            prov.roomLabel
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={
                              prov.active ? 'text-emerald-700 font-medium' : 'text-slate-500'
                            }
                          >
                            {prov.active ? 'Active' : 'Paused'}
                          </span>
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={savingProviderEdit}
                                onClick={() => handleSaveProviderEdit(prov)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-teal-700 rounded hover:bg-teal-800"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingProviderId(null)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50"
                              >
                                <X className="w-3.5 h-3.5" />
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProviderId(prov.id);
                                  setEditProvName(prov.fullName);
                                  setEditProvSpecialty(prov.specialty);
                                  setEditProvRoom(prov.roomLabel);
                                }}
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleProvider(prov)}
                                className="text-xs font-medium text-teal-700 hover:text-teal-900"
                              >
                                {prov.active ? 'Pause' : 'Activate'}
                              </button>
                              {providers.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteProviderTarget(prov)}
                                  className="text-xs font-medium text-red-700 hover:text-red-900"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: STAFF & ROLES */}
      {activeTab === 'staff' && (
        <StaffManagementView
          clinic={clinic}
          staff={staff}
          invites={invites}
          permissions={permissions}
          currentUid={userUid}
          embedded
          onNotifyToast={onNotifyToast}
        />
      )}

      {/* TAB 4: NOTIFICATIONS & TEMPLATES */}
      {activeTab === 'notifications' && (
        <form onSubmit={handleSaveMessagingSettings} className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  Messaging Channel &amp; SMS Fallback
                </h2>
              </div>
              <button
                type="button"
                onClick={handleResetDefaultTemplates}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-teal-700 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Templates to Defaults
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Primary Messaging Channel
                </label>
                <select
                  value={defaultChannel}
                  onChange={(e) => setDefaultChannel(e.target.value as MessagingChannel)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="viber">Viber</option>
                  <option value="sms">SMS</option>
                </select>
              </div>

              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smsFallbackEnabled}
                    onChange={(e) => setSmsFallbackEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span className="text-sm text-slate-700">
                    Automatic SMS fallback if WhatsApp or Viber delivery fails
                  </span>
                </label>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600 mb-2">
                Click a variable to insert into the selected template:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_VARIABLES.map((token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => handleInsertVariable(token)}
                    className="px-2.5 py-1 text-xs font-mono text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 transition-colors"
                  >
                    {token}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Appointment Confirmation Template
                </label>
                <textarea
                  rows={2}
                  maxLength={VALIDATION_LIMITS.TEMPLATE_MAX}
                  value={confirmationTemplate}
                  onFocus={() => setFocusedTemplate('confirmation')}
                  onChange={(e) => setConfirmationTemplate(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Appointment Reminder Template
                </label>
                <textarea
                  rows={2}
                  maxLength={VALIDATION_LIMITS.TEMPLATE_MAX}
                  value={reminderTemplate}
                  onFocus={() => setFocusedTemplate('reminder')}
                  onChange={(e) => setReminderTemplate(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Queue Call Update Template
                </label>
                <textarea
                  rows={2}
                  maxLength={VALIDATION_LIMITS.TEMPLATE_MAX}
                  value={queueTemplate}
                  onFocus={() => setFocusedTemplate('queue')}
                  onChange={(e) => setQueueTemplate(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
              <p className="text-xs font-medium text-slate-500 mb-1">
                Live Preview ({focusedTemplate.replace(/_/g, ' ')} · {defaultChannel.toUpperCase()})
              </p>
              <p className="text-sm text-slate-800">{livePreviewBody}</p>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="submit"
                disabled={savingSettings}
                className="px-5 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {savingSettings ? 'Saving...' : 'Save Messaging Settings'}
              </button>
            </div>
          </section>
        </form>
      )}

      {/* TAB 5: WORKSPACE & DATA */}
      {activeTab === 'workspace' && (
        <div className="space-y-6">
          {realRole === 'doctor' && (
            <section className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center gap-2.5 mb-2">
                <Shield className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  Role View Verification
                </h2>
              </div>
              <p className="text-xs text-slate-600 mb-4">
                Preview how Nurses or Front Desk Receptionists experience this hospital/clinic workspace. Restricted clinical records and Settings are automatically masked during preview.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                {(['doctor', 'nurse', 'receptionist'] as StaffRole[]).map((roleOption) => {
                  const active = (previewRole || 'doctor') === roleOption;
                  return (
                    <button
                      key={roleOption}
                      type="button"
                      onClick={() =>
                        onChangePreviewRole(roleOption === 'doctor' ? null : roleOption)
                      }
                      className={`px-4 py-2 text-xs font-medium rounded-lg border capitalize transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-teal-50 border-teal-600 text-teal-800'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {roleOption === 'doctor' ? 'Doctor (Full Access)' : `${roleOption} View`}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2.5">
                <SlidersHorizontal className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  {clinic.name} — Workspace Overview
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(clinic.id).then(
                    () => onNotifyToast('success', 'Clinic workspace ID copied.'),
                    () => onNotifyToast('warning', 'Unable to copy ID.'),
                  );
                }}
                className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-600 hover:text-teal-700"
              >
                <Copy className="w-3.5 h-3.5" />
                ID: {clinic.id}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50">
                <p className="text-xs text-slate-500">Patients</p>
                <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {stats.patientsCount}
                </p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50">
                <p className="text-xs text-slate-500">Appointments</p>
                <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {stats.appointmentsCount}
                </p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50">
                <p className="text-xs text-slate-500">Queue Today</p>
                <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {stats.queueTodayCount}
                </p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50">
                <p className="text-xs text-slate-500">Doctors</p>
                <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {providers.length}
                </p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50">
                <p className="text-xs text-slate-500">Staff Team</p>
                <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {staff.length}
                </p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50">
                <p className="text-xs text-slate-500">Messages</p>
                <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {stats.notificationsCount}
                </p>
              </div>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Data Cleanup</h2>
              <p className="text-xs text-slate-600 mt-1 max-w-xl">
                Keep {clinic.name} clean for daily outpatient care. Remove any previously seeded demo records or clear all operational patient and schedule history.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {stats.demoRecordsCount > 0 && (
                <button
                  type="button"
                  disabled={cleaningData}
                  onClick={handleRemoveDemoRecords}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-700 rounded-lg hover:bg-red-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {cleaningData
                    ? 'Removing Demo Data...'
                    : `Remove Demo Records (${stats.demoRecordsCount})`}
                </button>
              )}

              {(stats.patientsCount > 0 ||
                stats.appointmentsCount > 0 ||
                stats.notificationsCount > 0) && (
                <button
                  type="button"
                  disabled={cleaningData}
                  onClick={() => setConfirmClearAllOpen(true)}
                  className="px-4 py-2 text-sm font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  Clear All Clinic Patient &amp; Schedule Records
                </button>
              )}

              {stats.demoRecordsCount === 0 &&
                stats.patientsCount === 0 &&
                stats.appointmentsCount === 0 &&
                stats.notificationsCount === 0 && (
                  <p className="text-xs text-slate-500">
                    This clinic workspace has no demo or test records.
                  </p>
                )}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Signed-In Account</h2>
              <p className="text-xs text-slate-600 mt-1">
                {userName} ({userEmail}) · Assigned role:{' '}
                <span className="capitalize font-medium text-slate-800">{realRole}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteProviderTarget)}
        title="Remove Consulting Doctor"
        description={`Remove ${deleteProviderTarget?.fullName || 'this doctor'} from the clinic booking list? Existing appointments will remain in history.`}
        confirmLabel="Remove Doctor"
        busy={deletingBusy}
        onConfirm={handleDeleteProvider}
        onCancel={() => setDeleteProviderTarget(null)}
      />

      <ConfirmDialog
        open={deleteClinicConfirm}
        title="Delete Hospital / Clinic Workspace"
        description={`Permanently delete ${clinic.name}? This removes the clinic configuration from your workspace.`}
        confirmLabel="Delete Clinic"
        busy={deletingBusy}
        onConfirm={handleDeleteClinic}
        onCancel={() => setDeleteClinicConfirm(false)}
      />

      <ConfirmDialog
        open={confirmClearAllOpen}
        title="Clear All Clinic Patient & Schedule Records"
        description={`Permanently delete all registered patients, appointments, live queue tickets, visit summaries, and message logs in ${clinic.name}? Clinic settings, consulting doctors, and staff accounts will be preserved.`}
        confirmLabel="Clear All Records"
        busy={cleaningData}
        onConfirm={handleClearAllClinicData}
        onCancel={() => setConfirmClearAllOpen(false)}
      />
    </div>
  );
}

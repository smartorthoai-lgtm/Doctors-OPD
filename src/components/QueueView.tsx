import { useMemo, useState } from 'react';
import {
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { ArrowRight, BellRing, Plus, UserPlus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  dispatchNotification,
  getTemplateForType,
  renderNotificationTemplate,
} from '../lib/notifications';
import {
  clampStr,
  generateId,
  getCurrentHhMm,
  getTodayIsoDate,
  isValidPhone,
  VALIDATION_LIMITS,
} from '../lib/validation';
import {
  Clinic,
  GenderOption,
  MessagingChannel,
  Patient,
  Provider,
  QueueEntry,
  QueuePriority,
  QueueStatus,
  RolePermissions,
} from '../types/opd';
import { ConfirmDialog } from './ConfirmDialog';

interface QueueViewProps {
  clinic: Clinic;
  queueEntries: QueueEntry[];
  patients: Patient[];
  providers: Provider[];
  loading: boolean;
  permissions: RolePermissions;
  currentUid: string;
  currentUserName: string;
  onOpenVisitSummary: (patient: Patient) => void;
  onNotifyToast: (tone: 'success' | 'warning' | 'error' | 'info', text: string) => void;
}

const QUEUE_FILTERS: Array<{ id: 'active' | 'all' | QueueStatus; label: string }> = [
  { id: 'active', label: 'Active Flow' },
  { id: 'checked_in', label: 'Checked In' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'called', label: 'Called' },
  { id: 'in_consultation', label: 'In Consultation' },
  { id: 'completed', label: 'Completed' },
  { id: 'all', label: 'All Today' },
];

export function QueueView({
  clinic,
  queueEntries,
  patients,
  providers,
  loading,
  permissions,
  currentUid,
  currentUserName,
  onOpenVisitSummary,
  onNotifyToast,
}: QueueViewProps) {
  const today = getTodayIsoDate();
  const [statusFilter, setStatusFilter] = useState<'active' | 'all' | QueueStatus>('active');
  const [showWalkInModal, setShowWalkInModal] = useState(false);

  // Walk-in state
  const [walkInMode, setWalkInMode] = useState<'existing' | 'new'>('existing');
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newDob, setNewDob] = useState('1990-01-01');
  const [newGender, setNewGender] = useState<GenderOption>('female');
  const [newPhone, setNewPhone] = useState('');
  const [newChannel, setNewChannel] = useState<MessagingChannel>(clinic.defaultChannel);
  const [providerId, setProviderId] = useState('');
  const [priority, setPriority] = useState<QueuePriority>('standard');
  const [reason, setReason] = useState('');
  const [submittingWalkIn, setSubmittingWalkIn] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<QueueEntry | null>(null);
  const [cancellingBusy, setCancellingBusy] = useState(false);

  const todayQueue = useMemo(() => {
    return queueEntries
      .filter((q) => q.queueDate === today)
      .sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  }, [queueEntries, today]);

  const nowServing = useMemo(() => {
    return todayQueue.filter((q) => q.status === 'called' || q.status === 'in_consultation');
  }, [todayQueue]);

  const filteredQueue = useMemo(() => {
    if (statusFilter === 'all') return todayQueue;
    if (statusFilter === 'active') {
      return todayQueue.filter((q) => q.status !== 'completed' && q.status !== 'cancelled');
    }
    return todayQueue.filter((q) => q.status === statusFilter);
  }, [todayQueue, statusFilter]);

  function openWalkInModal() {
    setWalkInMode(patients.length > 0 ? 'existing' : 'new');
    setSelectedPatientId(patients[0]?.id || '');
    setNewFullName('');
    setNewDob('1990-01-01');
    setNewGender('female');
    setNewPhone('');
    setNewChannel(clinic.defaultChannel);
    const activeProv = providers.find((p) => p.active) || providers[0];
    setProviderId(activeProv?.id || '');
    setPriority('standard');
    setReason('');
    setShowWalkInModal(true);
  }

  async function handleAddWalkIn(e: React.FormEvent) {
    e.preventDefault();
    const provider = providers.find((p) => p.id === providerId);
    if (!provider) {
      onNotifyToast('error', 'Select an active consulting doctor.');
      return;
    }

    const nextSeq =
      todayQueue.reduce((max, q) => (q.sequenceNumber > max ? q.sequenceNumber : max), 0) + 1;
    const queueNumber = `Q-${String(nextSeq).padStart(3, '0')}`;
    const queueId = generateId('que');
    const batch = writeBatch(db);

    let finalPatientId = selectedPatientId;
    let finalPatientName = '';
    let finalPatientPhone = '';
    let finalChannel: MessagingChannel = clinic.defaultChannel;

    if (walkInMode === 'existing') {
      const existing = patients.find((p) => p.id === selectedPatientId);
      if (!existing) {
        onNotifyToast('error', 'Select a registered patient or switch to quick walk-in registration.');
        return;
      }
      finalPatientName = existing.fullName;
      finalPatientPhone = existing.phone;
      finalChannel = existing.preferredChannel;
    } else {
      if (newFullName.trim().length < 2) {
        onNotifyToast('error', 'Enter the patient full name.');
        return;
      }
      if (!isValidPhone(newPhone)) {
        onNotifyToast('error', 'Enter a valid mobile phone number.');
        return;
      }
      finalPatientId = generateId('pat');
      finalPatientName = clampStr(newFullName, VALIDATION_LIMITS.FULL_NAME_MAX);
      finalPatientPhone = clampStr(newPhone, VALIDATION_LIMITS.PHONE_MAX);
      finalChannel = newChannel;

      batch.set(doc(db, 'clinics', clinic.id, 'patients', finalPatientId), {
        fullName: finalPatientName,
        dateOfBirth: newDob,
        gender: newGender,
        phone: finalPatientPhone,
        preferredChannel: finalChannel,
        email: '',
        emergencyContact: '',
        reasonForVisit: clampStr(reason || 'Walk-in OPD consultation', VALIDATION_LIMITS.REASON_MAX),
        lastVisitDate: today,
        createdByUid: currentUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'clinics', clinic.id, 'queue', queueId), {
      queueNumber,
      sequenceNumber: nextSeq,
      queueDate: today,
      patientId: finalPatientId,
      patientName: finalPatientName,
      patientPhone: finalPatientPhone,
      preferredChannel: finalChannel,
      providerId: provider.id,
      providerName: clampStr(provider.fullName, VALIDATION_LIMITS.FULL_NAME_MAX),
      appointmentId: '',
      isWalkIn: true,
      priority,
      reason: clampStr(reason || 'Walk-in outpatient visit', VALIDATION_LIMITS.REASON_MAX),
      roomLabel: provider.roomLabel || 'Room 1',
      status: 'waiting',
      checkedInTime: getCurrentHhMm(),
      calledTime: '',
      createdByUid: currentUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    setSubmittingWalkIn(true);
    try {
      await batch.commit();
      setShowWalkInModal(false);
      onNotifyToast('success', `Walk-in ${finalPatientName} assigned ticket ${queueNumber}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `clinics/${clinic.id}/queue/${queueId}`);
    } finally {
      setSubmittingWalkIn(false);
    }
  }

  async function handleUpdateQueueStatus(
    entry: QueueEntry,
    nextStatus: QueueStatus,
    sendAlert = false,
  ) {
    const batch = writeBatch(db);
    const queuePath = `clinics/${clinic.id}/queue/${entry.id}`;
    const updates: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (nextStatus === 'called') {
      updates.calledTime = getCurrentHhMm();
    }
    batch.update(doc(db, queuePath), updates);

    if (entry.appointmentId) {
      const aptStatus =
        nextStatus === 'in_consultation'
          ? 'in_consultation'
          : nextStatus === 'completed'
            ? 'completed'
            : nextStatus === 'cancelled'
              ? 'cancelled'
              : 'checked_in';
      batch.update(doc(db, 'clinics', clinic.id, 'appointments', entry.appointmentId), {
        status: aptStatus,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      if (sendAlert) {
        const body = renderNotificationTemplate(getTemplateForType(clinic, 'queue_update'), {
          patientName: entry.patientName,
          clinicName: clinic.name,
          doctorName: entry.providerName,
          queueNumber: entry.queueNumber,
          roomLabel: entry.roomLabel,
        });
        const res = await dispatchNotification({
          clinic,
          patientId: entry.patientId,
          patientName: entry.patientName,
          recipientPhone: entry.patientPhone,
          preferredChannel: entry.preferredChannel,
          templateType: 'queue_update',
          messageBody: body,
          sentByUid: currentUid,
          sentByName: currentUserName,
        });
        if (res.usedFallback) {
          onNotifyToast('warning', `${entry.queueNumber} called. ${entry.preferredChannel} failed; SMS fallback sent.`);
        } else if (res.primaryFailed) {
          onNotifyToast('warning', `${entry.queueNumber} called, but notification failed.`);
        } else {
          onNotifyToast('success', `${entry.queueNumber} called & patient notified via ${entry.preferredChannel}.`);
        }
      } else {
        onNotifyToast('info', `${entry.queueNumber} moved to ${nextStatus.replace(/_/g, ' ')}.`);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, queuePath);
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    setCancellingBusy(true);
    try {
      await handleUpdateQueueStatus(cancelTarget, 'cancelled', false);
      setCancelTarget(null);
    } finally {
      setCancellingBusy(false);
    }
  }

  function statusTextClass(status: QueueStatus): string {
    switch (status) {
      case 'called':
      case 'in_consultation':
        return 'text-teal-700 font-semibold';
      case 'completed':
        return 'text-emerald-700 font-medium';
      case 'waiting':
      case 'checked_in':
        return 'text-amber-700 font-medium';
      case 'cancelled':
      default:
        return 'text-red-700 font-medium';
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Real-Time OPD Queue</h1>
          <p className="text-sm text-slate-600 mt-1">
            Add same-day walk-ins, assign queue numbers, and track consultation progress live.
          </p>
        </div>
        <button
          type="button"
          onClick={openWalkInModal}
          disabled={providers.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          Add Walk-In Patient
        </button>
      </div>

      {/* Focal Now Serving Stage */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="text-sm font-semibold text-slate-900">Now Serving &amp; Active Rooms</h2>
          <span className="text-xs text-slate-500 tabular-nums">{today}</span>
        </div>

        {nowServing.length === 0 ? (
          <p className="text-sm text-slate-500">
            No patient is currently called or in consultation. Call the next waiting ticket below.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {nowServing.map((item) => (
              <div
                key={item.id}
                className="border border-teal-200 bg-teal-50/40 rounded-lg p-4 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-lg font-semibold text-teal-800 tabular-nums">
                      {item.queueNumber}
                    </span>
                    <span className="text-xs text-slate-500">·</span>
                    <span className="text-xs font-medium text-teal-800">{item.roomLabel}</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                    {item.patientName}
                  </p>
                  <p className="text-xs text-slate-600 truncate">
                    {item.providerName} · <span className="capitalize">{item.status.replace(/_/g, ' ')}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateQueueStatus(
                      item,
                      item.status === 'called' ? 'in_consultation' : 'completed',
                    )
                  }
                  className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
                >
                  {item.status === 'called' ? 'Start Visit' : 'Complete'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Queue List Table */}
      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {QUEUE_FILTERS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            {filteredQueue.length} ticket{filteredQueue.length === 1 ? '' : 's'}
          </p>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredQueue.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">Queue is clear</p>
            <p className="text-xs text-slate-500 mt-1">
              Add a same-day walk-in patient or check in a scheduled appointment to populate the queue.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Ticket</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Doctor &amp; Room</th>
                  <th className="py-3 px-4">Checked In</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Flow Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredQueue.map((entry) => {
                  const patientObj = patients.find((p) => p.id === entry.patientId);
                  const isTerminal = entry.status === 'completed' || entry.status === 'cancelled';
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {entry.queueNumber}
                        </span>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {entry.isWalkIn ? 'Walk-in' : 'Scheduled'}
                          {entry.priority === 'priority' ? ' · Priority' : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        {patientObj ? (
                          <button
                            type="button"
                            onClick={() => onOpenVisitSummary(patientObj)}
                            className="font-medium text-slate-900 hover:text-teal-700 text-left"
                          >
                            {entry.patientName}
                          </button>
                        ) : (
                          <span className="font-medium text-slate-900">{entry.patientName}</span>
                        )}
                        <p className="text-xs text-slate-500 truncate max-w-xs mt-0.5">
                          {entry.reason || entry.patientPhone}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="text-slate-800">{entry.providerName}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{entry.roomLabel}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {entry.checkedInTime || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`text-xs capitalize ${statusTextClass(entry.status)}`}>
                          {entry.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        {entry.status === 'checked_in' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateQueueStatus(entry, 'waiting')}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
                          >
                            Move to Waiting
                          </button>
                        )}
                        {(entry.status === 'checked_in' || entry.status === 'waiting') && (
                          <button
                            type="button"
                            onClick={() => handleUpdateQueueStatus(entry, 'called', true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
                          >
                            <BellRing className="w-3 h-3" />
                            Call &amp; Notify
                          </button>
                        )}
                        {entry.status === 'called' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateQueueStatus(entry, 'in_consultation')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
                          >
                            Start Visit
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                        {entry.status === 'in_consultation' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateQueueStatus(entry, 'completed')}
                            className="px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800"
                          >
                            Complete Visit
                          </button>
                        )}
                        {!isTerminal && (
                          <button
                            type="button"
                            onClick={() => setCancelTarget(entry)}
                            className="px-2 py-1 text-xs font-medium text-red-700 hover:text-red-900"
                          >
                            Cancel
                          </button>
                        )}
                        {entry.status === 'completed' && permissions.canViewClinicalHistory && patientObj && (
                          <button
                            type="button"
                            onClick={() => onOpenVisitSummary(patientObj)}
                            className="text-xs font-medium text-teal-700 hover:text-teal-900"
                          >
                            Visit Summary
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showWalkInModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center gap-2 mb-1">
              <UserPlus className="w-4 h-4 text-teal-700" />
              <h2 className="text-lg font-semibold text-slate-900">Add Same-Day Walk-In</h2>
            </div>
            <p className="text-xs text-slate-500">
              Assign a sequential queue number for today&apos;s outpatient clinic flow.
            </p>

            <div className="mt-4 flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setWalkInMode('existing')}
                disabled={patients.length === 0}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  walkInMode === 'existing'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-40`}
              >
                Registered Patient
              </button>
              <button
                type="button"
                onClick={() => setWalkInMode('new')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  walkInMode === 'new'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Quick Register Walk-In
              </button>
            </div>

            <form onSubmit={handleAddWalkIn} className="mt-5 space-y-4">
              {walkInMode === 'existing' ? (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Select Patient</label>
                  <select
                    required
                    value={selectedPatientId}
                    onChange={(e) => setSelectedPatientId(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.phone})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      maxLength={VALIDATION_LIMITS.FULL_NAME_MAX}
                      value={newFullName}
                      onChange={(e) => setNewFullName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Date of Birth</label>
                    <input
                      type="date"
                      required
                      value={newDob}
                      onChange={(e) => setNewDob(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Gender</label>
                    <select
                      value={newGender}
                      onChange={(e) => setNewGender(e.target.value as GenderOption)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      <option value="female">Female</option>
                      <option value="male">Male</option>
                      <option value="other">Other</option>
                      <option value="prefer_not_to_say">Prefer not to say</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Phone</label>
                    <input
                      type="tel"
                      required
                      maxLength={VALIDATION_LIMITS.PHONE_MAX}
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="+1 555-204-8821"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Alert Channel</label>
                    <select
                      value={newChannel}
                      onChange={(e) => setNewChannel(e.target.value as MessagingChannel)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      <option value="whatsapp">WhatsApp</option>
                      <option value="viber">Viber</option>
                      <option value="sms">SMS</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Consulting Doctor</label>
                  <select
                    required
                    value={providerId}
                    onChange={(e) => setProviderId(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {providers
                      .filter((p) => p.active)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.fullName} ({p.roomLabel})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Queue Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as QueuePriority)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="standard">Standard</option>
                    <option value="priority">Priority (Senior / Urgent Intake)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Reason for Visit</label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.REASON_MAX}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Brief visit reason"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="pt-3 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowWalkInModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingWalkIn}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                >
                  {submittingWalkIn ? 'Assigning Ticket...' : 'Issue Queue Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel Queue Ticket"
        description={`Remove ${cancelTarget?.queueNumber || ''} (${cancelTarget?.patientName || ''}) from today's active queue?`}
        confirmLabel="Cancel Ticket"
        busy={cancellingBusy}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}

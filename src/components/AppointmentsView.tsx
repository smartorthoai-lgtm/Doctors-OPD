import { useMemo, useState } from 'react';
import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { CalendarPlus, CheckCircle2, MessageSquare, UserCheck, XCircle } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  dispatchNotification,
  getTemplateForType,
  renderNotificationTemplate,
} from '../lib/notifications';
import {
  clampStr,
  formatTimeDisplay,
  generateId,
  generateTimeSlots,
  getCurrentHhMm,
  getTodayIsoDate,
  VALIDATION_LIMITS,
} from '../lib/validation';
import {
  Appointment,
  AppointmentStatus,
  AppointmentVisitType,
  Clinic,
  Patient,
  Provider,
  QueueEntry,
  RolePermissions,
} from '../types/opd';
import { ConfirmDialog } from './ConfirmDialog';

interface AppointmentsViewProps {
  clinic: Clinic;
  appointments: Appointment[];
  patients: Patient[];
  providers: Provider[];
  queueEntries: QueueEntry[];
  loading: boolean;
  permissions: RolePermissions;
  currentUid: string;
  currentUserName: string;
  onOpenVisitSummary: (patient: Patient) => void;
  onNotifyToast: (tone: 'success' | 'warning' | 'error' | 'info', text: string) => void;
}

const STATUS_FILTERS: Array<{ id: 'all' | AppointmentStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'checked_in', label: 'Checked In' },
  { id: 'in_consultation', label: 'In Visit' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

export function AppointmentsView({
  clinic,
  appointments,
  patients,
  providers,
  queueEntries,
  loading,
  permissions,
  currentUid,
  currentUserName,
  onOpenVisitSummary,
  onNotifyToast,
}: AppointmentsViewProps) {
  const [selectedDate, setSelectedDate] = useState(getTodayIsoDate());
  const [providerFilter, setProviderFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AppointmentStatus>('all');

  // Booking modal
  const [showBookModal, setShowBookModal] = useState(false);
  const [bookPatientId, setBookPatientId] = useState('');
  const [bookProviderId, setBookProviderId] = useState('');
  const [bookDate, setBookDate] = useState(getTodayIsoDate());
  const [bookTime, setBookTime] = useState('09:00');
  const [bookVisitType, setBookVisitType] = useState<AppointmentVisitType>('consultation');
  const [bookReason, setBookReason] = useState('');
  const [sendConfirmation, setSendConfirmation] = useState(true);
  const [bookingBusy, setBookingBusy] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [cancellingBusy, setCancellingBusy] = useState(false);

  const availableSlots = useMemo(
    () => generateTimeSlots(clinic.openTime, clinic.closeTime, clinic.slotDurationMinutes),
    [clinic.openTime, clinic.closeTime, clinic.slotDurationMinutes],
  );

  const filteredAppointments = useMemo(() => {
    return appointments
      .filter((a) => a.date === selectedDate)
      .filter((a) => (providerFilter === 'all' ? true : a.providerId === providerFilter))
      .filter((a) => (statusFilter === 'all' ? true : a.status === statusFilter))
      .sort((a, b) => a.timeSlot.localeCompare(b.timeSlot));
  }, [appointments, selectedDate, providerFilter, statusFilter]);

  function openBookingModal() {
    setBookPatientId(patients[0]?.id || '');
    const firstActiveProvider = providers.find((p) => p.active) || providers[0];
    setBookProviderId(firstActiveProvider?.id || '');
    setBookDate(selectedDate);
    setBookTime(availableSlots[0] || '09:00');
    setBookVisitType('consultation');
    setBookReason('');
    setSendConfirmation(true);
    setShowBookModal(true);
  }

  async function handleBookAppointment(e: React.FormEvent) {
    e.preventDefault();
    const patient = patients.find((p) => p.id === bookPatientId);
    const provider = providers.find((p) => p.id === bookProviderId);
    if (!patient) {
      onNotifyToast('error', 'Select a registered patient first.');
      return;
    }
    if (!provider) {
      onNotifyToast('error', 'Select a consulting doctor.');
      return;
    }

    setBookingBusy(true);
    const appointmentId = generateId('apt');
    const path = `clinics/${clinic.id}/appointments/${appointmentId}`;
    try {
      await setDoc(doc(db, path), {
        patientId: patient.id,
        patientName: clampStr(patient.fullName, VALIDATION_LIMITS.FULL_NAME_MAX),
        patientPhone: clampStr(patient.phone, VALIDATION_LIMITS.PHONE_MAX),
        preferredChannel: patient.preferredChannel,
        providerId: provider.id,
        providerName: clampStr(provider.fullName, VALIDATION_LIMITS.FULL_NAME_MAX),
        date: bookDate,
        timeSlot: bookTime,
        visitType: bookVisitType,
        reason: clampStr(bookReason || patient.reasonForVisit, VALIDATION_LIMITS.REASON_MAX),
        status: 'scheduled',
        queueEntryId: '',
        createdByUid: currentUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (sendConfirmation) {
        const messageBody = renderNotificationTemplate(
          getTemplateForType(clinic, 'confirmation'),
          {
            patientName: patient.fullName,
            clinicName: clinic.name,
            doctorName: provider.fullName,
            date: bookDate,
            time: formatTimeDisplay(bookTime),
          },
        );
        const dispatch = await dispatchNotification({
          clinic,
          patientId: patient.id,
          patientName: patient.fullName,
          recipientPhone: patient.phone,
          preferredChannel: patient.preferredChannel,
          templateType: 'confirmation',
          messageBody,
          sentByUid: currentUid,
          sentByName: currentUserName,
        });
        if (dispatch.usedFallback) {
          onNotifyToast('warning', `Appointment booked. ${patient.preferredChannel} failed; sent SMS fallback.`);
        } else if (dispatch.primaryFailed) {
          onNotifyToast('warning', 'Appointment booked, but confirmation notification failed.');
        } else {
          onNotifyToast('success', `Appointment booked and confirmed via ${patient.preferredChannel}.`);
        }
      } else {
        onNotifyToast('success', 'Appointment booked.');
      }

      setSelectedDate(bookDate);
      setShowBookModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    } finally {
      setBookingBusy(false);
    }
  }

  async function handleCheckInToQueue(apt: Appointment) {
    if (apt.queueEntryId) {
      onNotifyToast('info', 'This appointment is already checked into the queue.');
      return;
    }

    const today = getTodayIsoDate();
    const todayEntries = queueEntries.filter((q) => q.queueDate === today);
    const nextSeq =
      todayEntries.reduce((max, q) => (q.sequenceNumber > max ? q.sequenceNumber : max), 0) + 1;
    const queueNumber = `Q-${String(nextSeq).padStart(3, '0')}`;
    const queueId = generateId('que');
    const provider = providers.find((p) => p.id === apt.providerId);

    const batch = writeBatch(db);
    batch.set(doc(db, 'clinics', clinic.id, 'queue', queueId), {
      queueNumber,
      sequenceNumber: nextSeq,
      queueDate: today,
      patientId: apt.patientId,
      patientName: apt.patientName,
      patientPhone: apt.patientPhone,
      preferredChannel: apt.preferredChannel,
      providerId: apt.providerId,
      providerName: apt.providerName,
      appointmentId: apt.id,
      isWalkIn: false,
      priority: 'standard',
      reason: apt.reason,
      roomLabel: provider?.roomLabel || 'Room 1',
      status: 'checked_in',
      checkedInTime: getCurrentHhMm(),
      calledTime: '',
      createdByUid: currentUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'clinics', clinic.id, 'appointments', apt.id), {
      status: 'checked_in',
      queueEntryId: queueId,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      onNotifyToast('success', `${apt.patientName} checked in as ${queueNumber}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `clinics/${clinic.id}/appointments/${apt.id}`);
    }
  }

  async function handleSendReminder(apt: Appointment) {
    const body = renderNotificationTemplate(getTemplateForType(clinic, 'reminder'), {
      patientName: apt.patientName,
      clinicName: clinic.name,
      doctorName: apt.providerName,
      date: apt.date,
      time: formatTimeDisplay(apt.timeSlot),
    });
    const res = await dispatchNotification({
      clinic,
      patientId: apt.patientId,
      patientName: apt.patientName,
      recipientPhone: apt.patientPhone,
      preferredChannel: apt.preferredChannel,
      templateType: 'reminder',
      messageBody: body,
      sentByUid: currentUid,
      sentByName: currentUserName,
    });
    if (res.usedFallback) {
      onNotifyToast('warning', `${apt.preferredChannel} unavailable; reminder delivered via SMS fallback.`);
    } else if (res.primaryFailed) {
      onNotifyToast('error', 'Reminder delivery failed. Open Messages to retry via SMS.');
    } else {
      onNotifyToast('success', `Reminder sent via ${apt.preferredChannel}.`);
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    setCancellingBusy(true);
    const path = `clinics/${clinic.id}/appointments/${cancelTarget.id}`;
    try {
      await updateDoc(doc(db, path), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      setCancelTarget(null);
      onNotifyToast('info', 'Appointment cancelled.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      setCancellingBusy(false);
    }
  }

  function statusLabelColor(status: AppointmentStatus): string {
    switch (status) {
      case 'completed':
        return 'text-emerald-700';
      case 'in_consultation':
      case 'checked_in':
        return 'text-teal-700';
      case 'scheduled':
        return 'text-amber-700';
      case 'cancelled':
      case 'no_show':
      default:
        return 'text-red-700';
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Daily Schedule</h1>
          <p className="text-sm text-slate-600 mt-1">
            Book outpatient appointments, check patients into the queue, and send reminders.
          </p>
        </div>
        <button
          type="button"
          onClick={openBookingModal}
          disabled={patients.length === 0 || providers.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <CalendarPlus className="w-4 h-4" />
          Book Appointment
        </button>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="p-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="all">All Doctors</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {STATUS_FILTERS.map((tab) => (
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
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredAppointments.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">
              No appointments scheduled for {selectedDate}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Choose another date or book a new appointment slot.
            </p>
            {patients.length > 0 && providers.length > 0 && (
              <button
                type="button"
                onClick={openBookingModal}
                className="mt-4 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
              >
                Book Appointment
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Doctor</th>
                  <th className="py-3 px-4">Visit Type &amp; Reason</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredAppointments.map((apt) => {
                  const patientObj = patients.find((p) => p.id === apt.patientId);
                  const isTerminal = apt.status === 'completed' || apt.status === 'cancelled';
                  return (
                    <tr key={apt.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatTimeDisplay(apt.timeSlot)}
                      </td>
                      <td className="py-3 px-4">
                        {patientObj ? (
                          <button
                            type="button"
                            onClick={() => onOpenVisitSummary(patientObj)}
                            className="font-medium text-slate-900 hover:text-teal-700 text-left"
                          >
                            {apt.patientName}
                          </button>
                        ) : (
                          <span className="font-medium text-slate-900">{apt.patientName}</span>
                        )}
                        <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                          {apt.patientPhone} · <span className="capitalize">{apt.preferredChannel}</span>
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{apt.providerName}</td>
                      <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                        <span className="capitalize text-slate-800">{apt.visitType.replace(/_/g, ' ')}</span>
                        {apt.reason ? ` · ${apt.reason}` : ''}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`text-xs font-medium capitalize ${statusLabelColor(apt.status)}`}>
                          {apt.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                        {apt.status === 'scheduled' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCheckInToQueue(apt)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              Check In
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSendReminder(apt)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              Remind
                            </button>
                          </>
                        )}
                        {!isTerminal && (
                          <button
                            type="button"
                            onClick={() => setCancelTarget(apt)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-900"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                        )}
                        {apt.status === 'completed' && permissions.canViewClinicalHistory && patientObj && (
                          <button
                            type="button"
                            onClick={() => onOpenVisitSummary(patientObj)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Summary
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

      {showBookModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-lg font-semibold text-slate-900">Book Appointment</h2>
            <p className="text-xs text-slate-500 mt-1">
              Available slots reflect {clinic.name} operating hours ({clinic.openTime}–{clinic.closeTime}).
            </p>

            <form onSubmit={handleBookAppointment} className="mt-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Patient</label>
                <select
                  required
                  value={bookPatientId}
                  onChange={(e) => setBookPatientId(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.phone})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Doctor</label>
                  <select
                    required
                    value={bookProviderId}
                    onChange={(e) => setBookProviderId(e.target.value)}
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
                  <label className="block text-sm font-medium text-slate-700 mb-1">Visit Type</label>
                  <select
                    value={bookVisitType}
                    onChange={(e) => setBookVisitType(e.target.value as AppointmentVisitType)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="consultation">Consultation</option>
                    <option value="follow_up">Follow-up</option>
                    <option value="procedure">Outpatient Procedure</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={bookDate}
                    onChange={(e) => setBookDate(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Time Slot</label>
                  <select
                    required
                    value={bookTime}
                    onChange={(e) => setBookTime(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {availableSlots.map((slot) => (
                      <option key={slot} value={slot}>
                        {formatTimeDisplay(slot)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Reason for Visit</label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.REASON_MAX}
                  value={bookReason}
                  onChange={(e) => setBookReason(e.target.value)}
                  placeholder="Optional visit reason"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendConfirmation}
                  onChange={(e) => setSendConfirmation(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                Send confirmation via patient&apos;s preferred channel (WhatsApp / Viber / SMS)
              </label>

              <div className="pt-3 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowBookModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bookingBusy}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                >
                  {bookingBusy ? 'Booking...' : 'Confirm Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel Appointment"
        description={`Cancel ${cancelTarget?.patientName || 'this patient'}'s appointment on ${cancelTarget?.date || ''} at ${formatTimeDisplay(cancelTarget?.timeSlot || '')}?`}
        confirmLabel="Cancel Appointment"
        busy={cancellingBusy}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}

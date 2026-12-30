import { useMemo, useState } from 'react';
import { ArrowRight, BellRing, Building2, CalendarPlus, Plus, UserPlus } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  dispatchNotification,
  getTemplateForType,
  renderNotificationTemplate,
} from '../lib/notifications';
import { clearClinicOperationalRecords, isDemoPatientRecord } from '../lib/clinicSetup';
import { calculateAgeLabel, formatTimeDisplay, getCurrentHhMm, getTodayIsoDate } from '../lib/validation';
import {
  AppSection,
  Appointment,
  Clinic,
  NotificationLog,
  Patient,
  QueueEntry,
  StaffMember,
  StaffRole,
} from '../types/opd';

interface DashboardViewProps {
  clinic: Clinic;
  clinics: Clinic[];
  staff: StaffMember[];
  activeRole: StaffRole;
  realRole: StaffRole;
  patients: Patient[];
  appointments: Appointment[];
  queueEntries: QueueEntry[];
  notifications: NotificationLog[];
  loading: boolean;
  currentUid: string;
  currentUserName: string;
  onSelectClinic: (clinicId: string) => void;
  onOpenCreateClinic: () => void;
  onNavigate: (section: AppSection) => void;
  onOpenVisitSummary: (patient: Patient) => void;
  onNotifyToast: (tone: 'success' | 'warning' | 'error' | 'info', text: string) => void;
}

export function DashboardView({
  clinic,
  clinics,
  staff,
  activeRole,
  realRole,
  patients,
  appointments,
  queueEntries,
  notifications,
  loading,
  currentUid,
  currentUserName,
  onSelectClinic,
  onOpenCreateClinic,
  onNavigate,
  onOpenVisitSummary,
  onNotifyToast,
}: DashboardViewProps) {
  const [clearingDemo, setClearingDemo] = useState(false);
  const today = getTodayIsoDate();

  const hasDemoRecords = useMemo(
    () => patients.some((p) => isDemoPatientRecord(p.fullName, p.phone)),
    [patients],
  );

  const todayAppointments = useMemo(
    () =>
      appointments
        .filter((a) => a.date === today)
        .sort((a, b) => a.timeSlot.localeCompare(b.timeSlot)),
    [appointments, today],
  );

  const todayQueue = useMemo(
    () =>
      queueEntries
        .filter((q) => q.queueDate === today)
        .sort((a, b) => a.sequenceNumber - b.sequenceNumber),
    [queueEntries, today],
  );

  const activeQueue = todayQueue.filter((q) => q.status !== 'completed' && q.status !== 'cancelled');
  const completedCount = todayQueue.filter((q) => q.status === 'completed').length;
  const nowServing = activeQueue.find(
    (q) => q.status === 'called' || q.status === 'in_consultation',
  );
  const nextWaiting = activeQueue.find(
    (q) => q.status === 'waiting' || q.status === 'checked_in',
  );

  const deliveredCount = notifications.filter(
    (n) => n.status === 'sent' || n.status === 'fallback_sent',
  ).length;

  async function handleCallNext() {
    if (!nextWaiting) return;
    const path = `clinics/${clinic.id}/queue/${nextWaiting.id}`;
    try {
      await updateDoc(doc(db, path), {
        status: 'called',
        calledTime: getCurrentHhMm(),
        updatedAt: serverTimestamp(),
      });
      const body = renderNotificationTemplate(getTemplateForType(clinic, 'queue_update'), {
        patientName: nextWaiting.patientName,
        clinicName: clinic.name,
        doctorName: nextWaiting.providerName,
        queueNumber: nextWaiting.queueNumber,
        roomLabel: nextWaiting.roomLabel,
      });
      const res = await dispatchNotification({
        clinic,
        patientId: nextWaiting.patientId,
        patientName: nextWaiting.patientName,
        recipientPhone: nextWaiting.patientPhone,
        preferredChannel: nextWaiting.preferredChannel,
        templateType: 'queue_update',
        messageBody: body,
        sentByUid: currentUid,
        sentByName: currentUserName,
      });
      if (res.usedFallback) {
        onNotifyToast('warning', `Called ${nextWaiting.queueNumber}. Sent alert via SMS fallback.`);
      } else {
        onNotifyToast('success', `Called ${nextWaiting.queueNumber} (${nextWaiting.patientName}).`);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async function handleRemoveDemoRecords() {
    setClearingDemo(true);
    try {
      const res = await clearClinicOperationalRecords(clinic.id, { demoOnly: true });
      onNotifyToast(
        'success',
        res.deletedCount > 0
          ? 'Removed all seeded demo records from this clinic.'
          : 'No demo records found.',
      );
    } catch (error) {
      onNotifyToast(
        'error',
        error instanceof Error ? error.message : 'Unable to remove demo records.',
      );
    } finally {
      setClearingDemo(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header + Quick Front-Desk Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
            {clinic.name}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {clinic.specialty} · {clinic.workingDays} ({clinic.openTime}–{clinic.closeTime}) · {staff.length} assigned staff · Signed in as{' '}
            <span className="capitalize font-medium text-slate-800">{activeRole}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {realRole === 'doctor' && (
            <button
              type="button"
              onClick={onOpenCreateClinic}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Building2 className="w-3.5 h-3.5" />
              Add Hospital / Clinic
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('patients')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Patient
          </button>
          <button
            type="button"
            onClick={() => onNavigate('appointments')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            Book Slot
          </button>
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Walk-In Queue
          </button>
        </div>
      </div>

      {/* Multi-Hospital / Clinic Switcher Strip for Doctors */}
      {clinics.length > 1 && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 mr-1">Hospitals &amp; Clinics:</span>
            {clinics.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectClinic(c.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  c.id === clinic.id
                    ? 'bg-teal-50 border-teal-600 text-teal-800'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
          {activeRole === 'doctor' && (
            <button
              type="button"
              onClick={() => onNavigate('staff')}
              className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
            >
              Manage Clinic Staff
            </button>
          )}
        </section>
      )}

      {!loading && hasDemoRecords && activeRole === 'doctor' && (
        <section className="bg-white border border-amber-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Previously seeded demo records detected
            </p>
            <p className="text-xs text-slate-600 mt-0.5">
              Remove demo patients, appointments, queue entries, and sample notifications from {clinic.name} while keeping your real clinic data.
            </p>
          </div>
          <button
            type="button"
            disabled={clearingDemo}
            onClick={handleRemoveDemoRecords}
            className="px-4 py-2 text-xs font-medium text-white bg-red-700 rounded-lg hover:bg-red-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {clearingDemo ? 'Removing Demo Data...' : 'Remove Demo Data'}
          </button>
        </section>
      )}

      {/* Focal Visual Anchor: Current Queue Stage */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1">
          <p className="text-xs font-medium text-teal-700">Live Outpatient Flow · {today}</p>
          {nowServing ? (
            <>
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-2xl sm:text-3xl font-semibold text-slate-900 tabular-nums">
                  {nowServing.queueNumber}
                </span>
                <span className="text-base font-semibold text-slate-900">
                  {nowServing.patientName}
                </span>
              </div>
              <p className="text-sm text-slate-600">
                {nowServing.providerName} · {nowServing.roomLabel} ·{' '}
                <span className="capitalize font-medium text-teal-700">
                  {nowServing.status.replace(/_/g, ' ')}
                </span>
              </p>
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold text-slate-900">
                {nextWaiting
                  ? `Next waiting: ${nextWaiting.queueNumber} — ${nextWaiting.patientName}`
                  : 'No active patients in queue'}
              </h2>
              <p className="text-sm text-slate-600">
                {nextWaiting
                  ? `${nextWaiting.providerName} · Checked in at ${nextWaiting.checkedInTime}`
                  : 'Check in a scheduled appointment or add a walk-in patient to start the queue.'}
              </p>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {nextWaiting && (
            <button
              type="button"
              onClick={handleCallNext}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <BellRing className="w-4 h-4" />
              Call Next ({nextWaiting.queueNumber})
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            Open Live Queue
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* 4-Column Operational KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Scheduled Today</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {loading ? '—' : todayAppointments.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {todayAppointments.filter((a) => a.status === 'scheduled').length} awaiting check-in
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Active Queue</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {loading ? '—' : activeQueue.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {todayQueue.filter((q) => q.isWalkIn).length} walk-ins today
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Completed Visits</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {loading ? '—' : completedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">{patients.length} registered patients</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Messages Delivered</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {loading ? '—' : deliveredCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {notifications.filter((n) => n.status === 'failed').length} failed requiring retry
          </p>
        </div>
      </section>

      {/* Today's Queue + Upcoming Appointments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">Active Queue Snapshot</h2>
            <button
              type="button"
              onClick={() => onNavigate('queue')}
              className="text-xs font-medium text-teal-700 hover:text-teal-900"
            >
              Manage Queue
            </button>
          </div>
          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : activeQueue.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No active queue tickets right now.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-sm">
              {activeQueue.slice(0, 6).map((item) => {
                const patientObj = patients.find((p) => p.id === item.patientId);
                return (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums shrink-0">
                        {item.queueNumber}
                      </span>
                      <div className="min-w-0">
                        {patientObj ? (
                          <button
                            type="button"
                            onClick={() => onOpenVisitSummary(patientObj)}
                            className="font-medium text-slate-900 hover:text-teal-700 truncate block"
                          >
                            {item.patientName}
                          </button>
                        ) : (
                          <span className="font-medium text-slate-900 truncate block">
                            {item.patientName}
                          </span>
                        )}
                        <p className="text-xs text-slate-500 truncate">
                          {item.providerName} · {item.roomLabel}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-medium capitalize text-teal-700 whitespace-nowrap shrink-0">
                      {item.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">Today&apos;s Appointments</h2>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="text-xs font-medium text-teal-700 hover:text-teal-900"
            >
              Full Schedule
            </button>
          </div>
          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : todayAppointments.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No appointments booked for today ({today}).
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-sm">
              {todayAppointments.slice(0, 6).map((apt) => {
                const patientObj = patients.find((p) => p.id === apt.patientId);
                return (
                  <div key={apt.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-xs text-slate-700 tabular-nums shrink-0">
                        {formatTimeDisplay(apt.timeSlot)}
                      </span>
                      <div className="min-w-0">
                        {patientObj ? (
                          <button
                            type="button"
                            onClick={() => onOpenVisitSummary(patientObj)}
                            className="font-medium text-slate-900 hover:text-teal-700 truncate block"
                          >
                            {apt.patientName}
                          </button>
                        ) : (
                          <span className="font-medium text-slate-900 truncate block">
                            {apt.patientName}
                          </span>
                        )}
                        <p className="text-xs text-slate-500 truncate">
                          {apt.providerName} · {apt.reason || apt.visitType}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-medium capitalize text-slate-600 whitespace-nowrap shrink-0">
                      {apt.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Patients Listed at This Hospital / Clinic */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Patients Listed at {clinic.name} ({patients.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Patients registered by doctors, nurses, or receptionists assigned to this hospital or clinic appear here in real time.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('patients')}
            className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
          >
            View All Patients
          </button>
        </div>

        {loading ? (
          <div className="space-y-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : patients.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-sm text-slate-500">
              No patients added at {clinic.name} yet.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('patients')}
              className="mt-3 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
            >
              Register First Patient
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-4">Patient</th>
                  <th className="py-2.5 pr-4">Contact</th>
                  <th className="py-2.5 pr-4">Visit Reason</th>
                  <th className="py-2.5 pr-4">Registered By</th>
                  <th className="py-2.5 text-right">Last Visit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patients.slice(0, 8).map((patient) => {
                  const registrar = staff.find((s) => s.uid === patient.createdByUid);
                  return (
                    <tr key={patient.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-4">
                        <button
                          type="button"
                          onClick={() => onOpenVisitSummary(patient)}
                          className="font-medium text-slate-900 hover:text-teal-700 text-left"
                        >
                          {patient.fullName}
                        </button>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {calculateAgeLabel(patient.dateOfBirth)}
                        </p>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700 tabular-nums">
                        {patient.phone}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600 max-w-xs truncate">
                        {patient.reasonForVisit || '—'}
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-600">
                        {registrar ? `${registrar.fullName} (${registrar.role})` : 'Clinic Staff'}
                      </td>
                      <td className="py-2.5 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {patient.lastVisitDate || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

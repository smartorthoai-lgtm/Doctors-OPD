import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { Lock, Printer, Save, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { calculateAgeLabel, clampStr, formatTimeDisplay, generateId, getTodayIsoDate, VALIDATION_LIMITS } from '../lib/validation';
import {
  Appointment,
  ClinicalRecord,
  Clinic,
  Patient,
  Provider,
  RolePermissions,
  VisitSummary,
} from '../types/opd';

interface VisitSummaryDrawerProps {
  clinic: Clinic;
  patient: Patient | null;
  providers: Provider[];
  appointments: Appointment[];
  permissions: RolePermissions;
  currentUid: string;
  currentUserName: string;
  onClose: () => void;
  onNotifyToast: (tone: 'success' | 'warning' | 'error' | 'info', text: string) => void;
}

const EMPTY_CLINICAL: Omit<ClinicalRecord, 'updatedByUid' | 'updatedByName'> = {
  allergies: '',
  chronicConditions: '',
  currentMedications: '',
  clinicalNotes: '',
  bp: '',
  tempC: '',
  pulseBpm: '',
  spo2: '',
  weightKg: '',
};

export function VisitSummaryDrawer({
  clinic,
  patient,
  providers,
  appointments,
  permissions,
  currentUid,
  currentUserName,
  onClose,
  onNotifyToast,
}: VisitSummaryDrawerProps) {
  const [loadingClinical, setLoadingClinical] = useState(false);
  const [clinical, setClinical] = useState(EMPTY_CLINICAL);
  const [hasClinicalDoc, setHasClinicalDoc] = useState(false);
  const [savingClinical, setSavingClinical] = useState(false);

  const [visits, setVisits] = useState<VisitSummary[]>([]);
  const [loadingVisits, setLoadingVisits] = useState(false);

  // New visit summary form
  const [visitProviderId, setVisitProviderId] = useState('');
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [visitNotes, setVisitNotes] = useState('');
  const [followUpInstructions, setFollowUpInstructions] = useState('');
  const [nextFollowUpDate, setNextFollowUpDate] = useState('');
  const [savingVisit, setSavingVisit] = useState(false);

  useEffect(() => {
    if (!patient) return;
    setChiefComplaint(patient.reasonForVisit || '');
    setVisitProviderId(providers.find((p) => p.active)?.id || providers[0]?.id || '');

    if (!permissions.canViewClinicalHistory) {
      setClinical(EMPTY_CLINICAL);
      setVisits([]);
      return;
    }

    let cancelled = false;
    async function loadClinicalAndVisits() {
      if (!patient) return;
      setLoadingClinical(true);
      setLoadingVisits(true);
      const clinicalPath = `clinics/${clinic.id}/patients/${patient.id}/clinical/record`;
      try {
        const snap = await getDoc(doc(db, clinicalPath));
        if (!cancelled) {
          if (snap.exists()) {
            const data = snap.data() as ClinicalRecord;
            setHasClinicalDoc(true);
            setClinical({
              allergies: data.allergies || '',
              chronicConditions: data.chronicConditions || '',
              currentMedications: data.currentMedications || '',
              clinicalNotes: data.clinicalNotes || '',
              bp: data.bp || '',
              tempC: data.tempC || '',
              pulseBpm: data.pulseBpm || '',
              spo2: data.spo2 || '',
              weightKg: data.weightKg || '',
            });
          } else {
            setHasClinicalDoc(false);
            setClinical(EMPTY_CLINICAL);
          }
        }
      } catch (error) {
        if (!cancelled) {
          handleFirestoreError(error, OperationType.GET, clinicalPath);
        }
      } finally {
        if (!cancelled) setLoadingClinical(false);
      }

      const visitsPath = `clinics/${clinic.id}/visits`;
      try {
        const vq = query(
          collection(db, visitsPath),
          where('patientId', '==', patient.id),
          orderBy('visitDate', 'desc'),
          limit(20),
        );
        const vsnap = await getDocs(vq);
        if (!cancelled) {
          setVisits(
            vsnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<VisitSummary, 'id'>),
            })),
          );
        }
      } catch (error) {
        // Fallback query without composite index if index not yet built
        try {
          const fallbackQ = query(
            collection(db, visitsPath),
            where('patientId', '==', patient.id),
            limit(20),
          );
          const vsnap = await getDocs(fallbackQ);
          if (!cancelled) {
            const rows = vsnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<VisitSummary, 'id'>),
            }));
            rows.sort((a, b) => b.visitDate.localeCompare(a.visitDate));
            setVisits(rows);
          }
        } catch (innerError) {
          if (!cancelled) {
            handleFirestoreError(innerError, OperationType.LIST, visitsPath);
          }
        }
      } finally {
        if (!cancelled) setLoadingVisits(false);
      }
    }

    void loadClinicalAndVisits();
    return () => {
      cancelled = true;
    };
  }, [patient, clinic.id, permissions.canViewClinicalHistory, providers]);

  if (!patient) return null;

  const patientAppointments = appointments
    .filter((a) => a.patientId === patient.id)
    .sort((a, b) => `${b.date} ${b.timeSlot}`.localeCompare(`${a.date} ${a.timeSlot}`))
    .slice(0, 8);

  async function handleSaveClinical(e: React.FormEvent) {
    e.preventDefault();
    if (!patient || !permissions.canEditClinicalHistory) return;
    setSavingClinical(true);
    const path = `clinics/${clinic.id}/patients/${patient.id}/clinical/record`;
    try {
      await setDoc(
        doc(db, path),
        {
          allergies: clampStr(clinical.allergies, VALIDATION_LIMITS.ALLERGIES_MAX),
          chronicConditions: clampStr(clinical.chronicConditions, VALIDATION_LIMITS.CONDITIONS_MAX),
          currentMedications: clampStr(clinical.currentMedications, VALIDATION_LIMITS.MEDICATIONS_MAX),
          clinicalNotes: clampStr(clinical.clinicalNotes, VALIDATION_LIMITS.CLINICAL_NOTES_MAX),
          bp: clampStr(clinical.bp, 20),
          tempC: clampStr(clinical.tempC, 10),
          pulseBpm: clampStr(clinical.pulseBpm, 10),
          spo2: clampStr(clinical.spo2, 10),
          weightKg: clampStr(clinical.weightKg, 10),
          updatedByUid: currentUid,
          updatedByName: clampStr(currentUserName, VALIDATION_LIMITS.FULL_NAME_MAX),
          ...(hasClinicalDoc ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      setHasClinicalDoc(true);
      onNotifyToast('success', 'Clinical history and vitals updated.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      setSavingClinical(false);
    }
  }

  async function handleRecordVisitSummary(e: React.FormEvent) {
    e.preventDefault();
    if (!patient || !permissions.canManageVisitSummaries) return;
    if (!chiefComplaint.trim() || !visitNotes.trim()) {
      onNotifyToast('error', 'Enter both chief complaint and visit summary notes.');
      return;
    }

    const provider = providers.find((p) => p.id === visitProviderId) || providers[0];
    if (!provider) {
      onNotifyToast('error', 'No consulting doctor configured for this clinic.');
      return;
    }

    setSavingVisit(true);
    const visitId = generateId('vst');
    const path = `clinics/${clinic.id}/visits/${visitId}`;
    const vitalsParts = [
      clinical.bp ? `BP ${clinical.bp}` : '',
      clinical.pulseBpm ? `HR ${clinical.pulseBpm} bpm` : '',
      clinical.tempC ? `Temp ${clinical.tempC}°C` : '',
      clinical.spo2 ? `SpO2 ${clinical.spo2}` : '',
      clinical.weightKg ? `Wt ${clinical.weightKg} kg` : '',
    ].filter(Boolean);

    const payload = {
      patientId: patient.id,
      patientName: clampStr(patient.fullName, VALIDATION_LIMITS.FULL_NAME_MAX),
      providerId: provider.id,
      providerName: clampStr(provider.fullName, VALIDATION_LIMITS.FULL_NAME_MAX),
      visitDate: getTodayIsoDate(),
      chiefComplaint: clampStr(chiefComplaint, VALIDATION_LIMITS.REASON_MAX),
      vitalsSnapshot: clampStr(vitalsParts.join(' · '), 240),
      visitNotes: clampStr(visitNotes, VALIDATION_LIMITS.VISIT_NOTES_MAX),
      followUpInstructions: clampStr(followUpInstructions, VALIDATION_LIMITS.FOLLOW_UP_MAX),
      nextFollowUpDate: nextFollowUpDate || '',
      recordedByUid: currentUid,
      recordedByName: clampStr(currentUserName, VALIDATION_LIMITS.FULL_NAME_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, path), payload);
      setVisits((prev) => [{ id: visitId, ...payload }, ...prev]);
      setVisitNotes('');
      setFollowUpInstructions('');
      setNextFollowUpDate('');
      onNotifyToast('success', 'Patient visit summary saved.');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    } finally {
      setSavingVisit(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" role="dialog" aria-modal="true">
      <div className="w-full max-w-2xl bg-white h-full overflow-y-auto border-l border-slate-200 flex flex-col print-only-area">
        <header className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4 no-print">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-slate-900 truncate">{patient.fullName}</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {calculateAgeLabel(patient.dateOfBirth)} · {patient.gender.replace(/_/g, ' ')} · {patient.phone}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {permissions.canViewClinicalHistory && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Summary
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="p-2 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        <div className="p-6 space-y-8 flex-1">
          {/* Print-only header */}
          <div className="hidden print:block border-b border-slate-300 pb-4">
            <h1 className="text-xl font-bold">{clinic.name} — Patient Visit Summary</h1>
            <p className="text-sm text-slate-600 mt-1">
              {patient.fullName} · DOB {patient.dateOfBirth} · {patient.phone}
            </p>
          </div>

          {/* Operational Demographics */}
          <section>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Contact & Intake Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm border-t border-b border-slate-100 py-4">
              <div>
                <p className="text-xs text-slate-500">Preferred Channel</p>
                <p className="font-medium text-slate-900 capitalize mt-0.5">{patient.preferredChannel}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Date of Birth</p>
                <p className="font-medium text-slate-900 tabular-nums mt-0.5">{patient.dateOfBirth}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Emergency Contact</p>
                <p className="text-slate-700 mt-0.5">{patient.emergencyContact || 'Not listed'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Latest Intake Reason</p>
                <p className="text-slate-700 mt-0.5">{patient.reasonForVisit || '—'}</p>
              </div>
            </div>
          </section>

          {!permissions.canViewClinicalHistory ? (
            <section className="border border-slate-200 rounded-xl p-5 bg-slate-50">
              <div className="flex items-start gap-3">
                <Lock className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Clinical History Restricted
                  </p>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Patient allergies, vitals, medical history, and visit summary notes are visible only to assigned Doctors and Nurses.
                  </p>
                </div>
              </div>
            </section>
          ) : (
            <>
              {/* Vitals & Medical History */}
              <section>
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Vitals &amp; Visit Medical History
                </h3>
                {loadingClinical ? (
                  <div className="h-32 bg-slate-100 rounded-lg animate-pulse" />
                ) : (
                  <form onSubmit={handleSaveClinical} className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">BP (mmHg)</label>
                        <input
                          type="text"
                          placeholder="120/80"
                          maxLength={20}
                          value={clinical.bp}
                          onChange={(e) => setClinical({ ...clinical, bp: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Temp (°C)</label>
                        <input
                          type="text"
                          placeholder="36.7"
                          maxLength={10}
                          value={clinical.tempC}
                          onChange={(e) => setClinical({ ...clinical, tempC: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Pulse (bpm)</label>
                        <input
                          type="text"
                          placeholder="72"
                          maxLength={10}
                          value={clinical.pulseBpm}
                          onChange={(e) => setClinical({ ...clinical, pulseBpm: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">SpO2</label>
                        <input
                          type="text"
                          placeholder="99%"
                          maxLength={10}
                          value={clinical.spo2}
                          onChange={(e) => setClinical({ ...clinical, spo2: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Weight (kg)</label>
                        <input
                          type="text"
                          placeholder="65"
                          maxLength={10}
                          value={clinical.weightKg}
                          onChange={(e) => setClinical({ ...clinical, weightKg: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Allergies</label>
                        <input
                          type="text"
                          maxLength={VALIDATION_LIMITS.ALLERGIES_MAX}
                          value={clinical.allergies}
                          onChange={(e) => setClinical({ ...clinical, allergies: e.target.value })}
                          placeholder="e.g. Penicillin, None reported"
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Current Medications</label>
                        <input
                          type="text"
                          maxLength={VALIDATION_LIMITS.MEDICATIONS_MAX}
                          value={clinical.currentMedications}
                          onChange={(e) => setClinical({ ...clinical, currentMedications: e.target.value })}
                          placeholder="Active medications"
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Relevant Medical History</label>
                      <input
                        type="text"
                        maxLength={VALIDATION_LIMITS.CONDITIONS_MAX}
                        value={clinical.chronicConditions}
                        onChange={(e) => setClinical({ ...clinical, chronicConditions: e.target.value })}
                        placeholder="Known conditions or surgical history"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Intake &amp; Background Notes</label>
                      <textarea
                        rows={2}
                        maxLength={VALIDATION_LIMITS.CLINICAL_NOTES_MAX}
                        value={clinical.clinicalNotes}
                        onChange={(e) => setClinical({ ...clinical, clinicalNotes: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div className="flex justify-end no-print">
                      <button
                        type="submit"
                        disabled={savingClinical}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingClinical ? 'Saving...' : 'Save Vitals & History'}
                      </button>
                    </div>
                  </form>
                )}
              </section>

              {/* Record Visit Summary */}
              <section className="pt-4 border-t border-slate-200 no-print">
                <h3 className="text-sm font-semibold text-slate-900 mb-1">Record Visit Summary</h3>
                <p className="text-xs text-slate-500 mb-4">
                  Log visit observations and follow-up scheduling instructions for the clinic record.
                </p>

                <form onSubmit={handleRecordVisitSummary} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Consulting Doctor</label>
                      <select
                        value={visitProviderId}
                        onChange={(e) => setVisitProviderId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                      >
                        {providers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Next Follow-Up Date</label>
                      <input
                        type="date"
                        value={nextFollowUpDate}
                        onChange={(e) => setNextFollowUpDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Visit Reason / Chief Complaint</label>
                    <input
                      type="text"
                      required
                      maxLength={VALIDATION_LIMITS.REASON_MAX}
                      value={chiefComplaint}
                      onChange={(e) => setChiefComplaint(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Visit Summary Notes</label>
                    <textarea
                      rows={3}
                      required
                      maxLength={VALIDATION_LIMITS.VISIT_NOTES_MAX}
                      value={visitNotes}
                      onChange={(e) => setVisitNotes(e.target.value)}
                      placeholder="Document visit summary and operational observations..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Patient Follow-Up Instructions</label>
                    <textarea
                      rows={2}
                      maxLength={VALIDATION_LIMITS.FOLLOW_UP_MAX}
                      value={followUpInstructions}
                      onChange={(e) => setFollowUpInstructions(e.target.value)}
                      placeholder="Scheduling reminders or clinic follow-up instructions..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingVisit}
                      className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors disabled:opacity-50"
                    >
                      {savingVisit ? 'Recording...' : 'Save Visit Summary'}
                    </button>
                  </div>
                </form>
              </section>

              {/* Visit Summary History */}
              <section className="pt-4 border-t border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Previous Visit Summaries ({visits.length})
                </h3>
                {loadingVisits ? (
                  <div className="h-20 bg-slate-100 rounded-lg animate-pulse" />
                ) : visits.length === 0 ? (
                  <p className="text-sm text-slate-500">No visit summaries recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {visits.map((v) => (
                      <article key={v.id} className="py-4 space-y-1.5">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-medium text-slate-900 tabular-nums">{v.visitDate}</span>
                          <span>{v.providerName} · Recorded by {v.recordedByName}</span>
                        </div>
                        <p className="text-sm font-medium text-slate-900">{v.chiefComplaint}</p>
                        {v.vitalsSnapshot && (
                          <p className="text-xs font-mono text-slate-600 tabular-nums">{v.vitalsSnapshot}</p>
                        )}
                        <p className="text-sm text-slate-700 leading-relaxed">{v.visitNotes}</p>
                        {v.followUpInstructions && (
                          <p className="text-xs text-teal-800 pt-1">
                            Follow-up: {v.followUpInstructions}
                            {v.nextFollowUpDate ? ` (Next visit: ${v.nextFollowUpDate})` : ''}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {/* Recent Appointments */}
          <section className="pt-4 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Appointment History</h3>
            {patientAppointments.length === 0 ? (
              <p className="text-sm text-slate-500">No appointments booked for this patient.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-sm">
                {patientAppointments.map((apt) => (
                  <div key={apt.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-medium text-slate-900 tabular-nums">
                        {apt.date} · {formatTimeDisplay(apt.timeSlot)}
                      </p>
                      <p className="text-xs text-slate-500">{apt.providerName} · {apt.reason || apt.visitType}</p>
                    </div>
                    <span className="text-xs font-medium capitalize text-slate-700 whitespace-nowrap">
                      {apt.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

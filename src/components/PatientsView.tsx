import { useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { FileText, Search, Trash2, UserPlus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  calculateAgeLabel,
  clampStr,
  generateId,
  getTodayIsoDate,
  isValidEmail,
  isValidPhone,
  VALIDATION_LIMITS,
} from '../lib/validation';
import {
  Clinic,
  GenderOption,
  MessagingChannel,
  Patient,
  RolePermissions,
  StaffMember,
} from '../types/opd';
import { ConfirmDialog } from './ConfirmDialog';

interface PatientsViewProps {
  clinic: Clinic;
  patients: Patient[];
  staff: StaffMember[];
  loading: boolean;
  permissions: RolePermissions;
  currentUid: string;
  currentUserName: string;
  onOpenVisitSummary: (patient: Patient) => void;
  onNotifyToast: (tone: 'success' | 'warning' | 'error' | 'info', text: string) => void;
}

export function PatientsView({
  clinic,
  patients,
  staff,
  loading,
  permissions,
  currentUid,
  currentUserName,
  onOpenVisitSummary,
  onNotifyToast,
}: PatientsViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);

  // Patient form fields
  const [fullName, setFullName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('1990-01-01');
  const [gender, setGender] = useState<GenderOption>('female');
  const [phone, setPhone] = useState('');
  const [preferredChannel, setPreferredChannel] = useState<MessagingChannel>(clinic.defaultChannel);
  const [email, setEmail] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [reasonForVisit, setReasonForVisit] = useState('');

  // Optional initial medical history (doctors and nurses only)
  const [allergies, setAllergies] = useState('');
  const [chronicConditions, setChronicConditions] = useState('');
  const [currentMedications, setCurrentMedications] = useState('');

  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Patient | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = patients.filter((p) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      p.fullName.toLowerCase().includes(q) ||
      p.phone.toLowerCase().includes(q) ||
      p.reasonForVisit.toLowerCase().includes(q)
    );
  });

  function openCreateModal() {
    setEditingPatient(null);
    setFullName('');
    setDateOfBirth('1990-01-01');
    setGender('female');
    setPhone('');
    setPreferredChannel(clinic.defaultChannel);
    setEmail('');
    setEmergencyContact('');
    setReasonForVisit('');
    setAllergies('');
    setChronicConditions('');
    setCurrentMedications('');
    setShowModal(true);
  }

  function openEditModal(patient: Patient) {
    setEditingPatient(patient);
    setFullName(patient.fullName);
    setDateOfBirth(patient.dateOfBirth);
    setGender(patient.gender);
    setPhone(patient.phone);
    setPreferredChannel(patient.preferredChannel);
    setEmail(patient.email);
    setEmergencyContact(patient.emergencyContact);
    setReasonForVisit(patient.reasonForVisit);
    setAllergies('');
    setChronicConditions('');
    setCurrentMedications('');
    setShowModal(true);
  }

  async function handleSavePatient(e: React.FormEvent) {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      onNotifyToast('error', 'Patient full name is required.');
      return;
    }
    if (!VALIDATION_LIMITS.DATE_PATTERN.test(dateOfBirth)) {
      onNotifyToast('error', 'Enter a valid date of birth.');
      return;
    }
    if (!isValidPhone(phone)) {
      onNotifyToast('error', 'Enter a valid mobile/contact phone number.');
      return;
    }
    if (email.trim() && !isValidEmail(email)) {
      onNotifyToast('error', 'Enter a valid email address or leave blank.');
      return;
    }

    setSaving(true);
    const batch = writeBatch(db);
    const patientId = editingPatient ? editingPatient.id : generateId('pat');
    const patientRef = doc(db, 'clinics', clinic.id, 'patients', patientId);

    if (editingPatient) {
      batch.update(patientRef, {
        fullName: clampStr(fullName, VALIDATION_LIMITS.FULL_NAME_MAX),
        dateOfBirth,
        gender,
        phone: clampStr(phone, VALIDATION_LIMITS.PHONE_MAX),
        preferredChannel,
        email: clampStr(email, VALIDATION_LIMITS.EMAIL_MAX),
        emergencyContact: clampStr(emergencyContact, VALIDATION_LIMITS.EMERGENCY_CONTACT_MAX),
        reasonForVisit: clampStr(reasonForVisit, VALIDATION_LIMITS.REASON_MAX),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(patientRef, {
        fullName: clampStr(fullName, VALIDATION_LIMITS.FULL_NAME_MAX),
        dateOfBirth,
        gender,
        phone: clampStr(phone, VALIDATION_LIMITS.PHONE_MAX),
        preferredChannel,
        email: clampStr(email, VALIDATION_LIMITS.EMAIL_MAX),
        emergencyContact: clampStr(emergencyContact, VALIDATION_LIMITS.EMERGENCY_CONTACT_MAX),
        reasonForVisit: clampStr(reasonForVisit, VALIDATION_LIMITS.REASON_MAX),
        lastVisitDate: getTodayIsoDate(),
        createdByUid: currentUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (
        permissions.canEditClinicalHistory &&
        (allergies.trim() || chronicConditions.trim() || currentMedications.trim())
      ) {
        batch.set(doc(db, 'clinics', clinic.id, 'patients', patientId, 'clinical', 'record'), {
          allergies: clampStr(allergies, VALIDATION_LIMITS.ALLERGIES_MAX),
          chronicConditions: clampStr(chronicConditions, VALIDATION_LIMITS.CONDITIONS_MAX),
          currentMedications: clampStr(currentMedications, VALIDATION_LIMITS.MEDICATIONS_MAX),
          clinicalNotes: '',
          bp: '',
          tempC: '',
          pulseBpm: '',
          spo2: '',
          weightKg: '',
          updatedByUid: currentUid,
          updatedByName: clampStr(currentUserName, VALIDATION_LIMITS.FULL_NAME_MAX),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    try {
      await batch.commit();
      setShowModal(false);
      onNotifyToast('success', editingPatient ? 'Patient record updated.' : 'Patient registered successfully.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `clinics/${clinic.id}/patients/${patientId}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePatient() {
    if (!deleteTarget || !permissions.canDeleteRecords) return;
    setDeleting(true);
    const path = `clinics/${clinic.id}/patients/${deleteTarget.id}`;
    try {
      await deleteDoc(doc(db, path));
      setDeleteTarget(null);
      onNotifyToast('success', 'Patient record deleted.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Patients · {clinic.name}</h1>
          <p className="text-sm text-slate-600 mt-1">
            Staff assigned to this hospital or clinic can register patients here and update contact details.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 whitespace-nowrap shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          Register Patient
        </button>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              placeholder="Search by patient name, phone, or reason..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            Showing {filtered.length} of {patients.length} registered patients
          </p>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-11 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">
              {patients.length === 0 ? 'No patients registered yet' : 'No matching patients found'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {patients.length === 0
                ? 'Register your first patient to start booking appointments and issuing queue tickets.'
                : 'Try adjusting your search query.'}
            </p>
            {patients.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
              >
                Register First Patient
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Phone &amp; Channel</th>
                  <th className="py-3 px-4">Latest Visit Reason</th>
                  <th className="py-3 px-4">Registered By</th>
                  <th className="py-3 px-4">Last Visit</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((patient) => {
                  const registrar = staff.find((s) => s.uid === patient.createdByUid);
                  return (
                  <tr key={patient.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenVisitSummary(patient)}
                        className="font-medium text-slate-900 hover:text-teal-700 text-left"
                      >
                        {patient.fullName}
                      </button>
                      <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {calculateAgeLabel(patient.dateOfBirth)} · DOB {patient.dateOfBirth}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-slate-800 tabular-nums">{patient.phone}</p>
                      <p className="text-xs text-slate-500 capitalize mt-0.5">{patient.preferredChannel}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                      {patient.reasonForVisit || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {registrar ? `${registrar.fullName} (${registrar.role})` : 'Clinic Staff'}
                    </td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                      {patient.lastVisitDate || '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                      <button
                        type="button"
                        onClick={() => onOpenVisitSummary(patient)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        {permissions.canViewClinicalHistory ? 'Visit Summary' : 'Details'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(patient)}
                        className="text-xs font-medium text-slate-700 hover:text-slate-900"
                      >
                        Edit
                      </button>
                      {permissions.canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(patient)}
                          aria-label={`Delete ${patient.fullName}`}
                          className="inline-flex items-center text-xs font-medium text-red-700 hover:text-red-900"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-semibold text-slate-900">
              {editingPatient ? 'Edit Patient Details' : 'Register New Patient'}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Collect only information needed for clinic scheduling and outpatient care.
            </p>

            <form onSubmit={handleSavePatient} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    maxLength={VALIDATION_LIMITS.FULL_NAME_MAX}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Date of Birth</label>
                  <input
                    type="date"
                    required
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Gender</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as GenderOption)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                    <option value="prefer_not_to_say">Prefer not to say</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Mobile Phone</label>
                  <input
                    type="tel"
                    required
                    maxLength={VALIDATION_LIMITS.PHONE_MAX}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555-234-5678"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Preferred Alert Channel</label>
                  <select
                    value={preferredChannel}
                    onChange={(e) => setPreferredChannel(e.target.value as MessagingChannel)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="whatsapp">WhatsApp</option>
                    <option value="viber">Viber</option>
                    <option value="sms">SMS</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Email (Optional)</label>
                  <input
                    type="email"
                    maxLength={VALIDATION_LIMITS.EMAIL_MAX}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Emergency Contact</label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.EMERGENCY_CONTACT_MAX}
                    value={emergencyContact}
                    onChange={(e) => setEmergencyContact(e.target.value)}
                    placeholder="Name · Phone"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Reason for Visit</label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.REASON_MAX}
                    value={reasonForVisit}
                    onChange={(e) => setReasonForVisit(e.target.value)}
                    placeholder="Brief chief complaint or appointment purpose"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              {!editingPatient && permissions.canEditClinicalHistory && (
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <p className="text-xs font-medium text-slate-700">
                    Initial Medical History (Clinical Staff Only)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      maxLength={VALIDATION_LIMITS.ALLERGIES_MAX}
                      value={allergies}
                      onChange={(e) => setAllergies(e.target.value)}
                      placeholder="Known allergies"
                      className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <input
                      type="text"
                      maxLength={VALIDATION_LIMITS.MEDICATIONS_MAX}
                      value={currentMedications}
                      onChange={(e) => setCurrentMedications(e.target.value)}
                      placeholder="Current medications"
                      className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.CONDITIONS_MAX}
                    value={chronicConditions}
                    onChange={(e) => setChronicConditions(e.target.value)}
                    placeholder="Relevant chronic conditions or prior history"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              )}

              <div className="pt-3 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingPatient ? 'Save Changes' : 'Register Patient'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Patient Record"
        description={`Delete ${deleteTarget?.fullName || 'this patient'} from ${clinic.name}? This action cannot be undone.`}
        confirmLabel="Delete Patient"
        busy={deleting}
        onConfirm={handleDeletePatient}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

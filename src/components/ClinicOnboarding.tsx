import { useState } from 'react';
import { User } from 'firebase/auth';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Building2, Check, LogOut, UserCheck } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { createClinicWithOwner } from '../lib/clinicSetup';
import { clampStr, isValidPhone, VALIDATION_LIMITS } from '../lib/validation';
import { StaffInvite } from '../types/opd';

interface ClinicOnboardingProps {
  user: User;
  pendingInvites: StaffInvite[];
  onComplete: (clinicId: string) => void;
  onSignOut: () => void;
}

export function ClinicOnboarding({
  user,
  pendingInvites,
  onComplete,
  onSignOut,
}: ClinicOnboardingProps) {
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [workingDays, setWorkingDays] = useState('Mon – Sat');
  const [openTime, setOpenTime] = useState('09:00');
  const [closeTime, setCloseTime] = useState('17:00');
  const [slotDurationMinutes, setSlotDurationMinutes] = useState(20);
  const [submitting, setSubmitting] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleAcceptInvite(invite: StaffInvite) {
    if (!user.email) return;
    setErrorMsg('');
    setAcceptingId(invite.id);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'clinics', invite.clinicId, 'staff', user.uid), {
        uid: user.uid,
        fullName: clampStr(user.displayName || invite.fullName, VALIDATION_LIMITS.FULL_NAME_MAX),
        email: clampStr(user.email.toLowerCase(), VALIDATION_LIMITS.EMAIL_MAX),
        role: invite.role,
        title: clampStr(invite.title || invite.role, VALIDATION_LIMITS.TITLE_MAX),
        status: 'active',
        inviteId: invite.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', user.uid, 'clinicAccess', invite.clinicId), {
        clinicId: invite.clinicId,
        clinicName: clampStr(invite.clinicName, VALIDATION_LIMITS.CLINIC_NAME_MAX),
        role: invite.role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'invites', invite.id), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      onComplete(invite.clinicId);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, `invites/${invite.id}`);
      } catch (wrapped) {
        setErrorMsg(wrapped instanceof Error ? wrapped.message : 'Unable to accept invitation.');
      }
    } finally {
      setAcceptingId(null);
    }
  }

  async function handleCreateClinic(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    if (name.trim().length < 2) {
      setErrorMsg('Please enter a hospital or clinic name (at least 2 characters).');
      return;
    }
    if (specialty.trim().length < 2) {
      setErrorMsg('Please enter the primary specialty or department.');
      return;
    }
    if (!isValidPhone(phone)) {
      setErrorMsg('Please enter a valid clinic phone number.');
      return;
    }
    if (openTime >= closeTime) {
      setErrorMsg('Closing time must be later than opening time.');
      return;
    }

    setSubmitting(true);
    try {
      const clinicId = await createClinicWithOwner({
        name,
        specialty,
        address: address || 'Main Outpatient Wing',
        phone,
        slotDurationMinutes,
        workingDays,
        openTime,
        closeTime,
        ownerUid: user.uid,
        ownerName: user.displayName || user.email?.split('@')[0] || 'Doctor',
        ownerEmail: user.email || '',
      });
      onComplete(clinicId);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Failed to create clinic.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-6">
          <span className="text-lg font-semibold text-slate-900 whitespace-nowrap shrink-0">
            Meridian OPD
          </span>
          <div className="flex items-center gap-4 shrink-0">
            <span className="text-sm text-slate-600 hidden sm:inline truncate max-w-[220px]">
              {user.email}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10 space-y-8">
        {pendingInvites.length > 0 && (
          <section className="bg-white border border-teal-200 rounded-xl p-6">
            <div className="flex items-center gap-2.5 mb-4">
              <UserCheck className="w-5 h-5 text-teal-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Pending Clinic Invitations
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {pendingInvites.map((invite) => (
                <div
                  key={invite.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{invite.clinicName}</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Role: <span className="capitalize font-medium">{invite.role}</span>
                      {invite.title ? ` · ${invite.title}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={acceptingId === invite.id}
                    onClick={() => handleAcceptInvite(invite)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    {acceptingId === invite.id ? 'Joining...' : 'Accept & Join Clinic'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-slate-900">
                Set up your first hospital or outpatient clinic
              </h1>
              <p className="text-sm text-slate-600">
                As the clinic creator, you start with Doctor permissions and can invite nurses and receptionists anytime.
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="mt-5 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleCreateClinic} className="mt-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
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
                  placeholder="e.g. City General Hospital — OPD"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Specialty / Department
                </label>
                <input
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.CLINIC_SPECIALTY_MAX}
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  placeholder="e.g. General & Orthopedic OPD"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Clinic Phone
                </label>
                <input
                  type="tel"
                  required
                  maxLength={VALIDATION_LIMITS.CLINIC_PHONE_MAX}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 555-010-2000"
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
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Address
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.CLINIC_ADDRESS_MAX}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Hospital wing, street address & suite"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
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
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Closing Time
                </label>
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
                  Appointment Slot Duration
                </label>
                <select
                  value={slotDurationMinutes}
                  onChange={(e) => setSlotDurationMinutes(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value={15}>15 minutes</option>
                  <option value={20}>20 minutes</option>
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                </select>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {submitting ? 'Creating Clinic...' : 'Launch Clinic Workspace'}
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}

import { useState } from 'react';
import { createClinicWithOwner } from '../lib/clinicSetup';
import { isValidPhone } from '../lib/validation';

interface CreateClinicModalProps {
  open: boolean;
  userUid: string;
  userName: string;
  userEmail: string;
  onClose: () => void;
  onCreated: (clinicId: string) => void;
  onNotifyToast: (tone: 'success' | 'warning' | 'error' | 'info', text: string) => void;
}

export function CreateClinicModal({
  open,
  userUid,
  userName,
  userEmail,
  onClose,
  onCreated,
  onNotifyToast,
}: CreateClinicModalProps) {
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('Outpatient Care');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [workingDays, setWorkingDays] = useState('Mon – Sat');
  const [openTime, setOpenTime] = useState('09:00');
  const [closeTime, setCloseTime] = useState('17:00');
  const [slotDurationMinutes, setSlotDurationMinutes] = useState(20);
  const [creating, setCreating] = useState(false);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      onNotifyToast('error', 'Enter a hospital or clinic name (at least 2 characters).');
      return;
    }
    if (!isValidPhone(phone)) {
      onNotifyToast('error', 'Provide a valid hospital or clinic phone number.');
      return;
    }
    if (openTime >= closeTime) {
      onNotifyToast('error', 'Closing time must be later than opening time.');
      return;
    }

    setCreating(true);
    try {
      const createdId = await createClinicWithOwner({
        name,
        specialty,
        address: address || 'Main Outpatient Wing',
        phone,
        slotDurationMinutes,
        workingDays,
        openTime,
        closeTime,
        ownerUid: userUid,
        ownerName: userName,
        ownerEmail: userEmail,
      });
      setName('');
      setAddress('');
      setPhone('');
      onCreated(createdId);
      onNotifyToast('success', 'Hospital / clinic added to your OPD workspace.');
    } catch (error) {
      onNotifyToast(
        'error',
        error instanceof Error ? error.message : 'Unable to create hospital or clinic.',
      );
    } finally {
      setCreating(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 max-h-[90vh] overflow-y-auto">
        <h3 className="text-lg font-semibold text-slate-900">Add Hospital or Clinic</h3>
        <p className="text-sm text-slate-600 mt-1">
          Set up a hospital or outpatient clinic so its assigned staff can register patients, book schedules, and manage the live queue.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Hospital / Clinic Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. St. Jude General Hospital — Ortho OPD"
              className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Department / Specialty
              </label>
              <input
                type="text"
                required
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 555-019-2800"
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Address</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Hospital wing, street address & suite"
              className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Working Days</label>
              <input
                type="text"
                required
                value={workingDays}
                onChange={(e) => setWorkingDays(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Opens</label>
              <input
                type="time"
                required
                value={openTime}
                onChange={(e) => setOpenTime(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Closes</label>
              <input
                type="time"
                required
                value={closeTime}
                onChange={(e) => setCloseTime(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Slot Duration
            </label>
            <select
              value={slotDurationMinutes}
              onChange={(e) => setSlotDurationMinutes(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value={15}>15 minutes</option>
              <option value={20}>20 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={45}>45 minutes</option>
            </select>
          </div>

          <div className="pt-3 flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create Hospital / Clinic'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

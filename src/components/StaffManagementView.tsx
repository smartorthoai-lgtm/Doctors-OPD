import { useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Check, Copy, MailPlus, Pencil, Shield, UserMinus, Users, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, generateId, isValidEmail, VALIDATION_LIMITS } from '../lib/validation';
import { Clinic, RolePermissions, StaffInvite, StaffMember, StaffRole } from '../types/opd';
import { ConfirmDialog } from './ConfirmDialog';

interface StaffManagementViewProps {
  clinic: Clinic;
  staff: StaffMember[];
  invites: StaffInvite[];
  permissions: RolePermissions;
  currentUid: string;
  embedded?: boolean;
  onNotifyToast: (tone: 'success' | 'warning' | 'error' | 'info', text: string) => void;
}

export function StaffManagementView({
  clinic,
  staff,
  invites,
  permissions,
  currentUid,
  embedded = false,
  onNotifyToast,
}: StaffManagementViewProps) {
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<StaffRole>('nurse');
  const [inviteTitle, setInviteTitle] = useState('Registered Nurse');
  const [sendingInvite, setSendingInvite] = useState(false);

  const [editingStaffUid, setEditingStaffUid] = useState<string | null>(null);
  const [editStaffTitle, setEditStaffTitle] = useState('');
  const [savingStaffEdit, setSavingStaffEdit] = useState(false);

  const [removeStaffTarget, setRemoveStaffTarget] = useState<StaffMember | null>(null);
  const [revokeInviteTarget, setRevokeInviteTarget] = useState<StaffInvite | null>(null);
  const [busy, setBusy] = useState(false);

  if (!permissions.canManageStaff) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="text-base font-semibold text-slate-900">Restricted Access</h2>
        <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto">
          Staff roster management and role invitations are restricted to assigned clinic Doctors.
        </p>
      </div>
    );
  }

  async function handleSendInvite(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (inviteName.trim().length < 2) {
      onNotifyToast('error', 'Enter the staff member full name.');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      onNotifyToast('error', 'Enter a valid Google-linked email address.');
      return;
    }

    setSendingInvite(true);
    const inviteId = generateId('inv');
    const path = `invites/${inviteId}`;
    try {
      await setDoc(doc(collection(db, 'invites'), inviteId), {
        clinicId: clinic.id,
        clinicName: clampStr(clinic.name, VALIDATION_LIMITS.CLINIC_NAME_MAX),
        email: cleanEmail,
        fullName: clampStr(inviteName, VALIDATION_LIMITS.FULL_NAME_MAX),
        role: inviteRole,
        title: clampStr(inviteTitle || inviteRole, VALIDATION_LIMITS.TITLE_MAX),
        invitedByUid: currentUid,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setInviteName('');
      setInviteEmail('');
      setInviteRole('nurse');
      setInviteTitle('Registered Nurse');
      onNotifyToast(
        'success',
        `Invitation created for ${cleanEmail}. They can sign in with Google to join immediately.`,
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    } finally {
      setSendingInvite(false);
    }
  }

  async function handleChangeRole(member: StaffMember, nextRole: StaffRole) {
    if (member.uid === currentUid) {
      onNotifyToast('warning', 'You cannot change your own clinic role.');
      return;
    }
    const path = `clinics/${clinic.id}/staff/${member.uid}`;
    try {
      await updateDoc(doc(db, path), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      onNotifyToast('success', `Updated ${member.fullName} to ${nextRole}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async function handleToggleStaffStatus(member: StaffMember) {
    if (member.uid === currentUid) {
      onNotifyToast('warning', 'You cannot disable your own active clinic session.');
      return;
    }
    const nextStatus = member.status === 'active' ? 'disabled' : 'active';
    const path = `clinics/${clinic.id}/staff/${member.uid}`;
    try {
      await updateDoc(doc(db, path), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      onNotifyToast(
        'info',
        `${member.fullName} marked ${nextStatus === 'active' ? 'active' : 'suspended'}.`,
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async function handleSaveStaffTitle(member: StaffMember) {
    setSavingStaffEdit(true);
    const path = `clinics/${clinic.id}/staff/${member.uid}`;
    try {
      await updateDoc(doc(db, path), {
        title: clampStr(editStaffTitle, VALIDATION_LIMITS.TITLE_MAX),
        updatedAt: serverTimestamp(),
      });
      setEditingStaffUid(null);
      onNotifyToast('success', `Updated title for ${member.fullName}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      setSavingStaffEdit(false);
    }
  }

  async function handleRemoveStaff() {
    if (!removeStaffTarget) return;
    setBusy(true);
    const path = `clinics/${clinic.id}/staff/${removeStaffTarget.uid}`;
    try {
      await deleteDoc(doc(db, path));
      setRemoveStaffTarget(null);
      onNotifyToast('success', 'Staff member access revoked.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeInvite() {
    if (!revokeInviteTarget) return;
    setBusy(true);
    const path = `invites/${revokeInviteTarget.id}`;
    try {
      await updateDoc(doc(db, path), {
        status: 'revoked',
        updatedAt: serverTimestamp(),
      });
      setRevokeInviteTarget(null);
      onNotifyToast('info', 'Pending invitation revoked.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      setBusy(false);
    }
  }

  function handleCopyInviteLink(invite: StaffInvite) {
    const note = `You are invited to join ${clinic.name} on Meridian OPD as a ${invite.role}. Sign in at ${window.location.origin} using ${invite.email}.`;
    navigator.clipboard.writeText(note).then(
      () => onNotifyToast('success', 'Invitation instructions copied to clipboard.'),
      () => onNotifyToast('warning', 'Copy failed; share the clinic URL manually.'),
    );
  }

  const pendingInvites = invites.filter((i) => i.status === 'pending');

  return (
    <div className={embedded ? 'space-y-6' : 'space-y-8'}>
      {!embedded && (
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Staff &amp; Role Access</h1>
          <p className="text-sm text-slate-600 mt-1">
            Invite nurses, receptionists, and partner doctors by Google email and enforce least-privilege access.
          </p>
        </div>
      )}

      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-2.5 mb-1.5">
          <MailPlus className="w-4 h-4 text-teal-700" />
          <h2 className="text-base font-semibold text-slate-900">
            Invite Staff to {clinic.name}
          </h2>
        </div>
        <p className="text-xs text-slate-500 mb-4">
          Staff added here will sign in with Google and immediately see {clinic.name} to register patients, book appointments, and manage the live queue.
        </p>

        <form onSubmit={handleSendInvite} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            required
            placeholder="Full Name"
            maxLength={VALIDATION_LIMITS.FULL_NAME_MAX}
            value={inviteName}
            onChange={(e) => setInviteName(e.target.value)}
            className="px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <input
            type="email"
            required
            placeholder="staff@clinic.org"
            maxLength={VALIDATION_LIMITS.EMAIL_MAX}
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            className="px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <select
            value={inviteRole}
            onChange={(e) => {
              const role = e.target.value as StaffRole;
              setInviteRole(role);
              if (role === 'nurse') setInviteTitle('Registered Nurse');
              else if (role === 'receptionist') setInviteTitle('Front Desk Receptionist');
              else setInviteTitle('Attending Physician');
            }}
            className="px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            <option value="nurse">Nurse</option>
            <option value="receptionist">Receptionist</option>
            <option value="doctor">Doctor</option>
          </select>
          <input
            type="text"
            placeholder="Title / Shift"
            maxLength={VALIDATION_LIMITS.TITLE_MAX}
            value={inviteTitle}
            onChange={(e) => setInviteTitle(e.target.value)}
            className="px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="submit"
            disabled={sendingInvite}
            className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {sendingInvite ? 'Inviting...' : 'Send Invite'}
          </button>
        </form>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <Users className="w-4 h-4 text-teal-700" />
          <h2 className="text-base font-semibold text-slate-900">
            Clinic Team ({staff.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 pr-4">Staff Member</th>
                <th className="py-2.5 pr-4">Email</th>
                <th className="py-2.5 pr-4">Title / Shift</th>
                <th className="py-2.5 pr-4">Role</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {staff.map((member) => {
                const isSelf = member.uid === currentUid;
                const isEditing = editingStaffUid === member.uid;
                return (
                  <tr key={member.uid} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-4 font-medium text-slate-900">
                      {member.fullName}
                      {isSelf && (
                        <span className="ml-2 text-xs text-slate-500 font-normal">· You</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-slate-600">{member.email}</td>
                    <td className="py-3 pr-4 text-slate-600">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            maxLength={VALIDATION_LIMITS.TITLE_MAX}
                            value={editStaffTitle}
                            onChange={(e) => setEditStaffTitle(e.target.value)}
                            className="px-2.5 py-1 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 w-40"
                          />
                          <button
                            type="button"
                            disabled={savingStaffEdit}
                            onClick={() => handleSaveStaffTitle(member)}
                            aria-label="Save title"
                            className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingStaffUid(null)}
                            aria-label="Cancel edit"
                            className="p-1 text-slate-500 hover:bg-slate-100 rounded"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span>{member.title || '—'}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStaffUid(member.uid);
                              setEditStaffTitle(member.title || '');
                            }}
                            aria-label={`Edit title for ${member.fullName}`}
                            className="text-slate-400 hover:text-teal-700"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      {isSelf ? (
                        <span className="capitalize font-medium text-teal-800">{member.role}</span>
                      ) : (
                        <select
                          value={member.role}
                          onChange={(e) => handleChangeRole(member, e.target.value as StaffRole)}
                          className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                        >
                          <option value="doctor">Doctor</option>
                          <option value="nurse">Nurse</option>
                          <option value="receptionist">Receptionist</option>
                        </select>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={
                          member.status === 'active'
                            ? 'text-xs font-medium text-emerald-700'
                            : 'text-xs font-medium text-amber-700'
                        }
                      >
                        {member.status === 'active' ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {!isSelf && (
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleToggleStaffStatus(member)}
                            className="text-xs font-medium text-slate-700 hover:text-slate-900"
                          >
                            {member.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRemoveStaffTarget(member)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-900"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                            Remove
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {pendingInvites.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-4">
            Pending Invitations ({pendingInvites.length})
          </h2>
          <div className="divide-y divide-slate-100">
            {pendingInvites.map((inv) => (
              <div
                key={inv.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-medium text-slate-900">{inv.fullName}</p>
                  <p className="text-xs text-slate-600">
                    {inv.email} · <span className="capitalize">{inv.role}</span> · {inv.title}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyInviteLink(inv)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy Instructions
                  </button>
                  <button
                    type="button"
                    onClick={() => setRevokeInviteTarget(inv)}
                    className="text-xs font-medium text-red-700 hover:text-red-900 whitespace-nowrap shrink-0"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <Shield className="w-4 h-4 text-teal-700" />
          <h2 className="text-base font-semibold text-slate-900">Role Permissions Matrix</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 pr-4">Capability</th>
                <th className="py-2.5 pr-4">Doctor</th>
                <th className="py-2.5 pr-4">Nurse</th>
                <th className="py-2.5">Receptionist</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              <tr>
                <td className="py-2.5 pr-4">Clinic settings, working hours &amp; staff invites</td>
                <td className="py-2.5 pr-4 text-emerald-700 font-medium">Full access</td>
                <td className="py-2.5 pr-4 text-slate-400">Restricted</td>
                <td className="py-2.5 text-slate-400">Restricted</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">Patient medical history, vitals &amp; visit summaries</td>
                <td className="py-2.5 pr-4 text-emerald-700 font-medium">Read &amp; write</td>
                <td className="py-2.5 pr-4 text-emerald-700 font-medium">Read &amp; write</td>
                <td className="py-2.5 text-slate-400">Hidden</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">Patient registration &amp; contact details</td>
                <td className="py-2.5 pr-4 text-emerald-700 font-medium">Full access</td>
                <td className="py-2.5 pr-4 text-emerald-700 font-medium">Add &amp; edit</td>
                <td className="py-2.5 text-emerald-700 font-medium">Add &amp; edit</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">Appointments, walk-in queue &amp; WhatsApp/Viber alerts</td>
                <td className="py-2.5 pr-4 text-emerald-700 font-medium">Full access</td>
                <td className="py-2.5 pr-4 text-emerald-700 font-medium">Manage active</td>
                <td className="py-2.5 text-emerald-700 font-medium">Manage active</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(removeStaffTarget)}
        title="Revoke Staff Access"
        description={`Remove ${removeStaffTarget?.fullName || 'this staff member'} from ${clinic.name}? They will immediately lose access to clinic schedules and patient records.`}
        confirmLabel="Revoke Access"
        busy={busy}
        onConfirm={handleRemoveStaff}
        onCancel={() => setRemoveStaffTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(revokeInviteTarget)}
        title="Revoke Pending Invitation"
        description={`Cancel the invitation sent to ${revokeInviteTarget?.email || ''}?`}
        confirmLabel="Revoke Invite"
        busy={busy}
        onConfirm={handleRevokeInvite}
        onCancel={() => setRevokeInviteTarget(null)}
      />
    </div>
  );
}

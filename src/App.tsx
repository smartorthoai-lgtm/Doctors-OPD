import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CalendarDays,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Settings,
  ShieldAlert,
  UserRound,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import { isDemoPatientRecord } from './lib/clinicSetup';
import { clampStr, generateId, getTodayIsoDate, VALIDATION_LIMITS } from './lib/validation';
import {
  AppSection,
  Appointment,
  Clinic,
  ClinicAccess,
  NotificationLog,
  Patient,
  Provider,
  QueueEntry,
  ROLE_PERMISSIONS,
  SettingsTab,
  StaffInvite,
  StaffMember,
  StaffRole,
} from './types/opd';
import { AuthGate } from './components/AuthGate';
import { ClinicOnboarding } from './components/ClinicOnboarding';
import { ClinicSettingsView } from './components/ClinicSettingsView';
import { CreateClinicModal } from './components/CreateClinicModal';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NotificationsView } from './components/NotificationsView';
import { PatientsView } from './components/PatientsView';
import { QueueView } from './components/QueueView';
import { ToastBanner, ToastMessage } from './components/ToastBanner';
import { VisitSummaryDrawer } from './components/VisitSummaryDrawer';
import { AppointmentsView } from './components/AppointmentsView';

function OPDWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [loadingClinics, setLoadingClinics] = useState(true);
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [clinicRoles, setClinicRoles] = useState<Record<string, StaffRole>>({});
  const [activeClinicId, setActiveClinicId] = useState<string | null>(null);
  const [pendingInvites, setPendingInvites] = useState<StaffInvite[]>([]);

  // Doctor-only UI preview role switcher (lets doctors verify Nurse/Receptionist permissions safely)
  const [previewRole, setPreviewRole] = useState<StaffRole | null>(null);

  // Active clinic data
  const [loadingData, setLoadingData] = useState(false);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [clinicInvites, setClinicInvites] = useState<StaffInvite[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [queueEntries, setQueueEntries] = useState<QueueEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);

  // Navigation & UI
  const [section, setSection] = useState<AppSection>('dashboard');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('clinics');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showCreateClinicModal, setShowCreateClinicModal] = useState(false);
  const [visitSummaryPatient, setVisitSummaryPatient] = useState<Patient | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const handleNavigate = useCallback((nextSection: AppSection) => {
    if (nextSection === 'staff') {
      setSettingsTab('staff');
      setSection('clinic_settings');
    } else {
      setSection(nextSection);
    }
  }, []);

  const notifyToast = useCallback(
    (tone: ToastMessage['tone'], text: string) => {
      const id = generateId('tst');
      setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  // Auth Readiness Gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && nextUser.email) {
        const userRef = doc(db, 'users', nextUser.uid);
        try {
          const snap = await getDoc(userRef);
          if (!snap.exists()) {
            await setDoc(userRef, {
              uid: nextUser.uid,
              displayName: clampStr(
                nextUser.displayName || nextUser.email.split('@')[0] || 'Clinic Staff',
                VALIDATION_LIMITS.FULL_NAME_MAX,
              ),
              email: clampStr(nextUser.email.toLowerCase(), VALIDATION_LIMITS.EMAIL_MAX),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          console.error('Unable to sync user profile:', err);
        }
      }
    });
    return unsub;
  }, []);

  const loadUserClinicsAndInvites = useCallback(
    async (preferredClinicId?: string) => {
      if (!authReady || !user) return;
      setLoadingClinics(true);

      try {
        // 1. Check pending email invites
        if (user.email) {
          const invQ = query(
            collection(db, 'invites'),
            where('email', '==', user.email.toLowerCase()),
            where('status', '==', 'pending'),
            limit(10),
          );
          const invSnap = await getDocs(invQ);
          setPendingInvites(
            invSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<StaffInvite, 'id'>),
            })),
          );
        }

        // 2. Load user's clinicAccess index
        const accessQ = query(
          collection(db, 'users', user.uid, 'clinicAccess'),
          limit(20),
        );
        const accessSnap = await getDocs(accessQ);
        const accessList = accessSnap.docs.map((d) => d.data() as ClinicAccess);

        // Fallback: also query owned clinics directly in case access index is empty
        const ownedQ = query(
          collection(db, 'clinics'),
          where('ownerId', '==', user.uid),
          limit(20),
        );
        const ownedSnap = await getDocs(ownedQ);

        const clinicMap = new Map<string, Clinic>();
        const roleMap: Record<string, StaffRole> = {};

        ownedSnap.docs.forEach((d) => {
          clinicMap.set(d.id, { id: d.id, ...(d.data() as Omit<Clinic, 'id'>) });
          roleMap[d.id] = 'doctor';
        });

        await Promise.all(
          accessList.map(async (acc) => {
            roleMap[acc.clinicId] = acc.role;
            if (!clinicMap.has(acc.clinicId)) {
              try {
                const cSnap = await getDoc(doc(db, 'clinics', acc.clinicId));
                if (cSnap.exists()) {
                  clinicMap.set(cSnap.id, {
                    id: cSnap.id,
                    ...(cSnap.data() as Omit<Clinic, 'id'>),
                  });
                }
              } catch {
                // Clinic may have been deleted or access revoked
              }
            }
          }),
        );

        const loadedClinics = Array.from(clinicMap.values());
        setClinics(loadedClinics);
        setClinicRoles(roleMap);

        if (preferredClinicId && clinicMap.has(preferredClinicId)) {
          setActiveClinicId(preferredClinicId);
        } else if (activeClinicId && clinicMap.has(activeClinicId)) {
          // Keep current clinic selected
        } else {
          setActiveClinicId(loadedClinics[0]?.id || null);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/clinicAccess`);
      } finally {
        setLoadingClinics(false);
      }
    },
    [authReady, user, activeClinicId],
  );

  useEffect(() => {
    if (!authReady || !user) {
      setClinics([]);
      setActiveClinicId(null);
      setLoadingClinics(false);
      return;
    }
    void loadUserClinicsAndInvites();
  }, [authReady, user, loadUserClinicsAndInvites]);

  const activeClinic = useMemo(
    () => clinics.find((c) => c.id === activeClinicId) || null,
    [clinics, activeClinicId],
  );

  // Derive real role from live staff doc if loaded, else clinicRoles map
  const realRole: StaffRole = useMemo(() => {
    if (!user || !activeClinicId) return 'receptionist';
    const myStaffDoc = staff.find((s) => s.uid === user.uid);
    if (myStaffDoc) return myStaffDoc.role;
    return clinicRoles[activeClinicId] || 'receptionist';
  }, [user, activeClinicId, staff, clinicRoles]);

  const effectiveRole: StaffRole =
    realRole === 'doctor' && previewRole ? previewRole : realRole;
  const permissions = ROLE_PERMISSIONS[effectiveRole];

  // Reset restricted sections if switching into Nurse/Receptionist role
  useEffect(() => {
    if (section === 'clinic_settings' && !permissions.canManageClinicSettings) {
      setSection('dashboard');
    } else if (section === 'staff' && !permissions.canManageStaff) {
      setSection('dashboard');
    }
  }, [section, permissions.canManageClinicSettings, permissions.canManageStaff]);

  // Real-time clinic listeners (strictly gated on authReady && user && activeClinicId)
  useEffect(() => {
    if (!authReady || !user || !activeClinicId) return;
    setLoadingData(true);

    const base = `clinics/${activeClinicId}`;
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, `${base}/staff`), limit(50)),
        (snap) => {
          setStaff(snap.docs.map((d) => d.data() as StaffMember));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `${base}/staff`),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `${base}/providers`), limit(30)),
        (snap) => {
          setProviders(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Provider, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `${base}/providers`),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `${base}/patients`), orderBy('fullName'), limit(150)),
        (snap) => {
          setPatients(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Patient, 'id'>) })),
          );
          setLoadingData(false);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `${base}/patients`),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `${base}/appointments`), limit(150)),
        (snap) => {
          setAppointments(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `${base}/appointments`),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `${base}/queue`), limit(100)),
        (snap) => {
          setQueueEntries(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QueueEntry, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `${base}/queue`),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `${base}/notifications`), orderBy('createdAt', 'desc'), limit(80)),
        (snap) => {
          setNotifications(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationLog, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `${base}/notifications`),
      ),
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, activeClinicId]);

  // Listen to clinic invitations if user is a Doctor
  useEffect(() => {
    if (!authReady || !user || !activeClinicId || realRole !== 'doctor') {
      setClinicInvites([]);
      return;
    }
    const invQ = query(
      collection(db, 'invites'),
      where('clinicId', '==', activeClinicId),
      limit(40),
    );
    return onSnapshot(
      invQ,
      (snap) => {
        setClinicInvites(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StaffInvite, 'id'>) })),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'invites'),
    );
  }, [authReady, user, activeClinicId, realRole]);

  async function handleAcceptPendingInviteInline(invite: StaffInvite) {
    if (!user || !user.email) return;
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
      notifyToast('success', `Joined ${invite.clinicName} as ${invite.role}.`);
      await loadUserClinicsAndInvites(invite.clinicId);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `invites/${invite.id}`);
    }
  }

  async function handleSignOut() {
    setPreviewRole(null);
    await signOut(auth);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Verifying clinic session...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  if (loadingClinics) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Loading clinic workspace...</div>
      </div>
    );
  }

  if (!activeClinic) {
    return (
      <ClinicOnboarding
        user={user}
        pendingInvites={pendingInvites}
        onComplete={(newId) => {
          void loadUserClinicsAndInvites(newId);
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  const navItems: Array<{
    id: AppSection;
    label: string;
    icon: typeof LayoutDashboard;
    visible: boolean;
  }> = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, visible: true },
    { id: 'queue', label: 'Live Queue', icon: ListOrdered, visible: true },
    { id: 'appointments', label: 'Appointments', icon: CalendarDays, visible: true },
    { id: 'patients', label: 'Patients', icon: UserRound, visible: true },
    { id: 'notifications', label: 'Messages', icon: MessageSquare, visible: true },
    {
      id: 'clinic_settings',
      label: 'Settings',
      icon: Settings,
      visible: permissions.canManageClinicSettings,
    },
  ];

  const userDisplayName = user.displayName || user.email?.split('@')[0] || 'Staff';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 shrink-0 no-print">
        <div className="px-6 py-5 border-b border-slate-100">
          <span className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap">
            Meridian OPD
          </span>
          <p className="text-xs text-slate-500 mt-0.5 truncate">{activeClinic.name}</p>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-teal-50 text-teal-800'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3">
          {realRole === 'doctor' && (
            <div>
              <label className="block text-xs text-slate-500 mb-1">Preview Role View</label>
              <select
                value={previewRole || 'doctor'}
                onChange={(e) => {
                  const val = e.target.value as StaffRole;
                  setPreviewRole(val === 'doctor' ? null : val);
                }}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="doctor">Doctor (Full Access)</option>
                <option value="nurse">Nurse View</option>
                <option value="receptionist">Receptionist View</option>
              </select>
            </div>
          )}

          <div className="text-xs text-slate-600">
            <p className="font-medium text-slate-900 truncate">{userDisplayName}</p>
            <p className="capitalize text-slate-500 mt-0.5">
              {effectiveRole}
              {previewRole ? ' (preview)' : ''}
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-full bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <span className="text-base font-semibold text-slate-900">Meridian OPD</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav className="flex-1 p-4 space-y-1">
              {navItems
                .filter((item) => item.visible)
                .map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSection(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-teal-50 text-teal-800'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </nav>

            {realRole === 'doctor' && (
              <div className="p-4 border-t border-slate-100">
                <label className="block text-xs text-slate-500 mb-1">Preview Role View</label>
                <select
                  value={previewRole || 'doctor'}
                  onChange={(e) => {
                    const val = e.target.value as StaffRole;
                    setPreviewRole(val === 'doctor' ? null : val);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="doctor">Doctor (Full Access)</option>
                  <option value="nurse">Nurse View</option>
                  <option value="receptionist">Receptionist View</option>
                </select>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
            >
              <Menu className="w-4 h-4" />
            </button>

            {clinics.length > 1 ? (
              <select
                value={activeClinic.id}
                onChange={(e) => setActiveClinicId(e.target.value)}
                aria-label="Select hospital or clinic"
                className="px-3 py-1.5 text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 max-w-[240px] truncate"
              >
                {clinics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm font-medium text-slate-900 truncate">
                {activeClinic.name}
              </span>
            )}

            {realRole === 'doctor' && (
              <button
                type="button"
                onClick={() => setShowCreateClinicModal(true)}
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Hospital / Clinic
              </button>
            )}
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500">
              {userDisplayName} · <span className="capitalize">{effectiveRole}</span>
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        {/* Pending invitation banner if user received a new invite while signed in */}
        {pendingInvites.length > 0 && (
          <div className="bg-teal-50 border-b border-teal-200 px-4 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 no-print">
            <p className="text-xs text-teal-900">
              You have a pending invitation to join <span className="font-semibold">{pendingInvites[0].clinicName}</span> as <span className="capitalize font-medium">{pendingInvites[0].role}</span>.
            </p>
            <button
              type="button"
              onClick={() => handleAcceptPendingInviteInline(pendingInvites[0])}
              className="px-3 py-1 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              Accept Invitation
            </button>
          </div>
        )}

        {/* Role preview indicator */}
        {previewRole && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-8 py-2 flex items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-2 text-xs text-amber-900">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>
                Previewing workspace with <span className="capitalize font-semibold">{previewRole}</span> permissions. Restricted clinic settings and hidden clinical fields are masked.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPreviewRole(null)}
              className="text-xs font-medium text-amber-900 underline whitespace-nowrap shrink-0"
            >
              Exit Preview
            </button>
          </div>
        )}

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8">
          {section === 'dashboard' && (
            <DashboardView
              clinic={activeClinic}
              clinics={clinics}
              staff={staff}
              activeRole={effectiveRole}
              realRole={realRole}
              patients={patients}
              appointments={appointments}
              queueEntries={queueEntries}
              notifications={notifications}
              loading={loadingData}
              currentUid={user.uid}
              currentUserName={userDisplayName}
              onSelectClinic={(id) => setActiveClinicId(id)}
              onOpenCreateClinic={() => setShowCreateClinicModal(true)}
              onNavigate={handleNavigate}
              onOpenVisitSummary={setVisitSummaryPatient}
              onNotifyToast={notifyToast}
            />
          )}

          {section === 'queue' && (
            <QueueView
              clinic={activeClinic}
              queueEntries={queueEntries}
              patients={patients}
              providers={providers}
              loading={loadingData}
              permissions={permissions}
              currentUid={user.uid}
              currentUserName={userDisplayName}
              onOpenVisitSummary={setVisitSummaryPatient}
              onNotifyToast={notifyToast}
            />
          )}

          {section === 'appointments' && (
            <AppointmentsView
              clinic={activeClinic}
              appointments={appointments}
              patients={patients}
              providers={providers}
              queueEntries={queueEntries}
              loading={loadingData}
              permissions={permissions}
              currentUid={user.uid}
              currentUserName={userDisplayName}
              onOpenVisitSummary={setVisitSummaryPatient}
              onNotifyToast={notifyToast}
            />
          )}

          {section === 'patients' && (
            <PatientsView
              clinic={activeClinic}
              patients={patients}
              staff={staff}
              loading={loadingData}
              permissions={permissions}
              currentUid={user.uid}
              currentUserName={userDisplayName}
              onOpenVisitSummary={setVisitSummaryPatient}
              onNotifyToast={notifyToast}
            />
          )}

          {section === 'notifications' && (
            <NotificationsView
              clinic={activeClinic}
              patients={patients}
              appointments={appointments}
              queueEntries={queueEntries}
              notifications={notifications}
              loading={loadingData}
              currentUid={user.uid}
              currentUserName={userDisplayName}
              onNotifyToast={notifyToast}
            />
          )}

          {section === 'clinic_settings' && (
            <ClinicSettingsView
              clinic={activeClinic}
              clinics={clinics}
              providers={providers}
              staff={staff}
              invites={clinicInvites}
              permissions={permissions}
              realRole={realRole}
              previewRole={previewRole}
              onChangePreviewRole={setPreviewRole}
              stats={{
                patientsCount: patients.length,
                appointmentsCount: appointments.length,
                queueTodayCount: queueEntries.filter((q) => q.queueDate === getTodayIsoDate()).length,
                notificationsCount: notifications.length,
                demoRecordsCount: patients.filter((p) =>
                  isDemoPatientRecord(p.fullName, p.phone),
                ).length,
              }}
              activeTab={settingsTab}
              onChangeTab={setSettingsTab}
              userUid={user.uid}
              userName={userDisplayName}
              userEmail={user.email || ''}
              onSelectClinic={(id) => setActiveClinicId(id)}
              onOpenCreateClinic={() => setShowCreateClinicModal(true)}
              onClinicUpdated={() => void loadUserClinicsAndInvites(activeClinic.id)}
              onSignOut={handleSignOut}
              onNotifyToast={notifyToast}
            />
          )}
        </main>

        <footer className="px-4 sm:px-8 py-4 border-t border-slate-200 bg-white text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-2 no-print">
          <span>Meridian OPD · Outpatient Scheduling &amp; Clinic Flow Operations</span>
          <span>Operational workflow tool — not a clinical diagnosis or treatment system</span>
        </footer>
      </div>

      <VisitSummaryDrawer
        clinic={activeClinic}
        patient={visitSummaryPatient}
        providers={providers}
        appointments={appointments}
        permissions={permissions}
        currentUid={user.uid}
        currentUserName={userDisplayName}
        onClose={() => setVisitSummaryPatient(null)}
        onNotifyToast={notifyToast}
      />

      <CreateClinicModal
        open={showCreateClinicModal}
        userUid={user.uid}
        userName={userDisplayName}
        userEmail={user.email || ''}
        onClose={() => setShowCreateClinicModal(false)}
        onCreated={(createdId) => {
          setShowCreateClinicModal(false);
          setActiveClinicId(createdId);
          void loadUserClinicsAndInvites(createdId);
        }}
        onNotifyToast={notifyToast}
      />

      <ToastBanner
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <OPDWorkspace />
    </ErrorBoundary>
  );
}

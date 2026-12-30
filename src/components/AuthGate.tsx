import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ShieldCheck, ArrowRight, Lock } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleGoogleSignIn() {
    setErrorMsg('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete sign-in.';
      if (msg.includes('popup-closed-by-user')) {
        setErrorMsg('Sign-in was cancelled before completion. Please try again.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <span className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Meridian OPD
          </span>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Outpatient Clinic Operations
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-teal-700 mb-2">
                Outpatient Department Workflow
              </p>
              <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight leading-snug">
                Calm, structured daily flow for clinic teams
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                Coordinate clinic schedules, walk-in queues, patient registration, and WhatsApp, Viber, or SMS updates with role-scoped access for doctors, nurses, and receptionists.
              </p>

              <div className="mt-8 border-t border-slate-100 pt-6 grid grid-cols-1 sm:grid-cols-3 gap-6">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Doctors</p>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Manage clinics, working hours, staff roles, clinical notes, and visit summaries.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Nurses</p>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Capture vitals, triage history, appointments, live queue calls, and summaries.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Receptionists</p>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Register patients, book appointments, issue queue tickets, and send alerts.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-8 pt-5 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
              <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                Operational scheduling and intake tool only — not intended for medical diagnosis or treatment decisions.
              </span>
            </div>
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-between">
            <div>
              <div className="w-10 h-10 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center mb-5">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-semibold text-slate-900">
                Sign in to your clinic workspace
              </h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Authenticate with your verified Google account. Your clinic role and patient data permissions are enforced automatically.
              </p>

              {errorMsg && (
                <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
                  {errorMsg}
                </div>
              )}
            </div>

            <div className="mt-8">
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleSignIn}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <p className="mt-3 text-xs text-slate-500 text-center">
                Invited nurses and receptionists are matched automatically by email.
              </p>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

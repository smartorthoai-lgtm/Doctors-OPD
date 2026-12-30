import { useEffect, useState } from 'react';
import { Copy, RefreshCw, Send } from 'lucide-react';
import {
  dispatchNotification,
  getTemplateForType,
  renderNotificationTemplate,
  retryWithSmsFallback,
} from '../lib/notifications';
import { formatTimeDisplay, getTodayIsoDate, VALIDATION_LIMITS } from '../lib/validation';
import {
  Appointment,
  Clinic,
  MessagingChannel,
  NotificationLog,
  NotificationTemplateType,
  Patient,
  QueueEntry,
} from '../types/opd';

interface NotificationsViewProps {
  clinic: Clinic;
  patients: Patient[];
  appointments: Appointment[];
  queueEntries: QueueEntry[];
  notifications: NotificationLog[];
  loading: boolean;
  currentUid: string;
  currentUserName: string;
  onNotifyToast: (tone: 'success' | 'warning' | 'error' | 'info', text: string) => void;
}

export function NotificationsView({
  clinic,
  patients,
  appointments,
  queueEntries,
  notifications,
  loading,
  currentUid,
  currentUserName,
  onNotifyToast,
}: NotificationsViewProps) {
  const [selectedPatientId, setSelectedPatientId] = useState(patients[0]?.id || '');
  const [channel, setChannel] = useState<MessagingChannel>(clinic.defaultChannel);
  const [templateType, setTemplateType] = useState<NotificationTemplateType>('confirmation');
  const [messageBody, setMessageBody] = useState('');
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [sending, setSending] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | NotificationLog['status']>('all');

  useEffect(() => {
    if (!selectedPatientId && patients[0]) {
      setSelectedPatientId(patients[0].id);
    }
  }, [patients, selectedPatientId]);

  useEffect(() => {
    const patient = patients.find((p) => p.id === selectedPatientId);
    if (!patient) return;
    setChannel(patient.preferredChannel);
    const today = getTodayIsoDate();
    const apt = appointments.find((a) => a.patientId === patient.id && a.date >= today);
    const q = queueEntries.find((item) => item.patientId === patient.id && item.queueDate === today);

    const rendered = renderNotificationTemplate(getTemplateForType(clinic, templateType), {
      patientName: patient.fullName,
      clinicName: clinic.name,
      doctorName: apt?.providerName || q?.providerName || 'your doctor',
      date: apt?.date || today,
      time: apt?.timeSlot ? formatTimeDisplay(apt.timeSlot) : 'today',
      queueNumber: q?.queueNumber || 'Q-001',
      roomLabel: q?.roomLabel || 'Room 1',
    });
    setMessageBody(rendered);
  }, [selectedPatientId, templateType, clinic, patients, appointments, queueEntries]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const patient = patients.find((p) => p.id === selectedPatientId);
    if (!patient) {
      onNotifyToast('error', 'Select a recipient patient first.');
      return;
    }
    if (!messageBody.trim()) {
      onNotifyToast('error', 'Message content cannot be empty.');
      return;
    }

    setSending(true);
    try {
      const result = await dispatchNotification({
        clinic,
        patientId: patient.id,
        patientName: patient.fullName,
        recipientPhone: patient.phone,
        preferredChannel: channel,
        templateType,
        messageBody,
        sentByUid: currentUid,
        sentByName: currentUserName,
        simulateChannelFailure: simulateFailure,
      });

      if (result.usedFallback) {
        onNotifyToast(
          'warning',
          `${channel.toUpperCase()} delivery failed; sent via automatic SMS fallback to ${patient.phone}.`,
        );
      } else if (result.primaryFailed) {
        onNotifyToast(
          'error',
          `${channel.toUpperCase()} delivery failed. Use "Retry via SMS" below as fallback.`,
        );
      } else {
        onNotifyToast('success', `Message sent via ${channel} to ${patient.fullName}.`);
      }
    } finally {
      setSending(false);
    }
  }

  async function handleRetrySms(item: NotificationLog) {
    setRetryingId(item.id);
    try {
      await retryWithSmsFallback(clinic.id, item);
      onNotifyToast('success', `SMS fallback sent to ${item.recipientPhone}.`);
    } finally {
      setRetryingId(null);
    }
  }

  function handleCopyMessage(item: NotificationLog) {
    navigator.clipboard.writeText(`${item.recipientPhone}: ${item.messageBody}`).then(
      () => onNotifyToast('info', 'Message copied to clipboard for manual send.'),
      () => onNotifyToast('warning', 'Unable to copy to clipboard.'),
    );
  }

  const filteredLogs = notifications.filter((n) =>
    statusFilter === 'all' ? true : n.status === statusFilter,
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Patient Notifications</h1>
        <p className="text-sm text-slate-600 mt-1">
          Send appointment confirmations, reminders, and queue alerts via WhatsApp or Viber with SMS fallback.
        </p>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900 mb-4">Send Message</h2>

        {patients.length === 0 ? (
          <p className="text-sm text-slate-500">Register a patient before sending notifications.</p>
        ) : (
          <form onSubmit={handleSend} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Patient</label>
                <select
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

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Message Type</label>
                <select
                  value={templateType}
                  onChange={(e) => setTemplateType(e.target.value as NotificationTemplateType)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="confirmation">Appointment Confirmation</option>
                  <option value="reminder">Appointment Reminder</option>
                  <option value="queue_update">Queue Call Update</option>
                  <option value="custom">Custom Operational Note</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Channel</label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as MessagingChannel)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="viber">Viber</option>
                  <option value="sms">SMS</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Message Preview</label>
              <textarea
                rows={3}
                required
                maxLength={VALIDATION_LIMITS.MESSAGE_BODY_MAX}
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <p className="text-xs text-slate-500 mt-1">
                {clinic.smsFallbackEnabled
                  ? 'Automatic SMS fallback is enabled if WhatsApp or Viber fails.'
                  : 'Automatic SMS fallback is off; failed messages can be retried manually via SMS.'}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateFailure}
                  onChange={(e) => setSimulateFailure(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                Simulate WhatsApp/Viber delivery error to test SMS fallback
              </label>

              <button
                type="submit"
                disabled={sending}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                {sending ? 'Sending...' : 'Send Notification'}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">Delivery Log ({filteredLogs.length})</h2>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'sent', label: 'Delivered' },
                { id: 'fallback_sent', label: 'SMS Fallback' },
                { id: 'failed', label: 'Failed' },
              ] as const
            ).map((tab) => (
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
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">No notification records found</p>
            <p className="text-xs text-slate-500 mt-1">
              Sent appointment confirmations, reminders, and queue alerts appear here with delivery status.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Recipient</th>
                  <th className="py-3 px-4">Channel &amp; Type</th>
                  <th className="py-3 px-4">Message</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Fallback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredLogs.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-medium text-slate-900">{item.patientName}</p>
                      <p className="text-xs text-slate-500 tabular-nums mt-0.5">{item.recipientPhone}</p>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="capitalize font-medium text-slate-800">{item.channel}</p>
                      <p className="text-xs text-slate-500 capitalize mt-0.5">
                        {item.templateType.replace(/_/g, ' ')}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-slate-700 max-w-md">
                      <p className="text-xs leading-relaxed">{item.messageBody}</p>
                      {item.failureReason && (
                        <p className="text-xs text-amber-800 mt-1">{item.failureReason}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          item.status === 'sent'
                            ? 'text-emerald-700'
                            : item.status === 'fallback_sent'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {item.status === 'sent'
                          ? 'Delivered'
                          : item.status === 'fallback_sent'
                            ? 'SMS Fallback Sent'
                            : 'Failed'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      {item.status === 'failed' && (
                        <button
                          type="button"
                          disabled={retryingId === item.id}
                          onClick={() => handleRetrySms(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-amber-700 rounded-md hover:bg-amber-800 disabled:opacity-50"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Retry via SMS
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(item)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

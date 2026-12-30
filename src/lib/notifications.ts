import {
  collection,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { clampStr, generateId, VALIDATION_LIMITS } from './validation';
import {
  Clinic,
  MessagingChannel,
  NotificationLog,
  NotificationTemplateType,
} from '../types/opd';

export interface TemplateContext {
  patientName: string;
  clinicName: string;
  doctorName?: string;
  date?: string;
  time?: string;
  queueNumber?: string;
  roomLabel?: string;
}

export function renderNotificationTemplate(
  template: string,
  ctx: TemplateContext,
): string {
  return clampStr(
    template
      .replace(/\{\{patient\}\}/g, ctx.patientName || 'Patient')
      .replace(/\{\{clinic\}\}/g, ctx.clinicName || 'Clinic')
      .replace(/\{\{doctor\}\}/g, ctx.doctorName || 'Doctor')
      .replace(/\{\{date\}\}/g, ctx.date || '')
      .replace(/\{\{time\}\}/g, ctx.time || '')
      .replace(/\{\{queueNumber\}\}/g, ctx.queueNumber || '')
      .replace(/\{\{room\}\}/g, ctx.roomLabel || 'Consultation Room'),
    VALIDATION_LIMITS.MESSAGE_BODY_MAX,
  );
}

export function getTemplateForType(
  clinic: Clinic,
  type: NotificationTemplateType,
): string {
  switch (type) {
    case 'confirmation':
      return clinic.confirmationTemplate;
    case 'reminder':
      return clinic.reminderTemplate;
    case 'queue_update':
      return clinic.queueTemplate;
    case 'custom':
    default:
      return 'Hello {{patient}}, this is an operational update from {{clinic}}.';
  }
}

export interface DispatchMessageInput {
  clinic: Clinic;
  patientId: string;
  patientName: string;
  recipientPhone: string;
  preferredChannel: MessagingChannel;
  templateType: NotificationTemplateType;
  messageBody: string;
  sentByUid: string;
  sentByName: string;
  simulateChannelFailure?: boolean;
}

export interface DispatchResult {
  log: NotificationLog;
  primaryFailed: boolean;
  usedFallback: boolean;
}

/**
 * Dispatches an operational message via WhatsApp, Viber, or SMS.
 * If the primary messaging channel fails (e.g., recipient unreachable on WhatsApp/Viber
 * or gateway error simulated/detected), gracefully falls back to SMS if enabled,
 * or records the failed state with a retryable fallback action.
 */
export async function dispatchNotification(
  input: DispatchMessageInput,
): Promise<DispatchResult> {
  const notificationId = generateId('ntf');
  const trimmedPhone = clampStr(input.recipientPhone, VALIDATION_LIMITS.PHONE_MAX);
  const cleanBody = clampStr(input.messageBody, VALIDATION_LIMITS.MESSAGE_BODY_MAX);

  // Detect simulated failure or test fallback phone suffix (e.g. ending in 0000 on non-SMS channels)
  const isUnreachableOnAppChannel =
    input.preferredChannel !== 'sms' &&
    (Boolean(input.simulateChannelFailure) || trimmedPhone.replace(/\D/g, '').endsWith('0000'));

  let status: NotificationLog['status'] = 'sent';
  let fallbackChannel: NotificationLog['fallbackChannel'] = 'none';
  let failureReason = '';
  let primaryFailed = false;
  let usedFallback = false;

  if (isUnreachableOnAppChannel) {
    primaryFailed = true;
    const channelLabel = input.preferredChannel === 'whatsapp' ? 'WhatsApp' : 'Viber';
    if (input.clinic.smsFallbackEnabled) {
      status = 'fallback_sent';
      fallbackChannel = 'sms';
      failureReason = `${channelLabel} delivery unavailable for ${trimmedPhone}; sent via SMS fallback.`;
      usedFallback = true;
    } else {
      status = 'failed';
      fallbackChannel = 'none';
      failureReason = `${channelLabel} delivery failed (recipient unreachable). Automatic SMS fallback is disabled.`;
    }
  }

  const payload = {
    patientId: input.patientId,
    patientName: clampStr(input.patientName, VALIDATION_LIMITS.FULL_NAME_MAX),
    recipientPhone: trimmedPhone,
    channel: input.preferredChannel,
    fallbackChannel,
    templateType: input.templateType,
    messageBody: cleanBody,
    status,
    failureReason: clampStr(failureReason, 240),
    sentByUid: input.sentByUid,
    sentByName: clampStr(input.sentByName, VALIDATION_LIMITS.FULL_NAME_MAX),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const colPath = `clinics/${input.clinic.id}/notifications`;
  try {
    await setDoc(doc(collection(db, colPath), notificationId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${colPath}/${notificationId}`);
  }

  return {
    log: {
      id: notificationId,
      ...payload,
    },
    primaryFailed,
    usedFallback,
  };
}

export async function retryWithSmsFallback(
  clinicId: string,
  notification: NotificationLog,
): Promise<void> {
  const path = `clinics/${clinicId}/notifications/${notification.id}`;
  try {
    await updateDoc(doc(db, path), {
      fallbackChannel: 'sms',
      status: 'fallback_sent',
      failureReason: clampStr(
        `${notification.failureReason ? `${notification.failureReason} ` : ''}Retried manually via SMS.`,
        240,
      ),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function buildChannelDeepLink(
  channel: MessagingChannel,
  phone: string,
  message: string,
): string {
  const digits = phone.replace(/[^\d]/g, '');
  const encoded = encodeURIComponent(message);
  if (channel === 'whatsapp') {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  if (channel === 'viber') {
    return `viber://forward?text=${encoded}`;
  }
  return `sms:${phone}?body=${encoded}`;
}

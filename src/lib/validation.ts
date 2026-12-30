export const VALIDATION_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DATE_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  TIME_PATTERN: /^[0-2][0-9]:[0-5][0-9]$/,
  CLINIC_NAME_MAX: 120,
  CLINIC_SPECIALTY_MAX: 100,
  CLINIC_ADDRESS_MAX: 240,
  PHONE_MAX: 24,
  CLINIC_PHONE_MAX: 32,
  WORKING_DAYS_MAX: 80,
  TEMPLATE_MAX: 500,
  FULL_NAME_MAX: 120,
  EMAIL_MAX: 160,
  TITLE_MAX: 100,
  ROOM_LABEL_MAX: 40,
  EMERGENCY_CONTACT_MAX: 160,
  REASON_MAX: 300,
  ALLERGIES_MAX: 400,
  CONDITIONS_MAX: 500,
  MEDICATIONS_MAX: 500,
  CLINICAL_NOTES_MAX: 2000,
  VISIT_NOTES_MAX: 2000,
  FOLLOW_UP_MAX: 800,
  MESSAGE_BODY_MAX: 600,
} as const;

export function clampStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentHhMm(): string {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function generateId(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'id';
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${safePrefix}_${ts}_${rand}`;
}

export function isValidPhone(phone: string): boolean {
  const cleaned = phone.trim();
  const digits = cleaned.replace(/[^0-9]/g, '');
  return cleaned.length >= 6 && cleaned.length <= 24 && digits.length >= 6;
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) && trimmed.length <= VALIDATION_LIMITS.EMAIL_MAX;
}

export function generateTimeSlots(openTime: string, closeTime: string, durationMinutes: number): string[] {
  if (!VALIDATION_LIMITS.TIME_PATTERN.test(openTime) || !VALIDATION_LIMITS.TIME_PATTERN.test(closeTime)) {
    return ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '13:00', '13:30', '14:00', '14:30', '15:00'];
  }
  const [openH, openM] = openTime.split(':').map(Number);
  const [closeH, closeM] = closeTime.split(':').map(Number);
  const startTotal = openH * 60 + openM;
  const endTotal = closeH * 60 + closeM;
  const step = Math.max(10, Math.min(120, durationMinutes || 20));
  const slots: string[] = [];
  for (let mins = startTotal; mins + step <= endTotal && slots.length < 48; mins += step) {
    const h = String(Math.floor(mins / 60)).padStart(2, '0');
    const m = String(mins % 60).padStart(2, '0');
    slots.push(`${h}:${m}`);
  }
  return slots;
}

export function formatTimeDisplay(hhmm: string): string {
  if (!hhmm || !hhmm.includes(':')) return hhmm || '—';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  if (Number.isNaN(h)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${mStr} ${suffix}`;
}

export function calculateAgeLabel(dob: string): string {
  if (!VALIDATION_LIMITS.DATE_PATTERN.test(dob)) return '—';
  const birth = new Date(`${dob}T00:00:00`);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
    age -= 1;
  }
  return age >= 0 && age < 130 ? `${age} yrs` : '—';
}

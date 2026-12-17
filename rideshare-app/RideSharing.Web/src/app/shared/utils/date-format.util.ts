/**
 * Unified date, time, and payment formatting utility for RideShare.pk
 * Ensures exact consistency across all screens:
 * Timezone: Asia/Karachi, 12-hour clock with AM/PM
 * Example format: "Sat 14 Nov 2026 · 08:15 AM"
 */

export function formatRideDateTime(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return String(dateInput);

  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    const parts = formatter.formatToParts(d);
    const partMap: Record<string, string> = {};
    for (const p of parts) {
      partMap[p.type] = p.value;
    }

    const weekday = partMap['weekday'] || '';
    const day = partMap['day'] || '';
    const month = partMap['month'] || '';
    const year = partMap['year'] || '';
    const hour = partMap['hour'] || '';
    const minute = partMap['minute'] || '';
    const dayPeriod = (partMap['dayPeriod'] || '').toUpperCase();

    return `${weekday} ${day} ${month} ${year} · ${hour}:${minute} ${dayPeriod}`.trim();
  } catch {
    return d.toLocaleString('en-GB');
  }
}

export function formatRideDate(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return String(dateInput);

  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
    return formatter.format(d);
  } catch {
    return d.toLocaleDateString();
  }
}

export function formatRideTime(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return String(dateInput);

  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
    return formatter.format(d);
  } catch {
    return d.toLocaleTimeString();
  }
}

/**
 * Normalizes payment method labels:
 * Must always be "Cash" or "Wallet" (never "MockWallet" or "Digital Wallet" in UI)
 */
export function formatPaymentMethod(method?: string | null): string {
  if (!method) return 'Cash';
  const m = method.toLowerCase();
  if (m.includes('online')) return 'Online payment';
  if (m.includes('wallet') || m.includes('mockwallet')) return 'Wallet';
  if (m.includes('cash')) return 'Cash';
  return method;
}

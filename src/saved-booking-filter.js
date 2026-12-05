export const SAVED_BOOKING_FILTER_KEY = 'foliolab-open-saved-booking-filter-v1';

// Preserve unresolved criteria so that an old account or type cannot silently
// turn into an unfiltered selection.
export function normalizeSavedBookingFilter(value) {
  if (value == null) return null;
  const criterion = text => typeof text === 'string' && text.length <= 200 ? text : '';
  return {accountId: criterion(value.accountId), type: criterion(value.type)};
}

export function readSavedBookingFilter(storage = globalThis.localStorage) {
  try {
    return normalizeSavedBookingFilter(JSON.parse(storage.getItem(SAVED_BOOKING_FILTER_KEY)));
  } catch {
    return {accountId: '', type: ''};
  }
}

export function writeSavedBookingFilter(value, storage = globalThis.localStorage) {
  const filter = normalizeSavedBookingFilter(value);
  if (filter) storage.setItem(SAVED_BOOKING_FILTER_KEY, JSON.stringify(filter));
  else storage.removeItem(SAVED_BOOKING_FILTER_KEY);
}

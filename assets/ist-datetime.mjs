// datetime-local inputs on this page are explicitly clinic-local IST, independent of browser timezone.
export function istLocalInputToIso(value) {
  const match = /^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2})$/.exec(String(value));
  if (!match) throw new Error('Enter a valid date and time in IST.');
  const [, ys, mos, ds, hs, mins] = match;
  const [year, month, day, hour, minute] = [ys, mos, ds, hs, mins].map(Number);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59)
    throw new Error('Enter a valid date and time in IST.');
  const utcMillis = Date.UTC(year, month - 1, day, hour, minute) - 330 * 60 * 1000;
  const check = new Date(utcMillis + 330 * 60 * 1000);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day || check.getUTCHours() !== hour || check.getUTCMinutes() !== minute)
    throw new Error('Enter a real calendar date and time in IST.');
  return new Date(utcMillis).toISOString();
}

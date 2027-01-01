import assert from 'node:assert/strict';
import { istLocalInputToIso } from '../../assets/ist-datetime.mjs';

const originalTZ = process.env.TZ;
const zones = ['UTC', 'America/Los_Angeles', 'Asia/Kolkata', 'Pacific/Auckland'];
for (const zone of zones) {
  process.env.TZ = zone;
  assert.equal(istLocalInputToIso('2027-01-01T09:00'), '2027-01-01T03:30:00.000Z', zone);
  assert.equal(istLocalInputToIso('2027-07-01T09:00'), '2027-07-01T03:30:00.000Z', zone);
}
process.env.TZ = originalTZ;
for (const value of ['', '2027-02-29T10:00', '2027-01-01T24:00', '2027-01-01T09:60', '2027-01-01']) {
  assert.throws(() => istLocalInputToIso(value), undefined, value);
}
console.log('PASS clinic leave datetime is interpreted as IST in 4 browser timezones; invalid dates rejected');

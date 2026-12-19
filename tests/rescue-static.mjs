// Feature 07 static contract checks. No network requests and no production data changes.
// Run: node tests/rescue-static.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const read = file => readFileSync(new URL('../'+file, import.meta.url),'utf8');
const page=read('index.html'),app=read('assets/app.js'),booking=read('appointment.html'),admin=read('rescue-admin.html'),migration=read('supabase/migrations/20261219115832_street_animal_rescue_mode.sql');
for(const id of ['rescueFilters','rescueSearch','rescueStreetOnly','rescueEmergency']) assert.ok(page.includes('id="'+id+'"'),id+' must be in search');
for(const key of ['rescue_street_acceptance','rescue_charitable_hospital','rescue_government_hospital','rescue_free_consultation','rescue_animal_transport']) assert.ok(app.includes(key),key+' must be used in search');
assert.match(app,/careMode==='street'\?'rescue_directory':'smart_directory'/);
assert.match(app,/rescueEmergency/);
assert.match(app,/&mode=rescue/);
for(const id of ['rescueBooking','rescueSpecies','rescueName'])assert.ok(booking.includes('id="'+id+'"'),id+' missing');
assert.match(booking,/rescue_case:rescue/);
assert.match(booking,/rescue_species:species/);
assert.match(booking,/subject to clinic confirmation|clinic confirms|clinic confirmation/i);
assert.match(booking,/Booking fee: ₹0/);
assert.match(migration,/enable row level security/);
assert.match(migration,/rescue_support_audit/);
assert.match(migration,/public_rescue_support/);
assert.match(migration,/where s.reviewed_at is not null and s.reviewed_by is not null/);
assert.doesNotMatch(migration,/create view public.rescue_directory[^;]+private_notes/s);
assert.match(admin,/check_health_admin/);
assert.match(admin,/clinic-verification/);
console.log('Feature 07 static contracts passed. This is NOT authenticated or browser certification.');

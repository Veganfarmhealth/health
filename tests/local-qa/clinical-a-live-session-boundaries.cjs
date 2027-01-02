/* Exact-commit A-06 session and private signed URL prevention.
 * Real disposable GoTrue sessions, authenticated Storage, post-logout JWT reuse.
 * No hosted Supabase or existing user data.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted Supabase refused');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==','base64');
let n=0;function pass(label,ok){assert.ok(ok,label);n++;console.log('PASS live session security '+label)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',
 ...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}return{ok:r.ok,status:r.status,data};
}
async function storage(path,method,token,body,type){
 const r=await fetch(base+'/storage/v1/'+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,...(type?{'Content-Type':type}:{})},
 ...(body===undefined?{}:{body})});
 let data;try{data=await r.json()}catch{}return{ok:r.ok,status:r.status,data};
}
async function newUser(label){
 const email='qa-session-gate-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const made=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(made.ok);
 const session=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(session.ok&&session.data.access_token);
 return{id:made.data.id,token:session.data.access_token,refresh:session.data.refresh_token,email,password};
}
(async()=>{
 const [owner,other]=await Promise.all(['owner','unrelated'].map(newUser));
 const ownerClaims=JSON.parse(Buffer.from(owner.token.split('.')[1],'base64url').toString('utf8'));
 pass('genuine GoTrue access token carries a session identifier',typeof ownerClaims.session_id==='string'&&ownerClaims.session_id.length>20);
 const own=await api('/rest/v1/customer_animals?select=id','POST',{name:'Synthetic session revocation patient',species:'Dog'},owner.token);
 assert.ok(own.ok&&own.data.length===1);const animal=own.data[0].id;
 const unrelated=await api('/rest/v1/customer_animals?select=id','POST',{name:'Unaffected owner animal',species:'Cat'},other.token);
 assert.ok(unrelated.ok&&unrelated.data.length===1);
 const path=owner.id+'/'+animal+'/'+randomUUID()+'.png',bucket='vfh-recovery-photos-private';
 const upload=await storage('object/'+bucket+'/'+path,'POST',owner.token,png,'image/png');
 pass('current GoTrue owner session may upload image to private bucket',upload.ok);
 const added=await api('/rest/v1/rpc/record_animal_recovery_photo','POST',{
  p_animal:animal,p_path:path,p_mime:'image/png',p_size:png.length,p_stage:'before',
  p_note:'Synthetic pre-revocation photo',p_update:null},owner.token);
 pass('current owner session can register exact private Storage bytes',added.ok&&!!added.data);
 const get=token=>storage('object/authenticated/'+bucket+'/'+path,'GET',token);
 pass('private image is available to owner through authenticated endpoint',(await get(owner.token)).ok);
 pass('other signed-in account cannot retrieve image',(await get(other.token)).ok===false);
 const signed=await storage('object/sign/'+bucket+'/'+path,'POST',owner.token,JSON.stringify({expiresIn:600}),'application/json');
 pass('private recovery images cannot mint bearer signed URL capability',!signed.ok);
 const medicalPath=owner.id+'/'+animal+'/'+randomUUID()+'.pdf';
 const uploaded=await storage('object/vfh-medical-private/'+medicalPath,'POST',owner.token,
   Buffer.from('%PDF-1.4\n%%EOF\n'),'application/pdf');
 pass('live owner can still upload private medical evidence into quarantine',uploaded.ok);
 const signedMedical=await storage('object/sign/vfh-medical-private/'+medicalPath,'POST',owner.token,
 JSON.stringify({expiresIn:600}),'application/json');
 pass('private medical evidence cannot mint bearer signed URL capability',!signedMedical.ok);
 // Account suspension must also gate already-issued authenticated Storage sessions.
 // Use only this disposable local fixture; never write to a hosted project.
 const adminRole=await api('/rest/v1/admin_users','POST',{user_id:other.id},service);
 assert.ok(adminRole.ok,'Synthetic local platform administrator fixture');
 await upgradeToAal2(other,anon);
 const suspended=await api('/rest/v1/rpc/decide_health_account_enforcement','POST',{
  p_target_user:owner.id,p_new_status:'suspended',
  p_reason:'Synthetic local QA suspension revokes every existing session'
 },other.token);
 pass('authorized administrator suspension decision succeeds',suspended.ok&&suspended.data===true);
 pass('suspended but cryptographically valid JWT cannot retrieve private medical bytes',
  !(await storage('object/authenticated/vfh-medical-private/'+medicalPath,'GET',owner.token)).ok);
 pass('suspended but cryptographically valid JWT cannot retrieve private recovery bytes',!(await get(owner.token)).ok);
 const staleRefresh=await api('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:owner.refresh});
 pass('suspension revokes the previously issued refresh token',!staleRefresh.ok);
 const loginWhileSuspended=await api('/auth/v1/token?grant_type=password','POST',{email:owner.email,password:owner.password});
 assert.ok(loginWhileSuspended.ok&&loginWhileSuspended.data.access_token,'Synthetic login during suspension');
 const restrictedRead=await api('/rest/v1/customer_animals?select=id&user_id=eq.'+owner.id,'GET',undefined,loginWhileSuspended.data.access_token);
 pass('a session created during suspension is denied private data',restrictedRead.ok&&restrictedRead.data.length===0);
 const restoredAccount=await api('/rest/v1/rpc/decide_health_account_enforcement','POST',{
  p_target_user:owner.id,p_new_status:'active',
  p_reason:'Synthetic QA reinstatement requires fresh authentication'
 },other.token);
 pass('authorized administrator restores account status without recreating sessions',restoredAccount.ok&&restoredAccount.data===true);
 pass('restored account does not revive old pre-suspension JWT for recovery-photo bytes',!(await get(owner.token)).ok);
 pass('session created during suspension remains revoked for recovery-photo bytes after reinstatement',!(await get(loginWhileSuspended.data.access_token)).ok);
 const duringRefresh=await api('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:loginWhileSuspended.data.refresh_token});
 pass('refresh token created during suspension is revoked on reinstatement',!duringRefresh.ok);
 const reauthenticated=await api('/auth/v1/token?grant_type=password','POST',{email:owner.email,password:owner.password});
 assert.ok(reauthenticated.ok&&reauthenticated.data.access_token,'Fresh authentication after reinstatement');
 const activeToken=reauthenticated.data.access_token;
 pass('fresh active owner can retrieve previously uploaded recovery-photo bytes',(await get(activeToken)).ok);
 // This test object has no trusted scanner-clearance record; reactivation must not bypass quarantine.
 pass('pending medical evidence remains quarantined after account restoration',
  !(await storage('object/authenticated/vfh-medical-private/'+medicalPath,'GET',activeToken)).ok);
 const before=await api('/rest/v1/customer_animals?select=id&user_id=eq.'+owner.id,'GET',undefined,activeToken);
 pass('fresh GoTrue session can read current owner database records',before.ok&&before.data.length===1);
 const result=await api('/auth/v1/logout?scope=global','POST',undefined,activeToken);
 pass('genuine GoTrue global signout accepted',result.ok);
 const after=await api('/rest/v1/customer_animals?select=id&user_id=eq.'+owner.id,'GET',undefined,activeToken);
 pass('cryptographically unexpired JWT cannot read private database rows after logout',after.ok&&after.data.length===0);
 const write=await api('/rest/v1/customer_animals?select=id','POST',{
 name:'Forbidden after logout',species:'Dog',user_id:owner.id},activeToken);
 pass('terminated GoTrue JWT cannot create another private animal record',!write.ok);
 const image=await get(activeToken);
 pass('terminated old JWT cannot re-download private recovery bytes',!image.ok);
 const oldReport=await api('/rest/v1/animal_recovery_photos?select=id&animal_id=eq.'+animal,'GET',undefined,activeToken);
 pass('terminated old JWT cannot enumerate private recovery metadata',oldReport.ok&&oldReport.data.length===0);
 const secondUser=await api('/rest/v1/customer_animals?select=id&user_id=eq.'+other.id,'GET',undefined,other.token);
 pass('another active session remains unaffected',secondUser.ok&&secondUser.data.length===1);
 const newSession=await api('/auth/v1/token?grant_type=password','POST',{email:owner.email,password:owner.password});
 assert.ok(newSession.ok&&newSession.data.access_token,'Fresh genuine reauthentication');
 const restored=await api('/rest/v1/customer_animals?select=id&user_id=eq.'+owner.id,'GET',undefined,newSession.data.access_token);
 pass('fresh current session regains its own RLS-authorized records',restored.ok&&restored.data.length===1);
 pass('fresh current session retrieves previous owner-only private image',(await get(newSession.data.access_token)).ok);
 // Compare exact authenticated bytes, not just HTTP success.
 const bytes=await fetch(base+'/storage/v1/object/authenticated/'+bucket+'/'+path,{headers:{apikey:anon,Authorization:'Bearer '+newSession.data.access_token}});
 pass('reauthenticated recovery photo bytes remain identical',bytes.ok&&Buffer.from(await bytes.arrayBuffer()).equals(png));
 // A service-issued short-lived capability is deliberately tested separately
 // from user issuance denial. This does not enumerate or revoke historic URLs.
 const capability=await storage('object/sign/'+bucket+'/'+path,'POST',service,JSON.stringify({expiresIn:2}),'application/json');
 assert.ok(capability.ok&&capability.data?.signedURL,'Disposable service-issued expiry fixture');
 const signedPath=capability.data.signedURL;
 assert.ok(signedPath.startsWith('/object/sign/'),'Expected local Storage relative signed path');
 const signedUrl=base+'/storage/v1'+signedPath;
 const initial=await fetch(signedUrl);
 pass('service-issued short-lived bearer capability initially retrieves exact bytes',initial.ok&&Buffer.from(await initial.arrayBuffer()).equals(png));
 await new Promise(resolve=>setTimeout(resolve,3500));
 const expired=await fetch(signedUrl,{cache:'no-store'});
 pass('expired service-issued bearer capability cannot retrieve private bytes',!expired.ok);
 console.log('A-06 GENUINE AUTH SESSION + SIGNED URL DENIAL '+n+' PASSED; preexisting issued URLs and hosted deployment are NOT certified');
})().catch(err=>{console.error('FAIL A-06 session boundary '+String(err.stack||err).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});

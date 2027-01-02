/* Real local GoTrue TOTP MFA regression for independently authorized administrators.
 * All users and factors exist only in disposable local Supabase.
 * Never logs passwords, bearer tokens, factor secrets or TOTP codes.
 */
const assert=require('node:assert/strict');
const {randomUUID,createHmac}=require('node:crypto');
const {createClient}=require('@supabase/supabase-js');
const root='http://127.0.0.1:54321';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
const checkDiscovery=process.env.QA_ADMIN_AAL2_DISCOVERY==='1';
if(!anon||!service||process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)
 throw Error('Only disposable local Supabase QA is permitted');
let count=0;
function pass(label,condition){assert.ok(condition,label);count++;console.log('PASS admin MFA '+label);}
async function adminCreate(label){
 const email='vfh-mfa-'+label+'-'+randomUUID()+'@example.invalid';
 const password=randomUUID()+randomUUID();
 const r=await fetch(root+'/auth/v1/admin/users',{method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},body:JSON.stringify({email,password,email_confirm:true})});
 const u=await r.json();assert.ok(r.ok&&u.id,'Local fixture identity creation');
 const role=await fetch(root+'/rest/v1/admin_users',{method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({user_id:u.id})});
 assert.ok(role.ok,'Assign genuine DB role locally');
 return {id:u.id,email,password};
}
function totp(secret,step=0){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',digits=secret.replace(/=+$/,'').toUpperCase();
 let bits=0,value=0,bytes=[];
 for(const char of digits){const index=alphabet.indexOf(char);if(index<0)throw Error('Unexpected TOTP secret encoding');value=(value<<5)|index;bits+=5;if(bits>=8){bits-=8;bytes.push((value>>>bits)&255);}}
 const counter=Math.floor(Date.now()/30000)+step;
 const buf=Buffer.alloc(8);buf.writeBigUInt64BE(BigInt(counter));
 const digest=createHmac('sha1',Buffer.from(bytes)).update(buf).digest();
 const at=digest[digest.length-1]&15;
 return String((digest.readUInt32BE(at)&0x7fffffff)%1e6).padStart(6,'0');
}
function client(){return createClient(root,anon,{auth:{persistSession:false,autoRefreshToken:false}});}
async function login(identity){
 const db=client();
 const {data,error}=await db.auth.signInWithPassword({email:identity.email,password:identity.password});
 assert.ifError(error);assert.ok(data.session?.access_token);
 return db;
}
async function assurance(db){
 const {data,error}=await db.auth.mfa.getAuthenticatorAssuranceLevel();
 assert.ifError(error);return data;
}
(async()=>{
 const [first,second,customer]=await Promise.all([adminCreate('first'),adminCreate('second'),(async()=>{
  const email='vfh-mfa-customer-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
  const r=await fetch(root+'/auth/v1/admin/users',{method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},body:JSON.stringify({email,password,email_confirm:true})});
  assert.ok(r.ok);return {email,password};
 })()]);
 const one=await login(first),two=await login(second),outsider=await login(customer);
 const [admin1,admin2,guest]=await Promise.all([one.rpc('check_health_admin'),two.rpc('check_health_admin'),outsider.rpc('check_health_admin')]);
 pass('two independently assigned administrators recognized',!admin1.error&&admin1.data===true&&!admin2.error&&admin2.data===true);
 pass('ordinary customer not administrator',!guest.error&&guest.data===false);
 pass('initial administrator sessions require authenticator', (await assurance(one)).currentLevel==='aal1'&&(await assurance(two)).currentLevel==='aal1');
 const discoveryArgs={p_query:'',p_role:'',p_status:'',p_offset:0};
 if(checkDiscovery){
 const deniedAal1=await one.rpc('admin_search_registered_accounts',discoveryArgs);
 pass('AAL1 administrator denied server-side account discovery',!!deniedAal1.error&&deniedAal1.error.code==='42501');
 const deniedSecond=await two.rpc('admin_search_registered_accounts',discoveryArgs);
 pass('second AAL1 administrator also denied discovery',!!deniedSecond.error);
 const deniedGuest=await outsider.rpc('admin_search_registered_accounts',discoveryArgs);
 pass('ordinary customer denied account discovery',!!deniedGuest.error);
 }
 const {data:enrollment,error:enrollmentError}=await one.auth.mfa.enroll({factorType:'totp',friendlyName:'Local-only admin MFA regression'});
 assert.ifError(enrollmentError);
 assert.ok(enrollment?.id&&enrollment?.totp?.secret,'Real GoTrue MFA enrollment');
 pass('GoTrue creates unique pending TOTP factor',true);
 const {data:factors,error:factorsError}=await one.auth.mfa.listFactors();
 assert.ifError(factorsError);
 pass('newly enrolled factor is not verified yet',!(factors.totp||[]).some(f=>f.id===enrollment.id&&f.status==='verified'));
 const currentCode=totp(enrollment.totp.secret);
 const deliberatelyInvalid=String((Number(currentCode)+1)%1000000).padStart(6,'0');
 const {data:badChallenge,error:badChallengeError}=await one.auth.mfa.challenge({factorId:enrollment.id});
 assert.ifError(badChallengeError);
 const {error:rejection}=await one.auth.mfa.verify({factorId:enrollment.id,challengeId:badChallenge.id,code:deliberatelyInvalid});
 pass('wrong TOTP challenge denied',!!rejection);
 const {data:valid,error:validError}=await one.auth.mfa.challengeAndVerify({factorId:enrollment.id,code:totp(enrollment.totp.secret)});
 assert.ifError(validError);
 assert.ok(valid?.access_token,'Real GoTrue TOTP verification must issue MFA session');
 pass('first administrator reaches actual AAL2',(await assurance(one)).currentLevel==='aal2');
 if(checkDiscovery){
 const verifiedDiscovery=await one.rpc('admin_search_registered_accounts',discoveryArgs);
 pass('real AAL2 admin permitted account search',!verifiedDiscovery.error&&Array.isArray(verifiedDiscovery.data?.accounts));
 pass('AAL2 account search excludes raw email and phone',!verifiedDiscovery.error&&verifiedDiscovery.data.accounts.every(x=>!Object.hasOwn(x,'email')&&!Object.hasOwn(x,'phone')));
 }
 const {data:afterFactors,error:afterError}=await one.auth.mfa.listFactors();assert.ifError(afterError);
 pass('TOTP factor becomes verified',(afterFactors.totp||[]).some(f=>f.id===enrollment.id&&f.status==='verified'));
 pass('second administrator remains independent AAL1',(await assurance(two)).currentLevel==='aal1');
 pass('ordinary customer remains independent AAL1',(await assurance(outsider)).currentLevel==='aal1');
 const secondEnrollment=await two.auth.mfa.enroll({factorType:'totp',friendlyName:'Independent second local administrator'});
 assert.ifError(secondEnrollment.error);
 assert.ok(secondEnrollment.data?.id&&secondEnrollment.data?.totp?.secret);
 pass('second administrator has a distinct authenticator',secondEnrollment.data.id!==enrollment.id);
 const secondVerified=await two.auth.mfa.challengeAndVerify({factorId:secondEnrollment.data.id,code:totp(secondEnrollment.data.totp.secret)});
 assert.ifError(secondVerified.error);
 pass('second administrator independently reaches AAL2',(await assurance(two)).currentLevel==='aal2');
 if(checkDiscovery){
  const allowed=await two.rpc('admin_search_registered_accounts',discoveryArgs);
  pass('second verified administrator authorized by backend',!allowed.error&&Array.isArray(allowed.data?.accounts));
  const removed=await fetch(root+'/rest/v1/admin_users?user_id=eq.'+second.id,{method:'DELETE',headers:{apikey:service,Authorization:'Bearer '+service}});
  assert.ok(removed.ok,'Remove disposable administrator role');
  const revoked=await two.rpc('admin_search_registered_accounts',discoveryArgs);
  pass('existing AAL2 session denied immediately after role removal',!!revoked.error&&revoked.error.code==='42501');
  const stillAllowed=await one.rpc('admin_search_registered_accounts',discoveryArgs);
  pass('revoking second administrator does not affect first',!stillAllowed.error);
 }
 const {error:signout}=await one.auth.signOut();assert.ifError(signout);
 pass('administrator logout clears browser-equivalent SDK session',!(await one.auth.getSession()).data.session);
 const fresh=await login(first);
 pass('new password login does not inherit previous AAL2',(await assurance(fresh)).currentLevel==='aal1');
 if(checkDiscovery){
 const afterRelogin=await fresh.rpc('admin_search_registered_accounts',discoveryArgs);
 pass('fresh AAL1 login cannot replay former discovery privilege',!!afterRelogin.error);
 }
 const {data:secondFactors,error:secondFactorsError}=await fresh.auth.mfa.listFactors();assert.ifError(secondFactorsError);
 pass('fresh login still requires previously enrolled factor',(secondFactors.totp||[]).some(f=>f.id===enrollment.id&&f.status==='verified'));
 await Promise.all([fresh.auth.signOut(),two.auth.signOut(),outsider.auth.signOut()]);
 console.log('B-FINAL ADMIN REAL MFA '+count+' PASSED; this does not prove backend privileged-RPC AAL2 enforcement');
})().catch(e=>{console.error('FAIL admin MFA '+String(e.message||e).replace(/[A-Za-z0-9_-]{45,}/g,'[REDACTED]'));process.exitCode=1;});

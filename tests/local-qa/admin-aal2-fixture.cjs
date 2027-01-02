/* Real disposable GoTrue TOTP upgrade for existing local Auth identities.
 * NEVER generates or edits JWTs, never bypasses application security.
 */
'use strict';
const assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
const ROOT='http://127.0.0.1:54321';
function codeFor(secret){
 const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,value=0;const data=[];
 for(const x of secret.toUpperCase().replace(/=+$/,'')){
  const index=chars.indexOf(x);if(index<0)throw Error('Invalid TOTP secret alphabet');
  value=(value<<5)|index;bits+=5;
  if(bits>=8){bits-=8;data.push(value>>>bits&255);}
 }
 const time=Buffer.alloc(8);time.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
 const digest=createHmac('sha1',Buffer.from(data)).update(time).digest();
 const pos=digest[digest.length-1]&15;
 return String((digest.readUInt32BE(pos)&0x7fffffff)%1000000).padStart(6,'0');
}
async function upgradeToAal2(who,anon){
 const base=process.env.QA_PROJECT_URL||ROOT;
 if(base!==ROOT||!anon||!who.token||!who.email||!who.password)
  throw Error('Only real disposable local GoTrue accounts allowed');
 async function call(path,body,token=who.token){
  const response=await fetch(ROOT+'/auth/v1/'+path,{
   method:'POST',headers:{apikey:anon,Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify(body)
  });
  const result=await response.json().catch(()=>null);
  if(!response.ok)throw Error('Real GoTrue TOTP API rejected '+path.split('/').pop()+' (HTTP '+response.status+')');
  return result;
 }
 const enrolled=await call('factors',{factor_type:'totp',friendly_name:'Disposable security QA MFA'});
 assert.ok(enrolled?.id&&enrolled?.totp?.secret,'Real GoTrue TOTP enrollment required');
 const challenge=await call('factors/'+enrolled.id+'/challenge',{});
 assert.ok(challenge?.id,'Real GoTrue MFA challenge required');
 const verified=await call('factors/'+enrolled.id+'/verify',{challenge_id:challenge.id,code:codeFor(enrolled.totp.secret)});
 assert.ok(verified?.access_token&&verified?.refresh_token,'Real GoTrue MFA proof required');
 const body=JSON.parse(Buffer.from(verified.access_token.split('.')[1],'base64url').toString('utf8'));
 assert.equal(body.aal,'aal2','Auth server must sign an AAL2 token');
 assert.equal(body.sub,who.id,'MFA token must belong to original account');
 who.token=verified.access_token;
 who.refreshToken=verified.refresh_token;
 return who;
}
module.exports={upgradeToAal2};

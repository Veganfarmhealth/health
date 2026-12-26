/* Feature 12 Stage 1A: genuine local Supabase Auth and owner privacy; no hosted data. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local keys required');
let passed=0;function pass(s,b){assert.ok(b,s);passed++;console.log('PASS animal health ID '+s)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',
  Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const txt=await r.text();let data=null;try{data=JSON.parse(txt)}catch{}
 return {ok:r.ok,status:r.status,data};
}
const db=(table,method='GET',body,token=anon,q='?select=*')=>req('/rest/v1/'+table+q,method,body,token);
const rpc=(name,body,token)=>req('/rest/v1/rpc/'+name,'POST',body,token);
async function user(label){
 const email='vfh-animal-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(u.ok,'Create isolated local user');
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(s.ok&&s.data?.access_token,'Get genuine Supabase Auth session');
 return {id:u.data.id,token:s.data.access_token};
}
async function main(){
 const [owner,other]=await Promise.all([user('owner'),user('other')]);
 const a=await db('customer_animals','POST',{name:'Synthetic Animal A',species:'Dog'},owner.token);
 assert.ok(a.ok&&a.data?.length===1,'Owner creates synthetic animal');
 const b=await db('customer_animals','POST',{name:'Synthetic Animal B',species:'Cat'},other.token);
 assert.ok(b.ok&&b.data?.length===1,'Other user creates their own animal');
 const animal=a.data[0].id;
 pass('anonymous caller cannot issue an ID',!(await rpc('issue_animal_health_id',{p_animal_id:animal},anon)).ok);
 pass('other owner cannot issue an ID for this animal',!(await rpc('issue_animal_health_id',{p_animal_id:animal},other.token)).ok);
 const one=await rpc('issue_animal_health_id',{p_animal_id:animal},owner.token);
 pass('owner receives valid randomized stable ID',one.ok&&/^VFH-[A-F0-9]{32}$/.test(one.data));
 const two=await rpc('issue_animal_health_id',{p_animal_id:animal},owner.token);
 const concurrentAnimal=await db('customer_animals','POST',{name:'Concurrent synthetic animal',species:'Dog'},owner.token);
 assert.ok(concurrentAnimal.ok&&concurrentAnimal.data?.length===1);
 const concurrentId=concurrentAnimal.data[0].id;
 const issued=await Promise.all(Array.from({length:8},()=>rpc('issue_animal_health_id',{p_animal_id:concurrentId},owner.token)));
 pass('eight concurrent first-issue requests return one permanent ID',issued.every(x=>x.ok&&x.data===issued[0].data)&&/^VFH-[A-F0-9]{32}$/.test(issued[0].data));
 const uniqueRows=await db('animal_health_ids','GET',undefined,owner.token,'?select=health_id&animal_id=eq.'+concurrentId);
 pass('concurrent issuance persists exactly one identity',uniqueRows.ok&&uniqueRows.data.length===1);
 pass('repeating ID issuance returns same stable ID',two.ok&&one.data===two.data);
 const outside=await db('animal_health_ids','GET',undefined,other.token,'?select=health_id&animal_id=eq.'+animal);
 pass('other customer cannot read animal identifier',outside.ok&&outside.data.length===0);
 const own=await db('animal_health_ids','GET',undefined,owner.token,'?select=health_id&animal_id=eq.'+animal);
 pass('owner can privately read own animal ID',own.ok&&own.data.length===1&&own.data[0].health_id===one.data);
 const all=await db('animal_health_ids','GET',undefined,anon);
 pass('anonymous cannot enumerate animal IDs',!all.ok||all.data.length===0);
 const direct=await db('animal_health_ids','POST',{animal_id:animal,health_id:'VFH-'+'A'.repeat(32),issued_by:other.id},other.token);
 pass('client cannot forge a health ID',!direct.ok);
 const update=await db('animal_health_ids','PATCH',{health_id:'VFH-'+'B'.repeat(32)},owner.token,'?animal_id=eq.'+animal);
 pass('owner cannot directly rewrite stable health ID',!update.ok);
 const different=await rpc('issue_animal_health_id',{p_animal_id:b.data[0].id},other.token);
 pass('distinct animal has distinct stable ID',different.ok&&different.data!==one.data);
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==','base64');
 const photoPath=owner.id+'/'+animal+'/'+randomUUID()+'.png';
 const uploaded=await fetch(base+'/storage/v1/object/vfh-animal-photo-private/'+photoPath,{
  method:'POST',headers:{apikey:anon,Authorization:'Bearer '+owner.token,'Content-Type':'image/png'},body:png
 });
 pass('real owner Storage upload succeeds in private photo bucket',uploaded.ok);
 const bind=await rpc('set_animal_identity_photo',{p_animal_id:animal,p_storage_path:photoPath,p_content_type:'image/png',p_file_size:png.length},owner.token);
 pass('owner can bind verified uploaded photo to own animal',bind.ok&&bind.data==='');
 const visible=await db('animal_identity_photos','GET',undefined,owner.token,'?select=storage_path&animal_id=eq.'+animal);
 pass('current owner can read private animal photo metadata',visible.ok&&visible.data.length===1&&visible.data[0].storage_path===photoPath);
 const foreignPhoto=await db('animal_identity_photos','GET',undefined,other.token,'?select=storage_path&animal_id=eq.'+animal);
 pass('other owner cannot enumerate private photo metadata',foreignPhoto.ok&&foreignPhoto.data.length===0);
 const foreignBytes=await fetch(base+'/storage/v1/object/authenticated/vfh-animal-photo-private/'+photoPath,{headers:{apikey:anon,Authorization:'Bearer '+other.token}});
 pass('other owner cannot download private animal photograph',!foreignBytes.ok);
 const anonymousBytes=await fetch(base+'/storage/v1/object/authenticated/vfh-animal-photo-private/'+photoPath,{headers:{apikey:anon,Authorization:'Bearer '+anon}});
 pass('anonymous client cannot download private animal photograph',!anonymousBytes.ok);
 const publicBytes=await fetch(base+'/storage/v1/object/public/vfh-animal-photo-private/'+photoPath);
 pass('private photo has no public URL access',!publicBytes.ok);
 const ownedBytes=await fetch(base+'/storage/v1/object/authenticated/vfh-animal-photo-private/'+photoPath,{headers:{apikey:anon,Authorization:'Bearer '+owner.token}});
 pass('current owner can download real private image bytes',ownedBytes.ok&&Buffer.from(await ownedBytes.arrayBuffer()).equals(png));
 const forged=await rpc('set_animal_identity_photo',{p_animal_id:animal,p_storage_path:photoPath,p_content_type:'image/png',p_file_size:png.length},other.token);
 pass('other owner cannot forge photo binding using existing path',!forged.ok);
 const nonexistent=await rpc('set_animal_identity_photo',{p_animal_id:animal,p_storage_path:owner.id+'/'+animal+'/'+randomUUID()+'.png',p_content_type:'image/png',p_file_size:png.length},owner.token);
 pass('owner cannot bind nonexistent Storage object',!nonexistent.ok);
 const directWrite=await db('animal_identity_photos','POST',{animal_id:animal,owner_user_id:other.id,storage_path:photoPath,content_type:'image/png',file_size_bytes:png.length},other.token);
 pass('direct client metadata insertion remains forbidden',!directWrite.ok);
 const unrelated=await db('animal_health_ids','GET',undefined,owner.token,'?select=health_id&animal_id=eq.'+b.data[0].id);
 pass('owner cannot read unrelated animal identifier',unrelated.ok&&unrelated.data.length===0);
 const ownDetails=await db('customer_animals','PATCH',{
  breed:'Indie',approximate_age_months:18,date_of_birth:null,sex:'female',
  identifying_marks:'White mark on right ear'
 },owner.token,'?id=eq.'+animal+'&select=id,breed,approximate_age_months,date_of_birth,sex,identifying_marks');
 pass('current owner can update only their animal identity fields',ownDetails.ok&&ownDetails.data.length===1&&ownDetails.data[0].breed==='Indie');
 const noCrossEdit=await db('customer_animals','PATCH',{breed:'Unauthorized'},other.token,
  '?id=eq.'+animal+'&select=id,breed');
 pass('unrelated account cannot change other animal fields',!noCrossEdit.ok||noCrossEdit.data.length===0);
 const afterCross=await db('customer_animals','GET',undefined,owner.token,
  '?id=eq.'+animal+'&select=breed,approximate_age_months,identifying_marks');
 pass('foreign edit does not mutate owner details',afterCross.ok&&afterCross.data[0].breed==='Indie'&&afterCross.data[0].approximate_age_months===18);
 const badAges=await db('customer_animals','PATCH',{approximate_age_months:-5},owner.token,'?id=eq.'+animal);
 pass('invalid negative animal age rejected at database',!badAges.ok);
 const conflictingAge=await db('customer_animals','PATCH',{date_of_birth:'2025-01-01'},owner.token,'?id=eq.'+animal);
 pass('birth date and approximate age conflict rejected',!conflictingAge.ok);
 const foreignClear=await rpc('clear_animal_identity_photo',{p_animal_id:animal},other.token);
 pass('foreign user cannot detach owner photograph',!foreignClear.ok);
 const afterFailedClear=await db('animal_identity_photos','GET',undefined,owner.token,
  '?select=storage_path&animal_id=eq.'+animal);
 pass('foreign removal does not disturb owner photograph',afterFailedClear.ok&&afterFailedClear.data.length===1);
 const foreignConditional=await rpc('clear_animal_identity_photo_if_path',{p_animal_id:animal,p_expected_path:photoPath},other.token);
 pass('other owner cannot conditionally unlink a private animal photo',!foreignConditional.ok);
 const staleConditional=await rpc('clear_animal_identity_photo_if_path',{p_animal_id:animal,p_expected_path:owner.id+'/'+animal+'/'+randomUUID()+'.png'},owner.token);
 pass('stale photo cleanup cannot detach newer photo metadata',staleConditional.ok&&staleConditional.data===false);
 const stillBound=await db('animal_identity_photos','GET',undefined,owner.token,'?select=storage_path&animal_id=eq.'+animal);
 pass('conditional cleanup preserves current owner photo',stillBound.ok&&stillBound.data[0]?.storage_path===photoPath);
 const ownerClear=await rpc('clear_animal_identity_photo',{p_animal_id:animal},owner.token);
 pass('owner can detach own private identity photograph',ownerClear.ok&&ownerClear.data===photoPath);
 const afterClear=await db('animal_identity_photos','GET',undefined,owner.token,
  '?select=storage_path&animal_id=eq.'+animal);
 pass('cleared photograph metadata stays absent',afterClear.ok&&afterClear.data.length===0);
 const repeatClear=await rpc('clear_animal_identity_photo',{p_animal_id:animal},owner.token);
 pass('repeating owner removal is safe and idempotent',repeatClear.ok&&repeatClear.data==='');
 const stillStable=await db('animal_health_ids','GET',undefined,owner.token,
  '?select=health_id&animal_id=eq.'+animal);
 pass('identity edits and photo removal never regenerate permanent ID',stillStable.ok&&stillStable.data[0]?.health_id===one.data);
 console.log('FEATURE12 ANIMAL ID TOTAL '+passed+' PASSED: local Auth and owner privacy');
}
main().catch(err=>{console.error('FAIL animal ID QA '+String(err?.message||'unknown').replace(/VFH-[A-F0-9]{32}/g,'[REDACTED_ID]'));process.exitCode=1});

/* Feature 17: real synthetic local PostgREST admin approval and restrictive RLS.
 * There are no real or invented production provider listings here.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const api='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase credentials required');
let passed=0;function ok(name,v){assert.ok(v,name);passed++;console.log('PASS healthcare network '+name)}
async function request(path,method='GET',body,token=anon){
 const r=await fetch(api+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;try{data=await r.json()}catch{}return{ok:r.ok,status:r.status,data};
}
async function user(label){
 const email='qa-network-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const c=await request('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(c.ok);
 const s=await request('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data.access_token);
 return{id:c.data.id,token:s.data.access_token};
}
const rpc=(name,args,token)=>request('/rest/v1/rpc/'+name,'POST',args,token);
(async()=>{
 const [admin,outsider,vet]=await Promise.all(['admin','outsider','vet'].map(user));
 assert.ok((await request('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const categories=['veterinary_hospital','veterinary_doctor','diagnostic_laboratory','animal_ambulance','animal_transport','rehabilitation_centre','specialized_treatment','animal_shelter','rescue_organization'];
 const args=category=>({p_category:category,p_name:'Synthetic QA '+category.replaceAll('_',' '),p_address:'123 Synthetic QA Lab Road',p_city:'Mumbai',p_state:'Maharashtra',p_pin:'400001',p_phone:'9876543210',p_website:null,p_description:'Synthetic local security fixture never a real provider',p_species:['Dog'],p_capabilities:['emergency','consultation']});
 ok('anonymous cannot create provider',!(await rpc('network_create_provider',args(categories[0]),anon)).ok);
 ok('unrelated customer cannot create provider',!(await rpc('network_create_provider',args(categories[0]),outsider.token)).ok);
 ok('professional cannot create provider',!(await rpc('network_create_provider',args(categories[0]),vet.token)).ok);
 const created=await Promise.all(categories.map(c=>rpc('network_create_provider',args(c),admin.token)));
 ok('administrator can create every network category',created.length===9&&created.every(x=>x.ok&&/^[a-f0-9-]{36}$/.test(x.data)));
 const ids=created.map(x=>x.data);
 const ownIds='('+ids.join(',')+')';
 const ownPublicPath='/rest/v1/healthcare_network_providers?select=id&id=in.'+encodeURIComponent(ownIds);
 const before=await request(ownPublicPath,'GET',undefined,anon);
 ok('unreviewed providers created by this test remain private',before.ok&&before.data.length===0);
 const adminRead=await request('/rest/v1/healthcare_network_providers?select=id','GET',undefined,admin.token);
 ok('administrator can inspect all nine pending review entries created by this test',
  adminRead.ok&&Array.isArray(adminRead.data)&&
  ids.every(id=>adminRead.data.some(row=>row.id===id))&&
  new Set(adminRead.data.filter(row=>ids.includes(row.id)).map(row=>row.id)).size===9);
 ok('anonymous cannot approve a provider',!(await rpc('network_review_provider',{p_id:ids[0],p_approve:true,p_note:'Synthetic reviewed evidence'},anon)).ok);
 ok('unrelated customer cannot approve a provider',!(await rpc('network_review_provider',{p_id:ids[0],p_approve:true,p_note:'Synthetic reviewed evidence'},outsider.token)).ok);
 ok('empty verification reason cannot be approved',!(await rpc('network_review_provider',{p_id:ids[0],p_approve:true,p_note:''},admin.token)).ok);
 const approve=await rpc('network_review_provider',{p_id:ids[0],p_approve:true,p_note:'Synthetic QA evidence verified only in disposable test'},admin.token);
 ok('independent platform admin approval works',approve.ok&&approve.data===true);
 const publicOne=await request('/rest/v1/healthcare_network_providers?select=id,category,city,pin_code,species,capabilities,approved,published,active&id=in.'+encodeURIComponent(ownIds),'GET',undefined,anon);
 ok('public can see only this test’s approved active published provider',publicOne.ok&&publicOne.data.length===1&&publicOne.data[0].id===ids[0]&&publicOne.data[0].approved&&publicOne.data[0].published&&publicOne.data[0].active);
 const city=await request('/rest/v1/healthcare_network_providers?select=id&id=eq.'+ids[0]+'&city=ilike.Mumbai&category=eq.veterinary_hospital&species=cs.%7BDog%7D','GET',undefined,anon);
 ok('anonymous category city and species filtering',city.ok&&city.data.length===1);
 const wrong=await request('/rest/v1/healthcare_network_providers?select=id&id=in.'+encodeURIComponent(ownIds)+'&category=eq.animal_ambulance','GET',undefined,anon);
 ok('pending ambulance is not promoted as verified',wrong.ok&&wrong.data.length===0);
 ok('user cannot insert directly',!(await request('/rest/v1/healthcare_network_providers','POST',{category:'animal_ambulance',name:'Fabrication'},outsider.token)).ok);
 ok('user cannot forge verification through PATCH',!(await request('/rest/v1/healthcare_network_providers?id=eq.'+ids[1],'PATCH',{approved:true,published:true,active:true},outsider.token)).ok);
 ok('admin revocation action rejects unrelated users',!(await rpc('network_set_provider_active',{p_id:ids[0],p_active:false},outsider.token)).ok);
 ok('administrator can suspend verified provider',(await rpc('network_set_provider_active',{p_id:ids[0],p_active:false},admin.token)).ok);
 ok('suspension immediately removes public listing',((await request(ownPublicPath,'GET',undefined,anon)).data||[]).length===0);
 ok('administrator can reactivate approved provider',(await rpc('network_set_provider_active',{p_id:ids[0],p_active:true},admin.token)).ok);
 const rejected=await rpc('network_review_provider',{p_id:ids[0],p_approve:false,p_note:'Synthetic fixture revoked'},admin.token);
 ok('admin rejection revokes verified public status',rejected.ok&&rejected.data===true);
 ok('rejected provider cannot be reactivated',!(await rpc('network_set_provider_active',{p_id:ids[0],p_active:true},admin.token)).ok);
 ok('rejected provider stays hidden from anonymous directory',((await request(ownPublicPath,'GET',undefined,anon)).data||[]).length===0);
 ok('suspended provider cannot be reactivated by an ordinary user',!(await rpc('network_set_provider_active',{p_id:ids[0],p_active:true},outsider.token)).ok);
 console.log('FEATURE17 REAL NETWORK AUTH TOTAL '+passed+' PASSED; nine categories, isolated synthetic IDs, local Supabase only');
})().catch(e=>{console.error('FAIL healthcare network '+String(e.stack||e));process.exitCode=1});

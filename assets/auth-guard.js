import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.121.0';
const db=createClient('https://fkktmbffvwyhgcbppwtv.supabase.co','sb_publishable_26iFCMK3wBuxR1kguUBNdw_lrIx9Ed4');
function login(){const target=new URL('account.html',location.href);target.searchParams.set('next',(location.pathname.split('/').pop()||'index.html')+location.search+location.hash);location.replace(target);}
try{const {data,error}=await db.auth.getUser();if(error||!data.user)login();else{document.documentElement.classList.add('customer-ready');db.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT')login();});}}catch{login();}

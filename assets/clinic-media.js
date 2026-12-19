import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
const db=createClient('https://fkktmbffvwyhgcbppwtv.supabase.co','sb_publishable_26iFCMK3wBuxR1kguUBNdw_lrIx9Ed4');
export async function showClinicPhoto(container,path,alt){if(!path)return;const {data,error}=await db.storage.from('clinic-media').createSignedUrl(path,120);if(error||!data?.signedUrl)return;const img=document.createElement('img');img.alt=alt;img.style.cssText='width:100%;height:100%;max-height:280px;object-fit:cover;border-radius:12px';img.onload=()=>container.replaceChildren(img);img.src=data.signedUrl;}

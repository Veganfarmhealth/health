/* Optional Feature 19 parallax. Never reads GPS, account data, or booking state. */
(() => {
 const card=document.querySelector('.hero-visual .clinical-visual');
 const stage=document.querySelector('.hero-visual');
 if(!card||!stage||!matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)').matches)return;
 let frame=0,active=false;
 function reset(){active=false;cancelAnimationFrame(frame);card.style.setProperty('--tilt-x','0deg');card.style.setProperty('--tilt-y','0deg')}
 stage.addEventListener('pointermove',e=>{
  if(e.pointerType!=='mouse')return;
  const r=stage.getBoundingClientRect();
  const x=Math.min(1,Math.max(0,(e.clientX-r.left)/r.width));
  const y=Math.min(1,Math.max(0,(e.clientY-r.top)/r.height));
  active=true;cancelAnimationFrame(frame);
  frame=requestAnimationFrame(()=>{if(!active)return;card.style.setProperty('--tilt-x',((x-.5)*9).toFixed(2)+'deg');card.style.setProperty('--tilt-y',((.5-y)*6).toFixed(2)+'deg')});
 },{passive:true});
 stage.addEventListener('pointerleave',reset);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()});
})();

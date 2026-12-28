/* B07 public localization regression: no Auth, no simulated translations. */
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const site='http://127.0.0.1:4173';let count=0;
function pass(n,ok){assert.ok(ok,n);count++;console.log('PASS B07 locale '+n)}
(async()=>{
const browser=await chromium.launch();try{
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 const page=await context.newPage();
 await page.goto(site+'/support.html',{waitUntil:'domcontentloaded'});
 await page.locator('#vfh-language-selector').waitFor({state:'visible',timeout:30000});
 let nav=0;page.on('framenavigated',frame=>{if(frame===page.mainFrame())nav++});
 await page.locator('#vfh-language-selector').selectOption('hi');
 pass('Hindi support header renders genuine translated text',await page.locator('h1').innerText()==='ग्राहक सहायता केंद्र');
 pass('Hindi category label and button translated',await page.locator('[data-vfh-i18n="category"]').innerText()==='समस्या की श्रेणी'&&await page.locator('#submit').innerText()==='निजी सहायता अनुरोध भेजें');
 pass('language switching does not reload the page',nav===0);
 pass('language applied to page semantics',await page.locator('html').getAttribute('lang')==='hi');
 await page.goto(site+'/privacy-requests.html',{waitUntil:'domcontentloaded'});
 await page.locator('#vfh-language-selector').waitFor({state:'visible',timeout:30000});
 pass('Hindi preference persists across support and privacy pages',await page.locator('h1').innerText()==='गोपनीयता और खाता हटाने के अनुरोध');
 await page.locator('#vfh-language-selector').selectOption('mr');
 pass('Marathi privacy title and request labels translated',await page.locator('h1').innerText()==='गोपनीयता आणि खाते हटवण्याच्या विनंत्या'&&await page.locator('[data-vfh-i18n="dataAccess"]').innerText()==='माझ्या डेटाचा प्रवेश');
 await page.locator('#vfh-language-selector').selectOption('gu');
 pass('Gujarati privacy request title translated',await page.locator('h1').innerText()==='ગોપનીયતા અને એકાઉન્ટ કાઢવાની વિનંતીઓ');
 const unknown=await page.evaluate(()=>window.VFLocale.t('unknown_missing_translation_key'));
 pass('missing dictionary entry falls back safely without inventing clinical translation',unknown==='unknown_missing_translation_key');
 await page.evaluate(()=>window.VFLocale.setLanguage('unexpected'));
 pass('unsupported language falls back to English',await page.locator('h1').innerText()==='Privacy & account deletion requests');
 for(const width of [320,360,390,430,768,1440]){await page.setViewportSize({width,height:900});
  pass('translated privacy page fits viewport '+width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));}
 await page.goto(site+'/support.html',{waitUntil:'domcontentloaded'});
 await page.locator('#vfh-language-selector').waitFor({state:'visible',timeout:30000});
 await page.locator('#vfh-language-selector').selectOption('gu');
 for(const width of [320,360,390,430,768,1440]){await page.setViewportSize({width,height:900});
  pass('translated support page fits viewport '+width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));}
 pass('no patient or user content is tagged for translation',await page.locator('[data-vfh-i18n] textarea').count()===0);
 await context.close();
}finally{await browser.close()}
console.log('B07 LOCALE BROWSER '+count+' PASS; four languages, static labels and six widths');
})().catch(err=>{console.error('FAIL B07 locale '+String(err.stack||err));process.exitCode=1});

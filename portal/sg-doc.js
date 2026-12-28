/* SkyGuard shared document engine — estimates/invoices layout + PDF, report PDF.
   Used by /admin/ and /report/. Needs portal/jspdf.min.js and portal/sg-fonts.js loaded first. */
(function(){
const BASE=(document.currentScript&&document.currentScript.src)?document.currentScript.src.replace(/[^/]*$/,''):'/portal/';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const r2=n=>Math.round((+n||0)*100)/100;
const money=n=>(n<0?'-$':'$')+Math.abs(+n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const num2=n=>(n<0?'-':'')+Math.abs(+n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const qtyFmt=n=>(+n||0).toLocaleString('en-US',{maximumFractionDigits:2});
const iso=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
const today=()=>iso(new Date());
const addDays=(s,n)=>{const d=new Date((s||today())+'T12:00');d.setDate(d.getDate()+(+n||0));return iso(d)};
const fmtD=s=>s?new Date(String(s).slice(0,10)+'T12:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'';
const fmtLong=s=>s?new Date(String(s).slice(0,10)+'T12:00').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'}):'';
const mdy=s=>{if(!s)return'';const [y,m,d]=s.split('-');return `${+m}/${+d}/${y}`};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const token=(n=24)=>{const a='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789',u=new Uint32Array(n);crypto.getRandomValues(u);return [...u].map(x=>a[x%a.length]).join('')};
const clone=o=>JSON.parse(JSON.stringify(o??null));

const DEFAULTS={v:3,
 biz:{name:'SkyGuard Services LLC',web:'SkyGuard-Services.com',address:'105 W Church St\nValley, NE 68064',phone:'(531) 233-9962',email:'billing@skyguard-services.com'},
 logo:'default',noLogo:false,logoLine1:'SkyGUARD',logoLine2:'Services',payLink:'',
 taxRate:0,estDays:30,invDays:0,depositPct:0,numStart:501,advPct:50,
 advTerms:'This advance invoice is due before work is scheduled. The amount paid will be credited on your final invoice. You can pay by mail at the above address, or online at {link}.\n\nIf you have any questions, please email us at {email}.\n\nThank you for your business.',
 payTerms:'Payment is due upon receipt of the invoice after the job is completed.',
 estReqs:'Part 107 Remote Pilot Certificate\nAirspace Authorization\nLiability Insurance',
 estTerms:'Estimate hours are subject to change after project completion. If you have any questions, please email us at {email}.\n\nThank you for your business.',
 invTerms:'Please pay this invoice upon receipt either by mail at the above address, or you can pay it online at {link}.\n\nIf you have any questions, please email us at {email}.\n\nThank you for your business.',
 reportDisclaimer:'This report documents the visible condition of the roof and exterior surfaces as captured by aerial imagery on the inspection date. It is not a guarantee of roof performance, a code compliance review, or an engineering assessment. Conditions not visible from the air, concealed damage, and interior conditions are outside its scope. Findings are offered to support repair, insurance, and purchase decisions made with a qualified contractor or adjuster.',
 pilot:'Kaden Wegner — FAA Part 107 Remote Pilot',aircraft:'',
 services:[
  {name:'Comprehensive Roof Damage Analysis Report',detail:'',unit:'EA',rate:0},
  {name:'Basic Roof Damage Analysis Report',detail:'',unit:'EA',rate:0},
  {name:'Complete Roof Photographic Documentation',detail:'',unit:'EA',rate:0},
  {name:'Targeted Roof Damage Photographic Documentation',detail:'',unit:'EA',rate:0},
  {name:'Drone Video Recording',detail:'',unit:'hrs',rate:115},
  {name:'First Time Customer Promotional offer',detail:'',unit:'EA',rate:-100},
  {name:'Residential roof inspection',detail:'',unit:'EA',rate:175},
  {name:'Storm / insurance damage documentation',detail:'',unit:'EA',rate:200},
  {name:'Real estate aerial photo package',detail:'',unit:'EA',rate:225},
  {name:'Construction progress documentation',detail:'',unit:'visit',rate:250},
  {name:'Orthomosaic map',detail:'',unit:'acre',rate:40},
  {name:'Travel',detail:'',unit:'mi',rate:1}
 ]};
const RENAME=[['full roof photos and report','Comprehensive Roof Inspection & Detailed Damage Report'],['basic photos and report','Aerial Roof Photography & Basic Condition Report']];
function fixTxt(s){const k=String(s??'').trim().toLowerCase().replace(/\s+/g,' ').replace(/\.$/,'');const m=RENAME.find(r=>r[0]===k);return m?m[1]:s}
function fixDoc(d){let ch=false;for(const it of d.items||[])for(const f of ['desc','detail']){const n=fixTxt(it[f]);if(n!==it[f]){it[f]=n;ch=true}}return ch}
let LOGO_DATA='';
/* each invoice carries its own payment link; documents made before that fall back to the old shared link */
const payLinkOf=d=>{const v=d&&d.payLink!=null?d.payLink:(S.payLink||'');return /^https?:\/\//i.test(v||'')?v:(v?'https://'+v:'')};
/* the four service scopes reports are built on */
const GENERAL_LIMITS='All SkyGuard Services LLC aerial inspections and photography services are limited to conditions visible from the drone\'s available viewing angles at the time of service. Services are subject to weather, flight safety, airspace restrictions, physical obstructions, and reasonable operational accessibility.\n\nAerial documentation is non-invasive and does not include physical roof testing, material removal, moisture testing, structural engineering assessments, or verification of concealed damage. Reported damage and observations reflect visible conditions only. Findings do not guarantee identification of every defect or establish the cause, age, or insurance eligibility of documented damage.\n\nAny additional inspection services, specialized imaging, or deliverables must be separately agreed upon in writing.';
const SCOPES=[
 {key:'comprehensive',title:'Comprehensive Roof Damage Analysis Report',short:'Most detailed inspection and reporting option',report:true,
  summary:'A thorough aerial visual inspection of the entire roofing system, with detailed photographic documentation of all safely accessible and visible roof surfaces, components, and areas of concern.',
  deliverables:['Comprehensive PDF roof inspection report','Organized, labeled photographic documentation covering all accessible roof sections','Detailed descriptions of visible damage and deficiencies','Summary of findings and recommended next steps'],limit:''},
 {key:'basic',title:'Basic Roof Damage Analysis Report',short:'Targeted damage assessment with simplified reporting',report:true,
  summary:'A focused aerial visual inspection intended to identify and document significant or readily observable roofing damage without providing exhaustive photographic documentation of every roof surface.',
  deliverables:['Condensed PDF roof damage report','Selected photographs of damaged roof components and significant damaged roof sections','General summary of observed damage and notable concerns'],
  limit:'This option does not include detailed photographic documentation of every roof slope, material, or individual deficiency. Minor damage and less obvious conditions may not be documented.'},
 {key:'photos',title:'Complete Roof Photographic Documentation',short:'Full roof coverage without damage analysis',report:false,
  summary:'A comprehensive aerial photographic survey intended to provide clear, high-resolution imagery of all safely accessible and visible roof surfaces without a formal condition assessment or written damage analysis.',
  deliverables:['High-resolution digital photographs of the entire accessible roof','Organized digital photo collection for customer review, project planning, or future reference'],
  limit:'No formal damage identification, written analysis, annotations, repair recommendations, or inspection report is included. Photos are provided for independent customer evaluation.'},
 {key:'targeted',title:'Targeted Roof Damage Photographic Documentation',short:'Selected damage-area photography only',report:false,
  summary:'A limited aerial photography service intended to document specific damaged roof areas or components identified by the customer or readily visible during the targeted flight.',
  deliverables:['High-resolution digital photographs of the selected damage areas','Supporting overview photographs showing the general location of documented damage','Digital photo collection for independent customer review'],
  limit:'This service does not include a comprehensive roof inspection, documentation of unaffected roof sections, formal damage analysis, written findings, or repair recommendations. Areas not specifically selected or readily observed during the targeted photography may remain undocumented.'}];
const scopeOf=k=>SCOPES.find(x=>x.key===k);
const scopeForService=name=>{const n=String(name||'').toLowerCase();return SCOPES.find(x=>x.title.toLowerCase()===n)||(/comprehensive/.test(n)?SCOPES[0]:/basic/.test(n)?SCOPES[1]:/targeted/.test(n)?SCOPES[3]:/photograph/.test(n)&&/complete|full/.test(n)?SCOPES[2]:null)};
const scopeDisclaimer=sc=>[sc&&sc.limit,GENERAL_LIMITS].filter(Boolean).join('\n\n');
const scopeOf2=n=>SCOPES.some(x=>x.title===n);
function mergeSettings(v){
 v=v||{};const out={...clone(DEFAULTS),...v,biz:{...DEFAULTS.biz,...(v.biz||{})}};
 out.services=(out.services||[]).map(s=>({...s,name:fixTxt(s.name),detail:fixTxt(s.detail)}));
 if(!out.logo&&!out.noLogo)out.logo='default';
 // the offline file stored its built-in shield as a data URI; keep that as "default" so docs stay small
 if(typeof out.logo==='string'&&out.logo.startsWith('data:')&&out.logo.length>60000&&out.logo.length<80000)out.logo='default';
 if(!v.scopesAdded){for(const sc of SCOPES)if(!out.services.some(x=>x.name===sc.title))out.services.unshift({name:sc.title,detail:'',unit:'EA',rate:0});out.services.sort((a,b)=>(scopeOf2(b.name)?1:0)-(scopeOf2(a.name)?1:0));out.scopesAdded=true}
 if(!out.reportDisclaimer||out.reportDisclaimer.startsWith('This report documents the visible condition'))out.reportDisclaimer=GENERAL_LIMITS;
 out.v=3;return out;
}
let S=mergeSettings({}),logoRatio=1495/1597;
function logoSrc(){if(S.noLogo||!S.logo)return'';return S.logo==='default'?LOGO_DATA:S.logo}

/* ---- money ---- */
function payTotal(d){if(Array.isArray(d.payments)&&d.payments.length)return r2(d.payments.reduce((s,p)=>s+(+p.amount||0),0));return r2(+d.paid||0)}
function calc(d){
 const items=d.items||[];
 const sub=r2(items.reduce((s,it)=>s+(+it.qty||0)*(+it.rate||0),0));
 let disc=d.discountType==='amt'?(+d.discount||0):sub*(+d.discount||0)/100;disc=r2(Math.min(Math.max(disc,0),Math.max(sub,0)));
 const tax=r2((sub-disc)*(+d.taxRate||0)/100),total=r2(sub-disc+tax);
 const deposit=d.type==='estimate'?r2(total*(+d.depositPct||0)/100):0;
 const paid=d.type==='invoice'?payTotal(d):0;
 const adv=d.type==='invoice'?r2((d.advances||[]).reduce((s,a)=>s+(+a.amount||0),0)):0;
 return {sub,disc,tax,total,deposit,paid,adv,balance:r2(total-adv-paid)};
}
const statusOf=d=>{
 if(d.type==='invoice'&&d.status!=='void'&&d.status!=='draft'){const c=calc(d);if(c.balance<=0.004&&(c.paid>0||c.adv>0))return 'paid';
  if(d.dueDate&&d.dueDate<today()&&c.balance>0)return 'overdue';if(c.paid>0)return 'partial'}
 return d.status||'draft'};
const LBL={draft:'Draft',sent:'Sent',accepted:'Accepted',declined:'Declined',invoiced:'Final invoiced',paid:'Paid',void:'Void',overdue:'Overdue',partial:'Partly paid'};

/* ---- fonts ---- */
const FONTS={J4:['400','SGJosefin','JosefinSans_400Regular.ttf'],J6:['700','SGJosefin','JosefinSans_700Bold.ttf'],
 O4:['400','SGOpen','OpenSans_400Regular.ttf'],O7:['700','SGOpen','OpenSans_700Bold.ttf'],B4:['400','SGBelle','Bellefair_400Regular.ttf']};
const cssFont=(f,s)=>`${FONTS[f][0]} ${s}px ${FONTS[f][1]}`;
const mctx=document.createElement('canvas').getContext('2d');
const mw=(s,f,size)=>{mctx.font=cssFont(f,size);if('fontKerning' in mctx)mctx.fontKerning='none';return mctx.measureText(s).width};
const tw=(s,f,size,cs)=>mw(s,f,size)+cs*Math.max(0,s.length-1);
function wrap(text,f,size,cs,maxW){
 const out=[];for(const para of String(text||'').split('\n')){let line='';
  for(const w of para.split(/\s+/).filter(Boolean)){const t=line?line+' '+w:w;if(line&&tw(t,f,size,cs)>maxW){out.push(line);line=w}else line=t}
  out.push(line)}
 return out;
}
const fontsReady=(async()=>{
 if(!window.__FONTS)return;const fams={J4:['SGJosefin','400'],J6:['SGJosefin','700'],O4:['SGOpen','400'],O7:['SGOpen','700'],B4:['SGBelle','400']};
 await Promise.all(Object.keys(fams).map(async k=>{try{const ff=new FontFace(fams[k][0],'url(data:font/ttf;base64,'+window.__FONTS[k]+')',{weight:fams[k][1]});document.fonts.add(ff);await ff.load()}catch(e){}}));
})();
const logoReady=(async()=>{try{const r=await fetch(BASE+'invoice-logo.png');const b=await r.blob();LOGO_DATA=await new Promise(res=>{const fr=new FileReader();fr.onload=()=>res(fr.result);fr.readAsDataURL(b)})}catch(e){}})();
const ready=Promise.all([fontsReady,logoReady]);
function measureLogo(){const src=logoSrc();if(!src)return Promise.resolve();return new Promise(res=>{const i=new Image();i.onload=()=>{if(i.naturalHeight)logoRatio=i.naturalWidth/i.naturalHeight;res()};i.onerror=()=>res();i.src=src})}

function layout(d){
 // pick the roomiest spacing that still fits on one page
 const fits=k=>layoutK(d,k).length===1;
 if(fits(1)){let lo=1,hi=1.45;if(fits(hi))return layoutK(d,hi);for(let i=0;i<8;i++){const m=(lo+hi)/2;fits(m)?lo=m:hi=m}return layoutK(d,lo)}
 if(fits(.55)){let lo=.55,hi=1;for(let i=0;i<8;i++){const m=(lo+hi)/2;fits(m)?lo=m:hi=m}return layoutK(d,lo)}
 // still too long: draw it as one tall page and shrink it evenly to fit the sheet
 const tall=layoutK(d,.55,true)[0];let maxY=0;
 for(const o of tall)maxY=Math.max(maxY,o.t==='txt'?o.y+o.size*.3:o.t==='ln'?o.y1:o.y+o.h);
 const s=Math.min(1,(770+4)/maxY);if(s<.72)return layoutK(d,1);
 const dx=612*(1-s)/2,X=v=>v*s+dx,Y=v=>v*s;
 return [tall.map(o=>o.t==='txt'?{...o,x:X(o.x),y:Y(o.y),size:o.size*s,cs:o.cs*s}
  :o.t==='ln'?{...o,x1:X(o.x1),x2:X(o.x2),y1:Y(o.y1),y2:Y(o.y2),w:o.w*s}
  :{...o,x:X(o.x),y:Y(o.y),w:o.w*s,h:o.h*s})];
}
function layoutK(d,k,noBreak){
 const pages=[];let ops,y;const newPage=()=>{ops=[];pages.push(ops)};newPage();
 const BOT=noBreak?1e9:770,TOP=56,X0=40,XI=60.6,XB=81.6,TL=82.4,TR=529.2,CU=230,CQ=338,CX=519.7;
 const T=(s,x,yy,f,size,o={})=>{if(s==null||s==='')return 0;s=String(s);const cs=o.cs||0,w=tw(s,f,size,cs);if(o.al==='r')x-=w;if(o.al==='c')x-=w/2;
  ops.push({t:'txt',s,x,y:yy,f,size,cs,c:o.c||'#111111'});
  if(o.u)ops.push({t:'ln',x1:x,y1:yy+1.8,x2:x+w,y2:yy+1.8,w:.6,c:o.c||'#111111'});
  if(o.link)ops.push({t:'lk',x,y:yy-size*.85,w,h:size*1.1,url:o.link});return w};
 const L=(x1,yy,x2,w=.8)=>ops.push({t:'ln',x1,y1:yy,x2,y2:yy,w,c:'#111111'});
 const need=h=>{if(y+h>BOT){newPage();y=TOP;return true}return false};
 const est=d.type==='estimate',b=S.biz,c=calc(d),cl=d.client;
 T(est?'ESTIMATE':d.kind==='advance'?'ADVANCE INVOICE':'INVOICE',306,45.5,'J4',22.5,{cs:3.1,al:'c'});
 y=64.6;
 const bl=[[b.name,'O7'],[b.web,'O7'],...String(b.address||'').split('\n').map(l=>[l,'O4']),[b.phone,'O7']];
 for(const [s,f] of bl){if(!s)continue;T(s,X0,y,f,11,{cs:1.2});y+=13.7}
 const lg=logoSrc();if(lg){const h=82,w=h*logoRatio;ops.push({t:'img',src:lg,x:CX-w/2,y:33.7,w,h})}
 T(S.logoLine1,CX,135.9,'O7',13.5,{al:'c'});T(S.logoLine2,CX,149.7,'O7',9.5,{al:'c'});
 y-=13.7;
 y+=26;
 T('Date: '+mdy(d.issueDate),X0,y,'O7',11,{cs:1.2});y+=12.8;
 T((est?'Estimate: ':'Invoice: ')+(d.number||''),X0,y,'O7',11,{cs:1.2});
 if(est&&d.dueDate){y+=12.8;T('Valid until: '+mdy(d.dueDate),X0,y,'O7',11,{cs:1.2})}
 if(!est&&d.dueDate&&d.dueDate>d.issueDate){y+=12.8;T('Due: '+mdy(d.dueDate),X0,y,'O7',11,{cs:1.2})}
 if(d.project?.ref){y+=12.8;T('PO: '+d.project.ref,X0,y,'O7',11,{cs:1.2})}
 y+=(est?40:48)*k;T('CLIENT INFORMATION:',X0,y,'J6',12,{cs:2.3});
 const cls=[cl.name,cl.company,...String(cl.address||'').split('\n')].filter(Boolean).flatMap(l=>wrap(l,'B4',14.2,.6,200));
 y+=10.3;for(const l of cls){y+=15;T(l,XI,y,'B4',14.2,{cs:.6})}
 if(!est){y+=40*k;T('ITEMS',X0,y,'J6',11,{cs:2.3});y+=30*k}else y+=50*k;
 const head=()=>{T('DESCRIPTION',TL,y,'J6',10,{cs:2.2});T('UNIT RATE',CU,y,'J6',10,{cs:2.2});T('QUANTITY',CQ,y,'J6',10,{cs:2.2});T('AMOUNT',TR,y,'J6',10,{cs:2.2,al:'r'});y+=17.4;L(TL,y,TR);y+=22};
 need(80);head();
 const rows=d.items.filter(i=>i.desc||i.detail||+i.rate);let last=y-22;
 for(const i of rows){
  const dl=wrap(i.desc,'O4',10,1.1,CU-TL-14),tl=i.detail?wrap(i.detail,'O4',8.5,.6,CU-TL-14):[],h=(dl.length-1)*11.5+tl.length*10.5;
  if(need(h+10)){head()}
  dl.forEach((s,k)=>T(s,TL,y+k*11.5,'O4',10,{cs:1.1}));
  tl.forEach((s,k)=>T(s,TL,y+(dl.length-1)*11.5+(k+1)*10.5,'O4',8.5,{cs:.6,c:'#555555'}));
  T(num2(+i.rate||0),CU,y,'O4',10,{cs:1.1});T(`${qtyFmt(i.qty)} ${i.unit||''}`.trim(),CQ,y,'O4',10,{cs:1.1});
  T(money(r2((+i.qty||0)*(+i.rate||0))),TR,y,'O4',10,{cs:1.1,al:'r'});
  last=y+h;y=last+20*(.5+k/2);
 }
 y=last+16*(.5+k/2);need(70);L(TL,y,TR);y+=24.5*(.5+k/2);
 const tot=[];
 if(c.disc||c.tax){tot.push(['SUBTOTAL',money(c.sub),'J4']);if(c.disc)tot.push([`DISCOUNT${d.discountType==='pct'?` (${+d.discount}%)`:''}`,'-'+money(c.disc),'J4']);if(c.tax)tot.push([`SALES TAX (${+d.taxRate}%)`,money(c.tax),'J4'])}
 if(est){tot.push(['TOTAL',money(c.total),'J6']);if(c.deposit)tot.push([`DEPOSIT DUE (${+d.depositPct}%)`,money(c.deposit),'J4'])}
 else{tot.push(['TOTAL',money(c.total),'J4']);for(const a of d.advances||[])tot.push([`LESS ADVANCE ${a.number}`,'-'+money(+a.amount||0),'J4']);tot.push(['TOTAL PAID',money(c.paid),'J4'],['BALANCE DUE',money(c.balance),'J6'])}
 tot.forEach(([l,v,f],k)=>{if(k)y+=16.4;need(10);T(l,TL,y,f,12.5,{cs:2.1});T(v,TR,y,f,12.5,{cs:1.1,al:'r'})});
 const reqs=String(d.reqs||'').split('\n').map(s=>s.trim()).filter(Boolean);
 if(reqs.length){y+=34*k;need(40);T('QUALIFICATIONS & INSURANCE:',XI,y,'J4',12,{cs:2.1});y+=12;
  for(const r of reqs.flatMap(r=>wrap(r.toUpperCase(),'O4',9.5,1.3,440))){y+=11.4;need(10);T(r,XB,y,'O4',9.5,{cs:1.3})}}
 if(d.notes&&d.notes.trim()){y+=(reqs.length?30:34)*k;need(40);T('JOB DESCRIPTION:',XI,y,'J4',12,{cs:2.1});y+=12.6;
  for(const l of wrap(d.notes,'O4',10,1,447)){y+=10.6;need(10);if(l)T(l,XB,y,'O4',10,{cs:1})}}
 const pt=est?String(d.payTerms??S.payTerms).trim():'';
 if(pt){y+=((reqs.length||d.notes?.trim())?30:34)*k;need(40);T('PAYMENT TERMS:',XI,y,'J4',12,{cs:2.1});y+=12.6;
  for(const l of wrap(pt,'O4',10,1,447)){y+=10.6;need(10);if(l)T(l,XB,y,'O4',10,{cs:1})}}
 if(d.terms&&d.terms.trim()){y+=((reqs.length||d.notes?.trim()||pt)?44:50)*k;rich(d.terms)}
 return pages;
 function rich(text){
  const f='B4',size=14.4,cs=.7,step=15.8,col='#3a3a3a',maxW=425,sp=mw(' ',f,size)+cs;let first=true;
  for(const para of String(text).split('\n')){
   if(!first)y+=para.trim()?step:step*k;first=false;
   if(!para.trim())continue;
   const words=para.split(/\s+/).filter(Boolean).map(w=>w.split(/(\{email\}|\{link\})/).filter(Boolean).map(g=>
    g==='{email}'?{s:b.email||'',u:!!b.email,link:b.email?'mailto:'+b.email:''}
    :g==='{link}'?(payLinkOf(d)?{s:'link',u:1,link:payLinkOf(d),c:'#3d8fcb'}:{s:b.web||'',u:0}):{s:g}));
   let cx=XB;need(size);
   for(const w of words){
    const ww=w.reduce((a,g)=>a+tw(g.s,f,size,cs)+cs,0)-cs;
    if(cx>XB&&cx+ww>XB+maxW){y+=step;need(size);cx=XB}
    for(const g of w){cx+=T(g.s,cx,y,f,size,{cs,c:g.c||col,u:g.u,link:g.link})+cs}
    cx+=sp-cs+cs;
   }
  }
 }
}
function toSVG(ops){
 return `<svg class="page" viewBox="0 0 612 792" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Document page"><rect width="612" height="792" fill="#fff"/>${ops.map(o=>
  o.t==='txt'?`<text x="${o.x.toFixed(2)}" y="${o.y.toFixed(2)}" style="font:${cssFont(o.f,o.size)}" letter-spacing="${o.cs}" fill="${o.c}" xml:space="preserve">${esc(o.s)}</text>`
  :o.t==='ln'?`<line x1="${o.x1.toFixed(2)}" y1="${o.y1.toFixed(2)}" x2="${o.x2.toFixed(2)}" y2="${o.y2.toFixed(2)}" stroke="${o.c}" stroke-width="${o.w}"/>`
  :o.t==='img'?`<image href="${esc(o.src)}" x="${o.x.toFixed(2)}" y="${o.y.toFixed(2)}" width="${o.w.toFixed(2)}" height="${o.h.toFixed(2)}" preserveAspectRatio="xMidYMid meet"/>`:'').join('')}</svg>`;
}
function pdfFonts(pdf){for(const k in FONTS){pdf.addFileToVFS(FONTS[k][2],window.__FONTS[k]);pdf.addFont(FONTS[k][2],'SG'+k,'normal')}}
async function buildPDF(d){
 await ready;const {jsPDF}=window.jspdf,pdf=new jsPDF({unit:'pt',format:'letter'});pdfFonts(pdf);
 layout(d).forEach((ops,i)=>{if(i)pdf.addPage();for(const o of ops){
  if(o.t==='txt'){pdf.setFont('SG'+o.f,'normal');pdf.setFontSize(o.size);pdf.setTextColor(o.c);pdf.text(o.s,o.x,o.y,{charSpace:o.cs})}
  else if(o.t==='ln'){pdf.setDrawColor(o.c);pdf.setLineWidth(o.w);pdf.line(o.x1,o.y1,o.x2,o.y2)}
  else if(o.t==='img'){try{pdf.addImage(o.src,/^data:image\/png/.test(o.src)?'PNG':'JPEG',o.x,o.y,o.w,o.h)}catch(e){}}
  else if(o.t==='lk'&&/^(https:|mailto:)/.test(o.url)){pdf.link(o.x,o.y,o.w,o.h,{url:o.url})}}});
 pdf.setProperties({title:`${d.type==='estimate'?'Estimate':'Invoice'} ${d.number}`,author:S.biz.name});
 return pdf.output('blob');
}
const docTitle=d=>d.type==='estimate'?'Estimate':d.kind==='advance'?'Advance Invoice':'Invoice';
const docFileName=d=>`${d.number}${d.client?.name?' - '+d.client.name:''}`.replace(/[\\/:*?"<>|]/g,'').slice(0,120)+'.pdf';
function renderPages(d){return layout(d).map(toSVG).join('')}
function plainTerms(t,d){return String(t||'').replace(/\{email\}/g,S.biz.email||'').replace(/\{link\}/g,(d&&payLinkOf(d))||S.biz.web||'')}
function saveBlob(name,blob){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),8000)}

/* ================= REPORT PAGES + PDF ================= */
const STAGES=[
 {k:'scheduled',t:'Inspection scheduled',c:'Your inspection is on the calendar.'},
 {k:'flown',t:'Flight complete',c:'Aerial images have been captured on site.'},
 {k:'processing',t:'Processing images',c:'Images are being sorted, checked and enhanced.'},
 {k:'writing',t:'Writing the report',c:'Findings are being documented and annotated.'},
 {k:'review',t:'Final review',c:'The report is getting a last quality check.'},
 {k:'delivered',t:'Report delivered',c:'Your report is ready to view and download.'}];
const SEV={info:{t:'Note',c:'#4b5d70'},minor:{t:'Minor',c:'#1d7f46'},moderate:{t:'Moderate',c:'#c27a00'},severe:{t:'Severe',c:'#b42318'}};
const COND={excellent:{t:'Excellent',c:'#1d7f46'},good:{t:'Good',c:'#2f8f5b'},fair:{t:'Fair',c:'#c27a00'},poor:{t:'Poor',c:'#d4520a'},critical:{t:'Needs immediate attention',c:'#b42318'}};

/* report page types — shared by the admin editor, the customer page and the PDF */
const MARKER_LABELS=['Roof Drain','Plumbing Vent','Exhaust Fan','Exhaust Vent','Round Flue Pipe','Gooseneck Exhaust Vent','Cylindrical Vent Stack','Centrifugal Upblast Exhaust Fan','Metal Chimney Stack','Masonry Chimney','HVAC Unit','Skylight','Pipe Boot','Satellite Dish','Tear in roof material','Crack','Ponding water','Hail impact','Missing shingle','Damaged flashing'];
const SIDE_LABELS=['Northwest Face','West Corner','Southwest Face','South Corner','Southeast Face','East Corner','Northeast Face','North Corner'];
/* label suggestions per kind of annotated page — the wording used in SkyGuard reports */
const LABELS={closeup:['Roof surface - Detail 1','Roof surface - Detail 2','Roof surface - Detail 3','Roof surface - Detail 4'],
 elements:['Pipe jack','Roof vent','Roof valley','Chimney base','Pole base','Vent','Exhaust fan','HVAC unit','Skylight','Roof drain','Satellite dish','Pipe boot'],
 gutters:['Gutter condition','Apparent missing downspout','Vegetation within gutter','Debris within gutter','Detached gutter section','Downspout'],
 anomalies:['Apparent missing section','Apparent missing or displaced roofing material','Displaced roofing material','Displaced / loose roof piece','Visible panel deformation','Discoloration difference','Apparent moss growth','Rust-colored discoloration','Apparent ponding','Tear in roof material']};
const KIND_T={closeup:'Close-ups',elements:'Elements',gutters:'Gutters',anomalies:'Anomalies',metals:'Roof Metals'};
LABELS.metals=['Turtle vent','Pipe jack','Valley','Gutter apron','Ridge vent','Box vent','Exhaust vent','Drip edge','Step flashing','Chimney flashing','Skylight','Satellite dish'];
const SIDE_RES=['Front Face','Front-Right Corner','Right Face','Rear-Right Corner','Rear Face','Rear-Left Corner','Left Face','Front-Left Corner'];
const SLOPES=['Front Slope','Right Slope','Rear Slope','Left Slope'];
/* report wording by inspection level ({b} building, {d} date, {biz} company, {secs} roof sections, {pg} gallery page) */
const OBS=['aged and visibly weathered','multiple areas of apparent damage','missing or displaced roofing material','localized deformation','dark spotting','apparent moss growth','rust-colored discoloration','substantial color variation among roof panels','apparent ponding','debris accumulation','vegetation within gutters'];
const RTEXT={
 basic:{level:'Basic Inspection',covH:'Basic inspection coverage',
  cov:'This basic report includes {list}. Original unannotated photographs are available through the gallery on page {pg}.',
  disc:'This report documents the basic aerial visual roof inspection of {b} conducted by {biz} on {d}. The report includes roof overviews, exterior perspectives, selected close-up photographs of roof surfaces, roof accessories and visible conditions. The corresponding client gallery provides the original unannotated aerial photographs.',
  basis:'Descriptions and labels reflect exterior conditions apparent in the imagery at the time of capture. Terms such as rust-colored surface areas, differing panel colors and apparent missing or displaced material are photographic observations; they do not, by themselves, establish material composition, cause, age, extent or the condition of concealed components.',
  method:'The inspection was conducted remotely using aerial photographs. It did not include walking the roof, opening roof assemblies, interior or structural examination, moisture testing, material sampling or engineering analysis. Image visibility is influenced by flight angle, obstruction, lighting and resolution. This report documents conditions visible in the recorded imagery and does not establish the cause or timing of any observed condition, verify watertightness or certify structural integrity.',
  thanks:'Thank you for choosing SkyGuard. This basic inspection report documents the photographed roof conditions and includes access to the original unannotated images supplied with the inspection.'},
 residential:{level:'Residential Inspection',covH:'Inspection coverage',
  cov:'This report includes {list}. Each slope includes a marked test area with close-ups of the circled conditions. Original unannotated photographs are available through the gallery on page {pg}.',
  recH:'Recommendation',rec:'An in-person roof inspection by a qualified roofing contractor or insurance adjuster is recommended to confirm the severity of each condition marked in this report. Routine roof maintenance, either by the owner or through a roof maintenance program, is also recommended.',
  disc:'This report documents the aerial visual roof inspection of {b} conducted by {biz} on {d}. The report includes roof overviews, exterior side views, each roof slope with a marked test area, close-up photographs of the circled conditions, and roof metals and penetrations. The corresponding client gallery provides the original unannotated aerial photographs.',
  basis:'Circles mark apparent surface irregularities visible in the imagery at the time of capture, such as granule loss, blemishes, bruising-like marks or exposed mat. These are photographic observations; they do not, by themselves, confirm hail or impact damage, establish cause, age or extent, or show the condition of concealed components. Test areas are approximate and are shown for reference only.',
  method:'The inspection was conducted remotely using aerial photographs. It did not include walking the roof, lifting shingles, interior or attic examination, moisture testing, material sampling or engineering analysis. Image visibility is influenced by flight angle, obstruction, lighting and resolution. This report documents conditions visible in the recorded imagery and does not determine insurance coverage, establish the cause or timing of any observed condition, verify watertightness or certify roof performance.',
  thanks:'Thank you for choosing SkyGuard. This report documents the photographed roof conditions and includes access to the original unannotated images supplied with the inspection.'},
 comprehensive:{level:'Comprehensive Inspection',covH:'Comprehensive photo coverage',
  cov:'This comprehensive report includes roof overviews and close-up photographs covering every roof section, including the roof surfaces, gutters, penetrations, and visible conditions. The full set of unannotated photographs is available through the gallery on page {pg}.',
  disc:'This report documents the comprehensive aerial visual inspection of the {b} roof conducted by {biz} on {d}. Close-up photographs were taken throughout every section of the roof{secs}, roof surfaces, roof penetrations, gutters, and visible conditions. The accompanying client gallery provides the full set of unannotated photographs.',
  basis:'Descriptions and labels record apparent exterior conditions visible in the aerial imagery at the time of capture. Terms describing missing or displaced material, deformation, discoloration, rust-colored areas, or apparent moss growth are visual observations, not laboratory identification or confirmation of cause, timing, material condition, or concealed damage.',
  method:'The work was performed remotely using aerial imagery. It did not include roof walking, interior or structural examination, opening of assemblies, moisture testing, material sampling, or engineering analysis. Visibility may be affected by camera angle, lighting, obstructions, and image resolution. Conditions hidden from view cannot be documented through aerial photography alone. This report does not determine damage cause or age, prescribe repairs, establish code compliance, or certify or warrant roof performance, condition, or watertightness.',
  thanks:'Thank you for choosing SkyGuard. The comprehensive report includes close-up imagery of the roof, and the corresponding original unannotated photographs are accessible through the client gallery.'}};
const joinList=a=>a.length<2?(a[0]||''):a.length===2?a.join(' and '):a.slice(0,-1).join(', ')+' and '+a[a.length-1];
function coverageList(sections){const k=new Set();(sections||[]).forEach(s=>{if(s.type==='top')k.add('top');if(s.type==='photos'&&/side/i.test(s.title))k.add('side');if(s.type==='slope'||s.type==='hits')k.add('slopes');if(s.type==='annotated')k.add(s.kind||(s.mode==='zoom'?'closeup':'elements'))});
 const n=(sections||[]).filter(s=>s.type==='annotated'&&s.kind==='anomalies').reduce((a,s)=>a+(s.markers||[]).filter(m=>m.photoId).length,0);
 const o=[];if(k.has('top'))o.push('an overall roof view');if(k.has('side'))o.push('exterior side views');if(k.has('closeup'))o.push('selected roof-surface close-ups');if(k.has('elements'))o.push('visible roof elements');if(k.has('gutters'))o.push('gutter conditions');if(k.has('anomalies'))o.push(n===1?'a documented anomaly':'documented anomalies');if(k.has('slopes'))o.push(`each roof slope (${(sections||[]).filter(s=>s.type==='slope').length||'all'})`);if(k.has('metals'))o.push('roof metals and penetrations');
 return joinList(o.length?o:['roof overviews and selected close-up photographs'])}
function fillText(t,v){return String(t||'').replace(/\{(\w+)\}/g,(m,k)=>v[k]??'')}
/* compose a roof-condition sentence from ticked observations */
function conditionSentence(obs){const a=(obs||[]).filter(Boolean);if(!a.length)return'';const first=/^(aged|weathered|worn)/.test(a[0])?a.shift():'';
 const lead=first?`The roof appears ${first}`:'The roof shows';const rest=a.slice(0,4),more=a.slice(4);
 return `${lead}${rest.length?`, with ${joinList(rest)}`:''}.${more.length?` Photographs also show ${joinList(more)}.`:''}`}
const SECTION_TYPES={
 slope:{t:'Slope',d:'Slope photo + top view with the slope highlighted in yellow'},
 hits:{t:'Test area',d:'Test-square photo with circles + automatic close-up tiles of each circle'},
 top:{t:'Top view',d:'One large overhead photo with a north arrow'},
 photos:{t:'Photo page',d:'1, 2, 4, 6 or 8 labeled photos per page'},
 closing:{t:'Disclaimer & photo link',d:'Inspection disclosure, thank-you note and a QR code to the photo gallery'},
 annotated:{t:'Annotated roof area',d:'Overview photo with numbered markers + close-ups'},
 compare:{t:'Before / after',d:'Original next to a simulated or thermal image'},
 recs:{t:'Recommendations & options',d:'Maintenance options with price ranges'},
 text:{t:'Text page',d:'A page of notes or explanation'}};
function newSection(kind,group){
 const id=uid(),g=group||'';
 if(kind==='top')return {id,type:'top',title:'Top View',photoId:'',north:{show:true,angle:0}};
 if(kind==='top2')return {id,type:'photos',title:'Top View',layout:'2',items:[{photoId:'',label:''},{photoId:'',label:''}]};
 if(KIND_T[kind])return {id,type:'annotated',kind,mode:kind==='closeup'?'zoom':'circles',group:g,title:kind==='metals'?(g?`${g} - Roof Metals`:'Roof Metals'):g?`${g} - ${KIND_T[kind]}`:`Roof ${KIND_T[kind]}`,mainId:'',north:{show:true,angle:0},markers:[]};
 if(kind==='closing')return {id,type:'closing',title:'Disclaimer and Photo Link'};
 if(kind==='side_res')return {id,type:'photos',title:'Side Views',layout:'8',items:SIDE_RES.map(l=>({photoId:'',label:l}))};
 if(kind==='slope')return {id,type:'slope',title:g||'Front Slope',group:g||'Front Slope',photoId:'',topId:'',polys:[]};
 if(kind==='hits')return {id,type:'hits',title:g||'Front Slope',group:g||'Front Slope',photoId:'',caption:'This image makes up less than 1 SQ',hits:[],r:.018,zoom:2.6};
 if(kind==='side')return {id,type:'photos',title:'Side Views',layout:'8',items:SIDE_LABELS.map(l=>({photoId:'',label:l}))};
 if(kind==='photos')return {id,type:'photos',title:'Photos',layout:'4',items:[]};
 if(kind==='annotated')return {id,type:'annotated',title:'Roof Area',mainId:'',north:{show:true,angle:0},markers:[]};
 if(kind==='cleaning')return {id,type:'compare',title:'Simulated Roof Cleaning Preview',bannerTitle:'SIMULATED CLEANING VISUALIZATION',bannerText:'Right-hand images illustrate a possible cleaned appearance, not completed work. Actual cleaning results may vary based on roof material and condition.',leftLabel:'Original aerial imagery',rightLabel:'Simulated visualization',pairs:[{a:'',b:''},{a:'',b:''}]};
 if(kind==='thermal')return {id,type:'compare',title:'Illustrative Thermal Preview',bannerTitle:'SIMULATED / ILLUSTRATIVE THERMAL PREVIEW',bannerText:'False-color images are illustrative only and are not verified radiometric thermal data. No temperature or moisture conclusions should be drawn from them. Thermal inspection is not included in the estimate.',leftLabel:'Original aerial imagery',rightLabel:'Illustrative false-color visualization',pairs:[{a:'',b:''},{a:'',b:''}]};
 if(kind==='compare')return {id,type:'compare',title:'Before & After',bannerTitle:'',bannerText:'',leftLabel:'Before',rightLabel:'After',pairs:[{a:'',b:''}]};
 if(kind==='recs')return {id,type:'recs',title:'Recommendations & Photo Link',heading:'For Your Consideration: Roof Maintenance Options',
  intro:"To keep your roofing system healthy long-term and stop small issues from becoming costly repairs, we recommend the following options based on the roof's current condition.",
  options:[{title:'Annual Roof Maintenance Plan',desc:'Yearly inspection, gutter cleaning, minor sealant touch-ups, and priority scheduling for storm response.',price:'$500 – $1,500'},
   {title:'Full Roof Cleaning',desc:'Safe removal of moss, debris, algae, and buildup that can cause long-term damage or deterioration. Final price depends on roof pitch, size, and level of buildup.',price:'$7,500 – $10,000'}],
  extrasTitle:'Minor Repairs & Upgrades (à la carte)',extras:[{name:'Chimney counterflashing (install or replace)',price:'$400 – $850'},{name:'Chimney cap installation',price:'$250 – $600'},{name:'Re-sealing problem seams / penetrations',price:'$200 – $500'}],
  extrasNote:'Re-sealing includes pipe boots, exposed fasteners, skylight corners, and similar penetrations.',footnote:'All prices are estimates and may change after an on-site assessment.',
  closingNote:'Non-annotated aerial photos are provided with completed inspection reports.',galleryLink:true,
  servicesTitle:'Need any of these services?',servicesText:'For maintenance and repair work, contact a qualified local roofing contractor to verify conditions and provide a site-specific quote.',servicesLabel:'Contractor services',servicesUrl:''};
 return {id,type:'text',title:'Notes',body:''};
}
const defaultSections=()=>[newSection('top'),newSection('side'),newSection('closing')];
function sectionPhotoIds(s){const o=[];if(!s)return o;
 if(s.type==='top'&&s.photoId)o.push(s.photoId);
 if(s.type==='slope'){s.photoId&&o.push(s.photoId);s.topId&&o.push(s.topId)}
 if(s.type==='hits'){s.photoId&&o.push(s.photoId);(s.tiles||[]).forEach(t=>t.photoId&&o.push(t.photoId))}
 if(s.type==='photos')(s.items||[]).forEach(i=>i.photoId&&o.push(i.photoId));
 if(s.type==='annotated'){s.mainId&&o.push(s.mainId);(s.markers||[]).forEach(m=>m.photoId&&o.push(m.photoId))}
 if(s.type==='compare')(s.pairs||[]).forEach(p=>{p.a&&o.push(p.a);p.b&&o.push(p.b)});
 return o}
const PER={'1':1,'2':2,'4':4,'6':6,'8':8};
function sectionPages(s){ // how many PDF pages a section takes
 if(s.type==='photos')return Math.max(1,Math.ceil((s.items||[]).filter(i=>i.photoId).length/(PER[s.layout]||4)));
 if(s.type==='annotated')return Math.max(1,Math.ceil((s.markers||[]).length/(s.kind==='metals'?10:4)));
 if(s.type==='slope'||s.type==='hits')return 1;
 if(s.type==='closing'||s.type==='top')return 1;
 if(s.type==='compare')return Math.max(1,Math.ceil((s.pairs||[]).filter(p=>p.a||p.b).length/2));
 return 1}

/* a photo the page already showed can sit in the browser cache without the CORS header, which blanks it in the PDF — always fetch a fresh copy */
const corsFetch=url=>fetch(url,{mode:'cors',cache:'no-store',credentials:'omit'});
async function imgData(url,maxW,q,aspect){
 const r=await corsFetch(url);if(!r.ok)throw new Error('img '+r.status);const b=await r.blob();
 const bm=await createImageBitmap(b);let sx=0,sy=0,sw=bm.width,sh=bm.height;
 if(aspect){if(sw/sh>aspect){const cw=sh*aspect;sx=(sw-cw)/2;sw=cw}else{const ch=sw/aspect;sy=(sh-ch)/2;sh=ch}}
 const sc=Math.min(1,maxW/sw),cv=document.createElement('canvas');cv.width=Math.max(1,Math.round(sw*sc));cv.height=Math.max(1,Math.round(sh*sc));
 const cx=cv.getContext('2d');cx.imageSmoothingQuality='high';cx.drawImage(bm,sx,sy,sw,sh,0,0,cv.width,cv.height);
 bm.close&&bm.close();return {data:cv.toDataURL('image/jpeg',q||.82),w:cv.width,h:cv.height};
}

const STATES={AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',DC:'District of Columbia'};
function locFrom(lines){const l=String((lines||[]).slice(-1)[0]||''),m=l.match(/^(.*?),?\s+([A-Z]{2})\b/);return m&&STATES[m[2]]?`${m[1].replace(/,$/,'')}, ${STATES[m[2]]}`:l}
let qrP=null;
function qrMatrix(url){return (qrP||=new Promise(res=>{if(window.qrcode)return res(window.qrcode);const sc=document.createElement('script');sc.src=new URL('../portal/qrcode.js',location.href).href;sc.onload=()=>res(window.qrcode);sc.onerror=()=>{qrP=null;res(null)};document.head.appendChild(sc)})).then(Q=>{if(!Q)return null;try{const q=Q(0,'M');q.addData(url);q.make();const n=q.getModuleCount();return{n,dark:(r,c)=>q.isDark(r,c)}}catch(e){return null}})}
const bmCache=new Map();
async function bitmapOf(url){if(bmCache.has(url))return bmCache.get(url);const pr=(async()=>{const r=await corsFetch(url);if(!r.ok)throw new Error('img '+r.status);return createImageBitmap(await r.blob())})();bmCache.set(url,pr);pr.catch(()=>bmCache.delete(url));return pr}
/* a square close-up cut out of a photo around (cx,cy) — side is a fraction of the photo width */
async function cropData(url,cx,cy,side,outW=420,aspect=1){const bm=await bitmapOf(url);let sw=Math.max(8,(side??9)*bm.width),sh=sw/aspect;
 if(sh>bm.height){sh=bm.height;sw=sh*aspect}if(sw>bm.width){sw=bm.width;sh=sw/aspect}
 const sx=Math.min(bm.width-sw,Math.max(0,cx*bm.width-sw/2)),sy=Math.min(bm.height-sh,Math.max(0,cy*bm.height-sh/2));
 const cv=document.createElement('canvas');cv.width=outW;cv.height=Math.round(outW/aspect);const cx2=cv.getContext('2d');cx2.imageSmoothingQuality='high';cx2.drawImage(bm,sx,sy,sw,sh,0,0,cv.width,cv.height);
 return {data:cv.toDataURL('image/jpeg',.85),ox:(cx*bm.width-sx)/sw,oy:(cy*bm.height-sy)/sh,scale:bm.width/sw}}
/* shape (width ÷ height) of the close-up box for marker i on an annotated page — the editor uses the same numbers */
function markerBoxAspect(s,i){const per=s.kind==='metals'?10:4,n=Math.min(per,(s.markers||[]).length-Math.floor(i/per)*per);
 if(s.kind==='metals'){const tw=542/5;return (tw-4)/Math.round(tw*.82)}return n===1?542/308:n===2?261/210:241/136}
/* rep: {title,number,client,site,inspectionDate,deliveredDate,condition,summary,recommendations,details,findings,photos:[{id,caption,category,thumbUrl,webUrl,origUrl}],sections,coverPhotoId,disclaimer}
   opts: {findings:true, appendix:false, galleryUrl}  onProg(fraction,text) */
async function buildReportPDF(rep,opts={},onProg=()=>{}){
 await ready;const {jsPDF}=window.jspdf,pdf=new jsPDF({unit:'pt',format:'letter'});pdfFonts(pdf);
 const W=612,H=792,X0=35,X1=577,CW=X1-X0,TOP=96,BOT=744;
 const NAVY='#132942',BLUE='#1A5EA3',INK='#1f1f24',MUTE='#6b6b73',LINE='#dcdcde',BG='#f1f0f0',YEL='#FFED00';
 const photos=rep.photos||[],byId=Object.fromEntries(photos.map((p,i)=>[p.id,{...p,n:i+1}]));
 const sections=(rep.sections||[]),findings=(opts.findings===false?[]:(rep.findings||[]));
 const siteLines=String(rep.site||'').split('\n').map(s=>s.trim()).filter(Boolean),addr=siteLines.join(', ');
 const dateL=fmtLong(rep.inspectionDate),dateS=fmtD(rep.inspectionDate),T=RTEXT[rep.scopeKind]||RTEXT.basic,bName=rep.building||'',pilotName=String(rep.pilot||S.pilot||'').split(/\s+[—–-]\s+/)[0]||'';
 const font=(f,s,c)=>{pdf.setFont('SG'+f,'normal');pdf.setFontSize(s);pdf.setTextColor(c||INK)};
 const text=(s,x,y,o={})=>pdf.text(String(s??''),x,y,{charSpace:o.cs||0,align:o.al||'left'});
 const wrapL=(s,f,size,w)=>{font(f,size);return pdf.splitTextToSize(String(s||''),w)};
 const lg=logoSrc();
 /* image cache + progress */
 let total=1,done=0,failed=0,lastErr=null;const cache=new Map();
 const want=(id,k)=>{if(id&&byId[id])total++};
 const getImg=async(p,maxW,aspect)=>{const key=p.id+':'+maxW+':'+(aspect?aspect.toFixed(3):'');if(cache.has(key))return cache.get(key);
  let v=null;try{v=await imgData(p.webUrl||p.origUrl,maxW,maxW>1200?.85:.8,aspect)}catch(e){try{v=await imgData(p.thumbUrl,maxW,.8,aspect)}catch(e2){failed++;lastErr=e2}}
  cache.set(key,v);done++;onProg(Math.min(.97,done/Math.max(1,total)),`Preparing photos ${Math.min(done,total)} of ${total}`);return v};
 const coverImg=async(id,x,y,w,h,maxW=1100)=>{const p=byId[id];pdf.setFillColor('#2a2a2a');pdf.rect(x,y,w,h,'F');if(p){const im=await getImg(p,maxW,w/h);if(im)pdf.addImage(im.data,'JPEG',x,y,w,h,undefined,'FAST')}
  pdf.setDrawColor('#000');pdf.setLineWidth(.7);pdf.rect(x,y,w,h,'S')};
 const containImg=async(id,x,y,w,h,maxW=1600)=>{pdf.setFillColor('#111');pdf.rect(x,y,w,h,'F');const p=byId[id];let r={x,y,w,h};
  if(p){const im=await getImg(p,maxW);if(im){const sc=Math.min(w/im.w,h/im.h),iw=im.w*sc,ih=im.h*sc;r={x:x+(w-iw)/2,y:y+(h-ih)/2,w:iw,h:ih};pdf.addImage(im.data,'JPEG',r.x,r.y,iw,ih,undefined,'FAST')}}
  pdf.setDrawColor('#000');pdf.setLineWidth(.7);pdf.rect(x,y,w,h,'S');return r};
 const outlined=(s,x,y,size,col=YEL)=>{font('O7',size,'#000');for(const [dx,dy] of [[-.8,0],[.8,0],[0,-.8],[0,.8],[-.6,-.6],[.6,.6],[-.6,.6],[.6,-.6]])text(s,x+dx,y+dy);font('O7',size,col);text(s,x,y)};
 /* page chrome */
 let pageNo=0;const sectionStart=[];
 const chrome=(title,sub)=>{if(pageNo)pdf.addPage();pageNo++;
  pdf.setFillColor(BG);pdf.rect(0,0,W,H,'F');pdf.setFillColor('#ffffff');pdf.rect(0,0,W,78,'F');pdf.setFillColor(BLUE);pdf.rect(0,78,W,3,'F');
  pdf.setFillColor('#ffffff');pdf.rect(0,758,W,34,'F');pdf.setDrawColor(LINE);pdf.setLineWidth(.6);pdf.line(0,758,W,758);
  let bx=24;if(lg){try{const h=46,w=h*logoRatio;pdf.addImage(lg,'PNG',24,16,w,h);bx=24+w+14}catch(e){}}
  font('O7',15,NAVY);text(S.biz.name||'SkyGuard Services LLC',bx,33);font('O4',8,'#5c6675');text('Aerial Inspection & Imaging',bx,46);text('FAA Part 107 Certified',bx,57);
  font('O7',15,INK);text(title,X1+8,34,{al:'right'});font('O4',8,MUTE);text(sub??[siteLines.join(' | '),dateS].filter(Boolean).join('  ·  '),X1+8,49,{al:'right'})};
 const footers=()=>{const n=pdf.getNumberOfPages();for(let p=1;p<=n;p++){pdf.setPage(p);
  let fx=24;if(lg){try{pdf.addImage(lg,'PNG',24,764,18*logoRatio,18);fx=24+18*logoRatio+8}catch(e){}}
  font('O7',7.5,INK);text(`Aerial imagery by ${S.biz.name||'SkyGuard Services LLC'}`,fx,771);font('O4',7,MUTE);text(`${pilotName?'Pilot: '+pilotName+'  ·  ':''}FAA Part 107 Certified`,fx,781);
  font('O4',7.5,MUTE);text([siteLines.slice(-1)[0]||'',dateS].filter(Boolean).join('  ·  ').slice(0,70),305,776,{al:'center'});font('O7',7.5,INK);text(`Page ${p} of ${n}`,X1+8,776,{al:'right'})}};
 const card=(x,y,w,h)=>{pdf.setFillColor('#ffffff');pdf.rect(x,y,w,h,'F');pdf.setFillColor(BLUE);pdf.rect(x,y,w,3,'F')};
 const northArrow=(cx,cyN,ang)=>{const a=(+ang||0)*Math.PI/180,rot=(dx,dy)=>[cx+dx*Math.cos(a)-dy*Math.sin(a),cyN+dx*Math.sin(a)+dy*Math.cos(a)];
  const tip=rot(0,-22),l=rot(-9,-9),rr=rot(9,-9);pdf.setFillColor(YEL);pdf.setDrawColor('#000');pdf.setLineWidth(.8);pdf.triangle(tip[0],tip[1],l[0],l[1],rr[0],rr[1],'FD');pdf.circle(cx,cyN,10,'FD');font('O7',10,'#000');text('N',cx,cyN+3.6,{al:'center'})};
 let closingPage=0;
 const cropBox=async(m,x,y,w,h)=>{const p=byId[m.photoId],c=m.crop||{};pdf.setFillColor('#2a2a2a');pdf.rect(x,y,w,h,'F');
  try{const d=await cropData(p.webUrl||p.origUrl,c.cx??.5,c.cy??.5,c.side??9,Math.min(1400,Math.round(w*3)),w/h);pdf.addImage(d.data,'JPEG',x,y,w,h,undefined,'FAST')}catch(e){failed++}
  done++;onProg(Math.min(.97,done/Math.max(1,total)),'Preparing photos');pdf.setDrawColor('#000');pdf.setLineWidth(.7);pdf.rect(x,y,w,h,'S')};

 /* count images for progress */
 sections.forEach(s=>sectionPhotoIds(s).forEach(id=>want(id)));findings.forEach(f=>(f.photoIds||[]).forEach(id=>want(id)));
 const app=opts.appendix?photos.filter(p=>!p.x):[];app.forEach(p=>want(p.id));
 const coverId=rep.coverPhotoId&&byId[rep.coverPhotoId]?rep.coverPhotoId:(photos.find(p=>!p.x)||{}).id;want(coverId);

 /* ---- page 1: overview ---- */
 chrome(rep.title||'Roof Inspection Report',`Prepared ${fmtLong(rep.deliveredDate||today())}`);
 font('O7',7,BLUE);text('PROPERTY',X0-11,107,{cs:.4});font('O7',17,INK);text(siteLines[0]||rep.title||'',X0-11,126);font('O4',9.5,MUTE);text([siteLines.slice(1).join(', '),bName,rep.scopeKind?T.level:''].filter(Boolean).join('  |  '),X0-11,139);
 [['Inspection date',dateL],['Drone pilot',pilotName?pilotName+', FAA Part 107':''],['Aerial imagery',S.biz.name]].filter(r=>r[1]).forEach((r,i)=>{font('O4',7.5,MUTE);text(r[0],350,107+i*14);font('O7',7.5,INK);text(r[1],X1+8,107+i*14,{al:'right'})});
 await coverImg(coverId,X0-11,156,CW+22,308,1800);pdf.setLineWidth(1.4);pdf.rect(X0-11,156,CW+22,308,'S');
 const cy=478,ch=BOT-cy-6,cw2=(CW+22-14)/2;card(X0-11,cy,cw2,ch);card(X0-11+cw2+14,cy,cw2,ch);
 font('O7',11,INK);text('Contents',X0+3,cy+24);pdf.setDrawColor(INK);pdf.setLineWidth(.6);pdf.line(X0+3,cy+31,X0-11+cw2-14,cy+31);
 const sx=X0-11+cw2+14+14,sw=cw2-28;font('O7',11,INK);text('Summary',sx,cy+24);pdf.line(sx,cy+31,sx+sw,cy+31);

 /* ---- sections ---- */
 for(const s of sections){
  const start=pageNo+1,title=s.title||SECTION_TYPES[s.type]?.t||'Page';
  if(s.type==='photos'){
   const per=PER[s.layout]||4,items=(s.items||[]).filter(i=>i.photoId);
   for(let k=0;k<Math.max(1,items.length);k+=per){chrome(k?title+' (cont.)':title);const chunk=items.slice(k,k+per);
    if(per===1){const it=chunk[0];if(it){if(it.label){font('O4',9.5,INK);text(it.label,X0,106)}await containImg(it.photoId,X0,it.label?112:104,CW,BOT-(it.label?112:104)-8,2000)}}
    else if(per===2){for(let j=0;j<chunk.length;j++){const y=104+j*312,lab=chunk[j].label;if(lab){font('O4',9.5,INK);text(lab,X0+14,y-1)}await coverImg(chunk[j].photoId,X0+14,y+3,CW-28,296,1600)}}
    else{const rows=per/2,cell=(BOT-100)/rows,bw=(CW-30)/2,bh=cell-20;
     for(let j=0;j<chunk.length;j++){const c=j%2,r=Math.floor(j/2),x=X0+c*(bw+30),y=100+r*cell;font('O4',9,INK);text(chunk[j].label||'',x,y+8);await coverImg(chunk[j].photoId,x,y+11,bw,bh,per>=6?900:1100)}}}
  }
  else if(s.type==='top'){
   chrome(title);const p=byId[s.photoId];
   if(p){const im=await getImg(p,2200);if(im){const w=CW+22,h=Math.min(BOT-120,w*im.h/im.w),x=X0-11,y=104+(BOT-104-h)/2-10;pdf.setFillColor('#111');pdf.rect(x,y,w,h,'F');pdf.addImage(im.data,'JPEG',x,y,w,h,undefined,'FAST');pdf.setDrawColor('#000');pdf.setLineWidth(1.2);pdf.rect(x,y,w,h,'S');
    if(s.north?.show!==false)northArrow(x+w-28,y+h-28,s.north?.angle)}}
  }
  else if(s.type==='slope'){
   chrome(title);const ph=BOT-104-24,h1=Math.round(ph*.49);
   await coverImg(s.photoId,X0,104,CW,h1,1800);
   const r=await containImg(s.topId,X0,104+h1+16,CW,ph-h1-16,1800);
   if(s.topId){const polys=(s.polys||[]).filter(pg=>pg.length>2);if(polys.length){pdf.saveGraphicsState();try{pdf.setGState(new pdf.GState({opacity:.82}))}catch(e){}pdf.setFillColor(YEL);
    polys.forEach(pg=>{const pts=pg.map(q=>[r.x+q.x*r.w,r.y+q.y*r.h]),d=pts.slice(1).map((q,i)=>[q[0]-pts[i][0],q[1]-pts[i][1]]);pdf.lines(d,pts[0][0],pts[0][1],[1,1],'F',true)});pdf.restoreGraphicsState();
    pdf.setDrawColor('#000');pdf.setLineWidth(.6);polys.forEach(pg=>{const pts=pg.map(q=>[r.x+q.x*r.w,r.y+q.y*r.h]),d=pts.slice(1).map((q,i)=>[q[0]-pts[i][0],q[1]-pts[i][1]]);pdf.lines(d,pts[0][0],pts[0][1],[1,1],'S',true)})}
    if(s.north?.show)northArrow(r.x+r.w-26,r.y+r.h-26,s.north?.angle)}
  }
  else if(s.type==='hits'){
   chrome(title);let y=104;if(s.caption){font('O4',8.5,MUTE);text(s.caption,X0,y+4);y+=12}
   const r=await containImg(s.photoId,X0,y,CW,318,2000),hs=(s.hits||[]),R0=(+s.r||.018)*r.w;
   pdf.setDrawColor(YEL);pdf.setLineWidth(1.4);hs.forEach(h=>pdf.circle(r.x+h.x*r.w,r.y+h.y*r.h,R0,'S'));
   const N=+s.tileN||8,own=(s.tiles||[]).slice(0,N),useOwn=own.some(t=>t&&byId[t.photoId]);
   if(useOwn){const cols=N<=8?Math.min(4,N):5,ty=y+318+28,tw=CW/cols,rows=Math.ceil(N/cols),th=Math.min(tw,(BOT-ty-10)/rows);
    pdf.setFillColor('#000');pdf.rect(X0-3,ty-3,CW+6,rows*th+6,'F');
    for(let i=0;i<N;i++){const t=own[i],x=X0+(i%cols)*tw,yy=ty+Math.floor(i/cols)*th,p=t&&byId[t.photoId];
     if(!p){pdf.setFillColor('#2a2a2a');pdf.rect(x+1.5,yy+1.5,tw-3,th-3,'F');continue}
     try{const c=await cropData(p.webUrl||p.origUrl,t.cx??.5,t.cy??.5,t.side??9,500);const iw=tw-3,ih=th-3,sq=Math.min(iw,ih);pdf.addImage(c.data,'JPEG',x+1.5+(iw-sq)/2,yy+1.5+(ih-sq)/2,sq,sq,undefined,'FAST')}catch(e){failed++;pdf.setFillColor('#2a2a2a');pdf.rect(x+1.5,yy+1.5,tw-3,th-3,'F')}
     if(s.tileCircle!==false){pdf.setDrawColor(YEL);pdf.setLineWidth(2);pdf.circle(x+tw/2,yy+th/2,Math.min(tw,th)*.27,'S')}
     done++;onProg(Math.min(.97,done/Math.max(1,total)),'Cutting close-ups')}}
   const tiles=useOwn?[]:hs.slice(0,10);if(tiles.length){const p=byId[s.photoId],ty=y+318+28,tw=CW/5,th=tw,rows=Math.ceil(tiles.length/5);
    pdf.setFillColor('#000');pdf.rect(X0-3,ty-3,CW+6,rows*th+6,'F');
    for(let i=0;i<tiles.length;i++){const h=tiles[i],x=X0+(i%5)*tw,yy=ty+Math.floor(i/5)*th,side=(+s.r||.018)*2*(+s.zoom||2.6);
     try{const c=await cropData(p.webUrl||p.origUrl,h.x,h.y,side,360);pdf.addImage(c.data,'JPEG',x+1.5,yy+1.5,tw-3,th-3,undefined,'FAST');
      pdf.setDrawColor(YEL);pdf.setLineWidth(2);pdf.circle(x+1.5+c.ox*(tw-3),yy+1.5+c.oy*(th-3),(tw-3)/((+s.zoom||2.6)*2)*1.0,'S')}catch(e){pdf.setFillColor('#333');pdf.rect(x+1.5,yy+1.5,tw-3,th-3,'F')}
     done++;onProg(Math.min(.97,done/Math.max(1,total)),'Cutting close-ups')}}
  }
  else if(s.type==='annotated'&&s.kind==='metals'){
   const ms=(s.markers||[]),per=10;
   for(let k=0;k<Math.max(1,ms.length);k+=per){chrome(k?title+' (cont.)':title);
    const r=await containImg(s.mainId,X0,104,CW,330,2000),chunk=ms.slice(k,k+per);
    chunk.forEach((m,j)=>{if(m.x==null)return;const px=r.x+(+m.x)*r.w,py=r.y+(+m.y)*r.h;pdf.setLineWidth(2.2);pdf.setDrawColor('#000');pdf.circle(px,py,6.4,'S');pdf.setLineWidth(1.5);pdf.setDrawColor(YEL);pdf.circle(px,py,6.4,'S');outlined(String(k+j+1),px-3.5,py-9,10)});
    if(s.north?.show!==false&&s.mainId)northArrow(X0+CW-26,104+330-26,s.north?.angle);
    const tw=CW/5,th=Math.round(tw*.82),gy=104+330+36;
    for(let j=0;j<chunk.length;j++){const m=chunk[j],c=j%5,rr=Math.floor(j/5),x=X0+c*tw,y=gy+rr*(th+26);font('O4',7.4,INK);text(pdf.splitTextToSize(m.label||'',tw-6)[0]||'',x+2,y-4);
     if(m.crop&&byId[m.photoId])await cropBox(m,x+2,y,tw-4,th);else await coverImg(m.photoId,x+2,y,tw-4,th,700);outlined(String(k+j+1),x+7,y+12,10)}}
  }
  else if(s.type==='annotated'){
   const ms=(s.markers||[]),zoom=s.mode==='zoom',per=4;
   for(let k=0;k<Math.max(1,ms.length);k+=per){chrome(k?title+' (cont.)':title);
    const r=await containImg(s.mainId,X0,107,CW,305,2000),chunk=ms.slice(k,k+per);
    chunk.forEach((m,j)=>{if(m.x==null||m.y==null)return;const n=k+j+1;
     if(zoom){const bx=r.x+(+m.x)*r.w,by=r.y+(+m.y)*r.h,bw2=Math.max(3,(+m.w||.05)*r.w),bh2=Math.max(3,(+m.h||.05)*r.h);
      pdf.setLineWidth(3.4);pdf.setDrawColor('#000');pdf.rect(bx,by,bw2,bh2,'S');pdf.setLineWidth(2.1);pdf.setDrawColor(YEL);pdf.rect(bx,by,bw2,bh2,'S');if(bw2<8){pdf.setFillColor(YEL);pdf.rect(bx,by,bw2,bh2,'F')}}
     else{const px=r.x+(+m.x)*r.w,py=r.y+(+m.y)*r.h;pdf.setLineWidth(2.6);pdf.setDrawColor('#000');pdf.circle(px,py,8.4,'S');pdf.setLineWidth(1.8);pdf.setDrawColor(YEL);pdf.circle(px,py,8.4,'S');outlined(String(n),px-4,py-11.5,12)}});
    if(s.north?.show!==false&&s.mainId)northArrow(X0+CW-26,107+305-26,s.north?.angle);
    const cells=chunk.length===1?[[X0,430,CW,BOT-430-6]]:chunk.length===2?[[X0,430,(CW-20)/2,210],[X0+(CW+20)/2,430,(CW-20)/2,210]]:[[X0,430,241,136],[X1-241,430,241,136],[X0,586,241,136],[X1-241,586,241,136]];
    for(let j=0;j<chunk.length;j++){const m=chunk[j],[x,y,bw,bh]=cells[j];font('O4',9.5,INK);text(m.label||'',x,y-4);
     if(m.crop&&byId[m.photoId])await cropBox(m,x,y,bw,bh);
     else if(chunk.length===1){const p=byId[m.photoId];if(p){const im=await getImg(p,1800);if(im){const sc=Math.min(bw/im.w,bh/im.h),iw=im.w*sc,ih=im.h*sc;pdf.addImage(im.data,'JPEG',x,y,iw,ih,undefined,'FAST');pdf.setDrawColor('#000');pdf.setLineWidth(.7);pdf.rect(x,y,iw,ih,'S')}}}
     else await coverImg(m.photoId,x,y,bw,bh,900);
     outlined(String(k+j+1),x+9,y+16,12)}}
  }
  else if(s.type==='closing'){
   chrome(title);closingPage=pageNo;const x=X0-11,w=CW+22,ix=x+16,iw=w-32,C=rep.closing||{};
   const secs=[...new Set(sections.map(z=>z.group).filter(Boolean))].map(g=>g.replace(/\s*roof\s*$/i,'').trim().replace(/^(North|South)\s+(East|West)$/i,(m,a,b)=>a+b.toLowerCase()));
   const vars={b:bName||'the property',d:dateL,biz:S.biz.name||'SkyGuard Services LLC',secs:secs.length?`, including the ${secs.length>2?secs.slice(0,-1).join(', ')+', and '+secs[secs.length-1]:secs.join(' and ')} sections`:''};
   const parts=[['Inspection Disclosure',fillText(C.disc||T.disc,vars),11],['Basis of reported observations',fillText(C.basis||T.basis,vars),8.6],['Method and limitations',fillText(C.method||T.method,vars),8.6]];
   const lines=parts.map(([h,b])=>wrapL(b,'O4',7.6,iw));const h1=Math.min(BOT-300,30+lines.reduce((a,l)=>a+l.length*10.2+44,0));
   let y=100;card(x,y,w,h1);let yy=y+24;
   parts.forEach(([h],i)=>{if(i){pdf.setDrawColor(LINE);pdf.setLineWidth(.6);pdf.line(ix,yy-6,ix+iw,yy-6);yy+=12}font('O7',i?8.6:11,INK);text(h,ix,yy);yy+=16;font('O4',7.6,'#33363c');lines[i].forEach(l=>{text(l,ix,yy);yy+=10.2});yy+=18});
   y+=h1+14;const h2=BOT-6-y,cw=(w-14)/2;card(x,y,cw,h2);card(x+cw+14,y,cw,h2);
   font('O7',10,INK);text(S.biz.name||'SkyGuard Services LLC',x+16,y+26);let ly=y+44;font('O4',7.6,'#33363c');wrapL(fillText(C.thanks||T.thanks,vars),'O4',7.6,cw-32).forEach(l=>{text(l,x+16,ly);ly+=10.2});
   ly+=14;font('O7',6.8,BLUE);text('INSPECTION',x+16,ly,{cs:.5});ly+=14;font('O7',9.5,INK);text(bName||siteLines[0]||'',x+16,ly);ly+=12;font('O4',8,MUTE);text(rep.locLine||locFrom(siteLines),x+16,ly);
   const gu=opts.galleryUrl||'';if(gu){const by=Math.min(y+h2-46,ly+18);pdf.setFillColor('#eef3f9');pdf.rect(x+16,by,cw-32,26,'F');pdf.setDrawColor('#d3dfec');pdf.rect(x+16,by,cw-32,26,'S');font('O7',8.4,BLUE);text('Open original photo gallery',x+26,by+16.5);pdf.link(x+16,by,cw-32,26,{url:gu})}
   const rx=x+cw+14;font('O7',10,INK);text('Photograph access',rx+16,y+26);font('O4',7.6,'#33363c');let ry=y+44;wrapL('Scan the code or open the gallery link to view the original unannotated aerial photographs provided with this inspection.','O4',7.6,cw-32).forEach(l=>{text(l,rx+16,ry);ry+=10.2});
   if(gu){const q=await qrMatrix(gu);if(q){const size=Math.min(cw-80,h2-(ry-y)-40),qx=rx+(cw-size)/2,qy=ry+10,cs=size/q.n;pdf.setFillColor('#ffffff');pdf.rect(qx-6,qy-6,size+12,size+12,'F');pdf.setFillColor('#000000');
    for(let r2=0;r2<q.n;r2++)for(let c2=0;c2<q.n;c2++)if(q.dark(r2,c2))pdf.rect(qx+c2*cs,qy+r2*cs,cs+.05,cs+.05,'F');pdf.link(qx,qy,size,size,{url:gu});font('O4',7,MUTE);text('Scan to view photographs',rx+cw/2,qy+size+14,{al:'center'})}}
   else{font('O4',7.5,MUTE);text('Turn on the client photo link to add the QR code.',rx+16,ry+16)}
  }
  else if(s.type==='compare'){
   const pairs=(s.pairs||[]).filter(p=>p.a||p.b);
   for(let k=0;k<Math.max(1,pairs.length);k+=2){chrome(k?title+' (cont.)':title);let y=100;
    if(s.bannerTitle||s.bannerText){const ls=wrapL(s.bannerText,'O4',8,CW-30);const bh=22+ls.length*10.5+(s.bannerTitle?0:-10);pdf.setFillColor('#f6f8fc');pdf.rect(X0-6,y,CW+12,bh,'F');pdf.setDrawColor('#d7e0ec');pdf.setLineWidth(.6);pdf.rect(X0-6,y,CW+12,bh,'S');pdf.setFillColor(BLUE);pdf.rect(X0-6,y,3.5,bh,'F');
     let ty=y+15;if(s.bannerTitle){font('O7',9.5,BLUE);text(s.bannerTitle,X0+6,ty);ty+=12}font('O4',8,INK);ls.forEach(l=>{text(l,X0+6,ty);ty+=10.5});y+=bh+12}
    const hw=(CW+12)/2;font('O7',8,INK);text(s.leftLabel||'',X0-6,y);text(s.rightLabel||'',X0-6+hw+2,y);y+=5;
    const cnt=Math.min(2,pairs.length-k)||1,ph=Math.min(cnt===1?440:300,(BOT-8-y)/cnt-6);
    for(let j=0;j<2&&k+j<pairs.length;j++){const p=pairs[k+j],yy=y+j*(ph+6);pdf.setFillColor('#000');pdf.rect(X0-6,yy-3,CW+12,ph+6,'F');
     await coverImg(p.a,X0-3,yy,hw-5,ph,1000);await coverImg(p.b,X0-6+hw+2,yy,hw-5,ph,1000)}}
  }
  else if(s.type==='recs'){
   chrome(title);let y=100;const x=X0-6,w=CW+12,ix=x+14,iw=w-28;
   const opts2=(s.options||[]).filter(o=>o.title),ex=(s.extras||[]).filter(e=>e.name);
   // measure card 1
   const meas=()=>{let h=30+wrapL(s.intro,'O4',8,iw).length*10.5+12;opts2.forEach(o=>{h+=14+wrapL(o.desc,'O4',7.5,iw-130).length*9.5+10});if(ex.length){h+=18+ex.length*17+(s.extrasNote?14:0)}if(s.footnote)h+=18;return h+10};
   const h1=Math.min(meas(),420);card(x,y,w,h1);
   font('O7',11,INK);text(s.heading||'Recommendations',ix,y+22);pdf.setDrawColor(INK);pdf.setLineWidth(.6);pdf.line(ix,y+28,ix+iw,y+28);let yy=y+44;
   font('O4',8,'#33363c');wrapL(s.intro,'O4',8,iw).forEach(l=>{text(l,ix,yy);yy+=10.5});yy+=10;
   const bullet=(n,yb)=>{pdf.setFillColor(BLUE);pdf.circle(ix+6,yb-3,6.2,'F');font('O7',7.5,'#fff');text(String(n),ix+6,yb-.4,{al:'center'})};
   opts2.forEach((o,i)=>{bullet(i+1,yy);font('O7',8.8,INK);text(o.title,ix+20,yy);if(o.price){font('O7',8.8,BLUE);text(o.price,ix+iw,yy,{al:'right'})}yy+=11;
    font('O4',7.5,MUTE);wrapL(o.desc,'O4',7.5,iw-130).forEach(l=>{text(l,ix+20,yy);yy+=9.5});yy+=12});
   if(ex.length){bullet(opts2.length+1,yy);font('O7',8.8,INK);text(s.extrasTitle||'Add-ons',ix+20,yy);yy+=10;
    ex.forEach(e=>{yy+=17;font('O4',8,INK);text(e.name,ix+20,yy-5);if(e.price){font('O7',8,INK);text(e.price,ix+iw,yy-5,{al:'right'})}pdf.setDrawColor(LINE);pdf.setLineWidth(.5);pdf.line(ix+20,yy,ix+iw,yy)});
    if(s.extrasNote){yy+=13;font('O4',6.8,MUTE);text(s.extrasNote,ix+20,yy)}yy+=6}
   if(s.footnote){yy+=14;font('O4',6.8,MUTE);text(s.footnote,ix,yy)}
   y+=h1+14;const h2=BOT-6-y,cw=(w-14)/2;card(x,y,cw,h2);card(x+cw+14,y,cw,h2);
   // left
   let ly=y+28;if(lg){try{pdf.addImage(lg,'PNG',x+14,y+16,26*logoRatio,26)}catch(e){}}font('O7',10,INK);text(S.biz.name||'',x+20+26*logoRatio,y+28);font('O4',7,MUTE);text('Thank you for choosing SkyGuard!',x+20+26*logoRatio,y+38);ly=y+62;
   font('O4',7.5,'#33363c');wrapL(s.closingNote,'O4',7.5,cw-28).forEach(l=>{text(l,x+14,ly);ly+=10});
   const linkBox=(bx,label,sub,url)=>{const by=y+h2-72;pdf.setFillColor('#eef3f9');pdf.rect(bx+14,by,cw-28,56,'F');pdf.setDrawColor('#d3dfec');pdf.rect(bx+14,by,cw-28,56,'S');
    font('O7',9,BLUE);text(label,bx+26,by+20);font('O4',7,MUTE);wrapL(sub,'O4',7,cw-52).slice(0,2).forEach((l,i)=>text(l,bx+26,by+33+i*9));if(/^https?:/.test(url||''))pdf.link(bx+14,by,cw-28,56,{url})};
   if(s.galleryLink!==false&&opts.galleryUrl)linkBox(x,'Photo gallery','View every photo online and download full-resolution originals.',opts.galleryUrl);
   const rx=x+cw+14;font('O7',10,INK);text(s.servicesTitle||'',rx+14,y+28);font('O4',7.5,'#33363c');let ry=y+46;wrapL(s.servicesText,'O4',7.5,cw-28).forEach(l=>{text(l,rx+14,ry);ry+=10});
   if(s.servicesUrl){const u=/^https?:/.test(s.servicesUrl)?s.servicesUrl:'https://'+s.servicesUrl;linkBox(rx,s.servicesLabel||'Learn more',s.servicesUrl.replace(/^https?:\/\//,''),u)}
  }
  else{chrome(title);let y=110;font('O4',10.5,INK);for(const para of String(s.body||'').split('\n')){if(!para.trim()){y+=8;continue}for(const l of wrapL(para,'O4',10.5,CW)){if(y>BOT-10){chrome(title+' (cont.)');y=110}font('O4',10.5,INK);text(l,X0,y);y+=15}}}
  sectionStart.push({t:title,a:start,b:pageNo,g:s.group||''});
 }

 /* ---- findings ---- */
 if(findings.length){let y=0;const start=pageNo+1;const np=()=>{chrome('Findings');y=104};np();
  const need=h=>{if(y+h>BOT-6){chrome('Findings (cont.)');y=104}};
  for(let i=0;i<findings.length;i++){const f=findings[i],s=SEV[f.severity]||SEV.info,ph=(f.photoIds||[]).map(id=>byId[id]).filter(Boolean);
   const dl=wrapL(f.detail,'O4',9,CW-24),rl=wrapL(f.recommendation,'O4',9,CW-24);
   const th=40+(f.location?13:0)+dl.length*12.5+(rl.length?16+rl.length*12.5:0)+(ph.length?Math.ceil(ph.length/2)*170:0);
   need(Math.min(th,320));pdf.setFillColor('#ffffff');pdf.rect(X0-6,y,CW+12,28,'F');pdf.setFillColor(s.c);pdf.rect(X0-6,y,4,28,'F');
   y+=20;font('O7',11.5,INK);text(`${i+1}. ${pdf.splitTextToSize(f.title||'Finding',CW-120)[0]}`,X0+6,y);font('O7',8,s.c);text(s.t.toUpperCase(),X1,y,{al:'right',cs:.8});y+=14;
   if(f.location){font('O4',8.5,MUTE);text('Location: '+f.location,X0+6,y);y+=13}
   font('O4',9,INK);dl.forEach(l=>{text(l,X0+6,y);y+=12.5});
   if(rl.length){y+=4;font('O7',9,BLUE);text('Recommendation',X0+6,y);y+=12;font('O4',9,INK);rl.forEach(l=>{text(l,X0+6,y);y+=12.5})}
   for(let k=0;k<ph.length;k+=2){if(y+168>BOT-6){chrome('Findings (cont.)');y=104}const bw=(CW-12)/2;
    for(let j=0;j<2&&k+j<ph.length;j++){const p=ph[k+j];await coverImg(p.id,X0+6+j*(bw),y+4,bw-6,150,1100);font('O4',7.5,MUTE);text(`Photo ${p.n}${p.caption?' — '+p.caption:''}`.slice(0,70),X0+6+j*bw,y+164)}y+=170}
   y+=16}
  sectionStart.push({t:'Findings',a:start,b:pageNo})}

 /* ---- photo log ---- */
 if(app.length){const start=pageNo+1,bw=(CW-30)/2,bh=150,rowH=bh+30;let y=0;const np=()=>{chrome(start===pageNo+1?'Photo Log':'Photo Log (cont.)');y=100};np();
  for(let k=0;k<app.length;k+=2){if(y+rowH>BOT){np()}for(let j=0;j<2&&k+j<app.length;j++){const p=byId[app[k+j].id],x=X0+j*(bw+30);font('O4',8.5,INK);text(`${p.n}. ${p.caption||p.category||''}`.slice(0,60),x,y+8);await coverImg(p.id,x,y+12,bw,bh,800)}y+=rowH}
  sectionStart.push({t:'Photo Log',a:start,b:pageNo})}

 /* ---- contents on page 1 ---- */
 pdf.setPage(1);
 {const sx=X0-11+cw2+14+14,sw=cw2-28;let y=cy+50;const cd=COND[rep.condition];
  const block=(h,body,size=7.6,max=99)=>{if(!body)return;font('O7',8.2,INK);text(h,sx,y);y+=11;const ls=wrapL(body,'O4',size,sw).slice(0,max);font('O4',size,'#33363c');ls.forEach(l=>{text(l,sx,y);y+=size*1.32});y+=12};
  block('Roof condition'+(cd&&!rep.scopeKind?' — '+cd.t:''),rep.condText||rep.summary,7.6,10);
  if(rep.scopeKind){const gp=closingPage||pdf.getNumberOfPages();if(T.recH)block(T.recH,rep.recText||T.rec,7.6,7);block(T.covH,rep.coverage||fillText(T.cov,{list:coverageList(sections),pg:gp}),7.6,7)}
  else{block('Recommendation',rep.recommendations,7.6,7);const room=Math.max(2,Math.floor((cy+ch-12-y-11)/(6.8*1.32)));block('Inspection Limitations',rep.disclaimer??S.reportDisclaimer,6.8,room)}}
 {const grouped=[];sectionStart.forEach(e=>{const last=grouped[grouped.length-1];if(e.g&&last&&last.g===e.g){last.b=e.b}else grouped.push({...e,t:e.g||e.t})});
  const list=[{t:'Overview',a:1,b:1},...grouped];const room=ch-48,step=Math.min(15.5,room/Math.max(1,list.length));let y=cy+50;
  list.forEach(e=>{font('O4',Math.min(7.6,step*.52),INK);text(pdf.splitTextToSize(e.t,cw2-70)[0],X0+3,y);text(e.a===e.b?String(e.a):`${e.a}-${e.b}`,X0-11+cw2-14,y,{al:'right'});y+=step})}
 footers();
 pdf.setProperties({title:`${rep.title||'Inspection Report'}${addr?' — '+addr:''}`,author:S.biz.name,subject:addr});
 if(failed&&failed>=Math.max(1,(total-1)*.5)){const e=new Error('photos-blocked: '+(lastErr?.message||''));e.failed=failed;throw e}
 onProg(1,failed?`Done — ${failed} photo${failed>1?'s':''} couldn’t load`:'Done');const out=pdf.output('blob');out.failed=failed;return out;
}

window.SG={markerBoxAspect,SIDE_RES,SLOPES,cropData,LABELS,KIND_T,OBS,RTEXT,coverageList,fillText,conditionSentence,locFrom,esc,r2,money,num2,qtyFmt,iso,today,addDays,fmtD,fmtLong,mdy,uid,token,clone,DEFAULTS,mergeSettings,fixDoc,calc,statusOf,LBL,payTotal,
 layout,toSVG,renderPages,buildPDF,buildReportPDF,docTitle,docFileName,plainTerms,saveBlob,ready,measureLogo,STAGES,SEV,COND,imgData,SCOPES,scopeOf,scopeForService,scopeDisclaimer,GENERAL_LIMITS,payLinkOf,SECTION_TYPES,newSection,defaultSections,sectionPhotoIds,sectionPages,MARKER_LABELS,
 get S(){return S},setSettings(v){S=mergeSettings(v);return measureLogo()},logoSrc};
})();

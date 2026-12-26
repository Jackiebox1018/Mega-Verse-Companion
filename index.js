import reference from './dist/reference.js';
import fixture from './dist/fixture.js';

const workerURL=new URL('./dist/battle-worker.js',import.meta.url);
const schema='mvc.lab.report/1';
const keys=['hp','atk','def','spa','spd','spe'];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const check=(ok,message)=>{if(!ok)throw Error(message)};
let current=null,worker=null,cancelPending=null,generation=0;
function runWorker(kind){
 return new Promise((resolve,reject)=>{
  let w,timer,started=performance.now();
  const finish=(error,result)=>{
   clearTimeout(timer);
   if(w)w.terminate();
   if(worker===w){worker=null;cancelPending=null;}
   error?reject(error):resolve({...result,wallMs:Math.round(performance.now()-started)});
  };
  try{
   w=new Worker(workerURL,{name:'mvc-battle-lab-'+kind});worker=w;
   cancelPending=()=>finish(Error('Test cancelled; no campaign state changed.'));
   timer=setTimeout(()=>finish(Error('Worker timed out: '+kind)),45000);
   w.onmessage=({data})=>{
    if(data?.schema!=='mvc.lab.result/1'||data.id!==1)return finish(Error('Invalid worker response'));
    if(kind==='invalid')return data.ok===false&&data.error==='Invalid isolated lab request'?finish(null,data):finish(Error('Malformed request accepted'));
    if(data.ok!==true||data.kind!==kind)return finish(Error(data.error??'Worker response mismatch'));
    finish(null,data);
   };
   w.onerror=e=>finish(Error(e.message||'Worker could not load or execute.'));
   w.onmessageerror=()=>finish(Error('Worker data could not be decoded.'));
   w.postMessage({schema:'mvc.lab.request/1',id:1,case:kind,...(kind==='invalid'?{command:'arbitrary input'}:{})});
  }catch(e){finish(e);}
 });
}
function mount(host){
 if(document.getElementById('mvc-battle-lab-b'))return;
 const panel=document.createElement('section');panel.id='mvc-battle-lab-b';panel.style.cssText='border:1px solid currentColor;border-radius:8px;padding:12px;margin:10px 0;overflow-wrap:anywhere';
 host.append(panel);
 const add=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;panel.append(n);return n;};
 add('h3','MVC 0.4.0-B — Isolated battle lab');
 add('p','Runs a local Gen VII simulator in a separate Worker. No campaign save, MVE pack, inventory or chat is read or modified. No network simulator or PC required.');
 add('p','Browser candidate: @pkmn/sim 0.11.3 · Reference: Pokémon Showdown 0.11.11');
 const status=add('p','Ready. Run the isolated simulator test.');status.setAttribute('role','status');status.id='mvc-lab-status';
 const buttons=document.createElement('div');buttons.style.cssText='display:flex;flex-wrap:wrap;gap:8px';panel.append(buttons);
 const button=(label)=>{const b=document.createElement('button');b.type='button';b.className='menu_button';b.textContent=label;buttons.append(b);return b;};
 const run=button('Run isolated simulator test'),cancel=button('Cancel test'),exportBtn=button('Export battle lab report (JSON)');
 cancel.disabled=true;exportBtn.disabled=true;
 const details=add('details','');const summary=document.createElement('summary');summary.textContent='Test details';details.append(summary);
 const result=document.createElement('pre');result.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:42vh;overflow:auto';details.append(result);
 let running=false;
 function render(){if(!current)return;status.textContent=current.status==='pass'?'PASS — '+current.checks.length+' checks. Campaign state untouched.':current.status==='running'?'Running: '+current.step:current.status.toUpperCase()+' — '+current.error;result.textContent=JSON.stringify(current,null,2);exportBtn.disabled=current.status==='running';}
 const stop=()=>{if(!running)return;generation++;cancelPending?.();running=false;current.status='cancelled';current.error='Cancelled or page closed. No campaign state changed.';run.disabled=false;cancel.disabled=true;render();};
 cancel.addEventListener('click',stop);globalThis.addEventListener('pagehide',stop);
 exportBtn.addEventListener('click',()=>{
  if(!current||running)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(current,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='MVC-0.4.0-B-battle-lab-report.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 });
 run.addEventListener('click',async()=>{
  if(running)return;
  running=true;const token=++generation;
  run.disabled=true;cancel.disabled=false;exportBtn.disabled=true;
  current={schema,status:'running',step:'initializing',checkedAt:new Date().toISOString(),baseline:7,engine:'@pkmn/sim@0.11.3',reference:reference.engine,fixtureBinding:fixture.binding,host:navigator.userAgent,visibilityAtStart:document.visibilityState,checks:[],cases:{}};
  const started=performance.now();
  const addCheck=(label,ok)=>{check(ok,label+' failed');current.checks.push(label);};
  async function step(kind){
   current.step=kind;render();const r=await runWorker(kind);if(token!==generation)throw Error('Cancelled');
   current.cases[kind]=r;return r.result;
  }
  try{
   addCheck('Fresh worker; malformed messages rejected',await step('invalid')===undefined);
   const p=await step('parity');
   addCheck('Gen VII seeded trace equals pinned upstream reference',same(p,reference.result));
   addCheck('Preexisting HP, PP, PP Ups and burn retained',p.initial.p1.hp===fixture.plain[0].stats.hp-fixture.plain[0].damage&&p.initial.p2.status==='brn'&&p.initial.p1.moves[0].ppUps===0&&p.initial.p2.moves[0].ppUps===3);
   addCheck('Invalid simulator choice rejected without state change',p.invalidChoiceRejected);
   addCheck('Terminal winner, exact HP and PP, burn residual available',p.terminal.ended&&p.terminalProtocol&&p.burnResidual);
   const stock=await step('stats-vanilla');
   addCheck('Unmodified six base stats',same(Object.values(stock.base),[77,70,90,145,75,43]));
   const mve=await step('stats-mve');
   addCheck('Approved Vikavolt six-stat override',same(Object.values(mve.base),fixture.vikavolt.base)&&same(mve.stats,fixture.vikavolt.stats));
   const variant=await step('stats-variant');
   addCheck('Independent synthetic alternate binding',variant.stats.hp===mve.stats.hp+1&&variant.stats.spa===mve.stats.spa+2);
   const custom=await step('registration');
   addCheck('Synthetic ability hook and move execution',custom.hookHits>0&&custom.move.id==='mvclabpulse'&&custom.targetHpAfter<custom.targetHpBefore);
   current.step='fresh stock after custom';render();
   const fresh=await runWorker('stats-vanilla');if(token!==generation)return;current.cases['fresh-stock']=fresh;
   addCheck('No Dex leakage after modified worker termination',same(fresh.result,stock));
   delete current.step;current.status='pass';
  }catch(e){if(token!==generation)return;current.status='fail';current.error=String(e?.message??e);}
  finally{if(token===generation){current.elapsedMs=Math.round(performance.now()-started);current.visibilityAtEnd=document.visibilityState;running=false;run.disabled=false;cancel.disabled=true;render();}}
 });
}
function boot(){
 const host=document.getElementById('extensions_settings2')??document.getElementById('extensions_settings');
 if(host)mount(host);
 else setTimeout(boot,300);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();

import {fingerprint,MVC_VERSION} from './state.js';
const check=(v,m)=>{if(!v)throw Error(m)};
const clone=structuredClone;
// Adapter contract: read() returns raw string or null; compareAndSet(expected,next)
// must atomically compare and replace, returning true only on durable success.
export function memoryStorage(){let raw=null;return {async read(){return raw},async compareAndSet(expected,next){if(raw!==expected)return false;raw=next;return true}}}
export function createRepository(core,storage,mechanics=null,battle=null){
 check(core.economyHash,'Bound economy required');
 const empty=()=>({schema:'mvc.repository/1',slots:{},chats:{}});
 const bundles=data=>data.mechanicalBundles??{};
 const coreFor=async(data,save)=>mechanics?mechanics.forSave(save,bundles(data)):core;
 let pendingMigration=null,migrationEpoch=0;
 // Same-envelope local battle lease. Old releases do not recognize it; this
 // E uses the ordinary repository with a repository-issued disposable-save gate.
 let localBattle=null,battleBusy=false;
 const guard=(data,id)=>check(data.battleLease?.saveId!==id,'Save locked by active battle');
 const needBattle=()=>check(battle,'Battle transactions unavailable');
 const same=async(a,b)=>await fingerprint(a)===await fingerprint(b);
 const sandboxIds=data=>data.battleSandbox?[data.battleSandbox.primaryId,data.battleSandbox.branchId]:[];
 function sandbox(data){
  const b=data.battleSandbox;
  if(!b)return null;
  check(b.schema==='mvc.battle.sandbox/1'&&b.primaryId!==b.branchId&&Object.hasOwn(data.slots,b.primaryId)&&Object.hasOwn(data.slots,b.branchId)&&data.slots[b.primaryId].current.slotId===b.primarySlot&&data.slots[b.branchId].current.slotId===b.branchSlot,'Invalid disposable registration; no battle operation');
  return b;
 }
 const testOnly=(data,id)=>{const b=sandbox(data);check(b&&b.primaryId===id,'Campaign battles unavailable: only the registered disposable primary save is eligible');return b};
 const unrelated=async(data,ids)=>fingerprint({
  slots:Object.fromEntries(Object.entries(data.slots).filter(([id])=>!ids.includes(id))),
  chats:Object.fromEntries(Object.entries(data.chats).filter(([,id])=>!ids.includes(id))),
 });
 const locked=async fn=>{needBattle();check(!battleBusy,'Battle transaction busy');battleBusy=true;try{return await fn()}finally{battleBusy=false}};
 async function validateLease(data,id){
  const l=data.battleLease;check(l?.battleId===id,'No matching active battle lease');testOnly(data,l.saveId);
  const s=slot(data,l.saveId);check(s.current.revision===l.binding.revision&&await fingerprint(s.current)===l.binding.fingerprint,'Battle source changed; no commit');
  return {l,s};
 }
 async function owned(data,id){
  const state=await validateLease(data,id);check(localBattle?.lease.battleId===id&&await fingerprint(localBattle.lease)===await fingerprint(state.l),'Live battle ownership lost; verified resume required');
  return state;
 }
 const needed=(data)=>new Set(Object.values(data.slots).flatMap(s=>[s.current,...s.backups].map(v=>v.mechanics?.snapshotHash)));
 // Only unreferenced bundles are pruned. Current saves and all rotating backups
 // retain their historical mechanics in the very same atomic repository record.
 function prune(data){if(!mechanics||!data.mechanicalBundles)return;const ids=needed(data);for(const id of Object.keys(data.mechanicalBundles))if(!ids.has(id))delete data.mechanicalBundles[id];if(!Object.keys(data.mechanicalBundles).length)delete data.mechanicalBundles;}
 async function installImport(data,e) {
  if(e.mechanicalBundle!==undefined){check(mechanics,'Historical export unsupported');const b=await mechanics.validateImported(e.mechanicalBundle,e.save);if(b.binding!==mechanics.pinnedBinding)(data.mechanicalBundles??={})[b.binding]=b;}
  (await coreFor(data,e.save)).validateSave(e.save);
 }
 async function readExport(text){const e=JSON.parse(text);check(e.schema==='mvc.export/1'&&await fingerprint(e.save)===e.hash,'Invalid export');return e;}

 async function load(){const raw=await storage.read();if(raw===null)return {raw,data:empty()};const envelope=JSON.parse(raw);check(envelope.schema==='mvc.storage/1'&&await fingerprint(envelope.data)===envelope.hash,'Corrupt repository');check(envelope.data.schema==='mvc.repository/1','Unsupported repository');return {raw,data:envelope.data}}
 async function commit(raw,data){prune(data);const next=JSON.stringify({schema:'mvc.storage/1',data,hash:await fingerprint(data)});check(await storage.compareAndSet(raw,next),'Concurrent write or storage failure')}
 const slot=(data,id)=>{check(Object.hasOwn(data.slots,id),'Unknown save');return data.slots[id]};
 const label=name=>{check(typeof name==='string'&&name.trim()&&name.length<=100,'Invalid name');return name.trim()};
 const entry=(save,name)=>({name:label(name),current:clone(save),backups:[]});
 const rotate=(s,next)=>{s.backups=[clone(s.current),...s.backups].slice(0,3);s.current=clone(next)};
 return Object.freeze({
 async battleStatus(){needBattle();const {raw,data}=await load();const b=sandbox(data);return clone({lease:data.battleLease??null,sandbox:b,receipts:(data.battleReceipts??[]).filter(r=>b&&r.saveId===b.primaryId),bytes:raw?new TextEncoder().encode(raw).length:0,unrelatedUnchanged:b?await unrelated(data,sandboxIds(data))===b.unrelatedHash:null,slots:b?sandboxIds(data).map(id=>({id,name:data.slots[id].name,revision:data.slots[id].current.revision,backups:data.slots[id].backups.length})):[]})},
 async prepareBattleSandbox(confirmation){return locked(async()=>{
  check(confirmation==='PREPARE DISPOSABLE CAMPAIGN','Explicit disposable setup authorization required');
  const {raw,data}=await load();check(!data.battleLease&&!data.battleSandbox,'Disposable campaign already exists or battle active');
  const s=await battle.seed(core);core.validateSave(s);
  const branch=clone(s);branch.saveId=crypto.randomUUID();branch.slotId=crypto.randomUUID();branch.createdAt=branch.updatedAt=new Date().toISOString();core.validateSave(branch);
  check(!Object.hasOwn(data.slots,s.saveId)&&!Object.hasOwn(data.slots,branch.saveId)&&s.saveId!==branch.saveId,'Disposable ID collision');
  const chat='mvc-e-test-'+crypto.randomUUID();check(!Object.hasOwn(data.chats,chat),'Disposable chat ID collision');
  const unrelatedHash=await unrelated(data,[]);
  data.slots[s.saveId]=entry(s,'[E TEST] Battle campaign');data.slots[branch.saveId]=entry(branch,'[E TEST] Independent timeline');
  data.chats[chat]=s.saveId;
  data.battleSandbox={schema:'mvc.battle.sandbox/1',primaryId:s.saveId,primarySlot:s.slotId,branchId:branch.saveId,branchSlot:branch.slotId,chat,sourceHash:await fingerprint(s),branchHash:await fingerprint(branch),unrelatedHash};
  await commit(raw,data);return clone({primary:s,branch});
 })},
 async cleanBattleSandbox(confirmation){return locked(async()=>{
  check(confirmation==='CLEAN DISPOSABLE CAMPAIGN','Explicit disposable cleanup authorization required');
  const {raw,data}=await load(),b=sandbox(data);check(b&&!data.battleLease,'No disposable campaign or active lease retained');
  const ids=sandboxIds(data),unrelatedBefore=await unrelated(data,ids);for(const id of ids)delete data.slots[id];
  for(const [chat,id] of Object.entries(data.chats))if(ids.includes(id))delete data.chats[chat];
  if(data.battleReceipts){data.battleReceipts=data.battleReceipts.filter(r=>!ids.includes(r.saveId));if(!data.battleReceipts.length)delete data.battleReceipts}
  delete data.battleSandbox;await commit(raw,data);
  const observed=await load();const unrelatedAfter=await unrelated(observed.data,[]);
  check(await same(observed.data,data)&&unrelatedBefore===unrelatedAfter,'Cleanup readback not confirmed; inspect repository before retrying');
  return clone({removedIds:ids,otherCampaignSlotsAndChatsUnchanged:true,originalUnrelatedUnchanged:unrelatedAfter===b.unrelatedHash,unrelatedBefore,unrelatedAfter,repositoryReadbackVerified:true});
 })},
 async acquireBattle(id,expectedRevision,expectedHash,confirmation){return locked(async()=>{
  check(confirmation==='START DISPOSABLE BATTLE','Explicit battle authorization required');
  const {raw,data}=await load();check(!data.battleLease,'Another battle lease is active');
  const b=testOnly(data,id),s=slot(data,id);check(s.current.revision===expectedRevision&&await fingerprint(s.current)===expectedHash,'Save changed before battle start');check(s.current.revision===0&&expectedHash===b.sourceHash,'Disposable source changed; clean and prepare a fresh test');
  const prepared=await battle.prepare(s.current,await coreFor(data,s.current),crypto.randomUUID());
  data.battleLease=clone(prepared.lease);await commit(raw,data);
  localBattle={...prepared,view:null};return clone({lease:prepared.lease,player:prepared.player});
 })},
 async authorizeBattleChoice(id,command,confirmation){return locked(async()=>{
  check(confirmation==='AUTHORIZE PLAYER CHOICE','Explicit player choice required');
  const {raw,data}=await load();await owned(data,id);
  const next=await battle.authorize(localBattle,clone(command));data.battleLease=clone(next);await commit(raw,data);
  localBattle={...localBattle,lease:next};return clone(next);
 })},
 async recordBattleView(id,view,command=null){return locked(async()=>{
  const {raw,data}=await load();await owned(data,id);
  check(command?localBattle.lease.pending&&await same(localBattle.lease.pending,command):!localBattle.lease.pending&&localBattle.lease.sequence===0,'No matching durable player intent');
  const candidate=clone(view),next=await battle.checkView(localBattle,candidate,clone(command));
  data.battleLease=clone(next);await commit(raw,data);
  localBattle={...localBattle,lease:next,view:candidate};return clone(next);
 })},
 // Replay through the private, integrity-checked Worker transport. Never accept
 // imported terminal JSON. The saved initial + every acknowledged view digest
 // must match before a pending previously-authorized choice can be sent.
 async resumeBattle(id,confirmation,call){return locked(async()=>{
  check(confirmation==='RESUME DISPOSABLE BATTLE'&&typeof call==='function','Explicit resume authorization required');
  localBattle=null;
  const {raw,data}=await load(),{l,s}=await validateLease(data,id);
  check(l.binding.build===MVC_VERSION,'Pinned battle runtime/source mismatch: lease belongs to another build');
  const prepared=await battle.prepare(s.current,await coreFor(data,s.current),id);
  check(await same(prepared.lease.binding,l.binding)&&prepared.lease.rosterHash===l.rosterHash&&await same(prepared.lease.runtime,l.runtime),'Pinned battle runtime/source mismatch');
  check(Number.isInteger(l.sequence)&&l.sequence>=0&&l.sequence<=101&&Array.isArray(l.journal)&&l.journal.length===Math.max(0,l.sequence-1),'Invalid replay journal');
  let local={...prepared,lease:{...prepared.lease,startedAt:l.startedAt},view:null};
  const invoke=async(op,fields)=>{const packet=await call(op,fields);check(packet?.ok&&packet.view,packet?.error??'Replay Worker unavailable');return clone(packet.view)};
  async function accept(v,cmd){
   const next=await battle.checkView(local,v,cmd);local={...local,lease:next,view:v};
  }
  await accept(await invoke('start',{battleId:id,player:prepared.player}),null);
  if(l.sequence>0){
   check(local.lease.viewHash===l.initialViewHash,'Replay initial view mismatch');
   for(const item of l.journal){
    const cmd={battleId:id,sequence:item.sequence,requestId:item.requestId,choiceId:item.choiceId,actionId:item.actionId};
    local={...local,lease:await battle.authorize(local,cmd)};
    await accept(await invoke('choose',cmd),cmd);
    check(local.lease.viewHash===item.viewHash,'Replay acknowledged view mismatch at sequence '+item.sequence);
   }
   const expected=clone(l);delete expected.pending;
   check(await same(expected,local.lease),'Replay lease digest mismatch');
  }else check(await same(l,{...prepared.lease,startedAt:l.startedAt}),'Invalid uninitialized lease');
  if(l.pending){
   check(l.sequence>0,'Pending action without initial view');
   local={...local,lease:await battle.authorize(local,l.pending)};
   await accept(await invoke('choose',l.pending),l.pending);
  }
  if(l.sequence===0||l.pending){data.battleLease=clone(local.lease);await commit(raw,data)}
  else {
   const observed=await load();await validateLease(observed.data,id);
   check(await same(observed.data.battleLease,l),'Battle lease changed during replay');
  }
  localBattle=local;return clone({lease:local.lease,view:local.view,replayed:l.journal.length,pendingReplayed:!!l.pending});
 })},
 async commitBattle(id,confirmation){return locked(async()=>{
  check(confirmation==='COMMIT DISPOSABLE RESULT','Explicit battle result authorization required');
  const {raw,data}=await load();const {l,s}=await owned(data,id);
  check(l.phase==='terminal'&&l.terminal&&!l.pending,'Battle not terminal');
  check(!(data.battleReceipts??[]).some(r=>r.resultId===l.terminal.resultId||r.battleId===id),'Battle result already consumed');
  const receipt={schema:'mvc.battle.receipt/1',battleId:id,saveId:l.saveId,resultId:l.terminal.resultId,resultHash:l.terminal.resultHash,sourceHash:l.binding.fingerprint,sourceRevision:l.binding.revision,committedAt:new Date().toISOString(),outcome:l.terminal.outcome,turn:l.terminal.turn,binding:clone(l.binding),runtime:clone(l.runtime),initialViewHash:l.initialViewHash,finalViewHash:l.viewHash,engineStateHash:localBattle.view.engineStateHash,journal:clone(l.journal)};
  const next=await battle.apply(s.current,await coreFor(data,s.current),localBattle,receipt);
  receipt.committedRevision=next.revision;receipt.committedHash=await fingerprint(next);
  rotate(s,next);data.battleReceipts=[receipt,...(data.battleReceipts??[])].slice(0,20);delete data.battleLease;
  try{await commit(raw,data)}catch(e){
   // A reported write failure may be an acknowledged-but-lost response.
   // Inspect the exact whole envelope; never retry blindly.
   const observed=await load();
   check(await fingerprint(observed.data)===await fingerprint(data),'Battle commit not confirmed; inspect durable lease/receipt. '+e.message);
  }
  localBattle=null;return clone({save:next,receipt});
 })},
 async discardBattle(id,confirmation){return locked(async()=>{
  check(confirmation==='DISCARD DISPOSABLE BATTLE','Explicit discard required');
  const {raw,data}=await load();const {l}=await validateLease(data,id);
  delete data.battleLease;await commit(raw,data);localBattle=null;return clone(l);
 })},
 async list(){const {data}=await load();return Object.entries(data.slots).map(([id,s])=>({id,name:s.name,revision:s.current.revision,backups:s.backups.length}))},
 async create(trainerName,name=trainerName){const {raw,data}=await load();const save=core.createSave({trainerName});core.validateSave(save);data.slots[save.saveId]=entry(save,name);await commit(raw,data);return clone(save)},
 async readBackup(id,index){const {data}=await load();const s=slot(data,id);check(Number.isInteger(index)&&index>=0&&index<s.backups.length,"Unknown backup");const v=s.backups[index];(await coreFor(data,v)).validateSave(v);return clone(v)},
 async read(id){const {data}=await load();const s=slot(data,id);(await coreFor(data,s.current)).validateSave(s.current);return clone(s.current)},
 async execute(id,command,options={}){const {raw,data}=await load();guard(data,id);const s=slot(data,id);const session=(await coreFor(data,s.current)).openSession(s.current,options);const next=session.execute(command);rotate(s,next);await commit(raw,data);return clone(next)},
 async rename(id,name){const {raw,data}=await load();slot(data,id).name=label(name);await commit(raw,data)},
 async associate(chatId,id){check(typeof chatId==='string'&&chatId.length>0&&!['__proto__','constructor','prototype'].includes(chatId),'Invalid chat');const {raw,data}=await load();slot(data,id);const b=sandbox(data);if(b){check(!sandboxIds(data).includes(id)||chatId===b.chat&&id===b.primaryId,'Disposable saves cannot be associated with real chats');check(chatId!==b.chat||id===b.primaryId,'Reserved disposable test chat association');}data.chats[chatId]=id;await commit(raw,data)},
 async selected(chatId){const {data}=await load();return Object.hasOwn(data.chats,chatId)?data.chats[chatId]:null},
 async branch(id,name){const {raw,data}=await load();guard(data,id);const source=slot(data,id).current;const bound=await coreFor(data,source);bound.validateSave(source);const next=clone(source);next.saveId=crypto.randomUUID();next.slotId=crypto.randomUUID();next.revision=0;next.createdAt=next.updatedAt=new Date().toISOString();next.mvcVersion=MVC_VERSION;bound.validateSave(next);data.slots[next.saveId]=entry(next,name);await commit(raw,data);return clone(next)},
 async export(id){const {data}=await load();const s=slot(data,id);(await coreFor(data,s.current)).validateSave(s.current);const b=bundles(data)[s.current.mechanics.snapshotHash];return JSON.stringify({schema:'mvc.export/1',save:s.current,hash:await fingerprint(s.current),...(b?{mechanicalBundle:clone(b)}:{})})},
 async import(text,name){const e=await readExport(text);const {raw,data}=await load();check(!Object.hasOwn(data.slots,e.save.saveId),'Save already exists');await installImport(data,e);data.slots[e.save.saveId]=entry(e.save,name);await commit(raw,data);return clone(e.save)},
 async importCopy(text,name){const e=await readExport(text);const {raw,data}=await load();await installImport(data,e);const bound=await coreFor(data,e.save);const next=clone(e.save);next.saveId=crypto.randomUUID();next.slotId=crypto.randomUUID();next.revision=0;next.createdAt=next.updatedAt=new Date().toISOString();next.mvcVersion=MVC_VERSION;bound.validateSave(next);data.slots[next.saveId]=entry(next,name);await commit(raw,data);return clone(next)},
 async boundSnapshot(id){check(mechanics,'Mechanical bundle inspection unavailable');const {data}=await load();const s=slot(data,id);(await coreFor(data,s.current)).validateSave(s.current);return mechanics.snapshotForSave(s.current,bundles(data));},
 async previewMigration(id,target,choices={},options={}){
  check(mechanics,'Migration unavailable');const epoch=++migrationEpoch;pendingMigration=null;check(!options.battleActive,'Battle active');
  const {data}=await load();guard(data,id);const s=slot(data,id);const plan=await mechanics.plan(s.current,bundles(data),target,clone(choices));
  if(plan.report.status==='ready'){
   const token=crypto.randomUUID(), sourceHash=await fingerprint(s.current);
   check(epoch===migrationEpoch,'Migration preview superseded');
   pendingMigration={token,id,sourceHash,revision:s.current.revision,plan:clone(plan)};
   return {...clone(plan.report),token,sourceHash};
  }
  return clone(plan.report);
 },
 cancelMigration(){pendingMigration=null;migrationEpoch++;},
 async migrate(id,token,confirmation,options={}){
  check(mechanics,'Migration unavailable');
  check(confirmation==='MIGRATE','Explicit migration confirmation required');
  check(!options.battleActive,'Battle active');
  const pending=pendingMigration;check(pending&&pending.id===id&&pending.token===token,'Stale or unauthorized migration preview');
  // Single-use even on failure; retry requires a fresh preview.
  pendingMigration=null;const epoch=++migrationEpoch;
  const {raw,data}=await load();guard(data,id);const s=slot(data,id);
  check(s.current.revision===pending.revision&&await fingerprint(s.current)===pending.sourceHash,'Save changed since migration preview');
  const {draft,bundle,report}=pending.plan;
  check(report.status==='ready'&&bundle.binding===draft.mechanics.snapshotHash,'Invalid migration preview');
  if(bundle.binding!==mechanics.pinnedBinding)(data.mechanicalBundles??={})[bundle.binding]=clone(bundle);
  const next=clone(draft);next.mvcVersion=MVC_VERSION;next.revision=s.current.revision+1;next.updatedAt=new Date().toISOString();
  (await coreFor(data,next)).validateSave(next);
  // UI checks candidate identity/refresh epoch again, after all async validation.
  check(epoch===migrationEpoch,'Migration canceled or superseded');
  if(options.isCurrent)check(options.isCurrent(report.targetBinding),'Live candidate changed; preview again');
  rotate(s,next);await commit(raw,data);return clone(next);
 },
  async recover(id,index,expectedRevision){const {raw,data}=await load();guard(data,id);const s=slot(data,id);check(s.current.revision===expectedRevision,'Stale recovery');check(Number.isInteger(index)&&index>=0&&index<s.backups.length,'Unknown backup');const next=clone(s.backups[index]);next.mvcVersion=MVC_VERSION;next.revision=s.current.revision+1;next.updatedAt=new Date().toISOString();(await coreFor(data,next)).validateSave(next);rotate(s,next);await commit(raw,data);return clone(next)},
 async remove(id,expectedRevision,confirmation){const {raw,data}=await load();guard(data,id);check(!sandboxIds(data).includes(id),'Use dedicated disposable campaign cleanup');const s=slot(data,id);check(confirmation===id&&s.current.revision===expectedRevision,'Deletion confirmation required');delete data.slots[id];for(const k of Object.keys(data.chats))if(data.chats[k]===id)delete data.chats[k];await commit(raw,data)}
 })
}

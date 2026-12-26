import {fingerprint,MVC_VERSION} from './state.js';
const check=(v,m)=>{if(!v)throw Error(m)};
const clone=structuredClone;
// Adapter contract: read() returns raw string or null; compareAndSet(expected,next)
// must atomically compare and replace, returning true only on durable success.
export function memoryStorage(){let raw=null;return {async read(){return raw},async compareAndSet(expected,next){if(raw!==expected)return false;raw=next;return true}}}
export function createRepository(core,storage,mechanics=null){
 check(core.economyHash,'Bound economy required');
 const empty=()=>({schema:'mvc.repository/1',slots:{},chats:{}});
 const bundles=data=>data.mechanicalBundles??{};
 const coreFor=async(data,save)=>mechanics?mechanics.forSave(save,bundles(data)):core;
 let pendingMigration=null,migrationEpoch=0;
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
 async list(){const {data}=await load();return Object.entries(data.slots).map(([id,s])=>({id,name:s.name,revision:s.current.revision,backups:s.backups.length}))},
 async create(trainerName,name=trainerName){const {raw,data}=await load();const save=core.createSave({trainerName});core.validateSave(save);data.slots[save.saveId]=entry(save,name);await commit(raw,data);return clone(save)},
 async read(id){const {data}=await load();const s=slot(data,id);(await coreFor(data,s.current)).validateSave(s.current);return clone(s.current)},
 async execute(id,command,options={}){const {raw,data}=await load();const s=slot(data,id);const session=(await coreFor(data,s.current)).openSession(s.current,options);const next=session.execute(command);rotate(s,next);await commit(raw,data);return clone(next)},
 async rename(id,name){const {raw,data}=await load();slot(data,id).name=label(name);await commit(raw,data)},
 async associate(chatId,id){check(typeof chatId==='string'&&chatId.length>0&&!['__proto__','constructor','prototype'].includes(chatId),'Invalid chat');const {raw,data}=await load();slot(data,id);data.chats[chatId]=id;await commit(raw,data)},
 async selected(chatId){const {data}=await load();return Object.hasOwn(data.chats,chatId)?data.chats[chatId]:null},
 async branch(id,name){const {raw,data}=await load();const source=slot(data,id).current;const bound=await coreFor(data,source);bound.validateSave(source);const next=clone(source);next.saveId=crypto.randomUUID();next.slotId=crypto.randomUUID();next.revision=0;next.createdAt=next.updatedAt=new Date().toISOString();next.mvcVersion=MVC_VERSION;bound.validateSave(next);data.slots[next.saveId]=entry(next,name);await commit(raw,data);return clone(next)},
 async export(id){const {data}=await load();const s=slot(data,id);(await coreFor(data,s.current)).validateSave(s.current);const b=bundles(data)[s.current.mechanics.snapshotHash];return JSON.stringify({schema:'mvc.export/1',save:s.current,hash:await fingerprint(s.current),...(b?{mechanicalBundle:clone(b)}:{})})},
 async import(text,name){const e=await readExport(text);const {raw,data}=await load();check(!Object.hasOwn(data.slots,e.save.saveId),'Save already exists');await installImport(data,e);data.slots[e.save.saveId]=entry(e.save,name);await commit(raw,data);return clone(e.save)},
 async importCopy(text,name){const e=await readExport(text);const {raw,data}=await load();await installImport(data,e);const bound=await coreFor(data,e.save);const next=clone(e.save);next.saveId=crypto.randomUUID();next.slotId=crypto.randomUUID();next.revision=0;next.createdAt=next.updatedAt=new Date().toISOString();next.mvcVersion=MVC_VERSION;bound.validateSave(next);data.slots[next.saveId]=entry(next,name);await commit(raw,data);return clone(next)},
 async boundSnapshot(id){check(mechanics,'Mechanical bundle inspection unavailable');const {data}=await load();const s=slot(data,id);(await coreFor(data,s.current)).validateSave(s.current);return mechanics.snapshotForSave(s.current,bundles(data));},
 async previewMigration(id,target,choices={},options={}){
  check(mechanics,'Migration unavailable');const epoch=++migrationEpoch;pendingMigration=null;check(!options.battleActive,'Battle active');
  const {data}=await load();const s=slot(data,id);const plan=await mechanics.plan(s.current,bundles(data),target,clone(choices));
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
  const {raw,data}=await load();const s=slot(data,id);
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
  async recover(id,index,expectedRevision){const {raw,data}=await load();const s=slot(data,id);check(s.current.revision===expectedRevision,'Stale recovery');check(Number.isInteger(index)&&index>=0&&index<s.backups.length,'Unknown backup');const next=clone(s.backups[index]);next.mvcVersion=MVC_VERSION;next.revision=s.current.revision+1;next.updatedAt=new Date().toISOString();(await coreFor(data,next)).validateSave(next);rotate(s,next);await commit(raw,data);return clone(next)},
 async remove(id,expectedRevision,confirmation){const {raw,data}=await load();const s=slot(data,id);check(confirmation===id&&s.current.revision===expectedRevision,'Deletion confirmation required');delete data.slots[id];for(const k of Object.keys(data.chats))if(data.chats[k]===id)delete data.chats[k];await commit(raw,data)}
 })
}

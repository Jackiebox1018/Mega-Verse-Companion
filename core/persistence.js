import {fingerprint,MVC_VERSION} from './state.js';
const check=(v,m)=>{if(!v)throw Error(m)};
const clone=structuredClone;
// Adapter contract: read() returns raw string or null; compareAndSet(expected,next)
// must atomically compare and replace, returning true only on durable success.
export function memoryStorage(){let raw=null;return {async read(){return raw},async compareAndSet(expected,next){if(raw!==expected)return false;raw=next;return true}}}
export function createRepository(core,storage){
 check(core.economyHash,'Bound economy required');
 const empty=()=>({schema:'mvc.repository/1',slots:{},chats:{}});
 async function load(){const raw=await storage.read();if(raw===null)return {raw,data:empty()};const envelope=JSON.parse(raw);check(envelope.schema==='mvc.storage/1'&&await fingerprint(envelope.data)===envelope.hash,'Corrupt repository');check(envelope.data.schema==='mvc.repository/1','Unsupported repository');return {raw,data:envelope.data}}
 async function commit(raw,data){const next=JSON.stringify({schema:'mvc.storage/1',data,hash:await fingerprint(data)});check(await storage.compareAndSet(raw,next),'Concurrent write or storage failure')}
 const slot=(data,id)=>{check(Object.hasOwn(data.slots,id),'Unknown save');return data.slots[id]};
 const label=name=>{check(typeof name==='string'&&name.trim()&&name.length<=100,'Invalid name');return name.trim()};
 const entry=(save,name)=>({name:label(name),current:clone(save),backups:[]});
 const rotate=(s,next)=>{s.backups=[clone(s.current),...s.backups].slice(0,3);s.current=clone(next)};
 return Object.freeze({
 async list(){const {data}=await load();return Object.entries(data.slots).map(([id,s])=>({id,name:s.name,revision:s.current.revision,backups:s.backups.length}))},
 async create(trainerName,name=trainerName){const {raw,data}=await load();const save=core.createSave({trainerName});core.validateSave(save);data.slots[save.saveId]=entry(save,name);await commit(raw,data);return clone(save)},
 async read(id){const {data}=await load();const s=slot(data,id);core.validateSave(s.current);return clone(s.current)},
 async execute(id,command,options={}){const {raw,data}=await load();const s=slot(data,id);const session=core.openSession(s.current,options);const next=session.execute(command);rotate(s,next);await commit(raw,data);return clone(next)},
 async rename(id,name){const {raw,data}=await load();slot(data,id).name=label(name);await commit(raw,data)},
 async associate(chatId,id){check(typeof chatId==='string'&&chatId.length>0&&!['__proto__','constructor','prototype'].includes(chatId),'Invalid chat');const {raw,data}=await load();slot(data,id);data.chats[chatId]=id;await commit(raw,data)},
 async selected(chatId){const {data}=await load();return Object.hasOwn(data.chats,chatId)?data.chats[chatId]:null},
 async branch(id,name){const {raw,data}=await load();const source=slot(data,id).current;core.validateSave(source);const next=clone(source);next.saveId=crypto.randomUUID();next.slotId=crypto.randomUUID();next.revision=0;next.createdAt=next.updatedAt=new Date().toISOString();next.mvcVersion=MVC_VERSION;core.validateSave(next);data.slots[next.saveId]=entry(next,name);await commit(raw,data);return clone(next)},
 async export(id){const {data}=await load();const s=slot(data,id);core.validateSave(s.current);return JSON.stringify({schema:'mvc.export/1',save:s.current,hash:await fingerprint(s.current)})},
 async import(text,name){const e=JSON.parse(text);check(e.schema==='mvc.export/1'&&await fingerprint(e.save)===e.hash,'Invalid export');core.validateSave(e.save);const {raw,data}=await load();check(!Object.hasOwn(data.slots,e.save.saveId),'Save already exists');data.slots[e.save.saveId]=entry(e.save,name);await commit(raw,data);return clone(e.save)},
 async importCopy(text,name){const e=JSON.parse(text);check(e.schema==='mvc.export/1'&&await fingerprint(e.save)===e.hash,'Invalid export');core.validateSave(e.save);const {raw,data}=await load();const next=clone(e.save);next.saveId=crypto.randomUUID();next.slotId=crypto.randomUUID();next.revision=0;next.createdAt=next.updatedAt=new Date().toISOString();next.mvcVersion=MVC_VERSION;core.validateSave(next);data.slots[next.saveId]=entry(next,name);await commit(raw,data);return clone(next)},
 async recover(id,index,expectedRevision){const {raw,data}=await load();const s=slot(data,id);check(s.current.revision===expectedRevision,'Stale recovery');check(Number.isInteger(index)&&index>=0&&index<s.backups.length,'Unknown backup');const next=clone(s.backups[index]);next.mvcVersion=MVC_VERSION;next.revision=s.current.revision+1;next.updatedAt=new Date().toISOString();core.validateSave(next);rotate(s,next);await commit(raw,data);return clone(next)},
 async remove(id,expectedRevision,confirmation){const {raw,data}=await load();const s=slot(data,id);check(confirmation===id&&s.current.revision===expectedRevision,'Deletion confirmation required');delete data.slots[id];for(const k of Object.keys(data.chats))if(data.chats[k]===id)delete data.chats[k];await commit(raw,data)}
 })
}

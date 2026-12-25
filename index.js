import {createCore} from './core/state.js';
import {createRepository} from './core/persistence.js';
import {accountAdapter} from './core/account.js';
const ctx=()=>globalThis.SillyTavern.getContext();
async function mount(){
 const host=document.querySelector('#extensions_settings2')||document.querySelector('#extensions_settings');if(!host||document.getElementById('mvc-live'))return;
 const panel=document.createElement('section');panel.id='mvc-live';host.append(panel);
 const title=document.createElement('h4');title.textContent='Mega-Verse Companion 0.2.0 RC1 — test saves';panel.append(title);
 const status=document.createElement('p');status.textContent='Loading frozen references…';panel.append(status);
 const readout=document.createElement('pre');readout.style.whiteSpace='pre-wrap';readout.style.maxHeight='300px';readout.style.overflow='auto';
 try{
 const load=async(name,json=true)=>{const r=await fetch(new URL('./data/'+name,import.meta.url));if(!r.ok)throw Error('Missing '+name);return json?r.json():r.text()};
 const [snapshot,growth,items,pp,economy]=await Promise.all([load('mobile-snapshot.json'),load('ubs-ufm-growth-curves.json'),load('ubs_ufm_items.json'),load('all_moves_pp.txt',false),load('economy.json')]);
 const core=await createCore(snapshot,{growth,items,pp},economy);const repo=createRepository(core,accountAdapter(ctx().accountStorage,navigator.locks));
 const select=document.createElement('select');panel.append(select);let busy=false;
 const refresh=async(id=select.value)=>{const list=await repo.list();select.replaceChildren(new Option('Select a test save',''));for(const s of list)select.add(new Option(`${s.name} — rev ${s.revision}`,s.id));select.value=id;readout.textContent=select.value?JSON.stringify(await repo.read(select.value),null,2):'No save selected';};
 const button=(name,fn)=>{const b=document.createElement('button');b.className='menu_button';b.textContent=name;b.onclick=async()=>{if(busy)return;busy=true;try{await fn();status.textContent='Completed; local AccountStorage readback verified. Server persistence not yet verified.'}catch(e){status.textContent=e.message}finally{busy=false}};panel.append(b)};
 const selected=()=>{if(!select.value)throw Error('Select a save first');return select.value};
 const run=async(type,extra={})=>{const s=await repo.read(selected());await repo.execute(s.saveId,{type,saveId:s.saveId,expectedRevision:s.revision,...extra},{development:true,inventoryEnabled:true,pcAccess:true});await refresh(s.saveId)};
 select.onchange=()=>refresh().catch(e=>status.textContent=e.message);
 button('Refresh',()=>refresh());button('Create test save',async()=>{const name=prompt('Trainer name','Victor');if(name){const s=await repo.create(name);await refresh(s.saveId)}});
 button('Rename save',async()=>{const n=prompt('Save name');if(n){await repo.rename(selected(),n);await refresh()}});
 button('Branch save',async()=>{const n=prompt('Branch name');if(n){const s=await repo.branch(selected(),n);await refresh(s.saveId)}});
 button('Grant test Pokémon (Petreon)',async()=>{const aid=n=>snapshot.abilities.find(a=>a.name===n&&!/^(retired|unresolved):/.test(a.id)).id;const values=n=>Object.fromEntries(['hp','atk','def','spa','spd','spe'].map(k=>[k,n]));const s=await repo.read(selected());await run('dev.acquirePokemon',{pokemon:{speciesRef:'form:reduxpetreon',formRef:'form:reduxpetreon',nickname:'Petreon',level:50,experience:125000,gender:'male',shiny:false,natureId:'Hardy',ivs:values(31),evs:values(0),friendship:70,mainAbilityId:aid('Sturdy'),passiveAbilityId:aid('Dry Skin'),moves:[{moveId:'pokemon:71',pp:24,ppUps:3}],originalTrainer:s.trainer.name,ballId:'item:poke-ball',acquisition:{method:'development'},flags:{}}})});
 button('Grant ₽1000 (test)',()=>run('dev.grantCurrency',{currency:'money',quantity:1000}));button('Grant 5 Potions (test)',()=>run('dev.grantItem',{itemId:'potion',quantity:5}));
 button('Finish setup',()=>run('setup.finish'));
 button('Associate current chat',async()=>{const chat=ctx().chatId??ctx().getCurrentChatId?.();if(!chat)throw Error('No current chat ID');await repo.associate(String(chat),selected())});
 button('Load current chat save',async()=>{const chat=ctx().chatId??ctx().getCurrentChatId?.();if(!chat)throw Error('No current chat ID');await refresh(await repo.selected(String(chat))??'')});
 button('Export save',async()=>{const url=URL.createObjectURL(new Blob([await repo.export(selected())],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='mvc-save.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
 const file=document.createElement('input');file.type='file';file.accept='.json,application/json';file.hidden=true;panel.append(file);
 const importButton=document.createElement('button');importButton.type='button';importButton.className='menu_button';importButton.textContent='Import save (JSON)';panel.append(importButton);
 let copyMode=false;importButton.onclick=()=>{if(busy)return;copyMode=false;file.value='';file.click()};
 const copyButton=document.createElement('button');copyButton.type='button';copyButton.className='menu_button';copyButton.textContent='Import as new timeline';panel.append(copyButton);copyButton.onclick=()=>{if(busy)return;copyMode=true;file.value='';file.click()};
 file.onchange=async()=>{const chosen=file.files?.[0];if(!chosen||busy)return;busy=true;importButton.disabled=true;try{const name=prompt('Imported save label',copyMode?'Imported Alternate':'Imported');if(!name)return;const s=await (copyMode?repo.importCopy(await chosen.text(),name):repo.import(await chosen.text(),name));await refresh(s.saveId);status.textContent='Save imported; local AccountStorage readback verified.'}catch(e){status.textContent='Import failed: '+(e?.message??String(e))}finally{file.value='';importButton.disabled=false;busy=false}};
 button('Recover latest backup',async()=>{const s=await repo.read(selected());if(confirm('Restore previous gameplay revision?')){await repo.recover(s.saveId,0,s.revision);await refresh(s.saveId)}});
 button('Delete selected save',async()=>{const s=await repo.read(selected());if(prompt('Permanent deletion: type DELETE after exporting a backup')!=='DELETE')return;await repo.remove(s.saveId,s.revision,s.saveId);await refresh('')});
 panel.append(readout);await refresh();status.textContent='Test mode. Use one device/tab at a time. Export backups before closing.';
 }catch(e){status.textContent='MVC unavailable: '+e.message}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();

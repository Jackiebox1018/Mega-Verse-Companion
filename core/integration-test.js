// F preview only. Synthetic changed mechanics are restricted to the isolated
// namespace; never replace the installed provider or use the campaign repository.
import {fingerprint,MVC_VERSION} from './state.js';
import {createRepository} from './persistence.js';
import {accountAdapter} from './account.js';
import {createMechanicalBundles} from './migration.js';
import {createCandidateDiagnostics} from './mechanical-diagnostics.js';
export const TEST_STORAGE_KEY='mvc.integration.f.v1';
export const PRODUCTION_KEY='mvc.repository.v1';
export const FIXTURE_TAG=Object.freeze({schema:'mvc.integration-fixture/1',scenario:'hp-pp-f'});
const SCHEMA='mvc.integration-test/1', REPORT='mvc.integration-report/1';
const clone=structuredClone;
const check=(v,m)=>{if(!v)throw Error(m)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const values=n=>Object.fromEntries(['hp','atk','def','spa','spd','spe'].map(k=>[k,n]));
const timestamp=()=>new Date().toISOString();
const expected={oldHp:155,newHp:145,chosenHp:140,oldPP:16,newMaxPP:8,chosenPP:6};
const names={source:'MVC F — migration fixture',alternate:'MVC F — unchanged timeline',imported:'MVC F — imported fixture'};
export async function makeIntegrationFixture(candidate,references,pinnedBinding){
    // Validate the real provider result against the known exact baseline before
    // deriving a visibly marked, synthetic candidate. No global provider writes.
    const s=clone(candidate);
    check(await fingerprint({snapshot:s,references})===pinnedBinding,'F fixture requires the exact default MVE snapshot');
    const form=s.forms.find(f=>f.id==='alola:vikavolt');
    check(form?.effective?.stats?.[0]===80&&form.patch?.stats?.[0]===80,'Unexpected fixture HP baseline');
    form.effective.stats[0]=70;form.patch.stats[0]=70;
    for(const rows of [s.moves,s.rawMoveRegistry?.moves]){
        const move=rows?.find(m=>m.id==='pokeapi:spirit-shackle');
        check(move?.pp===10,'Unexpected fixture PP baseline');move.pp=5;
    }
    s.integrationTest=clone(FIXTURE_TAG);
    return s;
}
function testPokemon(snapshot) {
    const ability=n=>snapshot.abilities.find(a=>a.name===n&&!/^(retired|unresolved):/.test(a.id))?.id;
    return {speciesRef:'alola:vikavolt',formRef:'alola:vikavolt',nickname:'F integration fixture',level:50,
        experience:156250,gender:'male',shiny:false,natureId:'Hardy',ivs:values(31),evs:values(0),friendship:70,
        mainAbilityId:ability('Levitate'),passiveAbilityId:ability('Stalwart'),moves:[{moveId:'pokemon:662',pp:16,ppUps:3}],
        originalTrainer:'MVC F TEST',ballId:'item:poke-ball',acquisition:{method:'development'},flags:{}};
}
function observed(save){
    const p=save.pokemon[save.party[0]];
    check(p&&save.party.length===1,'Unexpected test party');
    return {revision:save.revision,binding:save.mechanics.snapshotHash,maxHp:p.maxHp,currentHp:p.currentHp,
        pp:p.moves[0].pp,ppUps:p.moves[0].ppUps,money:save.trainer.money,potions:save.inventory.items.potion??0,
        pokemonCount:Object.keys(save.pokemon).length};
}
function assertValues(save,expectedBinding,migrated){
    const o=observed(save);
    check(o.binding===expectedBinding&&o.maxHp===(migrated?expected.newHp:expected.oldHp)&&
        o.currentHp===(migrated?expected.chosenHp:expected.oldHp)&&o.pp===(migrated?expected.chosenPP:expected.oldPP)&&
        o.ppUps===3&&o.money===1000&&o.potions===5&&o.pokemonCount===1,'Unexpected test gameplay values');
    return o;
}
export function createIntegrationTest({account,locks,core,snapshot,references,economy}){
    const storage=accountAdapter(account,locks,TEST_STORAGE_KEY);
    const production=()=>account.getItem(PRODUCTION_KEY)??null;
    const productionHash=()=>fingerprint(production());
    const session=crypto.randomUUID();
    const manager=()=>createMechanicalBundles({snapshot,references,economy,core,allowIntegrationFixture:true});
    const repo=()=>createRepository(core,storage,manager());
    let busy=false;
    async function exclusive(fn){check(!busy,'Integration test already running');busy=true;try{return await fn();}finally{busy=false;}}
    async function read(){
        const raw=await storage.read();if(raw===null)return {raw,data:null,marker:null};
        let envelope;try{envelope=JSON.parse(raw);}catch{throw Error('Unrecognized integration storage; refusing to overwrite.');}
        const m=envelope?.data?.integration;
        check(envelope?.schema==='mvc.storage/1'&&envelope.data?.schema==='mvc.repository/1'&&
            m?.schema===SCHEMA&&m?.scenario===FIXTURE_TAG.scenario&&['running','awaiting-reload','reloaded','imported','complete','cleaned'].includes(m.phase)&&
            await fingerprint(envelope.data)===envelope.hash,'Unrecognized/corrupt integration storage; refusing to overwrite.');
        return {raw,data:envelope.data,marker:m};
    }
    async function write(raw,data){
        const next=JSON.stringify({schema:'mvc.storage/1',data,hash:await fingerprint(data)});
        check(await storage.compareAndSet(raw,next),'Integration storage write failed or changed; inspect before retrying.');
    }
    async function update(mutator){
        const x=await read();check(x.marker,'No integration test');
        mutator(x.marker,x.data);await write(x.raw,x.data);return clone(x.marker);
    }
    async function checkProduction(m){check(await productionHash()===m.productionHash,'Campaign repository changed during test; stop and inspect (test never writes it).');}
    async function checkTimelines(m,r,migrated=true){
        const primary=await r.read(m.primaryId), alternate=await r.read(m.alternateId);
        check(await fingerprint(alternate)===m.alternateHash,'Unchanged test timeline was modified');
        check(await r.selected('mvc-f-test-primary')===m.primaryId&&await r.selected('mvc-f-test-alternate')===m.alternateId,'Test chat associations changed');
        check(primary.party[0]===m.instanceId&&primary.saveId===m.primaryId&&primary.slotId===m.primarySlotId,'Test identity changed');
        assertValues(primary,migrated?m.targetBinding:m.sourceBinding,migrated);
        assertValues(alternate,m.sourceBinding,false);
        return {primary,alternate};
    }
    function view(x){
        const m=x.marker;if(!m)return {schema:REPORT,version:MVC_VERSION,phase:'not-started',scenario:FIXTURE_TAG.scenario,checks:{},storedBytes:0};
        // No user save IDs, trainer data, campaign repository digest, or raw values in report.
        return {schema:REPORT,version:MVC_VERSION,scenario:FIXTURE_TAG.scenario,phase:m.phase,startedAt:m.startedAt,
            completedAt:m.completedAt??null,sourceBinding:m.sourceBinding??null,targetBinding:m.targetBinding??null,
            checks:clone(m.checks??{}),observations:clone(m.observations??{}),
            storedBytes:x.raw?new TextEncoder().encode(x.raw).length:0,
            caveat:'Synthetic fixture through real host AccountStorage. Reload readback does not establish server durability or cross-device synchronization.'};
    }
    async function status(){return view(await read());}
    async function start(candidate,authorized,stillCurrent=()=>true){return exclusive(async()=>{
        check(authorized==='RUN TEST','Explicit isolated test authorization required');
        const prior=await read();check(!prior.marker||prior.marker.phase==='cleaned','Existing integration test; verify or clean it first');
        const target=await makeIntegrationFixture(candidate,references,core.snapshotHash);
        check(stillCurrent(),'Live candidate changed; refresh and retry');
        const targetBinding=await fingerprint({snapshot:target,references}), sourceBinding=core.snapshotHash;
        const diagnosis=await createCandidateDiagnostics({pinnedSnapshot:snapshot,references,economy,pinnedBinding:sourceBinding,pinnedEconomyHash:core.economyHash})(target);
        check(diagnosis.admission==='inspectable'&&diagnosis.fingerprints.binding===targetBinding&&diagnosis.comparison.classification==='modified','Synthetic candidate failed diagnostic validation');
        const prod=await productionHash();
        const marker={schema:SCHEMA,scenario:FIXTURE_TAG.scenario,phase:'running',runId:crypto.randomUUID(),startedSession:session,
            startedAt:timestamp(),productionHash:prod,sourceBinding,targetBinding,checks:{liveExactBinding:true,modifiedCandidateValidated:true},observations:{}};
        await write(prior.raw,{schema:'mvc.repository/1',slots:{},chats:{},integration:marker});
        const r=repo();
        let save=await r.create('MVC F TEST',names.source);
        const execute=(s,type,extra)=>r.execute(s.saveId,{type,saveId:s.saveId,expectedRevision:s.revision,...extra},{development:true,inventoryEnabled:true});
        save=await execute(save,'dev.acquirePokemon',{pokemon:testPokemon(snapshot)});
        save=await execute(save,'setup.finish',{});
        save=await execute(save,'dev.grantCurrency',{currency:'money',quantity:1000});
        save=await execute(save,'dev.grantItem',{itemId:'potion',quantity:5});
        const alternate=await r.branch(save.saveId,names.alternate);
        await r.associate('mvc-f-test-primary',save.saveId);await r.associate('mvc-f-test-alternate',alternate.saveId);
        const before=await storage.read();
        const identical=await r.previewMigration(save.saveId,candidate);
        check(identical.status==='identical'&&!identical.token&&await storage.read()===before,'Identical preview wrote test state');
        const pre=await r.previewMigration(save.saveId,target);
        check(pre.status==='choices-required'&&!pre.token&&pre.requirements.length===2&&await storage.read()===before,'Explicit choices were not required');
        const instanceId=save.party[0], hpKey=instanceId+'.currentHp',ppKey=instanceId+'.moves.0.pp';
        check(pre.requirements.some(x=>x.key===hpKey&&x.oldMax===155&&x.newMax===145)&&
            pre.requirements.some(x=>x.key===ppKey&&x.oldMax===16&&x.newMax===8),'Unexpected test reconciliation requirements');
        const ready=await r.previewMigration(save.saveId,target,{[hpKey]:expected.chosenHp,[ppKey]:expected.chosenPP});
        check(ready.status==='ready'&&ready.token&&await storage.read()===before,'Ready preview wrote test state');
        let denied=false;try{await r.migrate(save.saveId,ready.token,'NO');}catch{denied=true;}
        check(denied&&await storage.read()===before,'Unauthorized test migration was not rejected');
        const next=await r.migrate(save.saveId,ready.token,'MIGRATE',{isCurrent:b=>b===targetBinding&&stillCurrent()});
        check(next.revision===save.revision+1,'Unexpected migration revision');
        const onlyApproved=clone(save);
        onlyApproved.mechanics=clone(next.mechanics);onlyApproved.revision=next.revision;onlyApproved.updatedAt=next.updatedAt;onlyApproved.mvcVersion=next.mvcVersion;
        onlyApproved.pokemon[instanceId].maxHp=expected.newHp;onlyApproved.pokemon[instanceId].currentHp=expected.chosenHp;
        onlyApproved.pokemon[instanceId].moves[0].pp=expected.chosenPP;
        check(await fingerprint(next)===await fingerprint(onlyApproved),'Unapproved persistent state change during integration migration');
        check(await fingerprint(candidate)===await fingerprint(snapshot),'Provider input changed during test');
        check(await fingerprint(alternate)===await fingerprint(await r.read(alternate.saveId)),'Alternate test save changed');
        assertValues(next,targetBinding,true);assertValues(save,sourceBinding,false);
        const x=await read();const slot=x.data.slots[save.saveId];
        check(same(slot.backups[0],save)&&x.data.mechanicalBundles[targetBinding]?.binding===targetBinding,'Migration did not preserve backup/bundle');
        await checkProduction(marker);
        // Complete the marker only after the atomic migration and all readback checks.
        const alternateHash=await fingerprint(alternate),sourceSaveHash=await fingerprint(save),migratedHash=await fingerprint(next);
        await update(m=>{m.phase='awaiting-reload';m.primaryId=save.saveId;m.primarySlotId=save.slotId;m.alternateId=alternate.saveId;m.instanceId=instanceId;m.alternateHash=alternateHash;m.sourceSaveHash=sourceSaveHash;m.migratedHash=migratedHash;
            Object.assign(m.checks,{identicalNoWrite:true,choicesRequired:true,previewNoWrite:true,unauthorizedDenied:true,authorizedMigration:true,exactPersistentStatePreserved:true,backupAndBundle:true,independentTimeline:true,providerUnchanged:true,campaignStorageUnchanged:true});
            m.observations={before:observed(save),after:observed(next),alternate:observed(alternate),bytesAfterMigration:new TextEncoder().encode(x.raw).length};});
        return status();
    });}
    async function exportSave(){return exclusive(async()=>{
        const x=await read(),m=x.marker;check(m&&['awaiting-reload','reloaded','imported'].includes(m.phase)&&m.migratedHash,'No migrated integration export is available');
        await checkProduction(m);
        const r=repo(),{primary}=await checkTimelines(m,r,true);
        check(await fingerprint(primary)===m.migratedHash,'Migrated test save changed');
        const text=await r.export(m.primaryId),e=JSON.parse(text);
        check(e.mechanicalBundle?.binding===m.targetBinding&&same(e.mechanicalBundle.snapshot.integrationTest,FIXTURE_TAG),'Integration export missing fixture bundle');
        return text;
    });}
    async function verifyReload(){return exclusive(async()=>{
        const x=await read(),m=x.marker;check(m?.phase==='awaiting-reload'&&m.migratedHash,'No completed start step awaiting reload');
        check(m.startedSession!==session,'Close and reopen the host before verifying reload');
        await checkProduction(m);
        const r=repo(),{primary,alternate}=await checkTimelines(m,r,true);
        check(await fingerprint(primary)===m.migratedHash,'Reloaded test save differs');
        const s=x.data.slots[m.primaryId];
        check(await fingerprint(s.backups[0])===m.sourceSaveHash&&x.data.mechanicalBundles[m.targetBinding]?.binding===m.targetBinding,'Reloaded backup or mechanics missing');
        await update(q=>{q.phase='reloaded';q.checks.reloadedHistoricalBinding=true;q.checks.reloadedBackup=true;q.checks.reloadedTimelineAndChat=true;q.observations.reload=observed(primary);q.observations.bytesAfterReload=new TextEncoder().encode(x.raw).length;});
        return status();
    });}
    async function importTestExport(text){return exclusive(async()=>{
        const x=await read(),m=x.marker;check(m?.phase==='reloaded','Verify reload before importing the integration fixture');
        await checkProduction(m);
        const e=JSON.parse(text);
        check(e.schema==='mvc.export/1'&&e.mechanicalBundle?.binding===m.targetBinding&&same(e.mechanicalBundle.snapshot?.integrationTest,FIXTURE_TAG)&&
            await fingerprint(e.save)===e.hash,'Choose a migrated F test export, not a campaign save');
        const exportedMon=e.save.pokemon?.[e.save.party?.[0]];
        check(e.save.trainer?.name==='MVC F TEST'&&exportedMon?.nickname==='F integration fixture'&&exportedMon.formRef==='alola:vikavolt'&&exportedMon.moves?.[0]?.moveId==='pokemon:662'&&e.save.setup===false&&e.save.revision===5,'Export is not the expected F test fixture');
        assertValues(e.save,m.targetBinding,true);
        const fileOrigin=e.hash===m.migratedHash?'same-run':'other-run';
        const r=repo();const imported=await r.importCopy(text,names.imported);
        assertValues(imported,m.targetBinding,true);
        check(imported.saveId!==m.primaryId&&imported.saveId!==e.save.saveId&&imported.slotId!==e.save.slotId&&imported.party[0]===e.save.party[0]&&imported.trainer.trainerId===e.save.trainer.trainerId&&imported.revision===0,'Imported copy did not preserve identities independently');
        const got=await r.read(imported.saveId);check(same(got,imported),'Imported test save could not be reloaded');
        const bytesAfterImport=new TextEncoder().encode(await storage.read()).length;
        await r.remove(imported.saveId,imported.revision,imported.saveId);
        await checkTimelines(m,r,true);await checkProduction(m);
        await update(q=>{q.phase='imported';q.checks.fileImportIndependentCopy=true;q.checks.fileImportReadback=true;q.observations.imported=observed(imported);q.observations.fileOrigin=fileOrigin;q.observations.bytesAfterImport=bytesAfterImport;});
        return status();
    });}
    async function recover(authorized){return exclusive(async()=>{
        check(authorized==='RECOVER TEST','Explicit test recovery authorization required');
        const x=await read(),m=x.marker;check(m?.phase==='imported','Import the isolated test export before recovery');
        await checkProduction(m);
        const r=repo(),{primary}=await checkTimelines(m,r,true);
        const back=await r.recover(m.primaryId,0,primary.revision);
        check(back.revision===primary.revision+1,'Unexpected recovery revision');
        assertValues(back,m.sourceBinding,false);
        // Only recovery revision, timestamp and writer version may differ from original.
        const restored=clone(back), original=clone(x.data.slots[m.primaryId].backups[0]);
        restored.revision=original.revision;restored.updatedAt=original.updatedAt;restored.mvcVersion=original.mvcVersion;
        check(same(restored,original),'Recovered test gameplay differs from original');
        await checkTimelines(m,r,false);await checkProduction(m);
        await update(q=>{q.phase='complete';q.completedAt=timestamp();q.checks.recoveredOriginalStateAndBinding=true;q.checks.campaignStorageUnchanged=true;q.observations.recovered=observed(back);});
        return status();
    });}
    async function cleanup(authorized){return exclusive(async()=>{
        check(authorized==='CLEAN TEST','Explicit isolated cleanup authorization required');
        const x=await read(),m=x.marker;check(m,'No integration test data');
        // Keep compact receipt only. Never clear any other account key.
        const beforeProduction=await productionHash();
        const cleaned={...m,phase:'cleaned',observations:clone(m.observations),checks:{...m.checks,cleanupPrunedTestData:true}};
        for(const k of ['primaryId','primarySlotId','alternateId','instanceId','alternateHash','sourceSaveHash','migratedHash','productionHash','startedSession','runId'])delete cleaned[k];
        await write(x.raw,{schema:'mvc.repository/1',slots:{},chats:{},integration:cleaned});
        check(await productionHash()===beforeProduction,'Campaign repository changed during cleanup; inspect before continuing.');
        return status();
    });}
    return Object.freeze({status,start,exportSave,verifyReload,importTestExport,recover,cleanup});
}

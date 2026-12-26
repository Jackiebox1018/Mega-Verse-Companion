// MVC 0.3.0-E — explicit, per-save mechanical migration. No narrative access.
import {createCore,calculateStats,fingerprint,MVC_VERSION} from './state.js';
import {createCandidateDiagnostics} from './mechanical-diagnostics.js';
import {createMechanicalResolver} from './mechanical-resolver.js';
import {copySnapshotEnvelope} from './mve-connection.js';
import {experienceForLevel} from './references.js';
const copy=structuredClone;
const check=(v,m)=>{if(!v)throw Error(m)};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sorted=x=>Object.keys(x).sort();
export const BUNDLE_SCHEMA='mvc.bundle/1';
export const PREVIEW_SCHEMA='mvc.migration/1';

// Historical snapshots are attached once per mechanical binding. The existing
// approved references/economy stay fixed in E, and are verified by the binding.
// Full content hashes, not provider labels, select a core.
export function createMechanicalBundles({snapshot,references,economy,core,allowIntegrationFixture=false}) {
    const frozen=copySnapshotEnvelope(snapshot), refs=copy(references), econ=copy(economy);
    const pinnedBinding=core.snapshotHash,pinnedEconomyHash=core.economyHash;
    const baseline=Object.freeze({snapshot:frozen,core}); // private, never returned directly
    const diagnose=createCandidateDiagnostics({pinnedSnapshot:frozen,references:refs,economy:econ,pinnedBinding,pinnedEconomyHash});
    const cache=new Map();
    // Require the same vetted inputs for every historical bundle in this release.
    function bundleShape(b) {
        check(obj(b)&&b.schema===BUNDLE_SCHEMA&&hash(b.binding)&&b.economyHash===pinnedEconomyHash&&obj(b.snapshot),'Invalid mechanical bundle');
    }
    function referenceGate(resolver,report,save) {
        const conflicts=new Set(report.diagnostics.filter(d=>d.code==='registry_conflict'||d.code==='approved_move_missing').flatMap(d=>d.recordIds));
        check(!report.diagnostics.some(d=>d.code==='registry_rules_conflict'),'Conflicting move rule definitions');
        for(const p of Object.values(save.pokemon)) {
            const f=resolver.getForm(p.formRef);
            check(f.status==='resolved'&&f.legacyEligibility==='validated'&&f.slotIntegrity&&f.growth?.status==='resolved','Unresolved migrated form: '+p.formRef);
            for(const id of [p.mainAbilityId,p.passiveAbilityId].filter(Boolean)) {
                const a=resolver.getAbility(id);check(a.status==='resolved'&&a.assignmentEligible,'Unresolved migrated ability: '+id);
            }
            for(const m of p.moves) {
                const r=resolver.getMove(m.moveId);
                check(['resolved','reference-only'].includes(r.status)&&r.persistentSlotReference&&!conflicts.has(r.registryId)&&!conflicts.has(m.moveId),'Unresolved migrated move: '+m.moveId);
            }
        }
    }
    async function materialize(snapshotInput,expected=null) {
        const s=copySnapshotEnvelope(snapshotInput);
        if(Object.hasOwn(s,'integrationTest'))check(allowIntegrationFixture===true&&s.integrationTest?.schema==='mvc.integration-fixture/1'&&s.integrationTest?.scenario==='hp-pp-f','Integration fixture cannot enter a campaign save');
        const binding=await fingerprint({snapshot:s,references:refs});
        check(expected===null||expected===binding,'Mechanical bundle fingerprint mismatch');
        if(binding===pinnedBinding)return baseline;
        if(cache.has(binding))return cache.get(binding);
        const report=await diagnose(s);
        check(report.admission==='inspectable'&&report.fingerprints.binding===binding,'Candidate failed mechanical validation');
        const raw=await createCore(s,refs,econ);
        check(raw.snapshotHash===binding&&raw.economyHash===pinnedEconomyHash,'Mechanical core fingerprint mismatch');
        const resolver=createMechanicalResolver({snapshot:s,references:refs,pinnedSnapshot:frozen,source:'live-candidate'});
        const validateSave=save=>{raw.validateSave(save);referenceGate(resolver,report,save);return true;};
        const guarded=Object.freeze({...raw,validateSave,openSession(initial,options){
            validateSave(initial);const session=raw.openSession(initial,options);
            // Validate a resulting command before repository commit; no writes by the session.
            return Object.freeze({...session,execute(command){const next=session.execute(command);validateSave(next);return next;}});
        }});
        const entry=Object.freeze({snapshot:s,core:guarded});
        // Only a small ephemeral cache; durable authority is repository bundles.
        if(cache.size>=2)cache.delete(cache.keys().next().value);
        cache.set(binding,entry);return entry;
    }
    async function getEntry(save,bundles={}) {
        const binding=save?.mechanics?.snapshotHash;
        check(hash(binding)&&save.mechanics.economyHash===pinnedEconomyHash,'Incompatible mechanical binding');
        if(binding===pinnedBinding)return baseline;
        check(Object.hasOwn(bundles,binding),'Historical mechanical bundle unavailable');
        const b=bundles[binding];bundleShape(b);check(b.binding===binding,'Mechanical bundle key mismatch');
        const entry=await materialize(b.snapshot,binding);
        check(equal(save.mechanics.versions,entry.snapshot.versions)||Object.keys(entry.snapshot.versions).every(k=>save.mechanics.versions?.[k]===entry.snapshot.versions[k])&&Object.keys(save.mechanics.versions??{}).length===Object.keys(entry.snapshot.versions).length,'Mechanical pack version mismatch');
        return entry;
    }
    async function forSave(save,bundles) {return (await getEntry(save,bundles)).core;}
    async function validateImported(bundle,save) {
        bundleShape(bundle);check(bundle.binding===save.mechanics?.snapshotHash,'Export mechanical binding mismatch');
        const entry=await materialize(bundle.snapshot,bundle.binding);entry.core.validateSave(save);
        return copy(bundle);
    }
    function archive(entry) {return {schema:BUNDLE_SCHEMA,binding:entry.core.snapshotHash,economyHash:pinnedEconomyHash,snapshot:copy(entry.snapshot)};}
    function mechanics(entry){return {baseline:7,snapshotSchema:entry.snapshot.schema,snapshotHash:entry.core.snapshotHash,economyHash:pinnedEconomyHash,versions:copy(entry.snapshot.versions)};}
    async function plan(save,bundles,targetInput,decisions={}) {
        check(obj(decisions),'Migration choices must be a JSON object');
        const source=await getEntry(save,bundles);
        source.core.validateSave(save);
        const targetSnapshot=copySnapshotEnvelope(targetInput);
        const diff=await createCandidateDiagnostics({pinnedSnapshot:source.snapshot,references:refs,economy:econ,
            pinnedBinding:source.core.snapshotHash,pinnedEconomyHash})(targetSnapshot);
        const report={schema:PREVIEW_SCHEMA,readOnly:true,saveId:save.saveId,revision:save.revision,
            sourceBinding:source.core.snapshotHash,targetBinding:diff.fingerprints?.binding??null,
            comparison:diff.comparison,diagnostics:diff.diagnostics,impacts:[],requirements:[],blockers:[],choices:copy(decisions)};
        const blocked=(code,detail)=>report.blockers.push({code,detail});
        let target;
        if(diff.admission!=='inspectable')blocked('candidate_rejected','Candidate did not pass D validation.');
        else if(diff.fingerprints.binding===source.core.snapshotHash) {
            report.status='identical';check(!Object.keys(decisions).length,'No choices allowed for identical mechanics');return {report};
        } else try {target=await materialize(targetSnapshot,diff.fingerprints.binding);}
        catch(e){blocked('target_core',e.message);}
        if(!target){report.status='blocked';return {report};}
        const oldRes=createMechanicalResolver({snapshot:source.snapshot,references:refs,pinnedSnapshot:frozen,source:'live-candidate'});
        const newRes=createMechanicalResolver({snapshot:target.snapshot,references:refs,pinnedSnapshot:source.snapshot,source:'live-candidate'});
        const draft=copy(save), used=new Set();
        const changed=(id,field,before,after)=>{if(!equal(before,after))report.impacts.push({instanceId:id,field,before,after});};
        function decide(key,before,reason,validator,rule) {
            const supplied=Object.hasOwn(decisions,key);
            const requirement={key,before,reason,...rule,resolved:false};
            if(supplied) {
                used.add(key);
                if(validator(decisions[key])) {requirement.resolved=true;requirement.choice=copy(decisions[key]);}
                else requirement.error='Choice is not valid for this requirement.';
            }
            report.requirements.push(requirement);
            return requirement.resolved?decisions[key]:undefined;
        }
        const lookup=(table,id)=>diff.comparison.records[table].modified.find(x=>x.id===id)?.changes??null;
        const remaps=(table,id)=>diff.comparison.remapReview.filter(x=>x.table===table&&x.from===id).flatMap(x=>x.candidates);
        const maxPP=(core,m)=>{const r=core.getMove(m.moveId);return r&&Number.isInteger(r.pp)&&r.pp>=1&&r.pp<=64&&(!m.ppUps||r.pp>1)?Math.floor(r.pp*(5+m.ppUps)/5):null;};
        const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
        const recordImpact=(id,field,table,key)=>{const c=lookup(table,key);if(c)report.impacts.push({instanceId:id,field,recordId:key,changes:c});};
        // If a previously adopted override was introduced after the frozen base
        // and vanishes, the original-reference guard cannot prove a vanilla
        // fallback is authorized. Require upstream reconciliation rather than
        // silently permitting that identity for future acquisitions.
        for(const removed of diff.comparison.records.moves.removed) {
            if(frozen.moves.some(m=>m.id===removed))continue;
            const prior=oldRes.getMove(removed);
            if(prior.canonicalId&&newRes.getMove(prior.canonicalId).status==='conflict')
                blocked('prior_override_removed',{moveId:removed,canonicalId:prior.canonicalId});
        }
        const conflictingMoves=new Set(diff.diagnostics.filter(d=>['registry_conflict','approved_move_missing'].includes(d.code)).flatMap(d=>d.recordIds));
        for(const id of sorted(draft.pokemon)) {
            const p=draft.pokemon[id], old=save.pokemon[id], key=id+'.';
            let form=newRes.getForm(p.formRef);
            recordImpact(id,'form','forms',p.formRef);
            if(form.status==='missing') {
                const allowed=remaps('forms',p.formRef).filter(x=>newRes.getForm(x).status==='resolved'&&newRes.getForm(x).legacyEligibility==='validated');
                if(!allowed.length){blocked('form_removed',{id,formRef:p.formRef});continue;}
                const choice=decide(key+'formRef',p.formRef,'Explicit stable-ID remap required.',v=>allowed.includes(v),{allowed});
                if(choice===undefined)continue;
                p.speciesRef=p.formRef=choice;form=newRes.getForm(choice);changed(id,'formRef',old.formRef,p.formRef);
            }
            if(form.status!=='resolved'||form.legacyEligibility!=='validated'||!form.slotIntegrity) {
                blocked('form_unresolved',{id,formRef:p.formRef,issues:form.issues??[],growth:form.growth});continue;
            }
            const mains=form.mainSlots.map(x=>x.id).filter(Boolean);
            recordImpact(id,'mainAbility','abilities',p.mainAbilityId);
            if(p.passiveAbilityId)recordImpact(id,'passiveAbility','abilities',p.passiveAbilityId);
            if(!mains.includes(p.mainAbilityId)){
                const choice=decide(key+'mainAbilityId',old.mainAbilityId,'Current main ability is no longer eligible.',v=>mains.includes(v),{allowed:mains});
                if(choice===undefined)continue;
                p.mainAbilityId=choice;changed(id,'mainAbilityId',old.mainAbilityId,choice);
            }
            const passive=newRes.getPassive(p.formRef,p.mainAbilityId);
            if(passive.status!=='resolved'){blocked('passive_unresolved',{id,formRef:p.formRef});continue;}
            const allowedPassive=passive.passiveAbilityId??null;
            if(p.passiveAbilityId!==allowedPassive){
                const choice=decide(key+'passiveAbilityId',old.passiveAbilityId,'Explicit approval of required passive assignment.',v=>v===allowedPassive,{allowed:[allowedPassive]});
                if(choice===undefined)continue;
                p.passiveAbilityId=choice;changed(id,'passiveAbilityId',old.passiveAbilityId,choice);
            }
            const oldGrowth=source.core.getGrowthCurve(old.formRef), newGrowth=target.core.getGrowthCurve(p.formRef);
            // MVE growth conflicts are blocked above; only a verified changed mapping
            // (e.g. explicit form identifier remap) can need an EXP decision.
            if(newGrowth!==oldGrowth) {
                try {
                    const min=experienceForLevel(newGrowth,p.level),max=p.level===100?min:experienceForLevel(newGrowth,p.level+1)-1;
                    const choice=decide(key+'experience',old.experience,'Growth curve changed; preserve level and explicitly choose EXP.',v=>integer(v,min,max),{min,max,oldGrowth,newGrowth});
                    if(choice!==undefined){p.experience=choice;changed(id,'experience',old.experience,choice);}
                } catch(e){blocked('growth_unresolved',{id,message:e.message});}
            }
            const hp=calculateStats(form.stats,p).hp;
            if(hp!==old.maxHp) {
                changed(id,'maxHp',old.maxHp,hp);p.maxHp=hp;
                const min=old.currentHp===0?0:1,max=old.currentHp===0?0:hp;
                const choice=decide(key+'currentHp',old.currentHp,'Maximum HP changed; explicitly choose current HP (fainting status preserved).',v=>integer(v,min,max),{min,max,oldMax:old.maxHp,newMax:hp});
                if(choice!==undefined){p.currentHp=choice;changed(id,'currentHp',old.currentHp,choice);}
            }
            for(let i=0;i<p.moves.length;i++) {
                const m=p.moves[i], om=old.moves[i], mk=key+'moves.'+i+'.';
                const prior=oldRes.getMove(om.moveId);
                let next=newRes.getMove(m.moveId);
                const usable=x=>['resolved','reference-only'].includes(x.status)&&x.persistentSlotReference&&!conflictingMoves.has(x.registryId)&&!conflictingMoves.has(x.id);
                if(!usable(next)) {
                    const allowed=remaps('moves',prior.registryId??om.moveId).filter(x=>usable(newRes.getMove(x)));
                    if(!allowed.length){blocked('move_unresolved',{id,index:i,moveId:m.moveId,reason:next.reason??next.status});continue;}
                    const choice=decide(mk+'moveId',om.moveId,'Explicit evidence-backed move identity remap.',v=>allowed.includes(v),{allowed});
                    if(choice===undefined)continue;m.moveId=choice;next=newRes.getMove(choice);changed(id,'moves.'+i+'.moveId',om.moveId,choice);
                }
                if(prior.registryId)recordImpact(id,'moves.'+i,'moves',prior.registryId);
                if(prior.canonicalId)recordImpact(id,'moves.'+i,'canonicalClassifications',prior.canonicalId.slice(8));
                let cap=maxPP(target.core,m),oldCap=maxPP(source.core,om);
                if(cap===null&&m.ppUps>0&&next.pp===1) {
                    const choice=decide(mk+'ppUps',om.ppUps,'PP Ups no longer permitted for this move.',v=>v===0,{allowed:[0]});
                    if(choice===undefined)continue;m.ppUps=choice;cap=maxPP(target.core,m);changed(id,'moves.'+i+'.ppUps',om.ppUps,choice);
                }
                if(cap===null){blocked('pp_unresolved',{id,index:i,moveId:m.moveId});continue;}
                if(cap!==oldCap||m.moveId!==om.moveId) {
                    changed(id,'moves.'+i+'.maxPP',oldCap,cap);
                    const choice=decide(mk+'pp',om.pp,'Move PP capacity or reference changed; explicitly choose remaining PP.',v=>integer(v,0,cap),{min:0,max:cap,oldMax:oldCap,newMax:cap});
                    if(choice!==undefined){m.pp=choice;changed(id,'moves.'+i+'.pp',om.pp,choice);}
                }
            }
            for(const field of ['heldItemId','ballId'])if(p[field]!=null) {
                const a=oldRes.getItem(p[field]),b=newRes.getItem(p[field]);
                if(!equal(a.record,b.record))changed(id,field+'.reference',a.record??null,b.record??null);
                if(!b.record)blocked('item_unresolved',{id,field,itemId:p[field]});
            }
        }
        for(const itemId of sorted(save.inventory.items)) {
            const a=oldRes.getItem(itemId),b=newRes.getItem(itemId);
            if(!equal(a.record,b.record))changed(null,'inventory.'+itemId,a.record??null,b.record??null);
            if(!b.record&&!b.variants?.length)blocked('inventory_unresolved',{itemId,quantity:save.inventory.items[itemId]});
        }
        for(const k of sorted(decisions))if(!used.has(k))blocked('unexpected_choice',k);
        draft.mechanics=mechanics(target);
        if(!report.blockers.length&&report.requirements.every(x=>x.resolved)) {
            try {target.core.validateSave(draft);}
            catch(e){blocked('target_validation',e.message);}
        }
        report.status=report.blockers.length?'blocked':report.requirements.some(x=>!x.resolved)?'choices-required':'ready';
        if(report.status!=='ready')return {report};
        // Only persistent fields explicitly shown in this preview are changed.
        return {report,draft,bundle:archive(target)};
    }
    return Object.freeze({forSave,validateImported,plan,pinnedBinding,pinnedEconomyHash,async snapshotForSave(save,bundles){return copy((await getEntry(save,bundles)).snapshot);}});
}

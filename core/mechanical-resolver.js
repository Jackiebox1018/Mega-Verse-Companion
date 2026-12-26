// 0.3.0-C: stable-ID, read-only mechanical reference resolution.
// The candidate is never a gameplay core. Source fields are kept separate
// from existing MVC compatibility references and approved overlays.
import { copySnapshotEnvelope } from './mve-connection.js';
import { auditForms } from './form-audit.js';
import { buildReferences, slug } from './references.js';
const copy = structuredClone;
const str = x => typeof x === 'string' && x.trim().length > 0;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const list = x => Array.isArray(x) && x.every(str);
const group = (rows, key) => {
    const map = new Map();
    for (const row of rows) {
        const k = key(row);
        if (k == null) continue;
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(row);
    }
    return map;
};
const one = (map, key) => map.get(key)?.length === 1 ? map.get(key)[0] : null;
const types = new Set('Normal Fire Water Electric Grass Ice Fighting Poison Ground Flying Psychic Bug Rock Ghost Dragon Dark Steel Fairy'.split(' '));
const curves = new Set(['Erratic','Fast','Medium Fast','Medium Slow','Slow','Fluctuating']);
const blockedAbility = id => /^(unresolved|retired):/.test(id);
const zMove = row => row?.origin === 'original_z' || row?.tags?.includes('z-move');
const nameslug = row => str(row?.name) ? slug(row.name) : null;
const equalArray = (a,b) => Array.isArray(a) && Array.isArray(b) && a.length===b.length && a.every((x,i)=>x===b[i]);

export function createMechanicalResolver({ snapshot, references, pinnedSnapshot = null, source = 'live-candidate' }) {
    if (!['live-candidate','frozen'].includes(source)) throw Error('Unknown mechanical resolution source.');
    const s = copySnapshotEnvelope(snapshot);
    if (source === 'frozen' && pinnedSnapshot == null) pinnedSnapshot = s;
    // The frozen input belongs to the existing verified gameplay bundle.
    // Keep only the small cross-reference indices needed to spot removed IDs.
    if (pinnedSnapshot?.schema !== s.schema || pinnedSnapshot?.campaign !== s.campaign ||
        pinnedSnapshot?.baseline !== s.baseline || !Array.isArray(pinnedSnapshot.moves) || !Array.isArray(pinnedSnapshot.forms))
        throw Error('Verified pinned snapshot required.');
    const refs = copy(references);
    const forms = new Map(s.forms.map(r => [r.id,r])), abilities = new Map(s.abilities.map(r => [r.id,r]));
    const registry = new Map(s.moves.map(r => [r.id,r]));
    const abilityNames = group(s.abilities.filter(a=>!blockedAbility(a.id)), a => str(a.name)?a.name:null);
    const formNames = group(s.forms, r=>str(r.form)?r.form:null);
    const registryNames = group(s.moves,nameslug);
    const canonical = group(s.canonicalClassifications,r=>Number.isSafeInteger(r?.id)&&r.id>0?'pokemon:'+r.id:null);
    const canonicalNames = group(s.canonicalClassifications,nameslug);
    const learnsets = group(s.learnsets,r=>str(r?.formId)?r.formId:null);
    const pinnedMoves = new Map(pinnedSnapshot.moves.map(r=>[r.id,copy(r)]));
    const pinnedZCanon = new Set((pinnedSnapshot.canonicalClassifications??[]).filter(zMove).map(r=>'pokemon:'+r.id));
    const pinnedNames = group([...pinnedMoves.values()],nameslug);
    const pinnedGrowth = new Map(pinnedSnapshot.forms.map(r=>[r.id,{explicit:r.effective?.growth??r.growth??null,origin:r.origin??null}]));
    const priorStoneLinks = group(pinnedSnapshot.forms.filter(r=>str(r.stone)).map(r=>({id:r.id,stone:r.stone})),r=>slug(r.stone));
    const growthSources = group(refs.growth.entries??[],r=>str(r.id)?r.id:null);
    const rawItems = group(refs.items,r=>str(r.id)?r.id:null);
    const validTags = r => list(r.tags) || (Array.isArray(r.tags)&&r.tags.length===0);
    const validCanonical = r => r && Number.isSafeInteger(r.id) && r.id>0 && str(r.name) && validTags(r)
        && str(nameslug(r)) && canonical.get('pokemon:'+r.id)?.length===1 && canonicalNames.get(nameslug(r))?.length===1;
    const validRegistry = r => str(r.name) && str(nameslug(r)) && validTags(r) && r.mechanicsStatus==='approved'
        && registryNames.get(nameslug(r))?.length===1;
    const rawRestricted = (Array.isArray(s.rawMoveRegistry?.moves)?s.rawMoveRegistry.moves:[])
        .filter(r=>r?.mechanicsStatus && r.mechanicsStatus!=='approved');
    const unapprovedRaw = group(rawRestricted,nameslug);
    const unapprovedRawIds = group(rawRestricted,r=>str(r.id)?r.id:null);
    // Reuse the inherited PP and item normalizers without altering gameplay.
    // Ambiguous/malformed move data are excluded and checked explicitly by lookups below.
    const normalized = buildReferences({
        forms:s.forms.filter(r=>str(r.stone)),
        canonicalClassifications:s.canonicalClassifications.filter(validCanonical),
        moves:s.moves.filter(validRegistry),
    }, refs);
    const ownership = group([...normalized.items.values()], r=>str(r.ownershipId)?r.ownershipId:null);
    const metadata = {source, versions:copy(s.versions), schema:s.schema, campaign:s.campaign, baseline:s.baseline, readOnly:true};
    const result = (kind,id,status,fields={}) => ({kind,id,status,source,executionReady:false,...fields});
    const missing = (kind,id,fields={}) => result(kind,id,'missing',fields);
    function getAbility(id) {
        const r = abilities.get(id);
        if (!r) return missing('ability',id);
        const status = blockedAbility(id)?'restricted':!str(r.name)||!str(r.definition)?'partial':'resolved';
        return result('ability',id,status,{record:r,provenance:'MVE ability registry',
            assignmentEligible:!blockedAbility(id)&&str(r.name)&&abilityNames.get(r.name)?.length===1,
            executionReady:false});
    }
    function resolveAbilityName(name) {
        // Explicit name resolution is diagnostic only, never an assignment or remap.
        if (!str(name)) return missing('ability-name',name);
        const matches=abilityNames.get(name)??[];
        if (matches.length>1) return result('ability-name',name,'conflict',{matches:matches.map(r=>r.id)});
        if (Object.hasOwn(s.aliases,name)) {
            const target=s.aliases[name], row=one(abilityNames,target);
            return result('ability-name',name,'alias-review',{targetName:target,targetId:row?.id??null,
                exactId:matches[0]?.id??null,requiresApproval:true});
        }
        if (matches.length===1) return result('ability-name',name,'resolved',{abilityId:matches[0].id});
        const retired=s.abilities.filter(a=>a.name===name&&blockedAbility(a.id));
        return retired.length?result('ability-name',name,'restricted',{matches:retired.map(r=>r.id)}):missing('ability-name',name);
    }
    function getGrowth(id) {
        const f=forms.get(id);
        if (!f) return missing('growth',id);
        const explicit=f.effective?.growth??f.growth;
        const baseline=Object.hasOwn(normalized.growth,id)?normalized.growth[id]:null;
        const evidence=one(growthSources,id);
        const prior=pinnedGrowth.get(id);
        const provenance={candidate:explicit==null?null:'MVE form data',frozen:baseline==null?null:'MVC approved bundled growth mapping',
            frozenEvidence:evidence?.source??null};
        if (explicit==null&&prior&&(prior.explicit!=null||prior.origin!==(f.origin??null)))
            return result('growth',id,'conflict',{value:null,candidate:null,pinned:baseline,provenance,requiresApproval:true,
                reason:'Prior MVE growth field or inherited origin changed; no automatic fallback'});
        if (explicit!=null && !curves.has(explicit)) return result('growth',id,'conflict',{value:null,candidate:explicit,pinned:baseline,provenance});
        if (baseline!=null && !curves.has(baseline)) return result('growth',id,'conflict',{value:null,candidate:explicit??null,pinned:baseline,provenance});
        if (explicit!=null&&baseline!=null&&explicit!==baseline)
            return result('growth',id,'conflict',{value:null,candidate:explicit,pinned:baseline,provenance,requiresApproval:true});
        const value=explicit??baseline;
        return value==null?missing('growth',id,{value:null,provenance}):
            result('growth',id,'resolved',{value,candidate:explicit??null,pinned:baseline,provenance});
    }
    function getEvolutions(id) {
        const f=forms.get(id);
        if (!f) return missing('evolutions',id);
        const rows=f.effective?.evo??f.evo;
        if (rows==null) return result('evolutions',id,'unavailable',{links:[],referenceText:f.mechanic??null,
            provenance:'MVE; no structured evolution record',executionReady:false});
        if (!Array.isArray(rows)) return result('evolutions',id,'conflict',{links:[],executionReady:false});
        const links=rows.map(row=>{
            if (!Array.isArray(row)||row.length!==2||!row.every(str)) return {status:'invalid',raw:row};
            const [name,method]=row, target=one(formNames,name);
            return {name,method,targetId:target?.id??null,status:target&&target.id!==id?'resolved':'unresolved'};
        });
        return result('evolutions',id,links.some(l=>l.status!=='resolved')?'partial':'resolved',
            {links,provenance:'MVE structured evolution reference; method is text',executionReady:false});
    }
    function getLearnset(id) {
        if (!forms.has(id)) return missing('learnset',id);
        const rows=learnsets.get(id)??[];
        if (rows.length>1) return result('learnset',id,'conflict',{reason:'Duplicate learnset IDs',executionReady:false});
        const row=rows[0];
        if (!row || row.data==null) return result('learnset',id,'unavailable',{reason:row?'Provider reports no embedded learnset':'No exported learnset record',fallbackApplied:false,executionReady:false});
        if (!object(row.data)||!Array.isArray(row.data.rows)) return result('learnset',id,'conflict',{reason:'Malformed embedded learnset',executionReady:false});
        return result('learnset',id,'reference-only',{record:row.data,provenance:'MVE embedded Redux learnsets; reconciliation outstanding',
            fallbackApplied:false,executionReady:false});
    }
    const formCache=new Map();
    function getForm(id) {
        if (formCache.has(id)) return formCache.get(id);
        const f=forms.get(id);
        if (!f) return missing('form',id);
        const issues=[];
        let audited;
        try { audited=auditForms({forms:[f],abilities:s.abilities}).get(id); }
        catch { return result('form',id,'conflict',{record:f,issues:['Malformed form/slot structure'],executionReady:false}); }
        const special=!f.effective, overlay=id==='form:reduxpetreon';
        const e=audited.effective;
        const rawTypes=f.effective?.types??f.types;
        const typing=typeof rawTypes==='string'?rawTypes.split('/').map(t=>t.trim()):rawTypes;
        const typed=Array.isArray(typing)&&typing.length>=1&&typing.length<=2&&new Set(typing).size===typing.length&&typing.every(t=>types.has(t));
        if (!typed) issues.push('Unresolved typing.');
        const slotIssues=audited.issues.filter(x=>/ability|passive|main slots/i.test(x));
        if (!special&&!overlay&&(!Array.isArray(f.passives)||!list(f.passives)))
            slotIssues.push('Missing or malformed fixed passive declaration.');
        if (!special&&!overlay&&(!list(f.effective.main)||!f.effective.main.length||
            !(f.effective.hidden===''||str(f.effective.hidden))))
            slotIssues.push('Missing or malformed effective main / hidden slots.');
        issues.push(...new Set([...audited.issues,...slotIssues]));
        const stats=Array.isArray(e?.stats)&&e.stats.length===6&&e.stats.every(n=>Number.isInteger(n)&&n>0&&n<=255)?e.stats:null;
        const overlayDifferences=[];
        if(overlay){
            // The existing 0.2.0 form-audit overlay is reused verbatim, not redefined.
            const rawStats=f.effective?.stats??f.stats;
            if(!equalArray(rawStats,e.stats))overlayDifferences.push('Base stats differ from the existing approved overlay.');
            const rawMain=f.effective?.main??(str(f.main)?f.main.split(/\s*\/\s*/):null);
            if(!equalArray(rawMain,e.main)||(f.effective?.hidden??f.hidden??null)!==e.hidden)
                overlayDifferences.push('Main/hidden slots differ from the existing approved overlay.');
            const rawPassive=f.passives??(f.passive==='None'?[]:str(f.passive)?[f.passive]:null);
            if(!equalArray(rawPassive,audited.passives))overlayDifferences.push('Fixed passive differs from the existing approved overlay.');
        }
        const conditional=audited.byMain?audited.slots.map(slot=>{
            const name=Object.hasOwn(audited.byMain,slot.name)?audited.byMain[slot.name]:null;
            return {mainAbilityId:slot.id,mainName:slot.name,passiveName:name,passiveAbilityId:one(abilityNames,name)?.id??null};
        }):null;
        const growth=getGrowth(id);
        const status=audited.eligibility==='temporary'||audited.eligibility==='restricted'?'restricted':
            issues.length||!stats||growth.status!=='resolved'?'partial':'resolved';
        const out=result('form',id,status,{name:f.form,speciesRef:id,formRef:id,origin:f.origin??null,group:f.group??null,
            record:f,stats,types:typed?typing:null,mainSlots:audited.slots,passiveSlots:audited.passiveSlots,
            passiveMode:conditional?'conditional':audited.passives.length===0?'none':'fixed',conditionalPassives:conditional,
            legacyEligibility:audited.eligibility,slotIntegrity:slotIssues.length===0,growth,issues,overlayDifferences,
            provenance:{record:'MVE snapshot',stats:overlay?'MVC approved Petreon compatibility overlay':'MVE snapshot',
                typing:'MVE snapshot',abilitySlots:overlay?'MVC approved Petreon compatibility overlay':special?'MVE special form slot strings':'MVE effective slots'},
            executionReady:false});
        formCache.set(id,out);
        return out;
    }
    function getPassive(id,mainAbilityId) {
        const f=getForm(id);
        if(!f.mainSlots)return missing('passive',id,{reason:'No resolved form slots'});
        if(!str(mainAbilityId)||!f.mainSlots.some(slot=>slot.id===mainAbilityId))
            return result('passive',id,'conflict',{reason:'Select an exact eligible main ability ID',mainAbilityId:mainAbilityId??null});
        if(!f.slotIntegrity)return result('passive',id,'conflict',{reason:'Unresolved form slots'});
        const eligibility=f.legacyEligibility;
        if(f.passiveMode==='conditional'){
            const match=f.conditionalPassives.find(x=>x.mainAbilityId===mainAbilityId);
            return match?.passiveAbilityId?result('passive',id,'resolved',{mode:'conditional',mainAbilityId,passiveAbilityId:match.passiveAbilityId,legacyEligibility:eligibility}):
                result('passive',id,'conflict',{mode:'conditional',mainAbilityId,reason:'Missing conditional assignment'});
        }
        if(f.passiveMode==='none')return result('passive',id,'resolved',{mode:'none',mainAbilityId,passiveAbilityId:null,legacyEligibility:eligibility});
        if(f.passiveSlots.length!==1||!f.passiveSlots[0].id)return result('passive',id,'conflict',{reason:'Unresolved fixed passive'});
        return result('passive',id,'resolved',{mode:'fixed',mainAbilityId,passiveAbilityId:f.passiveSlots[0].id,legacyEligibility:eligibility});
    }
    function getMove(id) {
        const canonRows=canonical.get(id)??[], direct=registry.get(id);
        const canon=canonRows.length===1?canonRows[0]:direct?one(canonicalNames,nameslug(direct)):null;
        if(canonRows.length>1||direct&&canonicalNames.get(nameslug(direct))?.length>1||direct&&canon&&nameslug(direct)!==nameslug(canon))
            return result('move',id,'conflict',{reason:'Ambiguous canonical identity',executionReady:false});
        if(!direct&&!canon) {
            if(unapprovedRawIds.has(id))return result('move',id,'restricted',{reason:'Unapproved raw registry record',records:unapprovedRawIds.get(id),executionReady:false});
            return missing('move',id,{priorRecord:pinnedMoves.get(id)??null,executionReady:false});
        }
        const nameKey=nameslug(direct??canon);
        const registered=registryNames.get(nameKey)??[];
        const reg=direct??(registered.length===1?registered[0]:null);
        const prior=pinnedNames.get(nameKey)??[];
        const missingPrior=prior.filter(r=>!registry.has(r.id)||nameslug(registry.get(r.id))!==nameKey);
        const fields={canonicalId:canon?'pokemon:'+canon.id:null,registryId:reg?.id??null,canonicalRecord:canon,registryRecord:reg,
            executionReady:false};
        if(!direct&&missingPrior.length)
            return result('move',id,'conflict',{...fields,reason:'Previously approved move override missing or remapped; no fallback',priorIds:missingPrior.map(r=>r.id)});
        if(registered.length>1||canon&&!validCanonical(canon)||reg&&!validRegistry(reg)||canon&&reg&&String(reg.origin).startsWith('original_'))
            return result('move',id,'conflict',{...fields,reason:'Ambiguous, malformed or unapproved move record; no fallback'});
        if(reg&&unapprovedRawIds.has(reg.id))
            return result('move',id,'conflict',{...fields,reason:'Approved and unapproved records disagree for the same ID; no fallback'});
        if(!reg&&(unapprovedRaw.get(nameKey)?.length??0)>0)
            return result('move',id,'restricted',{...fields,reason:'Unapproved registry entry; no automatic fallback'});
        const record=reg??canon;
        const priorZ=(canon&&pinnedZCanon.has('pokemon:'+canon.id))||prior.some(zMove);
        if(priorZ&&!zMove(record)&&!zMove(canon))
            return result('move',id,'conflict',{...fields,reason:'Previously identified Z-Move classification missing; no persistent PP fallback'});
        const persistent= !zMove(record)&&!zMove(canon)&&record.name!=='Struggle';
        const normalizedMove=normalized.moves.get(reg?.id??id);
        const originalMissingPP=reg?.pp==null&&String(reg?.origin).startsWith('original_');
        const pp=persistent&&!originalMissingPP&&Number.isInteger(normalizedMove?.pp)&&normalizedMove.pp>=1&&normalizedMove.pp<=64?normalizedMove.pp:null;
        const status=reg&&!reg.catalogOnly?(persistent&&pp==null?'partial':'resolved'):'reference-only';
        return result('move',id,status,{...fields,record,tags:record.tags,pp,
            persistentSlotReference:pp!=null,reason:!persistent?'Z-Move or Struggle is excluded from ordinary persistent move slots':pp==null?'No validated PP reference':null,
            identity: nameKey,provenance:{definition:reg?'MVE approved move registry':null,
                classification:record.classificationSource??null,pp:pp==null?null:reg?.pp!=null?'MVE approved move registry':'MVC bundled PP reference'},
            requiresRemapReview:missingPrior.length>0});
    }
    function getItem(id) {
        if(!str(id))return missing('item',id);
        const key=id.replace(/^item:/,'');
        const record=normalized.items.get(key);
        if(!record){
            const variants=ownership.get(key);
            return variants?.length?result('item',id,'ownership-reference',{ownershipId:key,variants:variants.map(r=>r.id),
                provenance:'MVC bundled Z-Crystal ownership normalization',executionReady:false}):missing('item',id);
        }
        const raw=one(rawItems,key);
        const prior=(priorStoneLinks.get(key)??[]).map(f=>f.id);
        const changed=prior.filter(id=>!record.formIds?.includes(id));
        return result('item',id,'reference-only',{itemId:key,record,rawRecord:raw,
            provenance:{reference:raw?'MVC bundled item reference':'MVE snapshot-derived Mega Stone',
                formLinks:'MVE candidate stone associations',availability:'unverified'},
            removedPriorFormLinks:changed,executionReady:false});
    }
    const handlers={form:getForm,ability:getAbility,'ability-name':resolveAbilityName,move:getMove,item:getItem,
        growth:getGrowth,evolutions:getEvolutions,learnset:getLearnset};
    // All public results are deep copies; the private cache and provider data are immutable to clients.
    return Object.freeze({
        getMetadata:()=>copy(metadata),
        lookup:(kind,id)=>{if(!Object.hasOwn(handlers,kind))throw Error('Unknown lookup type');return copy(handlers[kind](id));},
        getForm:id=>copy(getForm(id)),getAbility:id=>copy(getAbility(id)),resolveAbilityName:name=>copy(resolveAbilityName(name)),
        getPassive:(id,main)=>copy(getPassive(id,main)),getMove:id=>copy(getMove(id)),getItem:id=>copy(getItem(id)),
        getGrowth:id=>copy(getGrowth(id)),getEvolutions:id=>copy(getEvolutions(id)),getLearnset:id=>copy(getLearnset(id)),
    });
}

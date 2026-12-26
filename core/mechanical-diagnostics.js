// MVC 0.3.0-D: read-only admission, diagnostics and snapshot comparison.
// No repository, mutation API, or authority to activate a candidate.
import { copySnapshotEnvelope } from './mve-connection.js';
import { createMechanicalResolver } from './mechanical-resolver.js';
import { fingerprint } from './state.js';
import { slug } from './references.js';

export const REPORT_SCHEMA = 'mvc.diagnostics/1';
export const COMPARISON_SCHEMA = 'mvc.comparison/1';
const copy = structuredClone;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const str = x => typeof x === 'string' && x.trim().length > 0;
const stable = x => str(x) && /^[a-z][a-z0-9-]*:[a-z0-9][a-z0-9_-]*$/.test(x);
const sort = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const key = x => JSON.stringify(x, null, 0);
function canonical(x) {
    if (Array.isArray(x)) return x.map(canonical);
    if (object(x)) return Object.fromEntries(Object.keys(x).sort(sort).map(k=>[k,canonical(x[k])]));
    return x;
}
const equal = (a,b) => key(canonical(a)) === key(canonical(b));
const formId = x => stable(x)&&/^(alola|form):/.test(x);
const abilityId = x => stable(x)&&(/^(mve|retired|unresolved):/.test(x)||/^pokemon:[1-9]\d*$/.test(x));
const moveId = x => stable(x)&&(/^(mve|pokeapi):/.test(x)||/^pokemon:[1-9]\d*$/.test(x));
const tables = [
    ['forms',r=>r.id,formId,r=>r.form],
    ['abilities',r=>r.id,abilityId,r=>r.name],
    ['moves',r=>r.id,moveId,r=>r.name],
    ['canonicalClassifications',r=>String(r.id),r=>/^[1-9]\d*$/.test(r)&&Number(r)<=742,r=>r.name],
    ['learnsets',r=>r.formId,formId,()=>null],
    ['rawMoveRegistry.moves',r=>r.id,moveId,r=>r.name],
];
function rows(s,name) { return name==='rawMoveRegistry.moves'?s.rawMoveRegistry?.moves:s[name]; }
function collector() {
    const entries = [];
    return {
        entries,
        add(severity,code,scope,message,ids=[],detail=null) {
            entries.push({severity,code,scope,message,recordIds:[...new Set(ids)].sort(sort),...(detail==null?{}:{detail})});
        },
        counts() {
            return Object.fromEntries(['info','warning','restriction','fatal'].map(s=>[s,entries.filter(e=>e.severity===s).length]));
        }
    };
}
function baseReport(d) {
    return {schema:REPORT_SCHEMA,comparisonSchema:COMPARISON_SCHEMA,readOnly:true,executionReady:false,
        admission:'unavailable',comparison:null,fingerprints:null,diagnostics:d.entries};
}
function finish(report,d) {
    report.counts=d.counts();
    return report;
}
export function connectionDiagnostic(state,message) {
    const d=collector(), out=baseReport(d);
    const fatal=['incompatible_provider','invalid_snapshot','incompatible_snapshot','invalid_packs'].includes(state);
    d.add(fatal?'fatal':'restriction','connection.'+state,'provider',message);
    out.admission=fatal?'rejected':'unavailable';
    out.connectionState=state;
    return finish(out,d);
}
function validateTables(s,d) {
    for(const [name,getId,valid] of tables) {
        const list=rows(s,name);
        if(name==='rawMoveRegistry.moves'&&s.rawMoveRegistry===null) {
            d.add('restriction','raw_registry_missing',name,'No raw registry evidence; move reconciliation unavailable.');
            continue;
        }
        if(!Array.isArray(list)) {d.add('fatal','table_missing',name,'Required record array is absent or malformed.');continue;}
        if(['forms','abilities','moves','canonicalClassifications'].includes(name)&&!list.length)
            d.add('fatal','table_empty',name,'Required record array is empty.');
        const seen=new Set(), duplicates=[], invalid=[];
        for(const [i,r] of list.entries()) {
            const id=object(r)?getId(r):null;
            if(!valid(id)||(name==='canonicalClassifications'&&!Number.isSafeInteger(r?.id))) {invalid.push(String(i));continue;}
            if(seen.has(id))duplicates.push(id);
            seen.add(id);
        }
        if(invalid.length)d.add('fatal','invalid_identifier',name,'Invalid stable identifiers at row indices.',invalid);
        if(duplicates.length)d.add('fatal','duplicate_identifier',name,'Duplicate stable identifiers make resolution ambiguous.',duplicates);
    }
}
function validateEnvelope(s,d) {
    if(!object(s)){d.add('fatal','snapshot_invalid','snapshot','Expected a snapshot object.');return;}
    for(const [k,expected] of [['schema','mvc.snapshot/1'],['campaign','UBS/UFM'],['baseline',7]]) {
        if(s[k]!==expected)d.add('fatal','incompatible_'+k,'snapshot','Unsupported '+k+'.',[],{expected,actual:s[k]??null});
    }
    if(!object(s.versions)||!['alola','abilities','moves'].every(k=>str(s.versions[k])))
        d.add('fatal','pack_versions_missing','versions','Missing required pack versions.');
    else for(const k of ['alola','abilities','moves']) {
        // Contract v1 has no version negotiation. Reject malformed labels; never
        // infer that a different syntactically valid release is approved.
        if(!/^(?:Alola )?\d+\.\d+(?:\.\d+)*(?:[ ._-][A-Za-z0-9][A-Za-z0-9 ._-]*)?$/.test(s.versions[k]))
            d.add('fatal','pack_version_invalid','versions','Malformed pack version.',[k],s.versions[k]);
    }
    if(s.rules?.offense?.id!=='offense-rule'||s.rules?.offense?.mode!=='additive-independent')
        d.add('fatal','offense_rule_incompatible','rules','Required additive Offense Rule contract missing or changed.');
    if(!Array.isArray(s.rules?.ability)||!s.rules.ability.every(str)||!object(s.rules?.move))
        d.add('fatal','rule_structure','rules','Required ability or move rules missing or malformed.');
    if(s.rawMoveRegistry!=null&&(!object(s.rawMoveRegistry)||s.rawMoveRegistry.version!==s.versions?.moves))
        d.add('fatal','raw_registry_version_mismatch','rawMoveRegistry','Raw move registry version does not match the snapshot declaration.');
    if(s.rawMoveRegistry!=null&&s.rawMoveRegistry.max_canonical_move_id!==742)
        d.add('fatal','canonical_baseline_mismatch','rawMoveRegistry','Raw registry canonical baseline is not USUM (742).');
    validateTables(s,d);
    if(!object(s.aliases)||Object.values(s.aliases).some(x=>!str(x))||!Array.isArray(s.warnings)||!s.warnings.every(str))
        d.add('fatal','snapshot_structure','snapshot','Invalid aliases or warnings structure.');
}
function comparisonProjection(s) {
    const p=copy(s);
    // The only ignored fields are release labels; their changes remain explicit
    // in the report. Sort map-like record arrays, NEVER nested ordered arrays.
    delete p.versions;
    if(p.rawMoveRegistry)delete p.rawMoveRegistry.version;
    for(const [name,getId] of tables) {
        const list=rows(p,name);
        if(Array.isArray(list))list.sort((a,b)=>sort(getId(a),getId(b)));
    }
    return p;
}
function changes(old,newer) {
    return [...new Set([...Object.keys(old),...Object.keys(newer)])].sort(sort)
        .filter(k=>!equal(old[k],newer[k])).map(k=>({field:k,before:old[k]??null,after:newer[k]??null,
            beforePresent:Object.hasOwn(old,k),afterPresent:Object.hasOwn(newer,k)}));
}
function compareSnapshots(pinned,candidate,identical) {
    const records={}, remapReview=[];
    for(const [name,getId,,getName] of tables) {
        const a=new Map((rows(pinned,name)??[]).map(r=>[getId(r),r]));
        const b=new Map((rows(candidate,name)??[]).map(r=>[getId(r),r]));
        const added=[...b.keys()].filter(id=>!a.has(id)).sort(sort);
        const removed=[...a.keys()].filter(id=>!b.has(id)).sort(sort);
        const modified=[...a.keys()].filter(id=>b.has(id)&&!equal(a.get(id),b.get(id))).sort(sort)
            .map(id=>({id,changes:changes(a.get(id),b.get(id))}));
        records[name]={added,removed,modified};
        if(name==='rawMoveRegistry.moves')continue; // duplicate evidence, not independent remap
        for(const id of removed) {
            const oldName=getName(a.get(id));
            if(!str(oldName))continue;
            const alias=name==='abilities'&&Object.hasOwn(candidate.aliases,oldName)?candidate.aliases[oldName]:null;
            const matches=[...b.keys()].filter(x=>getName(b.get(x))===oldName||(alias!=null&&alias===getName(b.get(x)))).sort(sort);
            if(matches.length)remapReview.push({table:name,from:id,candidates:matches,evidence:alias?'exact-name or explicit alias':'exact-name',requiresApproval:true});
        }
    }
    // Nested data, text, rules, warnings, raw metadata and unknown fields are NOT ignored.
    const extras=s=>{
        const p=comparisonProjection(s);
        for(const [n] of tables)if(n!=='rawMoveRegistry.moves')delete p[n];
        if(p.rawMoveRegistry)delete p.rawMoveRegistry.moves;
        return p;
    };
    const otherChanges=changes(extras(pinned),extras(candidate));
    const versionChanges=changes(pinned.versions,candidate.versions);
    const totals=Object.values(records).reduce((t,r)=>({added:t.added+r.added.length,removed:t.removed+r.removed.length,modified:t.modified+r.modified.length}),{added:0,removed:0,modified:0});
    const flags={...Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,v>0])),otherChanges:otherChanges.length>0,
        versionChanges:versionChanges.length>0,remapReview:remapReview.length>0};
    const classification=identical?'identical':flags.remapReview?'remap-review':flags.removed?'removed':
        flags.modified||flags.otherChanges?'modified':flags.added?'additive':flags.versionChanges?'metadata-only':'equivalent-record-order';
    return {classification,requiresReview:!identical,totals,flags,records,versionChanges,otherChanges,remapReview,
        note:'Comparison describes data, not migration authorization. Raw-registry rows are counted separately from normalized rows.'};
}
function referenceDiagnostics(s,pinned,refs,d) {
    const r=createMechanicalResolver({snapshot:s,references:refs,pinnedSnapshot:pinned,source:'live-candidate'});
    const buckets=new Map();
    function mark(severity,code,scope,message,id) {
        const k=key([severity,code,scope,message]);
        if(!buckets.has(k))buckets.set(k,{severity,code,scope,message,ids:[]});
        buckets.get(k).ids.push(id);
    }
    const formIds=new Set(s.forms.map(x=>x.id));
    for(const f of s.forms) {
        const x=r.getForm(f.id);
        if(!str(f.form))mark('restriction','form_name_invalid','forms','Form name is absent or malformed.',f.id);
        if(f.stone!=null&&!str(f.stone))mark('restriction','stone_invalid','items','Malformed stone association.',f.id);
        const main=(x.mainSlots??[]).filter(slot=>slot.id);
        if(new Set(main.map(slot=>slot.id)).size!==main.length)
            mark('restriction','duplicate_ability_slot','forms','Main/hidden ability slots contain duplicate identities.',f.id);
        if(f.byMain!=null&&(!object(f.byMain)||Object.keys(f.byMain).some(n=>!main.some(slot=>slot.name===n))))
            mark('restriction','conditional_passive_invalid','forms','Conditional passive mapping has a malformed or ineligible main ability key.',f.id);
        if(x.status!=='resolved')mark('restriction','form_'+x.status,'forms','Form is not fully resolved or is restricted by existing eligibility rules.',f.id);
        for(const issue of x.issues??[])mark('restriction','form_reference','forms',issue,f.id);
        if(x.overlayDifferences?.length)mark('warning','approved_overlay_difference','forms','MVE raw record differs from approved MVC compatibility overlay; no replacement applied.',f.id);
        if(!x.slotIntegrity)mark('restriction','slot_integrity','forms','Main, hidden or passive assignments require review.',f.id);
        if(x.growth?.status!=='resolved')mark('restriction','growth_unresolved','growth','Growth curve unresolved or conflicting with pinned mapping.',f.id);
        const evo=r.getEvolutions(f.id);
        if(['partial','conflict'].includes(evo.status))mark('restriction','evolution_reference','evolutions','Unresolved or invalid evolution target.',f.id);
        if(evo.status==='unavailable')mark('info','evolution_unavailable','evolutions','No structured evolution data; no inference applied.',f.id);
    }
    for(const a of s.abilities) {
        const x=r.getAbility(a.id);
        if(x.status!=='resolved'||!x.assignmentEligible)mark('restriction','ability_'+x.status,'abilities','Ability is retired, incomplete, or not uniquely assignable.',a.id);
    }
    for(const name of Object.keys(s.aliases)) {
        const x=r.resolveAbilityName(name);
        mark(x.targetId?'warning':'restriction','alias_review','aliases',x.targetId?'Alias mapping requires explicit approval.':'Alias target missing, retired or ambiguous.',name);
    }
    for(const id of [...s.moves.map(x=>x.id),...s.canonicalClassifications.map(x=>'pokemon:'+x.id)]) {
        const x=r.getMove(id);
        if(['partial','conflict','restricted','missing'].includes(x.status)||(!x.persistentSlotReference&&x.reason==='No validated PP reference'))
            mark('restriction','move_reference','moves',x.reason??'Move reference unresolved.',id);
    }
    const present=new Set(s.canonicalClassifications.map(x=>x.id));
    for(let i=1;i<=742;i++)if(!present.has(i))mark('restriction','canonical_move_missing','moves','Canonical classification record missing; no substitution.', 'pokemon:'+i);
    const raw=new Map((s.rawMoveRegistry?.moves??[]).map(x=>[x.id,x]));
    if(s.rawMoveRegistry&&!equal(s.rules.move,s.rawMoveRegistry.rules))
        d.add('restriction','registry_rules_conflict','rules','Snapshot move rules disagree with the raw move registry; review before activation.');
    const moveNames=new Map();
    for(const m of [...s.canonicalClassifications,...s.moves]) {
        if(!str(m.name))continue;
        const name=slug(m.name), id=typeof m.id==='number'?'pokemon:'+m.id:m.id;
        if(!moveNames.has(name))moveNames.set(name,[]);
        moveNames.get(name).push(id);
    }
    if(s.rawMoveRegistry) {
        const mechanics=['name','origin','type','category','power','accuracy','pp','priority','description','mechanicsStatus','classification','effect','flags','hitCount'];
        for(const m of s.moves) {
            const prior=raw.get(m.id);
            if(!prior||mechanics.some(k=>!equal(m[k],prior[k]))||
                !Array.isArray(prior.tags)||!Array.isArray(m.tags)||prior.tags.some(t=>!m.tags.includes(t)))
                mark('restriction','registry_conflict','moves','Normalized registry and raw mechanics disagree or raw record missing.',m.id);
        }
        const ids=new Set(s.moves.map(m=>m.id));
        for(const m of raw.values())if(m.mechanicsStatus==='approved'&&!ids.has(m.id))
            mark('restriction','approved_move_missing','moves','Approved raw move absent from normalized registry.',m.id);
    }
    for(const row of s.learnsets) {
        const id=row.formId;
        if(!formIds.has(id)) {mark('restriction','orphan_learnset','learnsets','Learnset references a missing form.',id);continue;}
        const x=r.getLearnset(id);
        if(x.status==='unavailable')mark('info','learnset_missing','learnsets','No embedded learnset; no canonical fallback.',id);
        else if(x.status==='conflict')mark('restriction','learnset_invalid','learnsets','Malformed embedded learnset.',id);
        else {
            mark('restriction','redux_reconciliation','learnsets','Embedded Redux learnset is reference-only; reconciliation against V1.5.2 outstanding.',id);
            if(x.record.rows.some(m=>!object(m)||!str(m.name)||!str(m.method)||!(m.level===null||Number.isInteger(m.level)&&m.level>=1&&m.level<=100)))
                mark('restriction','learnset_row_invalid','learnsets','Malformed learnset row.',id);
            const unresolved=x.record.rows.filter(m=>str(m?.name)&&!(moveNames.get(slug(m.name))??[]).some(mid=>{
                const move=r.getMove(mid);
                return ['resolved','reference-only'].includes(move.status);
            })).map(m=>m.name);
            if(unresolved.length)d.add('restriction','learnset_move_unresolved','learnsets','Learnset includes unresolved move names; no fallback.',[id], [...new Set(unresolved)].sort(sort));
        }
    }
    for(const f of s.forms)if(str(f.stone)) {
        const id=slug(f.stone);
        const x=r.getItem(id);
        if(x.status==='missing')mark('restriction','stone_reference','items','Form stone association does not resolve.',f.id);
    }
    for(const x of buckets.values())d.add(x.severity,x.code,x.scope,x.message,x.ids);
    d.add('info','provider_warnings','snapshot','Provider advisories are retained verbatim.',[],s.warnings);
    d.add('info','execution_deferred','snapshot','All live records are read-only. Existing references, economy and committed saves are pinned.');
}
export function createCandidateDiagnostics({pinnedSnapshot,references,economy,pinnedBinding,pinnedEconomyHash}) {
    const frozen=copySnapshotEnvelope(pinnedSnapshot), refs=copy(references), econ=copy(economy);
    // A precomputed proof of the active baseline; every candidate is compared to
    // the exact same isolated source/reference/economy bundle.
    const proof=Promise.all([fingerprint(frozen),fingerprint({snapshot:frozen,references:refs}),fingerprint(econ),
        fingerprint({schema:COMPARISON_SCHEMA,snapshot:comparisonProjection(frozen),references:refs,economy:econ})]);
    return async function diagnose(input) {
        const d=collector(), report=baseReport(d);
        let s;
        // Copy first: never inspect provider-owned objects after an await.
        try {s=copy(input);} catch {d.add('fatal','snapshot_isolation','snapshot','Snapshot cannot be isolated.');report.admission='rejected';return finish(report,d);}
        validateEnvelope(s,d);
        if(d.counts().fatal===0)try{s=copySnapshotEnvelope(s);}catch(e){d.add('fatal','snapshot_structure','snapshot',e.message);}
        if(d.counts().fatal) {
            report.admission='rejected';
            report.connectionState=d.entries.some(x=>x.code.startsWith('incompatible_')||x.code==='offense_rule_incompatible'||x.code==='canonical_baseline_mismatch')?'incompatible_snapshot':'invalid_snapshot';
            return finish(report,d);
        }
        report.versions=copy(s.versions);
        report.recordCounts=Object.fromEntries(tables.map(([name])=>[name,rows(s,name)?.length??0]));
        try {
            const [pinnedSnapshotHash,actualBinding,actualEconomy,pinnedComparisonHash]=await proof;
            const [snapshotHash,binding,comparisonHash]=await Promise.all([
                fingerprint(s),fingerprint({snapshot:s,references:refs}),
                fingerprint({schema:COMPARISON_SCHEMA,snapshot:comparisonProjection(s),references:refs,economy:econ})]);
            report.fingerprints={snapshotHash,binding,economyHash:actualEconomy,comparisonHash,
                pinnedSnapshotHash,pinnedBinding:actualBinding,pinnedEconomyHash:actualEconomy,pinnedComparisonHash};
            if(actualBinding!==pinnedBinding||actualEconomy!==pinnedEconomyHash) {
                d.add('fatal','pinned_fingerprint_mismatch','binding','Frozen source/reference/economy proof does not match active gameplay binding.');
                report.admission='rejected';report.connectionState='invalid_snapshot';return finish(report,d);
            }
            report.comparison=compareSnapshots(frozen,s,binding===actualBinding);
            if(report.comparison.requiresReview)d.add('restriction','binding_changed','binding','Candidate differs from the active binding; migration review required before activation.');
            if(report.comparison.versionChanges.length)d.add('warning','pack_version_changed','versions','New version is not ratified by the v1 provider contract; review dependencies.');
            referenceDiagnostics(s,frozen,refs,d);
        } catch(e) {
            d.add('fatal','diagnostic_failure','snapshot','Unable to validate candidate without guessing: '+e.message);
            report.admission='rejected';report.connectionState='invalid_snapshot';return finish(report,d);
        }
        report.admission='inspectable';
        return finish(report,d);
    };
}
// Binding inspection only; the state core still performs full save validation.
export function inspectSaveBinding(save,report,active=null) {
    if(!save)return {status:'no-save'};
    const m=save.mechanics, p=report?.fingerprints;
    if(save.schema!=='mvc.save/1'||save.campaignId!=='UBS/UFM'||m?.baseline!==7||m?.snapshotSchema!=='mvc.snapshot/1')
        return {status:'incompatible-envelope'};
    if(!p) {
        if(active&&m.economyHash!==active.economyHash)return {status:'economy-mismatch'};
        if(active&&m.snapshotHash!==active.binding)return {status:'unrecognized-binding'};
        return {status:active?'frozen-compatible-candidate-unavailable':'candidate-unavailable',revision:save.revision};
    }
    if(m.economyHash!==p.pinnedEconomyHash)return {status:'economy-mismatch'};
    if(m.snapshotHash===p.pinnedBinding&&report.admission==='inspectable')
        return {status:p.binding===m.snapshotHash?'identical-binding':'frozen-compatible-candidate-review',revision:save.revision};
    if(m.snapshotHash===p.pinnedBinding)return {status:'frozen-compatible-candidate-rejected',revision:save.revision};
    return {status:'unrecognized-binding',revision:save.revision};
}
export function formatDiagnosticSummary(report) {
    if(!report)return 'Not checked yet.';
    const c=report.counts, diff=report.comparison;
    return ['Candidate: '+report.admission,
        'Comparison: '+(diff?.classification??'unavailable'),
        'Diagnostic groups: '+c.fatal+' fatal | '+c.restriction+' restrictions | '+c.warning+' warnings | '+c.info+' notices',
        ...(diff?['Record changes (including raw registry): '+diff.totals.added+' added, '+diff.totals.modified+' modified, '+diff.totals.removed+' removed']:[]),
        'Read-only. Each save retains its committed mechanical binding unless explicitly migrated.'].join('\n');
}

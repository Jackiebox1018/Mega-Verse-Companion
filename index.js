import { createCore, MVC_VERSION } from './core/state.js';
import { createRepository } from './core/persistence.js';
import { createMechanicalBundles } from './core/migration.js';
import { createIntegrationTest } from './core/integration-test.js';
import { accountAdapter } from './core/account.js';
import { createMveConnection, formatMveStatus } from './core/mve-connection.js';
import { createMechanicalResolver } from './core/mechanical-resolver.js';
import { createCandidateDiagnostics, connectionDiagnostic, inspectSaveBinding, formatDiagnosticSummary } from './core/mechanical-diagnostics.js';

const context = () => globalThis.SillyTavern.getContext();

async function load(name, json = true) {
    const response = await fetch(new URL('./data/' + name, import.meta.url));
    if (!response.ok) throw Error('Missing ' + name);
    return json ? response.json() : response.text();
}

function chatId() {
    const ctx = context();
    const id = ctx.chatId ?? ctx.getCurrentChatId?.();
    if (!id) throw Error('Open a chat first.');
    return String(id);
}

function testPokemon(snapshot, originalTrainer) {
    const ability = name => {
        const match = snapshot.abilities.find(a => a.name === name && !/^(retired|unresolved):/.test(a.id));
        if (!match) throw Error('Unresolved ability ' + name);
        return match.id;
    };
    const values = n => Object.fromEntries(['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map(k => [k, n]));
    return {
        speciesRef: 'form:reduxpetreon', formRef: 'form:reduxpetreon', nickname: 'Petreon',
        level: 50, experience: 125000, gender: 'male', shiny: false, natureId: 'Hardy',
        ivs: values(31), evs: values(0), friendship: 70, mainAbilityId: ability('Sturdy'),
        passiveAbilityId: ability('Dry Skin'), moves: [{ moveId: 'pokemon:71', pp: 24, ppUps: 3 }],
        originalTrainer, ballId: 'item:poke-ball', acquisition: { method: 'development' }, flags: {},
    };
}

async function mount() {
    const host = document.querySelector('#extensions_settings2') || document.querySelector('#extensions_settings');
    if (!host || document.getElementById('mvc-live')) return;
    const panel = document.createElement('section');
    panel.id = 'mvc-live';
    host.append(panel);
    const add = (tag, text = '', parent = panel) => {
        const node = document.createElement(tag);
        node.textContent = text;
        parent.append(node);
        return node;
    };
    add('h4', 'Mega-Verse Companion ' + MVC_VERSION + ' — Live MVE Integration (preview)');
    const status = add('p', 'Loading frozen references…');
    status.setAttribute('role', 'status');
    try {
        const [snapshot, growth, items, pp, economy] = await Promise.all([
            load('mobile-snapshot.json'), load('ubs-ufm-growth-curves.json'),
            load('ubs_ufm_items.json'), load('all_moves_pp.txt', false), load('economy.json'),
        ]);
        const references = { growth, items, pp };
        const core = await createCore(snapshot, references, economy);
        const bundleManager=createMechanicalBundles({snapshot,references,economy,core});
        const repo = createRepository(core, accountAdapter(context().accountStorage, navigator.locks),bundleManager);
        const select = add('select');
        select.setAttribute('aria-label', 'MVC save');
        select.style.maxWidth = '100%';
        const readout = document.createElement('pre');
        Object.assign(readout.style, { whiteSpace: 'pre-wrap', maxHeight: '300px', overflow: 'auto' });
        let busy = false;
        let developmentId = null;
        let displayed = null;
        let migrationPreview=null, refreshEpoch=0;
        let clearMigration=()=>{migrationPreview=null;repo.cancelMigration();};
        let selectedBindingStatus=null;

        function selected() {
            if (!select.value || select.value !== displayed?.saveId) throw Error('Select a save first.');
            return displayed;
        }
        function setDevelopment(id = null) {
            developmentId = id;
            toggle.textContent = id ? 'Disable development mode' : 'Enable development mode';
            grants.hidden = !id;
        }
        async function refresh(id = select.value) {
            clearMigration();
            displayed = null;
            readout.textContent = 'No save selected';
            if(selectedBindingStatus)selectedBindingStatus.textContent='No save selected.';
            const list = await repo.list();
            select.replaceChildren(new Option('Select a save', ''));
            for (const s of list) select.add(new Option(s.name + ' — rev ' + s.revision, s.id));
            select.value = list.some(s => s.id === id) ? id : '';
            if (select.value !== developmentId) setDevelopment();
            if (select.value) {
                displayed = await repo.read(select.value);
                readout.textContent = JSON.stringify(displayed, null, 2);
                if(selectedBindingStatus)selectedBindingStatus.textContent='Selected save binding: '+(displayed.mechanics.snapshotHash===core.snapshotHash?'default frozen':'historical')+'\n'+displayed.mechanics.snapshotHash;
            }
        }
        async function action(fn) {
            if (busy) return;
            busy = select.disabled = true;
            try {
                status.textContent = await fn() || 'Ready.';
            } catch (error) {
                status.textContent = error.message;
            } finally {
                busy = select.disabled = false;
            }
        }
        function button(label, fn, parent = panel) {
            const b = add('button', label, parent);
            b.type = 'button';
            b.className = 'menu_button';
            b.onclick = () => action(fn);
            return b;
        }
        const saved = 'Updated in local AccountStorage. Export a JSON backup for transfer.';
        async function run(type, extra = {}) {
            const { saveId, revision } = selected();
            const development = type.startsWith('dev.') && developmentId === saveId;
            await repo.execute(saveId, { type, saveId, expectedRevision: revision, ...extra },
                { development, inventoryEnabled: true });
            await refresh(saveId);
            return saved;
        }
        select.onchange = () => action(async () => {
            setDevelopment();
            await refresh();
        });
        button('Refresh', () => refresh());
        button('Create save', async () => {
            const name = prompt('Trainer name', 'Victor');
            if (!name) return 'Creation canceled.';
            const s = await repo.create(name);
            await refresh(s.saveId);
            return 'Setup started. A party member is required to finish setup.';
        });
        button('Rename save', async () => {
            const id = selected().saveId;
            const name = prompt('Save name');
            if (!name) return 'Rename canceled.';
            await repo.rename(id, name);
            await refresh(id);
            return saved;
        });
        button('Branch save', async () => {
            const id = selected().saveId;
            const name = prompt('Branch name');
            if (!name) return 'Branch canceled.';
            const branch = await repo.branch(id, name);
            await refresh(branch.saveId);
            return 'New timeline created. Chat associations remain unchanged.';
        });
        button('Finish setup', () => run('setup.finish'));
        button('Associate current chat', async () => {
            await repo.associate(chatId(), selected().saveId);
            return 'Current chat associated with the selected save.';
        });
        button('Load current chat save', async () => {
            const id = await repo.selected(chatId());
            await refresh(id ?? '');
            return id ? 'Associated save loaded.' : 'No save associated with this chat.';
        });
        button('Export save', async () => {
            const data = await repo.export(selected().saveId);
            const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = 'mvc-save.json';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            return 'Export requested. Check your downloads.';
        });
        // Keep the picker directly in the click handler for mobile browsers.
        const file = add('input');
        file.type = 'file';
        file.accept = '.json,application/json';
        file.hidden = true;
        let copyMode = false;
        function pick(copy) {
            copyMode = copy;
            file.value = '';
            file.click();
            return 'Choose an MVC save export.';
        }
        button('Import save (JSON)', () => pick(false));
        button('Import as new timeline', () => pick(true));
        file.onchange = () => action(async () => {
            const chosen = file.files?.[0];
            if (!chosen) return 'Import canceled.';
            const name = prompt('Imported save label', copyMode ? 'Imported Alternate' : 'Imported');
            if (!name) return 'Import canceled.';
            const content = await chosen.text();
            const s = copyMode ? await repo.importCopy(content, name) : await repo.import(content, name);
            await refresh(s.saveId);
            return 'Save imported into local AccountStorage.';
        });
        button('Recover latest backup', async () => {
            const s = selected();
            if (!confirm('Restore the previous gameplay revision and its mechanical binding?')) return 'Recovery canceled.';
            await repo.recover(s.saveId, 0, s.revision);
            await refresh(s.saveId);
            return saved;
        });
        button('Delete selected save', async () => {
            const s = selected();
            const label = select.selectedOptions[0].textContent;
            if (prompt('Permanently delete ' + label + ' and its backups? Type DELETE to confirm.') !== 'DELETE')
                return 'Deletion canceled.';
            await repo.remove(s.saveId, s.revision, s.saveId);
            await refresh('');
            return 'Selected save deleted.';
        });
        const toggle = button('Enable development mode', () => {
            if (developmentId) {
                setDevelopment();
                return 'Development mode disabled.';
            }
            const id = selected().saveId;
            if (!confirm('Enable test grants for this save? Grants change the save. Use a disposable timeline.'))
                return 'Development mode remains off.';
            setDevelopment(id);
            return 'Development mode enabled for this save until you switch saves or reload.';
        });
        const grants = add('div');
        grants.hidden = true;
        button('Grant test Pokémon (Petreon)', () => run('dev.acquirePokemon',
            { pokemon: testPokemon(snapshot, selected().trainer.name) }), grants);
        button('Grant ₽1000 (test)', () => run('dev.grantCurrency', { currency: 'money', quantity: 1000 }), grants);
        button('Grant 5 Potions (test)', () => run('dev.grantItem', { itemId: 'potion', quantity: 5 }), grants);
        panel.append(readout);
        // The gameplay core and repository above remain pinned to the frozen
        // references. Discovery never calls repository operations or replaces them.
        const connection = createMveConnection({
            references, pinnedBinding: core.snapshotHash, pinnedEconomyHash: core.economyHash,
            diagnoseCandidate: createCandidateDiagnostics({pinnedSnapshot:snapshot,references,economy,
                pinnedBinding:core.snapshotHash,pinnedEconomyHash:core.economyHash}),
            diagnoseFailure: connectionDiagnostic,
        });
        add('h4', 'MVE connection (read-only)');
        const connectionStatus = add('p', formatMveStatus(connection.getStatus()));
        connectionStatus.setAttribute('role', 'status');
        connectionStatus.setAttribute('id', 'mvc-mve-connection-status');
        Object.assign(connectionStatus.style, { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' });
        const reconnect = add('button', 'Refresh MVE connection');
        reconnect.type = 'button';
        reconnect.className = 'menu_button';
        add('h4', 'Mechanical database diagnostics');
        const diagnosticSummary = add('p', 'Not checked yet.');
        diagnosticSummary.setAttribute('id', 'mvc-diagnostic-summary');
        diagnosticSummary.setAttribute('role', 'status');
        Object.assign(diagnosticSummary.style,{whiteSpace:'pre-wrap',overflowWrap:'anywhere'});
        const diagnosticDetails = add('button', 'Inspect database diagnostics');
        diagnosticDetails.type='button'; diagnosticDetails.className='menu_button';
        const diagnosticExport = add('button', 'Export diagnostic report (JSON)');
        diagnosticExport.type='button'; diagnosticExport.className='menu_button';
        const diagnosticOutput = add('pre', '');
        diagnosticOutput.hidden=true;
        diagnosticOutput.setAttribute('id','mvc-diagnostic-output');
        Object.assign(diagnosticOutput.style,{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'480px',overflow:'auto'});
        function diagnosticView() {
            const report=connection.getDiagnostics();
            if(!report)throw Error('Run an MVE connection check first.');
            if(report.admission==='inspectable'&&!connection.isCandidateCurrent())
                throw Error('Provider changed. Refresh before inspecting or exporting diagnostics.');
            // No save contents or IDs in the export; only a current binding assessment.
            return {...report,checkedAt:connection.getStatus().checkedAt,
                selectedSaveBinding:displayed&&displayed.mechanics.snapshotHash!==core.snapshotHash?
                    {status:report.fingerprints?.binding===displayed.mechanics.snapshotHash&&report.admission==='inspectable'?'identical-binding':report.admission==='inspectable'?'historical-binding-candidate-review':'historical-compatible-candidate-unavailable',revision:displayed.revision}:
                    inspectSaveBinding(displayed,report,{binding:core.snapshotHash,economyHash:core.economyHash})};
        }
        diagnosticDetails.onclick=()=>{
            diagnosticOutput.hidden=false;
            try {diagnosticOutput.textContent=JSON.stringify(diagnosticView(),null,2);}
            catch(error){diagnosticOutput.textContent=error.message;}
        };
        diagnosticExport.onclick=()=>{
            try {
                const data=JSON.stringify(diagnosticView(),null,2);
                const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
                const a=document.createElement('a');a.href=url;a.download='mvc-diagnostics.json';a.click();
                setTimeout(()=>URL.revokeObjectURL(url),1000);
                status.textContent='Diagnostic export requested. Check your downloads.';
            }catch(error){status.textContent=error.message;}
        };
        add('h4','Selected save migration');
        selectedBindingStatus=add('p','No save selected.');
        selectedBindingStatus.setAttribute('id','mvc-selected-binding');
        Object.assign(selectedBindingStatus.style,{whiteSpace:'pre-wrap',overflowWrap:'anywhere'});
        const migrationStatus=add('p','Choose a save and preview the current MVE candidate. No automatic changes.');
        migrationStatus.setAttribute('id','mvc-migration-status');
        const choiceInput=add('textarea');
        choiceInput.setAttribute('id','mvc-migration-choices');
        choiceInput.setAttribute('aria-label','Explicit migration choices (JSON)');
        choiceInput.placeholder='Optional explicit choices: JSON object';
        choiceInput.value='{}';choiceInput.rows=3;
        // Keep action buttons above long JSON in narrow mobile panels.
        const migrationOutput=document.createElement('pre');
        migrationOutput.setAttribute('id','mvc-migration-output');migrationOutput.hidden=true;
        Object.assign(migrationOutput.style,{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'480px',overflow:'auto'});
        let migrationConfirm;
        clearMigration=()=>{
            migrationPreview=null;repo.cancelMigration();migrationOutput.hidden=true;migrationOutput.textContent='';
            migrationStatus.textContent='Preview required for the selected save and current candidate.';
            if(migrationConfirm)migrationConfirm.disabled=true;
        };
        choiceInput.oninput=clearMigration;
        const previewButton=button('Preview save migration',async()=>{
            clearMigration();
            const s=selected(), epoch=refreshEpoch;
            if(!connection.isCandidateCurrent())throw Error('No validated current MVE candidate. Refresh the MVE connection.');
            const candidate=connection.getCandidate();if(!candidate)throw Error('Candidate changed.');
            const choiceText=choiceInput.value,choices=JSON.parse(choiceText||'{}');
            const preview=await repo.previewMigration(s.saveId,candidate,choices);
            if(epoch!==refreshEpoch||choiceInput.value!==choiceText||!connection.isCandidateCurrent()) {clearMigration();throw Error('Candidate changed during preview.');}
            migrationOutput.hidden=false;
            migrationOutput.textContent=JSON.stringify(preview,null,2);
            migrationStatus.textContent=preview.status==='identical'?'Identical binding. No migration or backup necessary.':
                preview.status==='ready'?'Preview ready. Review every change before confirming.':
                preview.status==='choices-required'?'Explicit choices required. Enter JSON using the exact keys and allowed values/ranges from the preview, then preview again.':
                'Migration blocked. Review unresolved conflicts; no changes made.';
            if(preview.status!=='identical')migrationStatus.textContent+=' ('+preview.requirements.length+' choice requirements; '+preview.blockers.length+' blockers.)';
            if(preview.status==='ready'){migrationPreview={preview,epoch};migrationConfirm.disabled=false;}
            return migrationStatus.textContent;
        });
        migrationConfirm=button('Confirm authorized migration',async()=>{
            const s=selected(), pending=migrationPreview;
            if(!pending||pending.preview.saveId!==s.saveId||pending.epoch!==refreshEpoch||!connection.isCandidateCurrent())throw Error('Create a current ready migration preview first.');
            if(prompt('Migrate only this selected save? Review the preview and export a save backup first. Type MIGRATE to authorize.')!=='MIGRATE')return 'Migration canceled.';
            migrationConfirm.disabled=true;migrationPreview=null;
            try {
                await repo.migrate(s.saveId,pending.preview.token,'MIGRATE',{isCurrent:binding=>
                    pending.epoch===refreshEpoch&&connection.isCandidateCurrent()&&connection.getStatus().binding===binding});
                await refresh(s.saveId);
                migrationStatus.textContent='Authorized migration committed. Previous revision retained in rotating backups.';
                return migrationStatus.textContent;
            }catch(error){clearMigration();migrationStatus.textContent='Migration failed; refresh and inspect before retrying. '+error.message;throw error;}
        });
        migrationConfirm.disabled=true;
        const migrationDetails=add('button','Show / hide migration details');
        migrationDetails.type='button';migrationDetails.className='menu_button';
        migrationDetails.onclick=()=>{if(migrationOutput.textContent)migrationOutput.hidden=!migrationOutput.hidden;};
        panel.append(migrationOutput);
        // A read-only inspector, not a replacement for the pinned gameplay core.
        add('h4', 'Mechanical reference inspector');
        const referenceSource = add('select');
        referenceSource.setAttribute('aria-label', 'Reference source');
        referenceSource.setAttribute('id', 'mvc-reference-source');
        for (const [label,value] of [['Live MVE candidate (last refresh)','live-candidate'],['Default frozen references','frozen'],['Selected save binding','selected']])
            referenceSource.add(new Option(label,value));
        referenceSource.value = 'live-candidate';
        const referenceKind = add('select');
        referenceKind.setAttribute('aria-label', 'Mechanical reference type');
        referenceKind.setAttribute('id', 'mvc-reference-kind');
        for (const [label,value] of [['Species / form','form'],['Ability ID','ability'],['Ability name / alias','ability-name'],
            ['Move ID','move'],['Item ID','item'],['Growth curve (form ID)','growth'],['Evolution (form ID)','evolutions'],['Learnset (form ID)','learnset']])
            referenceKind.add(new Option(label,value));
        referenceKind.value = 'form';
        const query = add('input');
        query.type = 'text';
        query.setAttribute('aria-label', 'Stable identifier or ability name');
        query.setAttribute('id', 'mvc-reference-query');
        query.placeholder = 'alola:decidueye';
        query.autocomplete = 'off';
        const inspectButton = add('button', 'Inspect mechanical reference');
        inspectButton.type = 'button';
        inspectButton.className = 'menu_button';
        const inspectOutput = add('pre', 'Choose a reference source, type and ID.');
        inspectOutput.setAttribute('id', 'mvc-reference-output');
        inspectOutput.setAttribute('role', 'status');
        Object.assign(inspectOutput.style,{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'480px',overflow:'auto'});
        let candidateResolver = null, frozenResolver = null;
        const clearInspection = () => { inspectOutput.textContent = 'Choose a reference source, type and ID.'; };
        referenceSource.onchange = clearInspection;
        referenceKind.onchange = clearInspection;
        query.oninput = clearInspection;
        inspectButton.onclick = async () => {
            try {
                const id = query.value.trim();
                if (!id) throw Error('Enter a stable identifier (or exact ability name for the alias lookup).');
                let resolver;
                if (referenceSource.value === 'frozen') {
                    frozenResolver ??= createMechanicalResolver({snapshot,references,source:'frozen'});
                    resolver = frozenResolver;
                } else if(referenceSource.value==='selected') {
                    const s=selected(), bound=await repo.boundSnapshot(s.saveId);
                    if(displayed?.saveId!==s.saveId||displayed?.revision!==s.revision||referenceSource.value!=='selected')throw Error('Selection changed.');
                    resolver=createMechanicalResolver({snapshot:bound,references,pinnedSnapshot:snapshot,source:s.mechanics.snapshotHash===core.snapshotHash?'frozen':'live-candidate'});
                } else if (referenceSource.value === 'live-candidate') {
                    if (!connection.isCandidateCurrent()) throw Error('No current live candidate. Refresh the MVE connection or explicitly select frozen references.');
                    if (!candidateResolver) {
                        const candidate = connection.getCandidate();
                        if (!candidate) throw Error('Live candidate changed. Refresh the MVE connection.');
                        candidateResolver = createMechanicalResolver({snapshot:candidate,references,pinnedSnapshot:snapshot,source:'live-candidate'});
                    }
                    resolver = candidateResolver;
                } else throw Error('Unknown reference source.');
                const result=resolver.lookup(referenceKind.value,id);
                if(referenceSource.value==='selected')result.source='selected-save-binding';
                inspectOutput.textContent = JSON.stringify(result, null, 2);
            } catch (error) { inspectOutput.textContent = 'Reference lookup unavailable: ' + error.message; }
        };
        // F development-only integration test. Never touches selected campaign slots.
        add('h4','F — Isolated integration test');
        add('p','Synthetic Vikavolt HP/PP update. Uses a separate AccountStorage test key; no campaign saves or MVE packs are modified.');
        const lab=createIntegrationTest({account:context().accountStorage,locks:navigator.locks,core,snapshot,references,economy});
        const labStatus=add('p','Checking test storage…');
        labStatus.setAttribute('id','mvc-integration-status');labStatus.setAttribute('role','status');
        Object.assign(labStatus.style,{whiteSpace:'pre-wrap',overflowWrap:'anywhere'});
        const labControls={};
        const stepMessages={
            'not-started':'Ready. Start the isolated test using the exact default MVE snapshot.',
            'running':'Incomplete isolated test. Inspect the failure and clean the test data before retrying.',
            'awaiting-reload':'Migration committed in test storage. Export test save, fully close/reopen the host, then verify reload.',
            'reloaded':'Historical binding and backup read back. Import the isolated test save (from this run or another F test run).',
            'imported':'Independent file import verified. Recover the original test backup.',
            'complete':'Integration scenario complete. Export the small report, then clean test data.',
            'cleaned':'Test data removed; compact receipt retained. You can start another isolated test.'};
        function displayLab(r,message=''){
            const passed=Object.values(r.checks??{}).filter(Boolean).length;
            labStatus.textContent=(message?message+'\n':'')+'Phase: '+r.phase+'\n'+stepMessages[r.phase]+'\n'+passed+' recorded checks passed; stored bytes: '+r.storedBytes;
            if(r.observations?.after)labStatus.textContent+='\nTest HP: '+r.observations.before.currentHp+' → '+r.observations.after.currentHp+
                ' (max '+r.observations.after.maxHp+'); PP: '+r.observations.before.pp+' → '+r.observations.after.pp;
            if(r.observations?.recovered)labStatus.textContent+='\nRecovered test HP: '+r.observations.recovered.currentHp+'; PP: '+r.observations.recovered.pp;
            labControls.start.disabled=!['not-started','cleaned'].includes(r.phase);
            labControls.exportSave.disabled=!['awaiting-reload','reloaded','imported'].includes(r.phase);
            labControls.verify.disabled=r.phase!=='awaiting-reload';
            labControls.import.disabled=r.phase!=='reloaded';
            labControls.recover.disabled=r.phase!=='imported';
            labControls.report.disabled=r.phase==='not-started';
            labControls.cleanup.disabled=['not-started','cleaned'].includes(r.phase);
        }
        function downloadJSON(data,name){
            const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
            const a=document.createElement('a');a.href=url;a.download=name;a.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
        }
        async function labAction(fn){
            labStatus.textContent='Running isolated test operation…';
            for(const b of Object.values(labControls))b.disabled=true;
            try {const message=await fn();displayLab(await lab.status(),message??'');return message??'Integration test status updated.';}
            catch(error){
                try{displayLab(await lab.status(),'Test error: '+error.message);}
                catch{labStatus.textContent='Test storage unavailable: '+error.message;for(const b of Object.values(labControls))b.disabled=true;}
                throw error;
            }
        }
        labControls.start=button('Start isolated integration test',()=>labAction(async()=>{
            if(!connection.isCandidateCurrent()||connection.getStatus().binding!==core.snapshotHash)throw Error('Refresh MVE with the exact default database before starting.');
            const candidate=connection.getCandidate(),epoch=refreshEpoch;
            if(prompt('Run a synthetic test in separate storage? Test-only Vikavolt max HP 155 → 145, choose current HP 140; move PP 16 → 6 (new max 8). Two dummy timelines will be written, about 1–2 MB. No campaign save or MVE pack modified. Type RUN TEST.')!=='RUN TEST')return 'Test start canceled.';
            await lab.start(candidate,'RUN TEST',()=>epoch===refreshEpoch&&connection.isCandidateCurrent()&&connection.getStatus().binding===core.snapshotHash);
            return 'Isolated migration committed.';
        }));
        labControls.exportSave=button('Export isolated test save (JSON)',()=>labAction(async()=>{
            downloadJSON(await lab.exportSave(),'mvc-integration-test-save.json');return 'Test-only export requested. Keep the file for the next step.';
        }));
        labControls.verify=button('Verify integration test after reload',()=>labAction(async()=>{
            await lab.verifyReload();return 'Reload readback verified.';
        }));
        const labFile=add('input');labFile.type='file';labFile.accept='.json,application/json';labFile.hidden=true;
        labControls.import=button('Import isolated test export (JSON)',()=>{
            labFile.value='';labFile.click();return 'Choose the marked test-only export from an F test run.';
        });
        labFile.onchange=()=>action(()=>labAction(async()=>{
            const chosen=labFile.files?.[0];if(!chosen)return 'Test import canceled.';
            await lab.importTestExport(await chosen.text());return 'Isolated file import and independent copy verified.';
        }));
        labControls.recover=button('Recover isolated test backup',()=>labAction(async()=>{
            if(prompt('Restore only the isolated test save to its original HP/PP and binding? Type RECOVER TEST.')!=='RECOVER TEST')return 'Test recovery canceled.';
            await lab.recover('RECOVER TEST');return 'Original test state and binding restored.';
        }));
        labControls.report=button('Export integration test report (JSON)',()=>labAction(async()=>{
            downloadJSON(JSON.stringify(await lab.status(),null,2),'mvc-integration-report.json');return 'Integration report export requested.';
        }));
        labControls.cleanup=button('Clean isolated integration test data',()=>labAction(async()=>{
            if(prompt('Remove only synthetic integration test saves and archived fixture data? Type CLEAN TEST.')!=='CLEAN TEST')return 'Cleanup canceled.';
            await lab.cleanup('CLEAN TEST');return 'Isolated test storage cleaned; campaign repository untouched.';
        }));
        async function initializeLab(){
            try{displayLab(await lab.status());}
            catch(error){labStatus.textContent='Integration test storage unavailable: '+error.message;for(const b of Object.values(labControls))b.disabled=true;}
        }
        async function probe() {
            refreshEpoch++;clearMigration();
            reconnect.disabled = true;
            candidateResolver = null;
            clearInspection();
            inspectButton.disabled = true;
            diagnosticDetails.disabled=diagnosticExport.disabled=true;
            diagnosticOutput.hidden=true;diagnosticOutput.textContent='';
            diagnosticSummary.textContent='Checking candidate…';
            try {
                const result = connection.refresh();
                connectionStatus.textContent = formatMveStatus(connection.getStatus());
                connectionStatus.textContent = formatMveStatus(await result);
                diagnosticSummary.textContent=formatDiagnosticSummary(connection.getDiagnostics());
            } catch (error) {
                connectionStatus.textContent = 'MVE connection check failed: ' + error.message + '. Gameplay remains pinned.';
                diagnosticSummary.textContent='Diagnostics unavailable.';
            } finally { reconnect.disabled = false; inspectButton.disabled = false;
                diagnosticDetails.disabled=diagnosticExport.disabled=false; }
        }
        reconnect.onclick = ()=>{if(!busy&&!reconnect.disabled)return probe();};
        await action(async () => {
            await refresh();
            return 'Use one device and tab at a time. Export backups before switching devices.';
        });
        await probe();
        await initializeLab();
    } catch (error) {
        status.textContent = 'MVC unavailable. ' + error.message;
    }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
else mount();

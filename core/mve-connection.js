// MVC 0.3.0-B: read-only discovery of the existing MVE v1 provider.
// No repository or active gameplay core is exposed to this module.
import { fingerprint } from './state.js';

const clone = structuredClone;
const plain = value => value !== null && typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
class ConnectionError extends Error {
    constructor(code, message) { super(message); this.code = code; }
}
const error = (code, message) => new ConnectionError(code, message);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function checkJson(value, ancestors = new Set()) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))) return;
    if (!Array.isArray(value) && !plain(value)) throw error('invalid_snapshot', 'Snapshot contains a non-JSON value.');
    if (ancestors.has(value)) throw error('invalid_snapshot', 'Snapshot contains a circular reference.');
    ancestors.add(value);
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            if (!Object.hasOwn(value, i)) throw error('invalid_snapshot', 'Snapshot contains a sparse array.');
            checkJson(value[i], ancestors);
        }
    } else {
        for (const child of Object.values(value)) checkJson(child, ancestors);
    }
    ancestors.delete(value);
}

// Envelope gate only. Full reference diagnostics, version policy and
// semantic migration comparison belong to C/D/E; never activate a candidate here.
export function copySnapshotEnvelope(input) {
    let snapshot;
    try { snapshot = clone(input); }
    catch { throw error('invalid_snapshot', 'Snapshot could not be isolated.'); }
    if (!plain(snapshot)) throw error('invalid_snapshot', 'Expected a snapshot object.');
    if (snapshot.schema !== 'mvc.snapshot/1' || snapshot.campaign !== 'UBS/UFM' || snapshot.baseline !== 7)
        throw error('incompatible_snapshot', 'Unsupported snapshot schema, campaign or mechanical baseline.');
    checkJson(snapshot);
    if (!plain(snapshot.versions) || !['alola', 'abilities', 'moves'].every(key => nonempty(snapshot.versions[key])))
        throw error('invalid_snapshot', 'Missing required pack version metadata.');
    for (const key of ['forms', 'abilities', 'moves']) {
        const rows = snapshot[key];
        if (!Array.isArray(rows) || !rows.length) throw error('invalid_snapshot', 'Missing ' + key + ' records.');
        const ids = new Set();
        for (const row of rows) {
            if (!plain(row) || !nonempty(row.id) || ids.has(row.id))
                throw error('invalid_snapshot', 'Missing, invalid or duplicate ' + key + ' identifier.');
            ids.add(row.id);
        }
    }
    if (!Array.isArray(snapshot.canonicalClassifications) || !snapshot.canonicalClassifications.length ||
        !Array.isArray(snapshot.learnsets) || !Array.isArray(snapshot.warnings) ||
        !snapshot.warnings.every(x => typeof x === 'string') || !plain(snapshot.aliases) ||
        !plain(snapshot.rules) || !Object.hasOwn(snapshot, 'rawMoveRegistry') ||
        !(snapshot.rawMoveRegistry === null || plain(snapshot.rawMoveRegistry)))
        throw error('invalid_snapshot', 'Incomplete snapshot envelope.');
    return snapshot;
}

function providerError(cause) {
    // v1's actual failure strings; it does not identify a specific missing pack.
    const message = cause instanceof Error ? cause.message : String(cause);
    if (message === 'MVC: import Alola, ability and move packs first')
        return error('missing_packs', 'One or more required packs are missing. Check Alola, Ability and Move imports in MVE.');
    if (/Check the Alola pack\.|Choose a valid MVE (Ability|Move) Registry JSON\.|Duplicate or invalid (ability|move):|Invalid (ability|move) entry in registry\./i.test(message))
        return error('invalid_packs', 'MVE rejected a loaded pack: ' + message);
    return error('provider_error', 'MVE snapshot request failed: ' + message);
}

async function request(provider, timeoutMs) {
    let timer;
    try {
        // The deadline bounds an asynchronous provider. JavaScript cannot interrupt
        // a synchronous provider that blocks the shared host thread.
        return await Promise.race([
            Promise.resolve().then(() => provider.exportSnapshot()).catch(cause => { throw providerError(cause); }),
            new Promise((_, reject) => { timer = setTimeout(() => reject(error('timeout', 'MVE snapshot request timed out.')), timeoutMs); }),
        ]);
    } finally { clearTimeout(timer); }
}

export function createMveConnection({
    getProvider = () => globalThis.MVEDataProvider,
    references, pinnedBinding, pinnedEconomyHash,
    waitAttempts = 8, waitMs = 150, timeoutMs = 5000,
    diagnoseCandidate = null, diagnoseFailure = null,
} = {}) {
    if (!plain(references) || !/^[a-f0-9]{64}$/.test(pinnedBinding ?? '') ||
        !/^[a-f0-9]{64}$/.test(pinnedEconomyHash ?? ''))
        throw Error('Verified frozen reference binding required.');
    if (!Number.isSafeInteger(waitAttempts) || waitAttempts < 0 || waitAttempts > 100 ||
        !Number.isFinite(waitMs) || waitMs < 0 ||
        !Number.isFinite(timeoutMs) || timeoutMs <= 0)
        throw Error('Invalid MVE connection timing.');
    const refs = clone(references);
    const pinned = { binding: pinnedBinding, economyHash: pinnedEconomyHash };
    let state = { state: 'idle', message: 'Not checked yet.', pinned: clone(pinned) };
    let pending = null, candidate = null, observedProvider = null, everConnected = false, diagnostic = null;
    function observe() {
        try { return getProvider(); }
        catch { throw error('provider_error', 'Could not inspect MVE provider availability.'); }
    }
    function current(provider) {
        if (observe() !== provider)
            throw error('provider_changed', 'MVE provider changed during discovery. Reconnect to inspect the new provider.');
    }
    async function run(waitForProvider) {
        candidate = null;
        diagnostic = null;
        observedProvider = null;
        const context = { providerVersion: null, capabilities: null };
        state = { state: 'waiting', message: 'Checking MVE provider…', pinned: clone(pinned) };
        try {
            let provider = observe();
            for (let i = 0; provider == null && waitForProvider && i < waitAttempts; i++) {
                await sleep(waitMs);
                provider = observe();
            }
            if (provider == null)
                throw error(everConnected ? 'disconnected' : 'not_detected', 'MVE provider not detected. Installation state is unknown.');
            context.providerVersion = (typeof provider.version === 'number' || typeof provider.version === 'string') ? provider.version : null;
            context.capabilities = {
                exportSnapshot: typeof provider.exportSnapshot === 'function',
                abilityLookup: typeof provider.getAbility === 'function',
            };
            if (provider.version !== 1 || !context.capabilities.exportSnapshot)
                throw error('incompatible_provider', 'Unsupported MVE provider contract; expected version 1 with exportSnapshot().');
            const input = await request(provider, timeoutMs);
            current(provider);
            // D diagnoses an isolated copy before publication. Keep the B envelope
            // gate and the original binding algorithm as independent checks.
            let isolated;
            try {isolated = diagnoseCandidate ? clone(input) : input;}
            catch {throw error('invalid_snapshot','Snapshot could not be isolated.');}
            if (diagnoseCandidate) {
                diagnostic = await diagnoseCandidate(isolated);
                current(provider);
                if (diagnostic.admission !== 'inspectable')
                    throw error(diagnostic.connectionState ?? 'invalid_snapshot', 'Candidate rejected by mechanical diagnostics. Inspect the diagnostic report.');
            }
            const snapshot = copySnapshotEnvelope(isolated);
            const snapshotHash = await fingerprint(snapshot);
            const binding = await fingerprint({ snapshot, references: refs });
            current(provider);
            if (diagnostic && (diagnostic.fingerprints?.binding !== binding ||
                diagnostic.fingerprints?.snapshotHash !== snapshotHash))
                throw error('invalid_snapshot', 'Candidate diagnostic fingerprint mismatch.');
            const identical = binding === pinned.binding;
            candidate = snapshot;
            observedProvider = provider;
            everConnected = true;
            state = {
                state: 'connected', message: identical ?
                    'Live data matches the frozen gameplay binding.' :
                    'Different live data detected. Candidate only; each save retains its committed binding.',
                ...context, pinned: clone(pinned),
                versions: clone(snapshot.versions),
                counts: { forms: snapshot.forms.length, abilities: snapshot.abilities.length, moves: snapshot.moves.length },
                snapshotHash, binding,
                compatibility: identical ? 'identical' : 'different',
                warnings: [...snapshot.warnings],
                checkedAt: new Date().toISOString(),
            };
        } catch (cause) {
            candidate = null;
            observedProvider = null;
            // Only errors created inside this module can select a status. Provider
            // exceptions have already been translated in request().
            const code = cause instanceof ConnectionError ? cause.code : 'provider_error';
            if (diagnoseFailure && (!diagnostic || diagnostic.admission === 'inspectable' || code === 'provider_changed'))
                diagnostic = diagnoseFailure(code, cause instanceof Error ? cause.message : String(cause));
            state = { state: code, message: cause instanceof Error ? cause.message : String(cause),
                ...context, pinned: clone(pinned), checkedAt: new Date().toISOString() };
        }
        return clone(state);
    }
    function refresh({ waitForProvider = true } = {}) {
        // Concurrent checks coalesce. A timed-out asynchronous provider may
        // finish later, but its result cannot update this connection.
        if (!pending) {
            pending = run(waitForProvider).finally(() => { pending = null; });
        }
        return pending.then(clone);
    }
    return Object.freeze({
        refresh,
        getDiagnostics: () => diagnostic ? clone(diagnostic) : null,
        getStatus: () => clone(state), // last observation, not a continuous health claim
        isCandidateCurrent() {
            // Check global identity without copying a large snapshot for each
            // inspector lookup. Same-object pack edits require explicit refresh.
            if (!candidate) return false;
            try { return observe() === observedProvider; }
            catch { return false; }
        },
        getCandidate() {
            // Do not return a reference into the connection manager.
            if (!candidate) return null;
            try { if (observe() !== observedProvider) return null; }
            catch { return null; }
            return clone(candidate);
        },
    });
}

export function formatMveStatus(status) {
    const lines = ['MVE — ' + status.state.replaceAll('_', ' '), status.message];
    if (status.providerVersion != null) lines.push('Provider contract: ' + status.providerVersion + ' (MVE extension version not reported by v1)');
    if (status.capabilities) lines.push('Snapshot export: ' + (status.capabilities.exportSnapshot ? 'yes' : 'no') +
        '; ability lookup: ' + (status.capabilities.abilityLookup ? 'yes' : 'no'));
    if (status.versions) lines.push('Packs: ' + status.versions.alola + ' | Abilities ' + status.versions.abilities + ' | Moves ' + status.versions.moves);
    if (status.counts) lines.push('Records: ' + status.counts.forms + ' forms, ' + status.counts.abilities + ' abilities, ' + status.counts.moves + ' moves');
    if (status.binding) lines.push('Live candidate binding: ' + status.binding);
    lines.push('Default frozen binding: ' + status.pinned.binding,
        'Default frozen economy: ' + status.pinned.economyHash,
        '0.3.0-rc.1: refresh is read-only. No live data is applied to saves by refreshing; migration requires explicit approval.');
    if (status.checkedAt) lines.push('Last check: ' + status.checkedAt);
    return lines.join('\n');
}

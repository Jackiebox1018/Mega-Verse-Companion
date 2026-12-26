# Mega-Verse Companion 0.3.0 — Live MVE Integration

Private stable development release • December 26, 2026

MVC now connects to the installed MVE provider, resolves stable references, diagnoses database differences, and supports explicit per-save migrations with historical snapshots and recovery. The F isolated integration scenario was verified on iOS and reported complete on Windows; the development-only lab has been removed from this installation. Existing privileged development mode remains available. RC1 was accepted by the creator following the final live smoke-check instructions. Stable changes only version identity and documentation; no separately witnessed stable host run is claimed.

## Install / upgrade

1. Export important campaign saves and keep external backups. Back up your existing extension directory or private repository revision. Use one tab/device at a time. Use a disposable save for any test that writes state.
2. Extract this ZIP. Its root contains manifest.json, index.js, core/ and data/. Replace the contents of the **same** installed MVC folder beneath public/scripts/extensions/third-party/ or upload these files to the root of your existing private MVC GitHub repository. Remove superseded files such as core/integration-test.js from the installation. Do not install a second MVC copy, change the directory name, or upload the full development package.
3. Reload SillyTavern or close/reopen TauriTavern. The header should identify 0.3.0. Keep the already working provider-enabled MVE 0.9.6 installation and imported packs; no MVE upgrade is required.
4. Never import the marked F test export as a normal campaign save. The production import manager rejects marked synthetic fixtures. The stable extension does not read or write the dedicated F test storage; the earlier compact receipt may remain.

## Post-install smoke check (Windows and iOS)

- Verify the original save list and explicitly associated chats still exist. Load an existing disposable save or use Load current chat save. Check its revision, party, money and inventory.
- Press **Refresh MVE connection**. Expect connected, provider contract 1, current Alola 0.6 RC1 / Abilities 0.6.1 / Moves 0.7.8, 814 forms / 436 abilities / 58 moves; matching default binding:
  - Snapshot: 490c1c1e37f8fc386c48594e719ec68ca1e777b867efa9a29c5a6bc185bdaabc
  - Economy: 072ac2af179bf534a3adb7d5dabebc9a83289b7e64c1f99827e1556a384a7c0d
- With the current unchanged reference inputs, database diagnostics should be inspectable / identical: 0 fatal, 11 restrictions, 2 warnings, 4 notices, 0 added/modified/removed records. If a different candidate or warning pattern appears, capture the diagnostic report and do not authorize migration just for the smoke check.
- Select a **default-bound** disposable save and press **Preview save migration**. Leave choices as {}. Expect “Identical binding. No migration or backup necessary” and disabled confirmation. Verify the save revision and gameplay remain unchanged.
- The F isolated integration test section should be absent; connection, diagnostics, reference inspector, save controls and selected-save migration remain.
- Optional: export a disposable save, import it as a new timeline and verify independent save/slot identity and preserved Pokémon instances. Delete only the disposable copy after checking. Report host and platform, version, connection, preview result, and any errors.

## Controlled migration

A refresh never changes a save binding; new saves start with the default frozen reference bundle. Each migrated save uses an isolated historical snapshot, including when disconnected. Preview against the selected save, not another timeline. Inspect all affected fields and diagnostics, enter exact requested JSON choices (HP, PP, eligible ID or other supported choices), and preview again. Unknown, unresolved or incompatible cases must block, not guess. Export a fresh backup and type MIGRATE only after reviewing a ready preview. Source revision, candidate identity/refresh epoch and preview token must remain valid. The previous revision and its mechanical binding are retained in the three rotating backups. Recovery restores a prior state as a new revision. Existing canonical PP, growth mappings, item references and economy stay pinned. Learnsets and evolution references are not executable promises.

A missing provider is not proof of an absent installation: check that MVE is enabled and initialized; missing packs are aggregate-only in contract v1. The provider contract number is not the MVE extension version. Refresh is a last observation; refresh again after modifying packs. Candidate changes do not silently propagate to a committed save. No automatic mechanical reconciliation, battle execution or narrative-driven state mutation.

## Existing state controls

| Control | Behavior |
| --- | --- |
| Import save (JSON) | Validate compatible export, preserve identity, reject duplicate. |
| Import as new timeline / Branch save | Independent save and slot IDs, revision zero; retain Pokémon/trainer identities. |
| Associate current chat / Load current chat save | Explicit existing account chat-ID association; no automatic reassignment. |
| Recover latest backup | Restore prior state/binding as a new revision. |
| Delete selected save | Type DELETE; deletes the selected slot, history and its associations. Export first. |
| Enable development mode | Explicit, per-selected-save privilege until switching or reloading. |

The host must provide SillyTavern.getContext().accountStorage, Web Locks, Web Crypto, structured cloning and HTTPS or localhost. No npm install or build required for the extension. Normal export/import uses mvc.export/1, current saves mvc.save/1, snapshots mvc.snapshot/1 and storage mvc.repository.v1. Historical exports carry a verified snapshot bundle; compatible older imports preserve their original writer version, while explicit state changes and branches stamp 0.3.0. Older MVC versions cannot load nondefault-bound saves; recover a default binding or use a pre-migration backup before rollback. No automatic rollback. Keep trusted JSON exports externally.

## Current boundaries

Provider v1 cannot report the installed extension version or exact missing database pack. Reference ownership, Petreon / Chandelure compatibility overlays, known Redux gaps, canonical growth and PP, fixed economic decisions and additive Offense Rule remain unchanged. Unresolved records are restricted. Real changed-MVE-release testing, battle snapshot locking, server durability, automatic sync and concurrent cross-device writes are unverified/deferred. Cross-device import of the F migrated export has not been established by the supplied evidence. F live results and offline simulated-host regressions are separate. The creator accepted RC1; stable was verified offline after version promotion.

## Credits

Mega-Verse Project • MVC and MVE. Momentum Companion by Deiomo and Momentum RPG design by Hans Fajardo are acknowledged as references, along with Writer's Block Unlimited 5 and VOHAD Companion / Voyage of Hopes and Dreams. No Momentum source is bundled. Preserve applicable attribution and MIT notices if adapting licensed code. Pokémon and Pokémon Showdown belong to their respective rights holders. Keep this build private pending redistribution review.

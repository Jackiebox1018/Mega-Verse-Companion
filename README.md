# Mega-Verse Companion 0.3.0-D — Snapshot Validation and Diagnostics (Preview)

Private development checkpoint • December 26, 2026

D adds a **read-only diagnostic gate, snapshot comparison and export** to the mobile-verified B/C connection and reference inspector. It resolves stable IDs from an isolated candidate and existing compatibility inputs. Even matching live candidates cannot replace gameplay mechanics. Existing saves, gameplay controls and 0.2.0 mechanics remain pinned. Keep the provider-enabled MVE 0.9.6 source from the successful B test; no further MVE update needed.

## Install for a disposable test

1. Export important timelines using the existing MVC **Export save** control; keep backups elsewhere. Back up the existing extension directory or private GitHub repository revision. Use one tab and one device at a time. Ideally test on a disposable account or timeline.
2. Extract the Test-Extension ZIP. Its root contains `manifest.json`, `index.js`, `core/` and `data/`. Replace the contents of the **same** installed MVC directory beneath `public/scripts/extensions/third-party/` (or upload to the root of the existing private MVC GitHub repository and update through your usual ST extension workflow). Retain the original folder name; no second MVC instance. Do not upload the entire development ZIP or change MVE.
3. Reload SillyTavern or reopen TauriTavern. Locate **Mega-Verse Companion 0.3.0-D — Live MVE Integration (preview)** in Extensions. Its panel continues to use the original account storage and explicit save selection.
4. Locate **MVE connection (read-only)** near the bottom. It checks automatically after mounting, waiting up to about 1.2 seconds for an absent provider. Press **Refresh MVE connection** to recheck any time, especially after importing MVE packs. The displayed status is the last observation, not continuous monitoring.
5. If your imported MVE data are exactly the frozen 0.9.6 set, expect **MVE — connected**, Provider contract 1, Alola 0.6 RC1, Abilities 0.6.1, Moves 0.7.8, 814 forms/436 abilities/58 moves, and **Live data matches the frozen gameplay binding**. Both displayed binding hashes must equal `490c1c1e37f8fc386c48594e719ec68ca1e777b867efa9a29c5a6bc185bdaabc`. Economy remains pinned to `072ac2af179bf534a3adb7d5dabebc9a83289b7e64c1f99827e1556a384a7c0d`; v1 does not supply a live economy. Installed extension version cannot be inferred from provider contract 1.
6. If **not detected**, check whether MVE is installed/enabled and initialized; absence of the global does not prove it is uninstalled. If **missing packs**, check MVE's Alola, Ability and Move import controls. v1 does not identify which one is missing. If **different live data detected**, do not replace packs or attempt a migration; capture the status and hashes. The frozen gameplay binding is *not* changed.
7. Select a disposable save, or create one, enable development mode, grant Petreon and finish setup. Note save revision, trainer money, inventory and party. Refresh the MVE connection again and verify the displayed state remains unchanged. For a transfer test, export the save and compare the save payload/checksum before and after refresh. Never remove production packs just to simulate failure; automated tests already cover the missing-pack/provider cases.
8. Report Windows desktop and/or iOS TauriTavern status, observed hashes, unchanged revision and any errors separately. B actual iOS connection/refresh and C inspector lookups were verified by creator-provided observations. D live verification is **pending**; D panel tests use a simulated host.

Restore the frozen 0.2.0 installation if needed, using your pre-test export backups. Save schemas are unchanged; explicit gameplay actions, new saves and branches on this build stamp writer version 0.3.0-D, while imports and connection refresh preserve existing writer version and revisions. The original 0.2.0 core validates mechanics rather than enforcing an exact writer-version string; rollback is not automatic.

## Test the D diagnostic gate

After refreshing the MVE connection, open **Mechanical database diagnostics**.

1. With the unchanged MVE packs, expect **Candidate: inspectable**, **Comparison: identical**, **0 fatal | 11 restrictions | 2 warnings | 4 notices**, and **0 added, 0 modified, 0 removed**. Diagnostic counts are groups, not separate unresolved Pokémon. Known source limitations are intentionally retained.
2. Select an existing disposable save; press **Inspect database diagnostics**. The JSON contains the exact legacy binding and diagnostic comparison fingerprint. Expect `selectedSaveBinding.status: identical-binding` when the save remains on the frozen binding. With no selected save, expect `no-save`.
3. Press **Export diagnostic report (JSON)**. The file is named `mvc-diagnostics.json`; it excludes save contents/name/IDs and includes only a selected-save binding assessment, revision if applicable, and database diagnostics.
4. Press **Refresh MVE connection** again. Verify save revision, HP, PP, money, inventory, identities and mechanics hashes remain unchanged. No intentionally altered packs or forced provider failures are needed for live verification; synthetic fixtures already test those.
5. Report the diagnostic summary and (optional) diagnostic JSON. If candidate rejected, inspect details; do not change the save or packs in response without review. Frozen gameplay remains active.

A matching fingerprint means identical bound data, not fully implemented mechanics. Live data is never applied to a save in D. No migration is available until E.

## Test the mechanical reference inspector

Below MVE connection, choose **Live MVE candidate (last refresh)** or **Active frozen references**, then reference type, enter the exact identifier and press **Inspect mechanical reference**. Outputs are read-only JSON. The live candidate is invalidated on provider replacement or refresh; same-object pack changes require explicit refresh. Never implicitly fallback to frozen if a live lookup fails; choose frozen explicitly.

| Type | Input | Expected from matching MVE packs |
|---|---|---|
| Species / form | form:reduxpetreon | Rock; 130/65/110/60/95/65; Dry Skin, raw MVE Solid Rock; approved overlay conflicts visible |
| Species / form | alola:toxapex | Merciless/Limber → Poison Point; Regenerator → Hunker Down |
| Move ID | pokemon:662 | Spirit Shackle; Special; 10 PP; MVE approved override |
| Move ID | pokemon:71 | Canonical Absorb reference-only; 15 PP; no complete executable definition |
| Ability name / alias | Accelerate | Alias-review to Speed Boost; no automatic assignment |
| Item ID | item:ability-shield | MVC canonical backport reference |
| Growth curve | form:reduxpetreon | Medium Fast; MVC inherited growth reference |
| Evolution | alola:rowlet | Dartrix/alola:dartrix; Lv. 17 method text |
| Learnset | form:reduxchandelure | Reference-only; explicit Rising Voltage restriction |

Check that inspecting records or refreshing the provider does not alter your selected disposable save's revision, money, inventory, Pokémon or mechanical binding. Compare the live and frozen source on matching data. Do not intentionally edit/remove production packs. Missing and changed candidates are covered by automated tests. The inspector is not an acquisition, move teaching, or battle controller.

## Existing state controls

| Control | Behavior |
|---|---|
| Import save (JSON) | Validate a compatible export; preserve identity; reject duplicate. |
| Import as new timeline | Independent slot at revision zero; retain Pokémon/trainer identities. |
| Branch save | Copy selected save into a new timeline; no chat reassociation. |
| Associate current chat | Explicit mapping by chat ID in existing account repository. |
| Load current chat save | Select associated save, or clear selection if none. |
| Recover latest backup | Restore previous state as a new revision; three rotating backups. |
| Delete selected save | Requires typing DELETE; removes slot, backups and chat associations. Export first. |

The host must provide `SillyTavern.getContext().accountStorage`, Web Locks, Web Crypto and structured cloning. HTTPS or localhost required. No npm install or build step for the extension. Manual cross-device transfer via export/import remains supported by the inherited implementation, D has not been live-tested; broader desktop/mobile tests remain for F.

## Current boundaries

- Unchanged `mvc.repository.v1`, `mvc.save/1`, `mvc.export/1`, `mvc.snapshot/1` and chat mappings. No automatic mechanics rebind, save migration, historical bundle archive or gameplay state mutation from provider refresh.
- The connection manager checks contract and structure, clones candidates and computes full legacy fingerprints. C resolves references; D validates and reports structured diagnostics, compares versions and data. Provider v1 lacks full dependency negotiation; migration and historical bundles remain E. A different fingerprint can reflect metadata, not necessarily balance.
- Asynchronous provider deadline is five seconds; synchronous host code cannot be interrupted. Late asynchronous answers are ignored. Provider v1 gives only aggregate missing-packs error. Do not infer specific pack readiness or installed extension version.
- Economy is still the frozen MVC economy, not a live MVE input. Petreon overlay, Chandelure Ghostlight, growth references, PP, economy and additive Offense Rule unchanged. No full battle engine, automatic campaign actions, or authority for the narrative layer to mutate state.
- Local AccountStorage readback is not server durability or cross-device protection. Use one device/tab at a time. Preserve external backups. Import trusted JSON only.
- Testing: 57 inherited + 15 connection + 21 resolution + 20 diagnostic checks (113 total). B/C mobile observed; D mobile and desktop live testing pending.

## Credits

Mega-Verse Project • MVC and MVE. Momentum Companion by Deiomo and Momentum RPG design by Hans Fajardo are acknowledged as references, along with Writer's Block Unlimited 5 and VOHAD Companion / Voyage of Hopes and Dreams. No Momentum source is bundled. Preserve applicable attribution and MIT notices if adapting licensed code. Pokémon and Pokémon Showdown belong to their respective rights holders. Keep this build private pending redistribution review.

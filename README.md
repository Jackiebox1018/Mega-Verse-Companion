# Mega-Verse Companion 0.3.0-F — Live Integration Verification (Preview)

Private development checkpoint • December 26, 2026

F adds a **development-only isolated live integration test** for the controlled migration and recovery systems to the mobile-verified B/C/D connection and inspector. It resolves stable IDs from an isolated candidate and existing compatibility inputs. Refreshing even a matching live candidate never changes gameplay mechanics; E adopts changed candidates only through explicit per-save migration. Existing saves and new saves remain on the default frozen mechanics unless explicitly migrated. Once migrated, each save retains its own binding. Keep the provider-enabled MVE 0.9.6 source from the successful B test; no further MVE update needed.

## Install for a disposable test

1. Export important timelines using the existing MVC **Export save** control; keep backups elsewhere. Back up the existing extension directory or private GitHub repository revision. Use one tab and one device at a time. Ideally test on a disposable account or timeline.
2. Extract the Test-Extension ZIP. Its root contains `manifest.json`, `index.js`, `core/` and `data/`. Replace the contents of the **same** installed MVC directory beneath `public/scripts/extensions/third-party/` (or upload to the root of the existing private MVC GitHub repository and update through your usual ST extension workflow). Retain the original folder name; no second MVC instance. Do not upload the entire development ZIP or change MVE.
3. Reload SillyTavern or reopen TauriTavern. Locate **Mega-Verse Companion 0.3.0-F — Live MVE Integration (preview)** in Extensions. Its panel continues to use the original account storage and explicit save selection.
4. Locate **MVE connection (read-only)** near the bottom. It checks automatically after mounting, waiting up to about 1.2 seconds for an absent provider. Press **Refresh MVE connection** to recheck any time, especially after importing MVE packs. The displayed status is the last observation, not continuous monitoring.
5. If your imported MVE data are exactly the frozen 0.9.6 set, expect **MVE — connected**, Provider contract 1, Alola 0.6 RC1, Abilities 0.6.1, Moves 0.7.8, 814 forms/436 abilities/58 moves, and **Live data matches the frozen gameplay binding**. Both displayed binding hashes must equal `490c1c1e37f8fc386c48594e719ec68ca1e777b867efa9a29c5a6bc185bdaabc`. Economy remains pinned to `072ac2af179bf534a3adb7d5dabebc9a83289b7e64c1f99827e1556a384a7c0d`; v1 does not supply a live economy. Installed extension version cannot be inferred from provider contract 1.
6. If **not detected**, check whether MVE is installed/enabled and initialized; absence of the global does not prove it is uninstalled. If **missing packs**, check MVE's Alola, Ability and Move import controls. v1 does not identify which one is missing. If **different live data detected**, do not replace packs or attempt a migration; capture the status and hashes. Refreshing never changes any save binding.
7. Select a disposable save, or create one, enable development mode, grant Petreon and finish setup. Note save revision, trainer money, inventory and party. Refresh the MVE connection again and verify the displayed state remains unchanged. For a transfer test, export the save and compare the save payload/checksum before and after refresh. Never remove production packs just to simulate failure; automated tests already cover the missing-pack/provider cases.
8. Report Windows desktop and/or iOS TauriTavern status, observed hashes, unchanged revision and any errors separately. B/C/D iOS connection, lookups and diagnostic report export were verified by creator-provided observations. E matching-data no-op was observed on iOS. F live changed-data/host verification is pending; F panel tests use a simulated host.

Restore an older installation only using default-bound saves or pre-test default-bound export backups. Older MVC releases cannot read migrated bindings. Save schemas are unchanged; explicit gameplay actions, new saves and branches on this build stamp writer version 0.3.0-F, while imports and connection refresh preserve existing writer version and revisions. The original 0.2.0 core validates mechanics rather than enforcing an exact writer-version string; rollback is not automatic.

## Test the F integration scenario (unchanged production packs)

Back up important campaign saves before installation. Use one device/tab at a time. Do not edit MVE packs or migrate a player save for this test.

1. Refresh MVE; confirm exact-match live connection. Scroll to **F — Isolated integration test**. No campaign save selection required.
2. **Start isolated integration test** — type RUN TEST to authorize the marked synthetic fixture only. Wait until phase awaiting-reload. Expect test HP 155 → 140 (new max 145); PP 16 → 6 (new max 8).
3. **Export isolated test save (JSON)** — keep mvc-integration-test-save.json. Fully close and reopen the host.
4. **Verify integration test after reload** — phase reloaded. Historical test snapshot and backup read back.
5. **Import isolated test export (JSON)** — select the marked F test export, either this run's file or the export from another F run. Phase imported.
6. **Recover isolated test backup** — type RECOVER TEST; phase complete, original HP 155, PP 16 and default binding restored.
7. **Clean isolated integration test data** — type CLEAN TEST; phase cleaned. Only the isolated test key is written; retain compact receipt. **Export integration test report (JSON)** and send mvc-integration-report.json (19 expected recorded check groups after cleanup).

Test harness is preview-only; separate from all campaign save controls. Marked synthetic fixture is prohibited in normal campaign import/migration. It uses the actual host accountStorage adapter and historical bundle persistence, not a modified live MVE pack. A roughly 1.25 MB snapshot plus repository records is stored once until cleanup; report measures real test storage size. Host readback on restart is distinct from server durability or automatic sync. If quota/write errors occur, stop and inspect; cleanup only recognizes the dedicated test key. For optional manual cross-device transfer, complete/clean mobile test, then perform Windows start/reload and choose its marked mobile test export at import. Identify host/OS when reporting. Do not edit production MVE data.

Normal E migration remains available for approved live updates; exact matching candidate preview still returns identical without a write. Prior-version writers cannot read a migrated nondefault binding.

## Test the mechanical reference inspector

Below MVE connection, choose **Live MVE candidate (last refresh)**, **Default frozen references**, or **Selected save binding**, then reference type, enter the exact identifier and press **Inspect mechanical reference**. Outputs are read-only JSON. The live candidate is invalidated on provider replacement or refresh; same-object pack changes require explicit refresh. Never implicitly fallback to frozen if a live lookup fails; choose frozen explicitly.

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

The host must provide `SillyTavern.getContext().accountStorage`, Web Locks, Web Crypto and structured cloning. HTTPS or localhost required. No npm install or build step for the extension. Manual cross-device transfer via export/import remains supported by the inherited implementation, F actual host changed-data testing remains pending.

## Current boundaries

- Unchanged `mvc.repository.v1`, `mvc.save/1`, `mvc.export/1`, `mvc.snapshot/1` and chat mappings. No automatic mechanics rebind or state mutation from provider refresh. Explicit per-save migration and historical bundles supported. F test storage is separate.
- The connection manager checks contract and structure, clones candidates and computes full legacy fingerprints. C resolves references; D validates and reports structured diagnostics, compares versions and data. Provider v1 lacks full dependency negotiation; E requires explicit target validation, per-save preview, choices and confirmation. A different fingerprint can reflect metadata, not necessarily balance.
- Asynchronous provider deadline is five seconds; synchronous host code cannot be interrupted. Late asynchronous answers are ignored. Provider v1 gives only aggregate missing-packs error. Do not infer specific pack readiness or installed extension version.
- Economy is still the frozen MVC economy, not a live MVE input. Petreon overlay, Chandelure Ghostlight, growth references, PP, economy and additive Offense Rule unchanged. No full battle engine, automatic campaign actions, or authority for the narrative layer to mutate state.
- Local AccountStorage readback is not server durability or cross-device protection. Use one device/tab at a time. Preserve external backups. Import trusted JSON only.
- Testing: 57 inherited + 15 connection + 21 resolution + 20 diagnostic + 16 migration + 5 integration checks (134 total). B/C/D and E identical preview observed on iOS; F actual changed-data testing pending.

## Credits

Mega-Verse Project • MVC and MVE. Momentum Companion by Deiomo and Momentum RPG design by Hans Fajardo are acknowledged as references, along with Writer's Block Unlimited 5 and VOHAD Companion / Voyage of Hopes and Dreams. No Momentum source is bundled. Preserve applicable attribution and MIT notices if adapting licensed code. Pokémon and Pokémon Showdown belong to their respective rights holders. Keep this build private pending redistribution review.

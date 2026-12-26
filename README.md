# Mega-Verse Companion 0.3.0-E — Controlled Save Migration (Preview)

Private development checkpoint • December 26, 2026

E adds **controlled per-save mechanical migration**, explicit preview and confirmation, historical snapshot bundles, and recovery to the mobile-verified B/C/D connection and inspector. It resolves stable IDs from an isolated candidate and existing compatibility inputs. Refreshing even a matching live candidate never changes gameplay mechanics; E adopts changed candidates only through explicit per-save migration. Existing saves and new saves remain on the default frozen mechanics unless explicitly migrated. Once migrated, each save retains its own binding. Keep the provider-enabled MVE 0.9.6 source from the successful B test; no further MVE update needed.

## Install for a disposable test

1. Export important timelines using the existing MVC **Export save** control; keep backups elsewhere. Back up the existing extension directory or private GitHub repository revision. Use one tab and one device at a time. Ideally test on a disposable account or timeline.
2. Extract the Test-Extension ZIP. Its root contains `manifest.json`, `index.js`, `core/` and `data/`. Replace the contents of the **same** installed MVC directory beneath `public/scripts/extensions/third-party/` (or upload to the root of the existing private MVC GitHub repository and update through your usual ST extension workflow). Retain the original folder name; no second MVC instance. Do not upload the entire development ZIP or change MVE.
3. Reload SillyTavern or reopen TauriTavern. Locate **Mega-Verse Companion 0.3.0-E — Live MVE Integration (preview)** in Extensions. Its panel continues to use the original account storage and explicit save selection.
4. Locate **MVE connection (read-only)** near the bottom. It checks automatically after mounting, waiting up to about 1.2 seconds for an absent provider. Press **Refresh MVE connection** to recheck any time, especially after importing MVE packs. The displayed status is the last observation, not continuous monitoring.
5. If your imported MVE data are exactly the frozen 0.9.6 set, expect **MVE — connected**, Provider contract 1, Alola 0.6 RC1, Abilities 0.6.1, Moves 0.7.8, 814 forms/436 abilities/58 moves, and **Live data matches the frozen gameplay binding**. Both displayed binding hashes must equal `490c1c1e37f8fc386c48594e719ec68ca1e777b867efa9a29c5a6bc185bdaabc`. Economy remains pinned to `072ac2af179bf534a3adb7d5dabebc9a83289b7e64c1f99827e1556a384a7c0d`; v1 does not supply a live economy. Installed extension version cannot be inferred from provider contract 1.
6. If **not detected**, check whether MVE is installed/enabled and initialized; absence of the global does not prove it is uninstalled. If **missing packs**, check MVE's Alola, Ability and Move import controls. v1 does not identify which one is missing. If **different live data detected**, do not replace packs or attempt a migration; capture the status and hashes. Refreshing never changes any save binding.
7. Select a disposable save, or create one, enable development mode, grant Petreon and finish setup. Note save revision, trainer money, inventory and party. Refresh the MVE connection again and verify the displayed state remains unchanged. For a transfer test, export the save and compare the save payload/checksum before and after refresh. Never remove production packs just to simulate failure; automated tests already cover the missing-pack/provider cases.
8. Report Windows desktop and/or iOS TauriTavern status, observed hashes, unchanged revision and any errors separately. B/C/D iOS connection, lookups and diagnostic report export were verified by creator-provided observations. E live verification is **pending**; E panel tests use a simulated host.

Restore an older installation only using default-bound saves or pre-test default-bound export backups. Older MVC releases cannot read migrated bindings. Save schemas are unchanged; explicit gameplay actions, new saves and branches on this build stamp writer version 0.3.0-E, while imports and connection refresh preserve existing writer version and revisions. The original 0.2.0 core validates mechanics rather than enforcing an exact writer-version string; rollback is not automatic.

## Test the E migration gate (unchanged production packs)

1. Export your existing default-bound save as a safety backup before installing E. Use a disposable branch for testing. Do not deliberately edit production MVE packs.
2. Refresh MVE and confirm **Mechanical database diagnostics** reports candidate inspectable, comparison identical, and 0 fatal / 11 restrictions / 2 warnings / 4 notices. These are the already verified D results.
3. Select your existing test save or disposable branch. Under **Selected save migration**, verify **Selected save binding: default frozen** and matching hash. Leave the optional choices JSON as `{}`.
4. Press **Preview save migration**. Expect **Identical binding. No migration or backup necessary.** Report status `identical`; sourceBinding and targetBinding equal. **Confirm authorized migration** must remain disabled.
5. Refresh and reselect the same save. Verify its revision, Pokémon IDs, HP/PP, party, inventory and money remain exactly unchanged. Try **Selected save binding** in the mechanical inspector; it resolves the save's committed references even when the live candidate is unavailable.
6. If you later have an approved changed MVE candidate, use only a disposable timeline: preview, read every impact/requirement/blocker, and enter explicit JSON choices using the reported exact keys. Preview again; no defaults. If status ready, export the original save first, review the preview, then type MIGRATE when prompted. Verify the new binding/revision, other timelines unchanged, portable export and Recover latest backup. Do not commit a changed candidate solely to finish the E test. Actual changed-data storage verification is planned for F.

Migration reports are local and can contain instance IDs. No personal save information is packaged. E stores compressed ZIP downloads but the runtime archive uses full snapshots, roughly 1–2 MB per nondefault binding. Quotas are not yet verified on desktop/mobile. Use one device/tab, export backups, and inspect after a failed or ambiguous write. Older MVC releases reject migrated bindings.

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

The host must provide `SillyTavern.getContext().accountStorage`, Web Locks, Web Crypto and structured cloning. HTTPS or localhost required. No npm install or build step for the extension. Manual cross-device transfer via export/import remains supported by the inherited implementation, E has not been live-tested; broader desktop/mobile tests remain for F.

## Current boundaries

- Unchanged `mvc.repository.v1`, `mvc.save/1`, `mvc.export/1`, `mvc.snapshot/1` and chat mappings. No automatic mechanics rebind or state mutation from provider refresh. Explicit per-save migration and historical bundles now supported.
- The connection manager checks contract and structure, clones candidates and computes full legacy fingerprints. C resolves references; D validates and reports structured diagnostics, compares versions and data. Provider v1 lacks full dependency negotiation; E requires explicit target validation, per-save preview, choices and confirmation. A different fingerprint can reflect metadata, not necessarily balance.
- Asynchronous provider deadline is five seconds; synchronous host code cannot be interrupted. Late asynchronous answers are ignored. Provider v1 gives only aggregate missing-packs error. Do not infer specific pack readiness or installed extension version.
- Economy is still the frozen MVC economy, not a live MVE input. Petreon overlay, Chandelure Ghostlight, growth references, PP, economy and additive Offense Rule unchanged. No full battle engine, automatic campaign actions, or authority for the narrative layer to mutate state.
- Local AccountStorage readback is not server durability or cross-device protection. Use one device/tab at a time. Preserve external backups. Import trusted JSON only.
- Testing: 57 inherited + 15 connection + 21 resolution + 20 diagnostic + 16 migration checks (129 total). B/C/D mobile observed; E mobile and desktop live testing pending.

## Credits

Mega-Verse Project • MVC and MVE. Momentum Companion by Deiomo and Momentum RPG design by Hans Fajardo are acknowledged as references, along with Writer's Block Unlimited 5 and VOHAD Companion / Voyage of Hopes and Dreams. No Momentum source is bundled. Preserve applicable attribution and MIT notices if adapting licensed code. Pokémon and Pokémon Showdown belong to their respective rights holders. Keep this build private pending redistribution review.

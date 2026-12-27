# MVC 0.5.0-B2 — Runtime Pokémon projection test (PRIVATE DEVELOPMENT)

B2 introduces the simulator's read-only approved stat/type/form and ability-slot projection. It does not authorize extra playable battles or activate any new abilities/passives. The B1 main campaign integration test and its frozen Worker remain unchanged.

## Safe upgrade

1. Ensure no active B1 disposable battle remains; finish or explicitly discard and clean any old test first. Export important saves. Use one device/tab.
2. Replace the existing main MVC extension's files with the root of the B2 Test-Extension ZIP. Do not install alongside B1. Keep MVE and its existing approved database packs. The new projection-worker.js must be beside battle-worker.js and index.js.
3. Fully restart SillyTavern/TauriTavern. Verify **Mega-Verse Companion 0.5.0-B2 — Worker runtime 0.4.0-rc.1**. The unchanged disposable campaign panel still identifies B1, deliberately.

## New B2 live test (no campaign battle necessary)

1. Scroll to **MVC 0.5.0-B2 — Runtime Pokémon projection test**.
2. Press **Run B2 Pokémon projection test**. No save selection or new test timeline is necessary. The diagnostic verifies the exact local Worker and constructs one unstarted side with approved frozen forms in a local simulator Dex.
3. Expect **PASS — 12 forms, 26 cases, 29 verified engine readbacks**. Native controls and fingerprints match. The text rows show actual simulator stats and typing, main-slot selection and passive metadata. No effect executed and no save changed.
4. Press **Export B2 projection report (JSON)** and send the JSON. Optionally repeat the test; the projection is deterministic and starts a fresh Worker each time.
5. If unavailable/stopped, screenshot the status and stop. Check that both Worker files were installed. No repository editing or actual campaign testing needed.

Petreon is Rock, 130/65/110/60/95/65; level 50 projection 205/85/130/80/115/85. The three selected main options keep Dry Skin metadata. Redux Chandelure keeps Ghostlight. Toxapex selects Poison Point or Hunker Down based on the assigned main. Mega Golisopod is simply constructed in its described form; it did not Mega Evolve. All type effectiveness values are intrinsic typing without ability effects. Protect included only as a construction placeholder, not a movepool assertion. Real campaigns remain ineligible for combat. No account state mutation or temporary effect can be committed from the projection Worker.

Development verification used separate actual simulator Worker threads and simulated host code; no fresh actual B2 iOS or Windows accepted yet. Preserve attribution/notices. Private testing only.

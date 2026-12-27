# MVC 0.5.0-C1 — Independent ability/passive dispatch test (PRIVATE DEVELOPMENT)

C1 adds a separate controlled dual-slot diagnostic Worker. It runs actual Gen VII simulator turns and instrumented callbacks, not a production or campaign battle. Neither original registry ability handlers nor extra Pokémon are newly authorized. The B1 campaign panel and B2 projection panel/Workers are retained unchanged.

## Upgrade

1. Finish/explicitly discard and clean any previous disposable campaign on its originating version. Export important saves. One device/tab; no duplicate MVC installations.
2. Replace main MVC extension folder contents with this Test-Extension ZIP root (all three Worker files beside index.js). Keep MVE and approved data as installed.
3. Fully restart TauriTavern/SillyTavern. Main header **Mega-Verse Companion 0.5.0-C1 — Worker runtime 0.4.0-rc.1**. B1 and B2 panel labels remain their own identities by design.

## New C1 test

1. Scroll to **MVC 0.5.0-C1 — Independent ability/passive dispatch test**.
2. Press **Run C1 dual-slot dispatch test**. No save selection or disposable timelines needed. The fixed fixture exercises real simulator switch-in, two-hit action, switch out, reentry, faint and forced replacement. All actions are predeclared test inputs only.
3. Expected: **PASS — 71 slot activations, 8 deterministic checkpoints; native parity and replay exact. No saves changed.**
4. Press **Export C1 dual-slot report (JSON)** and send the JSON. The exact deterministic report verification also tests source/target attribution, main-before-passive, separate state and once-per-battle counters, duplicate rejection, relay/blocking, native cross-owner tie RNG and native single-slot parity.
5. If STOPPED, screenshot error and stop. Reinstall the complete root contents if Worker asset missing or SHA mismatch. No campaign editing needed.

The 71 callbacks include diagnostic-only real simulator lifecycle/move/hit events and explicit test relay/ordering events (38 main, 33 passive); they do not imply 71 implemented registry abilities. No actual MVE custom ability execution, Skill Swap, Trace, Role Play, Gastro Acid, Neutralizing Gas, Mold Breaker/passive bypass, Ability Shield or Offense Rule implementation yet. Unequal simultaneous priorities held for creator clarification. No new production execution or persistence. Keep third-party notices; private testing only.

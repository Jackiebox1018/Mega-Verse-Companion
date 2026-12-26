# MVC 0.4.0-B — Isolated browser simulator lab (private development)

This is a separate test extension, **not** an upgrade or replacement for MVC 0.3.0 Stable. No MVE modification is required. It does not use AccountStorage, read a campaign save, call MVE, or execute player choices. Every action is part of a fixed synthetic test scenario. Nothing in the test can be committed to a campaign.

## Install and test
1. Keep MVC 0.3.0 and MVE installed exactly as they are.
2. Extract this archive to a new extension folder (e.g. MVC-Battle-Lab). The manifest.json, index.js and dist folder must be at the extension root. For TauriTavern, use the same private extension repository installation method used for MVC, but a **separate** repository/folder. Do not replace your Stable MVC extension. No npm or server is required on your phone.
3. Reload SillyTavern or fully close/reopen TauriTavern. Open Extensions and find **MVC 0.4.0-B — Isolated battle lab**.
4. Tap **Run isolated simulator test**. Keep the app in the foreground; each Worker has a 45-second timeout. Ten checks should report PASS. Expand Test details for the exact results and times.
5. Tap **Export battle lab report (JSON)** and send the small report; a screenshot of the PASS or FAIL status is helpful too. If an error occurs, send the actual error and report rather than repeatedly reinstalling.
6. Tap Run again and optionally Cancel, then run to completion again. Foreground cancellation or a full app close must not change gameplay state. The report lives only in memory, so export first. Remove the separate lab when done.

What the lab compares:
- Fixed 7th-generation Litten vs Popplio singles fixture with no passive slots assigned, preexisting HP loss, remaining move PP and one preexisting burn. Exact normalized private engine state after each turn is compared with the separately generated upstream Node reference.
- Stock Vikavolt stats, approved MVE stat override, synthetic alternate stat binding, and a fresh stock worker after the overrides.
- Synthetic ability callback and synthetic move execution. These are **not** approved campaign mechanics or comprehensive passive dispatch.
- Strict rejection of unsupported message and an illegal simulator choice.

The test uses @pkmn/sim 0.11.3 with a fixed upstream pokemon-showdown 0.11.11 comparison. The prior Windows Foundation dependency's version is pending confirmation. The browser build is local, bundled for Safari 16 and Chromium 105 or later syntax targets; that is not a guarantee of host compatibility. Actual iOS resource use, CSP/file access, suspend/resume, and desktop SillyTavern verification remain separate gates. A test-only status injection uses pinned internal simulator methods, not a production status implementation. No claim of full Gen VII coverage, custom move/passive coverage or real save execution.

See THIRD-PARTY-NOTICES.txt for included MIT notices. Pokémon Showdown and the pkmn project retain their attribution. Private development only; no public redistribution has been authorized.

# MVC 0.5.0-C2 — Ability/passive interactions (PRIVATE DEVELOPMENT)

C2 adds a separate finite diagnostic Worker for approved dual-slot interaction rules. Actual native Gen VII fixture moves and selected ability callbacks run; no real player avatar or campaign battle runs. No new campaign ability permissions. Gas is a diagnostic source only, not a new registry ability. B1, B2 and C1 Workers/panels remain unchanged.

## Upgrade
1. Finish or explicitly discard/clean previous disposable campaigns on their originating version. Export important saves. Do not install duplicate MVC copies.
2. Replace the MVC extension folder using the Test-Extension ZIP root. Keep all FOUR Worker files beside index.js. Leave MVE alone.
3. Fully restart TauriTavern/SillyTavern. Header: **Mega-Verse Companion 0.5.0-C2 — Worker runtime 0.4.0-rc.1**.
4. Scroll to **MVC 0.5.0-C2 — Ability and passive interaction test**.
5. Press **Run C2 ability/passive interaction test**. Wait for the fixed 25-battle diagnostic/replay. No save selection required.
6. Expected: **PASS — 25 battle scenarios, 95 assertions, 7 held cases, 125 deterministic checkpoints; native parity and replay exact. No saves changed.**
7. Press **Export C2 interaction report (JSON)** and send the JSON. If STOPPED, screenshot the error and stop. Reinstall the complete ZIP root if Worker missing or SHA mismatch.

Test covers Skill Swap, Role Play, corresponding-slot Trace, Gastro Acid, Gas-source suppression, Ability Shield, eligible Mold Breaker bypass, temporary cleanup, native parity, scope rejection and deterministic replay. The seven held cases are expected rejections, NOT failures. No full Gas registry definition, arbitrary conditional-passive replacement, Offense Rule, full custom ability coverage or persistence changes. Preserve credits/notices; private testing only.

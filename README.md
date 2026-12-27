# MVC 0.5.0-B1 — Execution capability test (PRIVATE DEVELOPMENT)

This checkpoint adds a versioned capability gate and execution fingerprint to the existing fixed disposable campaign battle. **It does not add new Pokémon battle support or any new Mega-Verse mechanics.** The exact 0.4.0 Stable Worker is retained; B1 is a host-only upgrade. Keep MVE and its installed mechanical packs unchanged.

## Upgrade and install (iOS / Windows)

1. On the originating MVC version, finish or explicitly discard any active disposable battle, then clean its disposable campaign. Export important saves first. Use one device and tab at a time; do not downgrade with a lease active.
2. Replace the files in the existing main MVC extension folder with the root contents of the B1 Test-Extension ZIP (manifest.json, index.js, battle-worker.js, core/, data/, notices, etc.). Do not install another main MVC alongside it. No Battle Lab needed.
3. Fully close/reopen the host. The main panel should identify **Mega-Verse Companion 0.5.0-B1 — Worker runtime 0.4.0-rc.1**, and the new **MVC 0.5.0-B1 — Execution capability test** panel. Save key and schemas are unchanged. Existing committed saves do not need migration just because of this upgrade.
4. If any older interrupted lease remains, B1 must refuse to resume/commit it. Use explicit disposable-only discard if safe; otherwise export a report and stop. Never manually edit the repository or lease to make it compatible. Never use an actual campaign save for battle testing.

## Live acceptance test

1. **Prepare disposable campaign**, confirm. Two test slots appear. Two Litten have 1/120 and 120/120 HP, Scratch 28 PP each; existing real campaign slots/chat mappings must be unchanged.
2. **Start disposable campaign battle**, confirm. Expected verified Worker, acquired lease, and five successful automatic write-denial probes. The report's hostBuild is 0.5.0-b.1; its build remains 0.4.0-rc.1. In the active lease, runtime.executionBinding has hostBuild 0.5.0-b.1, schema mvc.execution.binding/1, catalogDigest and 23 handler records.
3. Choose **Lead: Litten (slot 1)**. Optionally use **Verify stale choice rejection** and **Refresh MVE connection**. Choose **Scratch (28 PP)**. First Litten faints; forced switch requested. No committed save change (revision 0).
4. Fully close/reopen the host BEFORE switching. Expect "Interrupted battle lease found", sequence 3. **Select disposable battle save**, then **Resume interrupted battle**, confirm. Expect PASS reconstructed sequence 3. Export report if practical; the execution binding must remain identical.
5. Choose **Switch: Litten (slot 2)**, **Scratch (28 PP)**, **Scratch (27 PP)**. Terminal victory; save remains revision 0 until confirmation. Optional second full reload/resume should reconstruct sequence 6.
6. **Confirm disposable battle result**, confirm. Expect revision 1, one backup, no lease, independent revision 0. First Litten HP 0/120, Scratch 27/35; second 10/120, Scratch 26/35. Duplicate commit rejection should pass. Report receipt.runtime.executionBinding must match the starting binding.
7. Fully close/reopen. **Verify committed result after reload**; then **Select disposable battle save**, **Recover original disposable backup**, confirm. Expect revision 2; original HP 1/120 and 120/120 and both Scratch 28 PP; two backups. Independent timeline unchanged.
8. **Clean disposable campaign**, confirm. Only the registered disposable saves, backup/receipt and synthetic chat association are removed. Export the B1 campaign report immediately **after cleanup** before another reload. cleanup.repositoryReadbackVerified and cleanup.otherCampaignSlotsAndChatsUnchanged should both be true. Send this report and any relevant screenshots back for approval.

No production save may acquire the fixture battle. If Stopped/Unavailable, report the error and stop, rather than repeatedly confirming. An interrupted pending action may be replayed only after acknowledged hashes match; failures retain the lease and do not commit results. B1's new binding is enforced by the local controller policy; the Worker still validates the frozen 0.4.0 contract independently. Do not use B1 to test custom stats/typing, passive interactions, custom moves, items, weather, terrain or healing — those are not newly authorized in B1.

Automated tests passed against the compiled host and actual frozen Worker in a simulated Node host. New live iOS/Windows acceptance remains pending. Keep third-party attribution and notices; private testing only.

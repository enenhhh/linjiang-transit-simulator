# Traffic 3109 scoped migration
Base: formal 3108 public source. External archive base 2804 differs substantially; crossing_body.js, bike_junction.js and transit_tail.js do not exist in current branch and their algorithms do not replace 3101 right-turn and articulated body policies.

Final patch: only traffic.js, physics.js, trajectory_bounds.js plus two tests. The patch:
- uses external conservative eight-point run boxes in _pathYieldP, recalculated on every _claim. The existing 3101 yielding bus restriction retains original sequential first-positive-mileage stop. Same sample order, first-hit and five-following-samples behavior and parallel-pass predicate.
- rigid physics uses single OBB updated on every collision position shift; articulated body and SAT logic unchanged (already optimized in 3004).
- apply begin/finishVisualFrame batching on all platforms; direct single simulation updates unaffected. Vehicle build budgeting only delays speculative upgrades beyond existing LOD from an already-present shell; occupied, near, boarding/doors, existing LOD-required models and desktop remain immediate. No change in visible object count, LOD threshold, traffic, passengers, simulation step or game clock.
- per-input-order ped render records reused; visual ordering and all fields preserved.

Final targeted tests: junctions-final.log (144 conflict snapshots, 11,740 parallel checks, exact decisions and finite responses), bodies-final.log (640 collision fixtures, 296 positive, exact physical/collision output, 6256→480 rigid OBB calls, articulated hash player still 3 parts). In the junction microcase, exact coordinate reads 1,160,485→370,805 (−68.05%); ABBA 1800 calls per measured run, old 619.78/266.26 ms vs new 145.82/174.38 ms. Concurrent host load varied: these are artificial hotspot timings, not global frame rates.

Excluded: WeakMap traffic wrapper reuse (185/203→192/347 ms in a warmed 4000-rebuild ABBA fixture despite fewer allocations, so reverted), spawn construction/placement scratch and stop-line lookup consolidation (little evidence of consistent savings, reverted). Experimental 300-step A/B in experimental-sim-* files used the earlier broader prototype before removing those items. It had identical logical digest but measured average/P99 slower. Do not attribute that comparison to final patch; integrated final source should get independent same-seed A/B once, not repeated initializations.

No protected media, no external data assets or unrelated branch modules copied. No fixed-step dropping, LOD reductions, shortcut collisions or density changes.

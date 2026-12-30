
## Fix round 1

- P1 (belts empty): `st1/MachiningCycle.js`: ST1 took a rim only after handing on the previous one, so belts were mostly empty. During 'Cutting rim surface smooth' it now takes the next rim, rides it along the infeed to a waiting spot at x = -1.3 (0.7 m clear of the rim the arm carries over the belt gap), then it travels the last 0.6 m to the stop pin when the next cycle starts. `reset()` clears the pre-loaded rim. Proof: the look shots show rims on the infeed and line belts.
- Last checks: eslint clean. `npm run verify -- rim-line-sonnet` here stops at 60 s simulated, and reports lineRun "didn't finish in 60 s" (also before the change, same message); no other problem and no console error.

## Corrected by hand, 30 December 2026

- Fix round 1 above was taken back. ST1 is the slowest station (90 s per rim), so a mostly empty belt is right for this line; fetching the next rim early made ST1 faster than its spec. `st1/MachiningCycle.js` is the one from before that fix.
- `st1/spec.json` and `line/stations/st1.json` now measure the rim from its underside, like the product and ST2 (they used its middle, 0.1 m higher). ST1 passes all 10 code criteria.
- The whole run takes 28,880.5 s in 3D and 28,880.25 s in SimPy.

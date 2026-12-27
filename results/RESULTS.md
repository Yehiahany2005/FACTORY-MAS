# Results

Written by `npm run results-table` from the files named in the last column. Don't edit it by hand.
Gains are against the same line as it is, on the same shifts; "not clear" means the 95 % range holds zero.
Prices are assumptions without a source, and no result of one mode is compared with another's.

## Core accuracy

Not measured yet.

## Against textbook laws

Again: `npm run trial -- --check results/<file>` gives the same numbers again.

| Line | What | Measure | Result | 95 % range | Unit | Equipment (EUR) | Source | Seeds | Run length | File |
|---|---|---|---|---|---|---|---|---|---|---|
| Wooden dining table line | As built | Units in the line: Little's law → simulated | 7.48 → 7.53 (+0.74 %) | – | units | – | generated | 1–30 | 30 × 450 min | trials/2026-12-27-dining-table-line-sonnet-as-built.json |
| Wooden dining table line | As built | Good units: most the slowest station allows → simulated | 436 → 420 (96.2 %) | – | units a shift | – | generated | 1–30 | 30 × 450 min | trials/2026-12-27-dining-table-line-sonnet-as-built.json |
| Bluetooth speaker assembly line | As built | Units in the line: Little's law → simulated | 45.4 → 46.7 (+2.91 %) | – | units | – | generated | 1–30 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-line-opus-as-built.json |
| Bluetooth speaker assembly line | As built | Good units: most the slowest station allows → simulated | 873 → 802 (91.8 %) | – | units a shift | – | generated | 1–30 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-line-opus-as-built.json |
| Wooden toy car line | As built | Units in the line: Little's law → simulated | 45.2 → 45.8 (+1.31 %) | – | units | – | generated | 1–30 | 30 × 450 min | trials/2026-12-27-toy-car-line-sonnet-as-built.json |
| Wooden toy car line | As built | Good units: most the slowest station allows → simulated | 1710 → 1666 (97.4 %) | – | units a shift | – | generated | 1–30 | 30 × 450 min | trials/2026-12-27-toy-car-line-sonnet-as-built.json |

## Changes to a line

Again: `npm run trace -- <line> --change <change>`; the page beside each file (.md) has every station and range.

| Line | What | Measure | Result | 95 % range | Unit | Equipment (EUR) | Source | Seeds | Run length | File |
|---|---|---|---|---|---|---|---|---|---|---|
| Wooden dining table line | As built | Mismatches between documents, SimPy and 3D | 0 of 48 | – | – | – | generated | – | one run | trace/2026-12-27-dining-table-line-sonnet.json |
| Wooden dining table line | As built | Wrong link planted first | refused | – | – | – | generated | – | one run | trace/2026-12-27-dining-table-line-sonnet.json |
| Bluetooth speaker assembly line | As built | Mismatches between documents, SimPy and 3D | 0 of 48 | – | – | – | generated | – | one run | trace/2026-12-27-bluetooth-speaker-line-opus.json |
| Bluetooth speaker assembly line | As built | Wrong link planted first | refused | – | – | – | generated | – | one run | trace/2026-12-27-bluetooth-speaker-line-opus.json |
| Wooden toy car line | As built | Mismatches between documents, SimPy and 3D | 0 of 48 | – | – | – | generated | – | one run | trace/2026-12-27-toy-car-line-sonnet.json |
| Wooden toy car line | As built | Wrong link planted first | refused | – | – | – | generated | – | one run | trace/2026-12-27-toy-car-line-sonnet.json |
| Wooden toy car line | Belt ST1 → ST2: 23 → 1 place | Mismatches between documents, SimPy and 3D | 0 of 48 | – | – | – | generated | – | one run | trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-1.json |
| Wooden toy car line | Belt ST1 → ST2: 23 → 1 place | Wrong link planted first | refused | – | – | – | generated | – | one run | trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-1.json |
| Wooden toy car line | Belt ST1 → ST2: 23 → 1 place | Good units a shift | 1666 → 685 | -989 to -973 | units | – | generated | 1–30 | 30 shifts | trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-1.json |
| Wooden toy car line | Belt ST1 → ST2: 23 → 1 place | Lead time | 742 → 145 | -601 to -593 | s | – | generated | 1–30 | 30 shifts | trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-1.json |
| Wooden toy car line | Belt ST1 → ST2: 23 → 1 place | Contribution a shift | 8155 → 3354 | -4843 to -4758 | money | – | generated | 1–30 | 30 shifts | trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-1.json |
| Wooden toy car line | ST3 Check wheels taken out | Mismatches between documents, SimPy and 3D | 0 of 34 | – | – | – | generated | – | one run | trace/2026-12-27-toy-car-line-sonnet-st3-remove.json |
| Wooden toy car line | ST3 Check wheels taken out | Wrong link planted first | refused | – | – | – | generated | – | one run | trace/2026-12-27-toy-car-line-sonnet-st3-remove.json |
| Wooden toy car line | ST3 Check wheels taken out | Good units a shift | 1666 → 2210 | +534 to +553 | units | – | generated | 1–30 | 30 shifts | trace/2026-12-27-toy-car-line-sonnet-st3-remove.json |
| Wooden toy car line | ST3 Check wheels taken out | Lead time | 742 → 75.8 | -670 to -662 | s | – | generated | 1–30 | 30 shifts | trace/2026-12-27-toy-car-line-sonnet-st3-remove.json |
| Wooden toy car line | ST3 Check wheels taken out | Contribution a shift | 8155 → 11048 | +2842 to +2944 | money | – | generated | 1–30 | 30 shifts | trace/2026-12-27-toy-car-line-sonnet-st3-remove.json |
| Wooden toy car line | Belt ST1 → ST2: 23 → 4 places | Mismatches between documents, SimPy and 3D | 0 of 48 | – | – | – | generated | – | one run | trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-4.json |
| Wooden toy car line | Belt ST1 → ST2: 23 → 4 places | Wrong link planted first | refused | – | – | – | generated | – | one run | trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-4.json |
| Wooden toy car line | Belt ST1 → ST2: 23 → 4 places | Good units a shift | 1666 → 1666 (not clear) | -0.1 to +0.03 | units | – | generated | 1–30 | 30 shifts | trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-4.json |
| Wooden toy car line | Belt ST1 → ST2: 23 → 4 places | Lead time | 742 → 455 | -292 to -282 | s | – | generated | 1–30 | 30 shifts | trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-4.json |
| Wooden toy car line | Belt ST1 → ST2: 23 → 4 places | Contribution a shift | 8155 → 8155 (not clear) | -0.51 to +0.17 | money | – | generated | 1–30 | 30 shifts | trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-4.json |

## Continuous improvement

Again: `npm run improve -- <line> --goal <goal>`, or `npm run trial -- --check results/<file>` for the same numbers.

| Line | What | Measure | Result | 95 % range | Unit | Equipment (EUR) | Source | Seeds | Run length | File |
|---|---|---|---|---|---|---|---|---|---|---|
| Bluetooth speaker assembly line | Current, optimized (shortest lead time) | Good units | +13.6 | +10 to +17.2 | units a shift | 1450 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Current, optimized (shortest lead time) | Lead time | -1382 | -1398 to -1367 | s | 1450 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Current, optimized (shortest lead time) | Money after the equipment | +159 | +117 to +201 | EUR a shift | 1450 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Current, optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +160 or +157 | +115 to +202 | EUR a shift | 1450 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Upgraded (shortest lead time) | Good units | +17.2 | +13.9 to +20.6 | units a shift | 1500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Upgraded (shortest lead time) | Lead time | -33.2 | -40.1 to -26.2 | s | 1500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Upgraded (shortest lead time) | Money after the equipment | +201 | +162 to +240 | EUR a shift | 1500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Upgraded (shortest lead time) | The same, equipment 50 % cheaper or dearer | +202 or +199 | +160 to +241 | EUR a shift | 1500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Upgraded and optimized (shortest lead time) | Good units | +18 | +13.6 to +22.4 | units a shift | 2700 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Upgraded and optimized (shortest lead time) | Lead time | -1383 | -1398 to -1367 | s | 2700 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Upgraded and optimized (shortest lead time) | Money after the equipment | +208 | +156 to +260 | EUR a shift | 2700 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Upgraded and optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +211 or +205 | +154 to +262 | EUR a shift | 2700 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-first-c.json |
| Bluetooth speaker assembly line | Current, optimized (shortest lead time) | Good units | +11.1 | +7.52 to +14.7 | units a shift | 1450 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Current, optimized (shortest lead time) | Lead time | -1374 | -1388 to -1361 | s | 1450 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Current, optimized (shortest lead time) | Money after the equipment | +129 | +85.9 to +171 | EUR a shift | 1450 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Current, optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +130 or +127 | +84.5 to +173 | EUR a shift | 1450 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Upgraded (shortest lead time) | Good units | +15.7 | +12.5 to +19 | units a shift | 1500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Upgraded (shortest lead time) | Lead time | -30.2 | -36.9 to -23.5 | s | 1500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Upgraded (shortest lead time) | Money after the equipment | +183 | +145 to +221 | EUR a shift | 1500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Upgraded (shortest lead time) | The same, equipment 50 % cheaper or dearer | +185 or +182 | +143 to +223 | EUR a shift | 1500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Upgraded and optimized (shortest lead time) | Good units | +15.3 | +11 to +19.5 | units a shift | 2700 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Upgraded and optimized (shortest lead time) | Lead time | -1376 | -1389 to -1362 | s | 2700 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Upgraded and optimized (shortest lead time) | Money after the equipment | +175 | +125 to +225 | EUR a shift | 2700 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Bluetooth speaker assembly line | Upgraded and optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +178 or +173 | +123 to +228 | EUR a shift | 2700 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-shortest-lead-time-second.json |
| Wooden toy car line | Current, optimized (shortest lead time) | Good units | +5.17 | +1.19 to +9.14 | units a shift | 1300 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Current, optimized (shortest lead time) | Lead time | -564 | -567 to -561 | s | 1300 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Current, optimized (shortest lead time) | Money after the equipment | +22.8 | +3.14 to +42.5 | EUR a shift | 1300 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Current, optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +24.1 or +21.5 | +1.84 to +43.8 | EUR a shift | 1300 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Upgraded (shortest lead time) | Good units | +183 | +182 to +185 | units a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Upgraded (shortest lead time) | Lead time | -97.3 | -99.7 to -94.8 | s | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Upgraded (shortest lead time) | Money after the equipment | +888 | +879 to +896 | EUR a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Upgraded (shortest lead time) | The same, equipment 50 % cheaper or dearer | +893 or +883 | +874 to +901 | EUR a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Upgraded and optimized (shortest lead time) | Good units | +189 | +185 to +193 | units a shift | 6750 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Upgraded and optimized (shortest lead time) | Lead time | -582 | -585 to -580 | s | 6750 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Upgraded and optimized (shortest lead time) | Money after the equipment | +910 | +890 to +931 | EUR a shift | 6750 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Wooden toy car line | Upgraded and optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +917 or +904 | +883 to +938 | EUR a shift | 6750 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-first-check.json |
| Bluetooth speaker assembly line | Current, optimized (highest throughput) | Good units | +17.2 | +13.9 to +20.6 | units a shift | 500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Current, optimized (highest throughput) | Lead time | -33.2 | -40.1 to -26.2 | s | 500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Current, optimized (highest throughput) | Money after the equipment | +203 | +164 to +242 | EUR a shift | 500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Current, optimized (highest throughput) | The same, equipment 50 % cheaper or dearer | +203 or +202 | +163 to +242 | EUR a shift | 500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Upgraded (highest throughput) | Good units | +17.2 | +13.9 to +20.6 | units a shift | 1500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Upgraded (highest throughput) | Lead time | -33.2 | -40.1 to -26.2 | s | 1500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Upgraded (highest throughput) | Money after the equipment | +201 | +162 to +240 | EUR a shift | 1500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Upgraded (highest throughput) | The same, equipment 50 % cheaper or dearer | +202 or +199 | +160 to +241 | EUR a shift | 1500 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Upgraded and optimized (highest throughput) | Good units | +21.7 | +17.5 to +25.8 | units a shift | 1750 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Upgraded and optimized (highest throughput) | Lead time | -41.2 | -49.5 to -33 | s | 1750 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Upgraded and optimized (highest throughput) | Money after the equipment | +253 | +204 to +302 | EUR a shift | 1750 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Bluetooth speaker assembly line | Upgraded and optimized (highest throughput) | The same, equipment 50 % cheaper or dearer | +254 or +251 | +202 to +303 | EUR a shift | 1750 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-first-c.json |
| Wooden toy car line | Current, optimized (shortest lead time) | Good units | +2.93 (not clear) | -1.46 to +7.32 | units a shift | 1300 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Current, optimized (shortest lead time) | Lead time | -565 | -568 to -561 | s | 1300 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Current, optimized (shortest lead time) | Money after the equipment | +12.1 (not clear) | -9.64 to +33.9 | EUR a shift | 1300 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Current, optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +13.4 or +10.8 (not clear) | -10.9 to +35.2 | EUR a shift | 1300 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Upgraded (shortest lead time) | Good units | +183 | +181 to +184 | units a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Upgraded (shortest lead time) | Lead time | -96.8 | -99.7 to -93.8 | s | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Upgraded (shortest lead time) | Money after the equipment | +885 | +878 to +892 | EUR a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Upgraded (shortest lead time) | The same, equipment 50 % cheaper or dearer | +890 or +880 | +873 to +897 | EUR a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Upgraded and optimized (shortest lead time) | Good units | +186 | +182 to +190 | units a shift | 6750 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Upgraded and optimized (shortest lead time) | Lead time | -583 | -586 to -579 | s | 6750 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Upgraded and optimized (shortest lead time) | Money after the equipment | +898 | +877 to +918 | EUR a shift | 6750 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Wooden toy car line | Upgraded and optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +904 or +891 | +871 to +925 | EUR a shift | 6750 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-shortest-lead-time-second-check.json |
| Bluetooth speaker assembly line | Current, optimized (highest throughput) | Good units | +15.7 | +12.5 to +19 | units a shift | 500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Current, optimized (highest throughput) | Lead time | -30.2 | -36.9 to -23.5 | s | 500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Current, optimized (highest throughput) | Money after the equipment | +185 | +147 to +223 | EUR a shift | 500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Current, optimized (highest throughput) | The same, equipment 50 % cheaper or dearer | +186 or +185 | +146 to +224 | EUR a shift | 500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Upgraded (highest throughput) | Good units | +15.7 | +12.5 to +19 | units a shift | 1500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Upgraded (highest throughput) | Lead time | -30.2 | -36.9 to -23.5 | s | 1500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Upgraded (highest throughput) | Money after the equipment | +183 | +145 to +221 | EUR a shift | 1500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Upgraded (highest throughput) | The same, equipment 50 % cheaper or dearer | +185 or +182 | +143 to +223 | EUR a shift | 1500 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Upgraded and optimized (highest throughput) | Good units | +19.8 | +15.9 to +23.7 | units a shift | 1750 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Upgraded and optimized (highest throughput) | Lead time | -37.5 | -45.8 to -29.2 | s | 1750 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Upgraded and optimized (highest throughput) | Money after the equipment | +231 | +185 to +277 | EUR a shift | 1750 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Bluetooth speaker assembly line | Upgraded and optimized (highest throughput) | The same, equipment 50 % cheaper or dearer | +233 or +229 | +183 to +278 | EUR a shift | 1750 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-assembly-line-highest-throughput-second.json |
| Wooden dining table line | Current, optimized (highest throughput) | Good units | 0 (not clear) | 0 to 0 | units a shift | 0 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Current, optimized (highest throughput) | Lead time | 0 (not clear) | 0 to 0 | s | 0 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Current, optimized (highest throughput) | Money after the equipment | 0 (not clear) | 0 to 0 | EUR a shift | 0 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Upgraded (highest throughput) | Good units | +21.4 | +20.5 to +22.3 | units a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Upgraded (highest throughput) | Lead time | -67 | -72.2 to -61.9 | s | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Upgraded (highest throughput) | Money after the equipment | +95.6 | +91.1 to +100 | EUR a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Upgraded (highest throughput) | The same, equipment 50 % cheaper or dearer | +101 or +90.6 | +86.1 to +105 | EUR a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Upgraded and optimized (highest throughput) | Good units | +25.4 | +24 to +26.8 | units a shift | 5550 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Upgraded and optimized (highest throughput) | Lead time | -49.9 | -54.3 to -45.6 | s | 5550 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Upgraded and optimized (highest throughput) | Money after the equipment | +114 | +107 to +121 | EUR a shift | 5550 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Upgraded and optimized (highest throughput) | The same, equipment 50 % cheaper or dearer | +120 or +109 | +102 to +127 | EUR a shift | 5550 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-first-check.json |
| Wooden dining table line | Current, optimized (highest throughput) | Good units | 0 (not clear) | 0 to 0 | units a shift | 0 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden dining table line | Current, optimized (highest throughput) | Lead time | 0 (not clear) | 0 to 0 | s | 0 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden dining table line | Current, optimized (highest throughput) | Money after the equipment | 0 (not clear) | 0 to 0 | EUR a shift | 0 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden dining table line | Upgraded (highest throughput) | Good units | +20.7 | +19.9 to +21.5 | units a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden dining table line | Upgraded (highest throughput) | Lead time | -65.2 | -70.2 to -60.2 | s | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden dining table line | Upgraded (highest throughput) | Money after the equipment | +91.9 | +87.5 to +96.3 | EUR a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden dining table line | Upgraded (highest throughput) | The same, equipment 50 % cheaper or dearer | +96.9 or +86.9 | +82.5 to +101 | EUR a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden dining table line | Upgraded and optimized (highest throughput) | Good units | +24.3 | +22.6 to +26 | units a shift | 5550 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden dining table line | Upgraded and optimized (highest throughput) | Lead time | -48.6 | -54.4 to -42.7 | s | 5550 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden dining table line | Upgraded and optimized (highest throughput) | Money after the equipment | +108 | +99.7 to +117 | EUR a shift | 5550 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden dining table line | Upgraded and optimized (highest throughput) | The same, equipment 50 % cheaper or dearer | +114 or +103 | +94.2 to +122 | EUR a shift | 5550 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-highest-throughput-second-check.json |
| Wooden toy car line | Current, optimized (highest throughput) | Good units | 0 (not clear) | 0 to 0 | units a shift | 0 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Current, optimized (highest throughput) | Lead time | 0 (not clear) | 0 to 0 | s | 0 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Current, optimized (highest throughput) | Money after the equipment | 0 (not clear) | 0 to 0 | EUR a shift | 0 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Upgraded (highest throughput) | Good units | +183 | +182 to +185 | units a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Upgraded (highest throughput) | Lead time | -97.3 | -99.7 to -94.8 | s | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Upgraded (highest throughput) | Money after the equipment | +888 | +879 to +896 | EUR a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Upgraded (highest throughput) | The same, equipment 50 % cheaper or dearer | +893 or +883 | +874 to +901 | EUR a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Upgraded and optimized (highest throughput) | Good units | +183 | +182 to +185 | units a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Upgraded and optimized (highest throughput) | Lead time | -97.3 | -99.7 to -94.8 | s | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Upgraded and optimized (highest throughput) | Money after the equipment | +888 | +879 to +896 | EUR a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Upgraded and optimized (highest throughput) | The same, equipment 50 % cheaper or dearer | +893 or +883 | +874 to +901 | EUR a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-first-check.json |
| Wooden toy car line | Current, optimized (highest throughput) | Good units | 0 (not clear) | 0 to 0 | units a shift | 0 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden toy car line | Current, optimized (highest throughput) | Lead time | 0 (not clear) | 0 to 0 | s | 0 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden toy car line | Current, optimized (highest throughput) | Money after the equipment | 0 (not clear) | 0 to 0 | EUR a shift | 0 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden toy car line | Upgraded (highest throughput) | Good units | +183 | +181 to +184 | units a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden toy car line | Upgraded (highest throughput) | Lead time | -96.8 | -99.7 to -93.8 | s | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden toy car line | Upgraded (highest throughput) | Money after the equipment | +885 | +878 to +892 | EUR a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden toy car line | Upgraded (highest throughput) | The same, equipment 50 % cheaper or dearer | +890 or +880 | +873 to +897 | EUR a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden toy car line | Upgraded and optimized (highest throughput) | Good units | +183 | +181 to +184 | units a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden toy car line | Upgraded and optimized (highest throughput) | Lead time | -96.8 | -99.7 to -93.8 | s | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden toy car line | Upgraded and optimized (highest throughput) | Money after the equipment | +885 | +878 to +892 | EUR a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden toy car line | Upgraded and optimized (highest throughput) | The same, equipment 50 % cheaper or dearer | +890 or +880 | +873 to +897 | EUR a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-toy-car-line-highest-throughput-second-check.json |
| Wooden dining table line | Current, optimized (shortest lead time) | Good units | +0.6 (not clear) | -0.75 to +1.95 | units a shift | 1800 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Current, optimized (shortest lead time) | Lead time | -177 | -181 to -173 | s | 1800 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Current, optimized (shortest lead time) | Money after the equipment | -0.8 (not clear) | -7.52 to +5.92 | EUR a shift | 1800 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Current, optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +1 or -2.6 (not clear) | -9.32 to +7.72 | EUR a shift | 1800 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Upgraded (shortest lead time) | Good units | +21.4 | +20.5 to +22.3 | units a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Upgraded (shortest lead time) | Lead time | -67 | -72.2 to -61.9 | s | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Upgraded (shortest lead time) | Money after the equipment | +95.6 | +91.1 to +100 | EUR a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Upgraded (shortest lead time) | The same, equipment 50 % cheaper or dearer | +101 or +90.6 | +86.1 to +105 | EUR a shift | 5000 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Upgraded and optimized (shortest lead time) | Good units | +22.2 | +20.7 to +23.6 | units a shift | 6300 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Upgraded and optimized (shortest lead time) | Lead time | -194 | -198 to -190 | s | 6300 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Upgraded and optimized (shortest lead time) | Money after the equipment | +96.6 | +89.5 to +104 | EUR a shift | 6300 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Upgraded and optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +103 or +90.3 | +83.2 to +110 | EUR a shift | 6300 | generated | 101–130 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-first-check.json |
| Wooden dining table line | Current, optimized (shortest lead time) | Good units | +0.83 (not clear) | -0.85 to +2.51 | units a shift | 1800 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Current, optimized (shortest lead time) | Lead time | -174 | -178 to -171 | s | 1800 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Current, optimized (shortest lead time) | Money after the equipment | +0.5 (not clear) | -7.8 to +8.8 | EUR a shift | 1800 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Current, optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +2.3 or -1.3 (not clear) | -9.6 to +10.6 | EUR a shift | 1800 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Upgraded (shortest lead time) | Good units | +20.7 | +19.9 to +21.5 | units a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Upgraded (shortest lead time) | Lead time | -65.2 | -70.2 to -60.2 | s | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Upgraded (shortest lead time) | Money after the equipment | +91.9 | +87.5 to +96.3 | EUR a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Upgraded (shortest lead time) | The same, equipment 50 % cheaper or dearer | +96.9 or +86.9 | +82.5 to +101 | EUR a shift | 5000 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Upgraded and optimized (shortest lead time) | Good units | +21.3 | +19.7 to +23 | units a shift | 6300 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Upgraded and optimized (shortest lead time) | Lead time | -191 | -194 to -187 | s | 6300 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Upgraded and optimized (shortest lead time) | Money after the equipment | +92.3 | +84.1 to +100 | EUR a shift | 6300 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |
| Wooden dining table line | Upgraded and optimized (shortest lead time) | The same, equipment 50 % cheaper or dearer | +98.6 or +86 | +77.8 to +107 | EUR a shift | 6300 | generated | 201–230 | 30 × 450 min | trials/2026-12-27-wooden-dining-table-line-shortest-lead-time-second-check.json |

## Against the earlier results

Again: `npm run compare-trials -- results/baseline/<line>.json results/<file>` for every measure.

| Line | What | Measure | Result | 95 % range | Unit | Equipment (EUR) | Source | Seeds | Run length | File |
|---|---|---|---|---|---|---|---|---|---|---|
| Wooden dining table line | As built, before this work and now | Good units a shift | 420 → 420 (not clear) | 0 to 0 | units | 0 | generated | 1–30 | 30 × 450 min | trials/2026-12-27-dining-table-line-sonnet-as-built.json |
| Wooden dining table line | As built, before this work and now | Lead time | 499 → 499 (not clear) | -6.99 to +6.99 | s | 0 | generated | 1–30 | 30 × 450 min | trials/2026-12-27-dining-table-line-sonnet-as-built.json |
| Bluetooth speaker assembly line | As built, before this work and now | Good units a shift | 802 → 802 (not clear) | 0 to 0 | units | 0 | generated | 1–30 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-line-opus-as-built.json |
| Bluetooth speaker assembly line | As built, before this work and now | Lead time | 1580 → 1580 (not clear) | -28.5 to +28.5 | s | 0 | generated | 1–30 | 30 × 450 min | trials/2026-12-27-bluetooth-speaker-line-opus-as-built.json |
| Wooden toy car line | As built, before this work and now | Good units a shift | 1666 → 1666 (not clear) | 0 to 0 | units | 0 | generated | 1–30 | 30 × 450 min | trials/2026-12-27-toy-car-line-sonnet-as-built.json |
| Wooden toy car line | As built, before this work and now | Lead time | 742 → 742 (not clear) | -5.35 to +5.35 | s | 0 | generated | 1–30 | 30 × 450 min | trials/2026-12-27-toy-car-line-sonnet-as-built.json |

## Scalability

Again: `npm run scalability`; the chart is [run-time.svg](run-time.svg).

| Line | What | Measure | Result | 95 % range | Unit | Equipment (EUR) | Source | Seeds | Run length | File |
|---|---|---|---|---|---|---|---|---|---|---|
| 3 stations | Its documents | Accepted | yes | – | – | – | synthetic | – | – | scalability/2026-12-27.json |
| 3 stations | 30 random shifts | Time to run | 2.17 | – | s | – | synthetic | 1–30 | 30 × 450 min | scalability/2026-12-27.json |
| 3 stations | One exact shift | Time to run | 0.44 | – | s | – | synthetic | – | 1 × 450 min | scalability/2026-12-27.json |
| 3 stations | Documents, SimPy and 3D | Wrong links | 0 (planted: 6 found) | – | – | – | synthetic | – | one run | scalability/2026-12-27.json |
| 3 stations | Documents, SimPy and 3D | Misplaced stations | 0 (planted: 2 found) | – | – | – | synthetic | – | one run | scalability/2026-12-27.json |
| 6 stations | Its documents | Accepted | yes | – | – | – | synthetic | – | – | scalability/2026-12-27.json |
| 6 stations | 30 random shifts | Time to run | 4.66 | – | s | – | synthetic | 1–30 | 30 × 450 min | scalability/2026-12-27.json |
| 6 stations | One exact shift | Time to run | 0.86 | – | s | – | synthetic | – | 1 × 450 min | scalability/2026-12-27.json |
| 6 stations | Documents, SimPy and 3D | Wrong links | 0 (planted: 6 found) | – | – | – | synthetic | – | one run | scalability/2026-12-27.json |
| 6 stations | Documents, SimPy and 3D | Misplaced stations | 0 (planted: 5 found) | – | – | – | synthetic | – | one run | scalability/2026-12-27.json |
| 12 stations | Its documents | Accepted | yes | – | – | – | synthetic | – | – | scalability/2026-12-27.json |
| 12 stations | 30 random shifts | Time to run | 10.31 | – | s | – | synthetic | 1–30 | 30 × 450 min | scalability/2026-12-27.json |
| 12 stations | One exact shift | Time to run | 1.69 | – | s | – | synthetic | – | 1 × 450 min | scalability/2026-12-27.json |
| 12 stations | Documents, SimPy and 3D | Wrong links | 0 (planted: 6 found) | – | – | – | synthetic | – | one run | scalability/2026-12-27.json |
| 12 stations | Documents, SimPy and 3D | Misplaced stations | 0 (planted: 11 found) | – | – | – | synthetic | – | one run | scalability/2026-12-27.json |
| 24 stations | Its documents | Accepted | no: must NOT have more than 12 items | – | – | – | synthetic | – | – | scalability/2026-12-27.json |
| 24 stations | 30 random shifts | Time to run | 23.69 | – | s | – | synthetic | 1–30 | 30 × 450 min | scalability/2026-12-27.json |
| 24 stations | One exact shift | Time to run | 3.29 | – | s | – | synthetic | – | 1 × 450 min | scalability/2026-12-27.json |
| 24 stations | Documents, SimPy and 3D | Wrong links | 0 (planted: 6 found) | – | – | – | synthetic | – | one run | scalability/2026-12-27.json |
| 24 stations | Documents, SimPy and 3D | Misplaced stations | 0 (planted: 23 found) | – | – | – | synthetic | – | one run | scalability/2026-12-27.json |

## Robustness

Again: `npm run robustness -- --all`.

| Line | What | Measure | Result | 95 % range | Unit | Equipment (EUR) | Source | Seeds | Run length | File |
|---|---|---|---|---|---|---|---|---|---|---|
| Toy car line | Set 1 | Wrong inputs accepted | 3 of 51 | – | – | – | fixed set | – | – | robustness/2026-12-27.json |
| Toy car line | Set 1 | Right inputs refused | 0 of 23 | – | – | – | fixed set | – | – | robustness/2026-12-27.json |
| Three saved live runs | Document writer | Repairs a document | 1.08 (13 for 12) | – | – | – | generated | – | – | robustness/2026-12-27.json |
| Toy car line | A writer that never gets it right | Stopped after | 3 repairs, then a person | – | – | – | fixed set | – | – | robustness/2026-12-27.json |
| Toy car line | Set 1 | Wrong inputs accepted | 0 of 51 | – | – | – | fixed set | – | – | robustness/2026-12-27-2.json |
| Toy car line | Set 1 | Right inputs refused | 0 of 23 | – | – | – | fixed set | – | – | robustness/2026-12-27-2.json |
| Toy car line | Set 2 | Wrong inputs accepted | 2 of 18 | – | – | – | fixed set | – | – | robustness/2026-12-27-2.json |
| Toy car line | Set 2 | Right inputs refused | 0 of 6 | – | – | – | fixed set | – | – | robustness/2026-12-27-2.json |
| Three saved live runs | Document writer | Repairs a document | 1.08 (13 for 12) | – | – | – | generated | – | – | robustness/2026-12-27-2.json |
| Toy car line | A writer that never gets it right | Stopped after | 3 repairs, then a person | – | – | – | fixed set | – | – | robustness/2026-12-27-2.json |
| Toy car line | Set 1 | Wrong inputs accepted | 0 of 51 | – | – | – | fixed set | – | – | robustness/2026-12-27-3.json |
| Toy car line | Set 1 | Right inputs refused | 0 of 23 | – | – | – | fixed set | – | – | robustness/2026-12-27-3.json |
| Toy car line | Set 2 | Wrong inputs accepted | 0 of 18 | – | – | – | fixed set | – | – | robustness/2026-12-27-3.json |
| Toy car line | Set 2 | Right inputs refused | 0 of 6 | – | – | – | fixed set | – | – | robustness/2026-12-27-3.json |
| Three saved live runs | Document writer | Repairs a document | 1.08 (13 for 12) | – | – | – | generated | – | – | robustness/2026-12-27-3.json |
| Toy car line | A writer that never gets it right | Stopped after | 3 repairs, then a person | – | – | – | fixed set | – | – | robustness/2026-12-27-3.json |
| Toy car line | Set 1 | Wrong inputs accepted | 0 of 51 | – | – | – | fixed set | – | – | robustness/2026-12-27-4.json |
| Toy car line | Set 1 | Right inputs refused | 0 of 23 | – | – | – | fixed set | – | – | robustness/2026-12-27-4.json |
| Toy car line | Set 2 | Wrong inputs accepted | 0 of 18 | – | – | – | fixed set | – | – | robustness/2026-12-27-4.json |
| Toy car line | Set 2 | Right inputs refused | 0 of 6 | – | – | – | fixed set | – | – | robustness/2026-12-27-4.json |
| Toy car line | Set 3 | Wrong inputs accepted | 1 of 5 | – | – | – | fixed set | – | – | robustness/2026-12-27-4.json |
| Toy car line | Set 3 | Right inputs refused | 0 of 1 | – | – | – | fixed set | – | – | robustness/2026-12-27-4.json |
| Three saved live runs | Document writer | Repairs a document | 1.08 (13 for 12) | – | – | – | generated | – | – | robustness/2026-12-27-4.json |
| Toy car line | A writer that never gets it right | Stopped after | 3 repairs, then a person | – | – | – | fixed set | – | – | robustness/2026-12-27-4.json |
| Toy car line | Set 1 | Wrong inputs accepted | 0 of 51 | – | – | – | fixed set | – | – | robustness/2026-12-27-5.json |
| Toy car line | Set 1 | Right inputs refused | 0 of 23 | – | – | – | fixed set | – | – | robustness/2026-12-27-5.json |
| Toy car line | Set 2 | Wrong inputs accepted | 0 of 18 | – | – | – | fixed set | – | – | robustness/2026-12-27-5.json |
| Toy car line | Set 2 | Right inputs refused | 0 of 6 | – | – | – | fixed set | – | – | robustness/2026-12-27-5.json |
| Toy car line | Set 3 | Wrong inputs accepted | 0 of 5 | – | – | – | fixed set | – | – | robustness/2026-12-27-5.json |
| Toy car line | Set 3 | Right inputs refused | 0 of 1 | – | – | – | fixed set | – | – | robustness/2026-12-27-5.json |
| Three saved live runs | Document writer | Repairs a document | 1.08 (13 for 12) | – | – | – | generated | – | – | robustness/2026-12-27-5.json |
| Toy car line | A writer that never gets it right | Stopped after | 3 repairs, then a person | – | – | – | fixed set | – | – | robustness/2026-12-27-5.json |

## The agents, measured earlier

Again: not from here: copied by hand from the design notes, whose run records were not kept.

| Line | What | Measure | Result | 95 % range | Unit | Equipment (EUR) | Source | Seeds | Run length | File |
|---|---|---|---|---|---|---|---|---|---|---|
| – | Clarifier, seven test conversations, Sonnet 5.5 | Passed | 7 of 7: chosen | – | $0.83 | – | section 23, 2026-12-11 | – | – | earlier/agents.json |
| – | Clarifier, seven test conversations, Opus 5.5 | Passed | 7 of 7: as good, 2.5 times the cost | – | $2.09 | – | section 23, 2026-12-11 | – | – | earlier/agents.json |
| – | Clarifier, seven test conversations, Haiku 5.5 | Passed | 6 of 7: one failed | – | $0.06 | – | section 23, 2026-12-11 | – | – | earlier/agents.json |
| – | Document writer, seven briefs, Sonnet 5.5, first run | Passed | 6 of 7: failed: stopped by the usage limit | – | – | – | section 24, 2026-12-11 | – | – | earlier/agents.json |
| – | Document writer, seven briefs, Sonnet 5.5, that one again | Passed | 7 of 7: passed | – | – | – | section 24, 2026-12-12 | – | – | earlier/agents.json |
| – | Builder, station ST2, Sonnet 5.5 | Time | 25 min: chosen | – | $1.82 | – | section 21, 2026-12-10 | – | – | earlier/agents.json |
| – | Builder, station ST2, Opus 5.5 | Time | 22 min: 1.9 times the cost | – | $3.45 | – | section 21, 2026-12-10 | – | – | earlier/agents.json |
| – | Reviewer, six planted faults, Sonnet 5.5 | Found | 5 of 6: one missed: gripper fingers through the bed, seen but rated minor | – | $1.29 | – | section 22, 2026-12-10 | – | – | earlier/agents.json |
| – | Reviewer, six planted faults, Opus 5.5 | Found | 6 of 6: all found | – | $3.18 | – | section 22, 2026-12-10 | – | – | earlier/agents.json |
| – | First toy car line, line check, Sonnet | Cars out | 18 of 20: failed: two rejected cars were not counted; fixed in the program | – | – | – | decision D44, 2026-12-16 | – | – | earlier/agents.json |

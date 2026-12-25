# Scenarios

One file per drill. Every file here shows up in the app's lobby next to the built-in training.

| Group | Files |
| --- | --- |
| Micro-adjustment | `micro-*`, `head-level-micro` |
| Drift (dynamic clicking) | `drift-*` |
| Strafers | `stop-and-go-strafer`, `jumping-strafer` |
| Anti-flash | `*-flash*`, `*-vs-flashes` |
| Peek duels | `*-peekers` |
| Rush and Split (every map, every site) | `<map>-<site>-rush`, `<map>-<site>-split` |

The Rush and Split drills are written by `node scripts/make-map-scenarios.mjs` (one Rush and one Split for every
site of every map; edit the route callouts or player starts in that script, then run it again).
`node scripts/audit-scenarios.mjs` checks that every site has a Rush and a Split, that no two scenarios are the
same drill, and that easy drills have no shooting bots.

Want to add one? See [CONTRIBUTING.md](../CONTRIBUTING.md#adding-a-scenario) and
[docs/scenario-format.md](../docs/scenario-format.md).

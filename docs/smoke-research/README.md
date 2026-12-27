# Default smokes: research, spots and screenshots (26 Dec 2026)

This folder holds the research for the new default smokes (the 2 best smokes of every site on all 12 maps) and
the screenshots of every smoke before and after the change.

## Folder layout

| Folder | What is in it |
| --- | --- |
| `online/` | 73 pictures from the online smoke guides, one file per picture: `<real map name>--<source>-<name>.<ext>`. `*--turbosmurfs-minimap.png` is the smoke map of each map (the smoke circles give the target spots). |
| `before/` | 4 orbit views (0, 90, 180, 270 degrees) of every OLD smoke spot (3 per site on Fracture, Pearl and Summit and the 3-per-site v2 table on the other 9 maps; 60 + 18 = 78 spots, 312 PNGs): `<mapId>-<site><n>-orbit-<deg>.png`. |
| `after/` | The same 4 orbit views of every NEW smoke spot (current `app/default-smokes.js`, 2 per site; 52 spots, 208 PNGs): `<mapId>-<site><n>-orbit-<deg>.png`. |
| `spot-views/` | The 3D check views made per map while the spots were fixed (trial and final views, includes `--view` camera shots). The Fracture, Pearl and Summit views are the `canyon-*`, `pitt-*` and `plummet-*` files. |
| `ui-before/`, `ui-after/` | Lobby screenshots: the map picker, the Ascent drill list and the opened "Other drills" panel. |

Map ids in file names: `rook` Corrode, `triad` Haven, `port` Icebox, `jam` Lotus, `ascent` Ascent, `duality` Bind,
`juliett` Sunset, `infinity` Abyss, `bonsai` Split, `canyon` Fracture, `pitt` Pearl, `plummet` Summit.

## How the screenshots were made

- `before/` and `after/`: offline render of the real map mesh (the GLB the game draws) with the engine smoke
  drawn as the game draws it: a plain ball of radius 4.1 m, centre y + 0.65 m (white sphere), green dot = the floor
  point of the spot. Each spot is rendered alone. Tool: `test-data/dev/smoke-check/render.mjs` (scratch, not
  tracked) and `before-after.mjs` next to it. Camera: orbit around the spot, 5.5 m away, 2.5 m above the spot (the edge of the white sphere is the 4.1 m smoke ball).
- `ui-before/`: preview build patched with the lobby files of git HEAD. `ui-after/`: preview build patched with
  the current working tree (smokes switch in the drill controls row, Rush / Split list, "Other drills" panel).

## The wall-clip check

`scripts/audit-smokes.mjs` checks every spot against the real map mesh:

1. **floor**: y is the collision floor at (x, z) within 2 cm.
2. **ledge**: the spot is at least 1.5 m from a floor edge (no rim, ledge or small island).
3. **wall clip**: the smoke ball must not pass through a wall toward walkable floor within 12 m; poke (the part
   of the ball behind the wall) must be 0.25 m or less.

Commands:

```
node scripts/audit-smokes.mjs --ci                                   # all maps (CI gate)
node scripts/audit-smokes.mjs --map <mapId> --spots <file.json>      # one spot list
node scripts/audit-smokes.mjs --map <mapId> --near x,z --radius 6    # clean floor spots around a point
```

Result for the current table: `52 smoke spots: floor height ok 52/52; edge >= 1.5 m for 52/52; wall clip poke <= 0.25 m for 49/52; 3 known spots with a budget.`

- All 12 maps have 52 spots (2 per site). 49 of them pass all checks with no exception.
- Bind A Lamps (poke 0.59 m), B Elbow (2.19 m) and B Hall (0.87 m) keep a wall-clip budget (KNOWN_BAD in the
  audit script): their lanes are 4 to 6 m wide and every floor point near the researched cut has walkable floor
  behind a wall, so no zero-poke point exists there. The old Bind spots had larger pokes (A Lamps 2.86 m, B Hall
  1.89 m).
- Fracture, Pearl and Summit (v4) got the same method and checks as the 9 maps of v3: all 12 of their spots pass
  with no exception, so their old budgets are gone (the old spots had 6 failures and 6 budgets).

## Method

1. **Online research**: for each map, the 2 best attack / execute smokes per site from the guides in `online/`.
   The Turbosmurfs smoke-map picture of each map was registered to world coordinates with our minimap
   (`app/site/aim-maps/<mapId>.minimap.png`; overlap 0.91 to 0.95 for all maps; Abyss minimap is in `base/aim-maps/`).
   Each smoke circle of that picture gave a target x, z per smoke.
2. **Candidates**: each target snapped to the collision floor of its callout level.
3. **Per-map check** (one agent per map; 9 maps, then Fracture, Pearl and Summit): raw targets mostly sit in
   doorways, so the 4.1 m ball pokes through walls. Every spot was moved to the nearest clean floor point that
   keeps the same cut (floor, ledge and wall-clip audit) and was looked at in 3D renders. Spots were moved as
   little as possible; where the target itself has no clean point in reach the spot moves further (table below).
4. **Apply**: the final spots were written to `app/default-smokes.js` once (v3 for 9 maps), together with the
   audit budgets and the test counts; v4 added Fracture, Pearl and Summit and removed their old budgets.

## Final spots and changes per map

Coordinates are world metres (x, y, z); y is the collision floor. "shift" = distance from the researched target.

### Corrode (`rook`, 4 spots, all pass)

| Site | Callout | x, y, z | Cuts | Shift |
| --- | --- | --- | --- | --- |
| A | A – Side path | -14, 5, -16 | A Link (side door into A from mid) | 6.68 m (target is inside the 4 m corridor; moved to its mouth, old clean spot) |
| A | A – Crane | -33, 6, -47 | A Crane (defenders behind A) | 5.02 m (target on a wall corner) |
| B | B – Platform | -30, 11.87, 34 | B Tower (high ground over B) | 1.34 m |
| B | B – Side path | -19.5, 6, 13 | B Link (side path) | 0 m |

### Haven (`triad`, 6 spots, all pass)

| Site | Callout | x, y, z | Cuts | Shift |
| --- | --- | --- | --- | --- |
| A | A – Tower | -98, 3, -69.5 | A Heaven | 4.84 m; the Heaven platform (y 9) has no clean floor point, so the smoke sits on the site floor at the foot of A Tower |
| A | A – Side path | -108.5, 3, -57.5 | A Link exit (A Hell) | 6.99 m (up the same corridor) |
| B | A Link | -93, 3, -34.5 | A Link (into B) | 3.6 m |
| B | C Link | -97, 3, -3.5 | C Link (into B) | 5.0 m |
| C | C – CT | -107, 2, 15 | CT (C Link) | 3.01 m |
| C | C – Garage | -83, 2, 17.5 | C Garage | 5.11 m |

### Icebox (`port`, 4 spots, all pass)

| Site | Callout | x, y, z | Cuts | Shift |
| --- | --- | --- | --- | --- |
| A | Rafters | 42.5, 5, 78.5 | A Rafters (high ground over A) | 10.0 m (south end of the same raised rafters platform) |
| A | Screen | 34, 1.09, 55 | A Screen (A bottom) | 2.36 m |
| B | Site | 21.5, 4.75, -10.5 | B Orange / top of B site (on the Orange container top) | 7.13 m; the pawn collision set has no floor over the B top / back area |
| B | Snowman | 34.5, 1, -11.5 | B Snowman (back rotation, B Fence side) | 7.52 m (same pawn-floor hole at the Snowman corner) |

### Lotus (`jam`, 6 spots, all pass)

| Site | Callout | x, y, z | Cuts | Shift |
| --- | --- | --- | --- | --- |
| A | A – Steps | 39, 3.02, -73.5 | A Stairs (corridor before the door) | 5.4 m |
| A | A – High ground | 54.5, 3.02, -86 | A Top (high ground over A) | 9.2 m (clean platform, beside the old clean spot) |
| B | B – Upper level | 9.5, 3.98, -73 | B Upper | 2.68 m |
| B | A – Side path | 3, 2.03, -71 | C Link (C side into B) | 2.64 m |
| C | C – Corridor | -45, 2.04, -72.5 | C Hall | 1.7 m |
| C | C – Waterfall | -36.5, 0.95, -67.5 | C Waterfall | 1.02 m |

### Ascent (`ascent`, 4 spots, all pass)

| Site | Callout | x, y, z | Cuts | Shift |
| --- | --- | --- | --- | --- |
| A | A – Platform | -75.5, 5, -61 | A Heaven (A Rafters) | 2.67 m |
| A | A – Tree | -60.5, 1.5, -48 | A Tree (A Short door) | 0.22 m (y 4 → 1.5, door threshold) |
| B | Mid – Market | -75, 3, -1 | B Market (Market door) | 4.41 m |
| B | B – CT | -86.5, -2, 11.5 | B CT (Defender Spawn side) | 0.2 m (y 3 → -2, corridor floor) |

### Bind (`duality`, 4 spots: 1 pass, 3 with a wall-clip budget)

| Site | Callout | x, y, z | Cuts | Shift | Check |
| --- | --- | --- | --- | --- | --- |
| A | A – Tower | 32.6, 4, -127.8 | A Tower (Heaven) | 4.5 m | passes (poke 0.11) |
| A | A – Lamps | 3, 2, -109.9 | A Lamps | 1.8 m | budget poke 0.59 m |
| B | B – Elbow | -61.7, 3, -112.9 | B Elbow (side entrance to B) | 4.0 m | budget poke 2.19 m |
| B | B – Hall | -40.3, 3, -128.8 | B Hall (CT to B) | 3.8 m | budget poke 0.87 m |

No clean (zero-poke) floor point exists within 4 m of the Lamps, Elbow and Hall targets; the nearest zero-poke
alternatives are 9.6 to 25 m away and do not cut the researched angle.

### Sunset (`juliett`, 4 spots, all pass)

| Site | Callout | x, y, z | Cuts | Shift |
| --- | --- | --- | --- | --- |
| A | A – Side path | 32, -1, -14.5 | A Link (doorway from mid) | 2.5 m (y 4 → -1, floor at the target) |
| A | A – Alley | 40, -1, -32.5 | A Alley (rotation from Defender Spawn) | 2.5 m (y 7.83 → -1) |
| B | B – Market | -38, 2, -3.5 | B Market | 0 m (unchanged) |
| B | B – Boba | -42, 4, -27 | B Boba (rotation behind B) | 3.44 m |

### Abyss (`infinity`, 4 spots, all pass)

The Abyss minimap files are in `base/aim-maps/` (not in `app/site/aim-maps/`). With them the guide pictures
registered too (Turbosmurfs IoU 0.945; ONE Esports HUD screenshots). The 4 old spots were 9 to 26 m from every
guide circle, so all 4 were moved onto the researched targets.

| Site | Callout | x, y, z | Cuts | Source |
| --- | --- | --- | --- | --- |
| A | A – Tower | 0, 12, -34 | A Tower (high ground over A) | Turbosmurfs circle #1 (0 m) |
| A | A – Site | 1.5, 8, -46 | A Site / A Main entrance | 2.3 m from the ONE Esports a-push circle |
| B | B – Tower | -25, 10, 35.5 | B Tower (high ground over B) | 5.8 m (the roofed part fails the audit) |
| B | B – Link | -13.5, 6, 36.5 | B Link corridor into B | 0.3 m from the ONE Esports b-push circle |

### Split (`bonsai`, 4 spots, all pass)

| Site | Callout | x, y, z | Cuts | Shift |
| --- | --- | --- | --- | --- |
| A | A – Tower | -67.48, 6.5, -46.37 | A Heaven (A Tower) | 8.35 m (platform edge that overlooks A; old clean spot) |
| A | A – Screens | -82.5, 1, -62 | A Screens (side door into A) | 0.22 m (y 1.8 → 1) |
| B | B – Heaven | -55.5, 9, 0 | B Heaven (B Rafters) | 5.16 m |
| B | B – Alley | -69, 4, 14 | B Alley (rotation into B) | 5.41 m |

### Fracture (`canyon`, 4 spots, all pass)

| Site | Callout | x, y, z | Cuts | Shift |
| --- | --- | --- | --- | --- |
| A | A – Rope | 10.59, 5.03, -66.63 | A Rope (way up to the high ground) | 7.43 m (the target sits in the rope lane: floor ok, edge 0, poke 1.51 m; no clean point on that level closer than 7 m; final is the old clean A Rope spot) |
| A | A – Heaven | 15.5, 6.5, -83.5 | A Heaven (A Link: high ground over A Site) | 1.75 m (target poke 2.0 m at the door frame; final is the old clean A Link spot, 1.8 m up the same corridor) |
| B | B – Generator | -40, 5.5, -84 | B Generator (middle route into B) | 3.73 m (target poke 1.72 m; nearest clean floor point in the Generator room) |
| B | B – Canteen | -33.5, 5, -69 | B Canteen (rotation from Canteen) | 2.06 m (target poke 1.21 m; the old spot had poke 0.72 m; final on the Canteen's lower floor y 5.0, the one clean point of the room) |

The third old Fracture smoke (A Drop) is not used: the two per site are A Rope + A Heaven (A Link) and B Generator
+ B Canteen.

### Pearl (`pitt`, 4 spots, all pass)

| Site | Callout | x, y, z | Cuts | Shift |
| --- | --- | --- | --- | --- |
| A | A – Secret | 44, 2, -90 | A Secret side (exit from A Flowers into A Site) | 8.8 m (the target and the A Flowers stair doorway have no clean floor point: pokes 2.7 to 4.0 m; final in the A Secret corridor at the top of the A Flowers stairs; a clean point at the A Link undercroft is hidden from A Flowers) |
| A | A – Dugout | 50.5, 3, -83 | A Dugout (view from A Dugout into A Site) | 3.26 m (the 4.25 m Dugout platform has no clean point, edge < 1.5 m; final on the A Site floor in front of the Dugout, still within the 4.1 m ball of the target) |
| B | B – Tower | -25, 5.99, -72.5 | B Heaven (B Tower, high ground over B Site) | 2.12 m (the 6.9 m B Tower balcony is 2 m wide, edge <= 1.0 m; final is the clean landing 1 m below inside the tower) |
| B | B – Link | -28.5, 2.5, -54.5 | B Link (way in from Mid into B Site) | 2.5 m |

### Summit (`plummet`, 4 spots, all pass)

| Site | Callout | x, y, z | Cuts | Shift |
| --- | --- | --- | --- | --- |
| A | A – Art | 101, 1, -84 | A Art (opening from A Art into A Garden) | 5.1 m (the target inside A Art pokes 1.09 m through the side door; final at the A Garden mouth of the opening, the ball fills the arch) |
| A | A – Cave | 117.5, 1, -87 | A Cave (back of A Site) | 1.8 m (target poke 1.89 m; nearest clean point of the A Site back room in front of the cave arch) |
| B | B – Tower | 12.5, 5.5, -101 | B Tower (high ground over B Site) | 0.41 m (target poke 0.55 m; nearest clean point) |
| B | B – Link | 26, 1, -78.5 | B Link (rotation from mid into B Site) | 6.44 m (the target pokes 3.55 m and the old spot 1.83 m; the corridor is narrow, the nearest clean point is in the pocket at the B Site mouth of the corridor) |

## What was checked and what was not

- Checked: floor, ledge and wall clip of all 52 spots (audit `--ci` passes); 3D views of all 52 new spots from
  the real map mesh (the 40 v3 spots and the 12 Fracture, Pearl and Summit spots); the lobby UI in the browser
  preview for v3 (picker, Ascent list, Other drills panel, smokes switch; not changed in v4).
- Not checked: the smokes inside a live drill in the game view. Loading the 3D drill scene in the cloud browser
  took more than 100 s here, so the 3D check used the offline renderer of the same GLB and the same ball size.
- The engine has no wall clip for smokes: a ball always shows through a wall where it overlaps one (see the Bind
  budgets and the poke values in the audit output).

# Dev view: camera and frozen round time

The web 3D engine reads four URL parameters. They place the camera in the scene and hold the round clock still.
Use them for browser checks (smoke spots, bots, callouts, routes) and for a Studio preview. No drill or scene
file changes.

| Parameter | Value | Effect |
| --- | --- | --- |
| `devpos` | `x,y,z` in metres | Camera eye point, world coordinates. |
| `devyaw` | degrees | View angle: `0` looks along -Z, `90` toward -X, `180` along +Z, `270` toward +X. |
| `devpitch` | degrees | Look up (`+`) or down (`-`); clamped to ±89.9. |
| `devtime` | seconds | Freeze the round clock at this many seconds left. No value: the round's full time. |

Example: the eye at `48.2, 6.75, -64`, yaw `300`, pitch `-6`, the clock held at 30 s:

```
/aim?pw=<code>&devpos=48.2,6.75,-64&devyaw=300&devpitch=-6&devtime=30
```

Open it the way you open a drill: `http://127.0.0.1:8137/aim?...` in browser mode, or
`https://<preview-host>/aim?...` on the hosted preview. The Community Workshop tab opens on the drill card; click
**Start training**. The lobby removes `pw` from the URL and keeps the `dev` parameters.

## Rules

- Without these parameters the game is unchanged.
- `devpos` is the eye point, not the feet. A scene's `playerSpawn.position` is the feet point; the standing eye
  is 1.75 m above it. The camera has no collision or gravity: walls do not push it and it does not fall.
- `devyaw` and `devpitch` replace the player's own yaw / pitch for the camera. Without a value, that axis
  follows the player (mouse look, recoil). Pitch is clamped to ±89.9°. With only `devpos`, you can still look
  around with the mouse from the new point.
- The camera is render-only. The simulation keeps the player at the drill spawn: shots, hit detection, bots and
  scoring use the spawn position.
- `devtime` freezes the HUD round time at the given seconds left (0 to 3600; `0` shows `0:00`). The HUD time
  chip and the round progress bar hold that value. The round does not end on time while frozen. It still ends
  when all targets are exhausted, or when the player dies on a drill that restarts on death. Bots and the sim
  keep running.
- A bad value is ignored with one `console.warn` line (`openVaim dev view: ...`). A `dev` parameter that is not
  one of the four is also reported there.
- The page exposes the parsed values as `globalThis.__aimDevView` (read-only, for checks: `{pos, yaw, pitch,
  freeze, time, errors}`; `yaw` and `pitch` in radians, `time` in seconds or `null` for the full time).

## Limits

- Web 3D engine only (browser mode, hosted preview, a Studio preview). The native engine does not read the
  parameters. Worker Test does not read them either: the engine runs in a worker, where `location.search` is the
  worker script's URL, not the page's.

## Where it lives

- `app/site/local/dev-view.mjs`: parses the parameters. `parseDevView(search)` is pure; `devCamera()` and
  `devClock()` give the page's values to the engine.
- `tools/patch-dev-view.cjs`: patches both copies of `CnrSARj_.js` (camera pose in `Uf.apply`) and `OkAdunfX.js`
  (the time-up check in the render loop, `secondsLeft` in `ya` and the duration watcher that feeds `timeLeft` to
  the HUD). Run `node tools/patch-dev-view.cjs` to apply it. The patched code is marked `dev-view-v1`.
- `scripts/test-dev-view.cjs`: tests the parser, the URL glue and the patched code pieces.

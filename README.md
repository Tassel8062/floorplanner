# Floorplanner

A simple, friendly floorplan editor for Windows. Draw walls, add doors and windows, drop in
furniture at real sizes, and see straight away whether it fits.

Built with Tauri (Rust) and a plain JavaScript canvas editor. Native builds for Windows x64 and ARM64.

## Using it

| Do this | How |
| --- | --- |
| Draw walls | Press **W**, click corners. Snaps to corners and 15 degree angles. |
| Exact lengths | While drawing, type `3.8m` or `380` and press **Enter**. |
| Finish a wall chain | **Esc**, double-click, or click back on the first corner. |
| Doors and windows | **D** / **N**, hover a wall, click. Select one to flip its swing. |
| Furniture | Pick from the left list, click to place. Items snap flush to walls and face into the room. |
| Rotate | **R** (or Shift+R the other way). |
| Move precisely | Arrow keys nudge 1 cm, Shift+arrows 10 cm, or type X / Y in the side panel. |
| Fit check | An item turns red when it overlaps a wall or another item. The side panel says why. |
| Pan / zoom | Mouse wheel zooms. Hold Space, or use the right or middle mouse button, to pan. **Home** fits the plan. |
| Undo / redo | Ctrl+Z / Ctrl+Y |
| Save / open | Ctrl+S / Ctrl+O. Files are `.floorplan` (plain JSON). The plan also autosaves in the app. |

Hold **Alt** while placing or dragging to switch snapping off. **G** toggles snapping, **L** toggles wall lengths.

All sizes are centimetres. The furniture list is in `src/library.js`, so adding items is one line each.

## Develop

```
npm install
npm test            # geometry and model unit tests
npm run dev         # editor in a browser at http://localhost:1420
npm run tauri dev   # the desktop app (needs Rust and the Tauri prerequisites)
```

## Build the Windows app

Push to GitHub and the **Build** workflow produces Windows x64 and ARM64 builds, each with a
portable `Floorplanner-portable-<arch>.exe` (just run it) and an installer (`Floorplanner_<version>_<arch>-setup.exe`). Download them from the workflow run's artifacts.
Pushing a tag such as `v0.1.0` also attaches them to a GitHub release.

To build locally on Windows:

```
npm install
npm run tauri build                                   # x64
npm run tauri build -- --target aarch64-pc-windows-msvc   # ARM64 (rustup target add aarch64-pc-windows-msvc first)
```

The app is unsigned, so Windows SmartScreen or Smart App Control may warn the first time you run it.

## Layout

```
src/geometry.js   pure maths (snapping, overlap tests, length parsing)
src/model.js      document model, joins, undo/redo store
src/library.js    furniture list
src/main.js       canvas editor, tools, side panels
src/io.js         open/save (native dialogs in Tauri, browser fallback)
src-tauri/        Tauri shell
tests/            unit tests
```

## Roadmap ideas

Room areas, background image with scale (trace a photo or robot-vacuum map), PNG/SVG/PDF/DXF export,
curved walls, multiple floors, a 3D preview.

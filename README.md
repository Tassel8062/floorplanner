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

### New in 0.2

| Do this | How |
| --- | --- |
| Several floors | Level picker in the toolbar, **+ Level** adds one above. The Plan panel names it, sets the ceiling height, and can copy the walls from the level below. The level below shows faintly. |
| Rooms and floor areas | **O** then click inside closed walls (doors and windows count as closed), or **Find rooms automatically** in the Plan panel. Each room shows its area and follows the walls. |
| Dimension lines | **M**, click two points. Drag the line to move it, or set its offset in the side panel. |
| Colours and textures | Select a room for floor colour and texture, a wall for wall colour and texture (wood, tile, carpet, stone, brick). |
| Heights | Walls, doors, windows (sill height), furniture and wall cabinets all have heights. They show in 3D. |
| Stairs | Furniture list, Other, Stairs. They take the level's ceiling height and climb away from the marked front edge. |
| 3D view | **3D** button. Orbit with the mouse, or **Walk** (drag to look, W A S D to move, Shift to run, doors are open gaps). Ceilings, roof and level filter in the bar. |
| Roof | Plan panel, tick Pitched roof, set pitch and overhang. |
| Export | **Export**: PNG, SVG, PDF (true 1:N scale on A4, shown on the page) and a CSV schedule. **Schedule** shows room areas and a furniture list for every level. |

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
To publish a release, either push a tag such as `v0.2.0`, or open Actions, Build, **Run workflow** and type the tag in the box. Both attach the installers and portable files to a GitHub release.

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
src/levels.js     floors: switching, copying walls, elevations
src/rooms.js      room detection from walls (grid flood fill) and areas
src/view3d.js     three.js scene: walls with openings, floors, furniture, roof, orbit and walk
src/textures.js   procedural floor and wall textures
src/exporters.js  SVG, PDF and CSV output (PNG is drawn from the SVG)
src/library.js    furniture list
src/main.js       canvas editor, tools, side panels
src/io.js         open/save (native dialogs in Tauri, browser fallback)
src-tauri/        Tauri shell
tests/            unit tests
```

## Roadmap ideas

Room areas, background image with scale (trace a photo or robot-vacuum map), PNG/SVG/PDF/DXF export,
curved walls, multiple floors, a 3D preview.

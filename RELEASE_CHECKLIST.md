# Release checklist

Automated: `npm test` runs on every push in the Build workflow.

Manual, on a Windows build (run through it for each release):

1. App starts, window opens, no console window appears.
2. Draw a four-wall room with the Wall tool, closing the loop by clicking the first corner.
3. Type an exact length (`3.8m`) while drawing and press Enter; the wall measures 3.80 m.
4. Add a door and a window. Select the door and use Flip swing and Flip hinge.
5. Place a sofa near a wall; it snaps flush and faces into the room. Drag it into a wall; it turns red and the panel says why.
6. Edit width, depth and rotation in the side panel.
7. Drag a wall corner; the joined wall moves with it. Change a wall length in the panel.
8. Undo and redo several steps, including a move and a delete.
9. Save, close the app, reopen it, then File > Open the saved file. Everything matches.
10. Open the app on a second display scale (125 / 150 per cent) and check lines and text are sharp.
11. Installer installs, launches and uninstalls cleanly.
12. ARM64 build runs natively on an ARM machine (Task Manager shows Arm64).

// File open/save. Uses native dialogs inside the Tauri app and plain browser
// fallbacks when the page is opened in a normal browser (handy for development).

export const isTauri = () => typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__;

const FILTERS = [{ name: 'Floorplan', extensions: ['floorplan', 'json'] }];

export async function openFile() {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { readTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await open({ multiple: false, filters: FILTERS });
    if (!path) return null;
    const p = Array.isArray(path) ? path[0] : path;
    return { path: p, text: await readTextFile(p) };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.floorplan,.json,application/json';
    input.onchange = async () => {
      const f = input.files && input.files[0];
      resolve(f ? { path: f.name, text: await f.text() } : null);
    };
    input.click();
  });
}

// Returns the path that was written, or null if the user cancelled.
export async function saveFile(text, suggestedName, existingPath, filters = FILTERS, mime = 'application/json') {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    const path = existingPath || (await save({ defaultPath: suggestedName, filters }));
    if (!path) return null;
    await writeTextFile(path, text);
    return path;
  }
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = suggestedName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return suggestedName;
}

// Write binary data (PNG, PDF). Returns the path or file name, or null if cancelled.
export async function saveBinary(bytes, suggestedName, filters, mime = 'application/octet-stream') {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({ defaultPath: suggestedName, filters });
    if (!path) return null;
    await writeFile(path, bytes);
    return path;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: mime }));
  a.download = suggestedName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return suggestedName;
}

// Yes/no and message boxes. The native dialogs work in Tauri; browsers use confirm/alert.
export async function confirmDialog(message) {
  if (isTauri()) {
    const { ask } = await import('@tauri-apps/plugin-dialog');
    return ask(message, { title: 'Floorplanner', kind: 'warning' });
  }
  return window.confirm(message);
}

export async function alertDialog(message) {
  if (isTauri()) {
    const { message: msg } = await import('@tauri-apps/plugin-dialog');
    await msg(message, { title: 'Floorplanner', kind: 'error' });
    return;
  }
  window.alert(message);
}

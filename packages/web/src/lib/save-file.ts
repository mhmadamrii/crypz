import { DESKTOP } from './desktop'

/**
 * Hands `text` to the user as a file. The desktop app asks where to put it (a webview does not download an anchor);
 * the browser downloads it. Resolves false when the user cancelled the dialog.
 */
export async function saveText(name: string, text: string): Promise<boolean> {
  if (DESKTOP) {
    const [{ save }, { writeTextFile }] = await Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
    ])
    const path = await save({ defaultPath: name, filters: [{ name: 'Text', extensions: ['txt'] }] })
    if (!path) return false
    await writeTextFile(path, text)
    return true
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}

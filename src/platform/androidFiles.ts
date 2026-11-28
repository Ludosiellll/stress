import { ExportCancelled } from './errors';

/**
 * The files of the phone (phone spec §7; M-R18). In the Android web view a page download goes nowhere, and the app's
 * export_file writes into a folder file managers hide, so the phone uses the system dialogs of the official plugins:
 * `dialog` gives a content URI (tauri-plugin-dialog 2.8: «On Android, content URIs are returned»), and `fs` opens that
 * URI through the system (on mobile a URL is opened by the plugin's own Android code, with no scope and no permission).
 * The plugins are loaded here only, on demand: the laptop never loads them, and the Windows app does not have them.
 */

/**
 * The system «Сохранить» dialog with `name` offered, then `contents` written to the place chosen; gives back the name
 * (a content URI means nothing to the learner). Closed without a choice — rejects with ExportCancelled; a failed dialog
 * or write is passed on.
 */
export async function saveTextFile(name: string, contents: string): Promise<string> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  const uri = await save({ defaultPath: name });
  if (uri === null) throw new ExportCancelled();
  const { writeTextFile } = await import('@tauri-apps/plugin-fs');
  await writeTextFile(uri, contents);
  return name;
}

/**
 * The system file picker for one file, then its text; null when closed without a choice. No filter by type: file
 * managers name the type of a `.json` file differently, and a file that is not a copy is refused by the copy's check.
 */
export async function openTextFile(): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const uri = await open({ multiple: false, directory: false });
  if (uri === null) return null;
  const { readTextFile } = await import('@tauri-apps/plugin-fs');
  return readTextFile(uri);
}

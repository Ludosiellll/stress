import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openTextFile, saveTextFile } from './androidFiles';
import { ExportCancelled } from './errors';
import { createTauriPlatform } from './tauri';
import { createWebPlatform } from './web';

/**
 * The files of the phone (phone spec §7; M-R18): the system «Сохранить» dialog of the dialog plugin, then the fs plugin
 * writes the content URI it returned; restoring opens the system file picker and reads the chosen URI. The plugins' own
 * modules are replaced: the dialogs need a phone.
 */

const save = vi.fn<(o: unknown) => Promise<string | null>>();
const open = vi.fn<(o: unknown) => Promise<string | null>>();
const writeTextFile = vi.fn<(path: string, data: string) => Promise<void>>();
const readTextFile = vi.fn<(path: string) => Promise<string>>();

vi.mock('@tauri-apps/plugin-dialog', () => ({ save: (o: unknown) => save(o), open: (o: unknown) => open(o) }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  writeTextFile: (p: string, d: string) => writeTextFile(p, d),
  readTextFile: (p: string) => readTextFile(p),
}));

const invoke = vi.fn<(cmd: string, args?: unknown) => Promise<unknown>>();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (cmd: string, args?: unknown) => invoke(cmd, args) }));
vi.mock('@tauri-apps/api/app', () => ({ getVersion: vi.fn(), onBackButtonPress: vi.fn(), exit: vi.fn() }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-sql', () => ({ default: { load: vi.fn() } }));

const URI = 'content://com.android.externalstorage.documents/document/primary%3ADownload%2Ftrainer-export-2026-11-28.json';

beforeEach(() => {
  save.mockReset();
  open.mockReset();
  writeTextFile.mockReset();
  readTextFile.mockReset();
  invoke.mockReset();
});

describe('saveTextFile (phone spec §7)', () => {
  it('offers the name in the dialog, writes the contents to the URI it returned and gives the name back', async () => {
    save.mockResolvedValue(URI);
    writeTextFile.mockResolvedValue(undefined);
    await expect(saveTextFile('trainer-export-2026-11-28.json', '{"a":1}')).resolves.toBe('trainer-export-2026-11-28.json');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ defaultPath: 'trainer-export-2026-11-28.json' });
    expect(writeTextFile).toHaveBeenCalledTimes(1);
    expect(writeTextFile).toHaveBeenCalledWith(URI, '{"a":1}');
  });

  it('the dialog closed without a choice: ExportCancelled, nothing written', async () => {
    save.mockResolvedValue(null);
    const result = saveTextFile('report-2026-11-28.json', '{}');
    await expect(result).rejects.toBeInstanceOf(ExportCancelled);
    await expect(result).rejects.toBeInstanceOf(Error);
    expect(writeTextFile).not.toHaveBeenCalled();
  });

  it('a failed write is passed on as it came', async () => {
    save.mockResolvedValue(URI);
    const failure = new Error('failed to open file');
    writeTextFile.mockRejectedValue(failure);
    await expect(saveTextFile('trainer-export-2026-11-28.json', '{}')).rejects.toBe(failure);
  });

  it('a failed dialog is passed on as it came, not taken for a closed one', async () => {
    save.mockRejectedValue('dialog failed');
    await expect(saveTextFile('trainer-export-2026-11-28.json', '{}')).rejects.toBe('dialog failed');
  });
});

describe('openTextFile (phone spec §7)', () => {
  it('reads the chosen file: one file, no folder, no filter by type', async () => {
    open.mockResolvedValue(URI);
    readTextFile.mockResolvedValue('{"kind":"copy"}');
    await expect(openTextFile()).resolves.toBe('{"kind":"copy"}');
    expect(open).toHaveBeenCalledWith({ multiple: false, directory: false });
    expect(open.mock.calls[0]?.[0]).not.toHaveProperty('filters');
    expect(readTextFile).toHaveBeenCalledWith(URI);
  });

  it('the picker closed without a choice: null, nothing read', async () => {
    open.mockResolvedValue(null);
    await expect(openTextFile()).resolves.toBeNull();
    expect(readTextFile).not.toHaveBeenCalled();
  });

  it('a failed read is passed on', async () => {
    open.mockResolvedValue(URI);
    readTextFile.mockRejectedValue(new Error('no file descriptor'));
    await expect(openTextFile()).rejects.toThrow('no file descriptor');
  });
});

describe('createTauriPlatform: the files by device', () => {
  it('the phone saves through the dialog and opens through the picker; export_file is not sent', async () => {
    const platform = createTauriPlatform('mobile');
    save.mockResolvedValue(URI);
    writeTextFile.mockResolvedValue(undefined);
    await expect(platform.exportFile('trainer-export-2026-11-28.json', '{}')).resolves.toBe('trainer-export-2026-11-28.json');
    expect(writeTextFile).toHaveBeenCalledWith(URI, '{}');
    open.mockResolvedValue(URI);
    readTextFile.mockResolvedValue('text');
    expect(platform.openTextFile).not.toBeNull();
    await expect(platform.openTextFile?.()).resolves.toBe('text');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('the laptop keeps export_file and has no picker of its own (the page field chooses the file)', async () => {
    const platform = createTauriPlatform('desktop');
    invoke.mockResolvedValue('C:\\Users\\me\\Downloads\\trainer-export-2026-11-28.json');
    await expect(platform.exportFile('trainer-export-2026-11-28.json', '{}')).resolves.toBe('C:\\Users\\me\\Downloads\\trainer-export-2026-11-28.json');
    expect(invoke).toHaveBeenCalledWith('export_file', { name: 'trainer-export-2026-11-28.json', contents: '{}' });
    expect(platform.openTextFile).toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect(createTauriPlatform().openTextFile).toBeNull();
  });

  it('a browser has no picker of its own either', () => {
    expect(createWebPlatform('mobile').openTextFile).toBeNull();
    expect(createWebPlatform().openTextFile).toBeNull();
  });
});

describe('ExportCancelled', () => {
  it('is an Error with its own name', () => {
    const e = new ExportCancelled();
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('ExportCancelled');
  });
});

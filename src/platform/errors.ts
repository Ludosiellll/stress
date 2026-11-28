/**
 * The system «Сохранить» dialog of the phone closed without a choice (phone spec §7): `Platform.exportFile` rejects with
 * it, and the screen says nothing. Its own file: `index.ts` imports `tauri.ts`, which throws it.
 */
export class ExportCancelled extends Error {
  constructor() {
    super('Файл не выбран');
    this.name = 'ExportCancelled';
  }
}

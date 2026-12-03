/** PDF export's chord: the key, the gate, and the reason for each (decision-14).
 *
 *  **`CmdOrCtrl+E` is consumed even where the export is refused**, on the rule
 *  printing paid for twice and `lib/chord` now holds: registering no handler does
 *  not make a chord inert, it concedes it to the platform. **Whether any of the
 *  three engines binds `Ctrl+E` is unmeasured**, and consuming it means that never
 *  has to be answered.
 *
 *  **The gate is whether the active view registered a target** (`lib/pdf-target`):
 *  the markdown preview, and since TASK-77 a deck shown as slides. A view exports
 *  only where a print stylesheet has been written for it — a PDF of a table view
 *  or an XML tree would be paginated by rules written for something else, and
 *  nothing has looked at that paper. **So a later request to export other views is
 *  a request to write their print rules, not to widen the entry** — decision-6
 *  makes the source view where that would start.
 */
import { createChordHandler, type HandledChordEvent } from './chord';
import { basename, dirname, join } from './path';
import { isPdfExportAvailable } from './pdf-target';

/** `CmdOrCtrl+E`, as the native menu layer resolves it. */
export const PDF_EXPORT_CHORD_KEY = 'e';

export function createPdfExportChordHandler(deps: {
  onMac: boolean;
  exportPdf: () => void;
}): (event: HandledChordEvent) => void {
  return createChordHandler({
    key: PDF_EXPORT_CHORD_KEY,
    onMac: deps.onMac,
    isAllowed: isPdfExportAvailable,
    act: deps.exportPdf,
  });
}

/** The path the save dialog opens with: the document's own name carrying a `.pdf`
 *  extension, beside the document itself.
 *
 *  A leading dot is a name and not an extension (`.eslintrc` → `.eslintrc.pdf`),
 *  which is the same reading `kindFromName` takes of one. */
export function pdfDestinationFor(documentPath: string): string {
  const name = basename(documentPath);
  const dot = name.lastIndexOf('.');
  const file = `${dot > 0 ? name.slice(0, dot) : name}.pdf`;
  const dir = dirname(documentPath);
  return dir ? join(dir, file) : file;
}

/** Runs `exportPdf` unless one is already running, and answers which happened.
 *
 *  **A second export started while the first is still going is not merely
 *  wasteful.** On macOS `NSPrintOperation` raises
 *  `NSPrintOperationExistsException` when one is already in progress, and an
 *  Objective-C exception crossing back into Rust takes the process down rather
 *  than returning an error — and the export is asynchronous with no UI of its
 *  own, so the window keeps taking keystrokes for the whole of it. The Rust
 *  command refuses a concurrent export as well; this is what keeps the common
 *  double-press from turning into an error dialog rather than nothing at all.
 *
 *  The flag is cleared in `finally`, so a rejected export does not lock the
 *  entry for the rest of the session. */
let exportRunning = false;

export async function runExclusiveExport(exportPdf: () => Promise<void>): Promise<'ran' | 'skipped'> {
  if (exportRunning) {
    return 'skipped';
  }
  exportRunning = true;
  try {
    await exportPdf();
    return 'ran';
  } finally {
    exportRunning = false;
  }
}

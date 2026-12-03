import { afterEach, describe, expect, it } from 'vitest';
import type { ChordEvent, HandledChordEvent } from './chord';
import { setMarkdownPreviewActive } from './markdown-preview';
import { createPdfExportChordHandler, PDF_EXPORT_CHORD_KEY, pdfDestinationFor, runExclusiveExport } from './pdf-export';
import { setPdfTarget, slidePaper } from './pdf-target';
import { createPrintChordHandler } from './print';

function harness(onMac = true) {
  const calls = { prevented: 0, exported: 0 };
  const handler = createPdfExportChordHandler({
    onMac,
    exportPdf: () => {
      calls.exported += 1;
    },
  });
  const fire = (over: Partial<ChordEvent> = {}) => {
    const event: HandledChordEvent = {
      key: 'e',
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      ...over,
      preventDefault: () => {
        calls.prevented += 1;
      },
    };
    handler(event);
  };
  return { calls, fire };
}

describe('the PDF export chord', () => {
  const releases: (() => void)[] = [];
  afterEach(() => {
    setMarkdownPreviewActive(false);
    for (const release of releases.splice(0)) {
      release();
    }
  });

  it('is CmdOrCtrl+E', () => {
    expect(PDF_EXPORT_CHORD_KEY).toBe('e');
  });

  it('exports where the active view registered a target', () => {
    releases.push(setPdfTarget({ paper: null }));
    const { calls, fire } = harness();
    fire({ metaKey: true });
    expect(calls).toEqual({ prevented: 1, exported: 1 });
  });

  /* Whether any of the three engines binds Ctrl+E is unmeasured, and consuming
     the chord is what means it never has to be answered — the rule printing paid
     for with a `.csv` that WebView2 printed. */
  it('consumes the chord without exporting where no view registered a target', () => {
    const { calls, fire } = harness();
    fire({ metaKey: true });
    expect(calls).toEqual({ prevented: 1, exported: 0 });
  });

  it('leaves the print chord alone', () => {
    releases.push(setPdfTarget({ paper: null }));
    const { calls, fire } = harness();
    fire({ key: 'p', metaKey: true });
    expect(calls).toEqual({ prevented: 0, exported: 0 });
  });

  /* The two entries enabled and disabled together until TASK-77 (decision-14's
     amendment): a deck shown as slides exports and does not print, so each reads
     its own gate, and a view can open one without the other. */
  it('opens for a deck shown as slides while the print chord stays closed', () => {
    const calls = { printed: 0, exported: 0 };
    const printChord = createPrintChordHandler({
      onMac: true,
      print: () => {
        calls.printed += 1;
      },
    });
    const exportChord = createPdfExportChordHandler({
      onMac: true,
      exportPdf: () => {
        calls.exported += 1;
      },
    });
    const press = (key: string) => {
      const handler = key === 'p' ? printChord : exportChord;
      handler({ key, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, preventDefault: () => {} });
    };

    press('p');
    press('e');
    expect(calls).toEqual({ printed: 0, exported: 0 });

    const release = setPdfTarget({ paper: slidePaper(1280, 720) });
    press('p');
    press('e');
    expect(calls).toEqual({ printed: 0, exported: 1 });

    release();
    press('p');
    press('e');
    expect(calls).toEqual({ printed: 0, exported: 1 });
  });
});

describe('pdfDestinationFor', () => {
  it('offers the document its own name, beside the document', () => {
    expect(pdfDestinationFor('/docs/notes/report.md')).toBe('/docs/notes/report.pdf');
    expect(pdfDestinationFor('C:\\docs\\report.md')).toBe('C:\\docs\\report.pdf');
  });

  it('reads a leading dot as a name rather than an extension', () => {
    expect(pdfDestinationFor('/docs/.eslintrc')).toBe('/docs/.eslintrc.pdf');
  });

  it('appends to a name with no extension at all', () => {
    expect(pdfDestinationFor('/docs/README')).toBe('/docs/README.pdf');
  });

  it('answers a bare name with a bare name, so nothing invents a directory', () => {
    expect(pdfDestinationFor('report.md')).toBe('report.pdf');
  });
});

/* On macOS a second export while the first is running raises
   NSPrintOperationExistsException, which takes the process down rather than
   returning an error - and the export shows no UI of its own, so the window keeps
   taking keystrokes throughout. */
describe('runExclusiveExport', () => {
  function deferred() {
    let release = () => {};
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { promise, release };
  }

  it('runs the export when nothing else is running', async () => {
    let ran = 0;
    await expect(
      runExclusiveExport(async () => {
        ran += 1;
      }),
    ).resolves.toBe('ran');
    expect(ran).toBe(1);
  });

  it('skips a second export while the first is still running', async () => {
    const first = deferred();
    let started = 0;
    const running = runExclusiveExport(async () => {
      started += 1;
      await first.promise;
    });

    await expect(
      runExclusiveExport(async () => {
        started += 1;
      }),
    ).resolves.toBe('skipped');
    expect(started).toBe(1);

    first.release();
    await expect(running).resolves.toBe('ran');
  });

  it('lets the next export through once the first finishes', async () => {
    await runExclusiveExport(async () => {});
    await expect(runExclusiveExport(async () => {})).resolves.toBe('ran');
  });

  // A rejected export must not lock the entry for the rest of the session, which
  // is what would happen if the flag were cleared on the success path alone.
  it('clears the flag when the export rejects', async () => {
    await expect(
      runExclusiveExport(async () => {
        throw new Error('the pipeline refused');
      }),
    ).rejects.toThrow('the pipeline refused');
    await expect(runExclusiveExport(async () => {})).resolves.toBe('ran');
  });
});

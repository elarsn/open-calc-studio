// The user-facing "New" commands create a new estimate with newEstimate(), so
// it gets the build's default currency; newFile() stays for the imports, which
// merge a file's schedule onto the new tab. useFileOperations is mocked here
// (as in the existing button audits) so each command is checked on its own.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18next from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { StartSidebar } from '@/components/welcome/StartSidebar';
import { MobileWorkspace } from '@/components/mobile/MobileWorkspace';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import Backstage from '@/components/backstage/Backstage';
import { FileTabBar } from '@/components/layout/FileTabBar';

const ops = vi.hoisted(() => ({
  newFile: vi.fn(), newEstimate: vi.fn(),
  openFile: vi.fn(async () => {}), saveFile: vi.fn(async () => {}), saveFileAs: vi.fn(async () => {}), openRecentFile: vi.fn(async () => {}),
}));
vi.mock('@/hooks/useFileOperations', () => ({ useFileOperations: () => ops }));
// The Excel/CSV import reads the file in a Web Worker (not in jsdom) and then
// asks for a column mapping; both are replaced so the handler can be reached.
vi.mock('@/services/importers/importWorkerClient', () => ({
  runImportWorker: vi.fn(async () => ({ headers: ['Description', 'Quantity'], rows: [['Concrete', '2']], sourceName: 'table.csv' })),
}));
vi.mock('@/components/backstage/ColumnMappingDialog', () => ({
  default: ({ open, onConfirm }: { open: boolean; onConfirm: (mapping: string[]) => void }) =>
    open ? <button type="button" className="stub-mapping-confirm" onClick={() => onConfirm(['description', 'quantity'])}>confirm</button> : null,
}));

const initial = useAppStore.getState();
let node: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.restoreAllMocks();
});

function byText(text: string): HTMLButtonElement {
  const button = [...node.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === text);
  expect(button, text).toBeTruthy();
  return button!;
}
async function click(button: HTMLElement) { await act(async () => button.click()); }
function expectNewEstimateOnly() {
  expect(ops.newEstimate).toHaveBeenCalledOnce();
  expect(ops.newFile).not.toHaveBeenCalled();
}

it('Start: the New button calls newEstimate', async () => {
  const close = vi.fn();
  await act(async () => root.render(<StartSidebar onClose={close} onLoadVoorbeeld={vi.fn()} />));
  await click(node.querySelector<HTMLButtonElement>('.start-action-btn--primary')!);
  expectNewEstimateOnly();
  expect(close).toHaveBeenCalled();
});

it('Start: the wizard button calls newEstimate when no estimate is open, and nothing when one is', async () => {
  await act(async () => root.render(<StartSidebar onClose={vi.fn()} onLoadVoorbeeld={vi.fn()} />));
  await click(byText(i18next.t('wizardUI.title')));
  expectNewEstimateOnly();
  vi.clearAllMocks();
  useAppStore.getState().addDocument({ id: 'open', fileName: 'Open' });
  await click(byText(i18next.t('wizardUI.title')));
  expect(ops.newEstimate).not.toHaveBeenCalled();
  expect(ops.newFile).not.toHaveBeenCalled();
});

it('Mobile: the welcome button calls newEstimate', async () => {
  await act(async () => root.render(<MobileWorkspace />));
  await click(byText(i18next.t('newBudget')));
  expectNewEstimateOnly();
});

it('Mobile: the New button in an open estimate calls newEstimate', async () => {
  useAppStore.getState().addDocument({ id: 'open', fileName: 'Open', items: [] });
  await act(async () => root.render(<MobileWorkspace />));
  await click(byText(i18next.t('mobile.new')));
  expectNewEstimateOnly();
});

it('Arkiv: the New menu item calls newEstimate', async () => {
  await act(async () => root.render(<Backstage open onClose={vi.fn()} onOpenSettings={vi.fn()} />));
  await click(backstageItem('new'));
  expectNewEstimateOnly();
});

it('Tab bar: the + button calls newEstimate', async () => {
  useAppStore.getState().addDocument({ id: 'open', fileName: 'Open', items: [] });
  await act(async () => root.render(<FileTabBar />));
  await click(node.querySelector<HTMLButtonElement>('.file-tab-add')!);
  expectNewEstimateOnly();
});

// ── Guard against the mislabel: every Backstage import still starts from newFile() ──
// Each handler opens a browser file picker (jsdom is not Tauri). The picker is
// captured and given a file, so the handler runs to the point where it creates
// the tab and merges the imported schedule.

function backstageItem(key: string): HTMLButtonElement {
  const label = i18next.t(key, { ns: 'backstage' });
  const item = [...node.querySelectorAll<HTMLButtonElement>('.backstage-item')].find(b => b.querySelector('.backstage-item-label')?.textContent === label);
  expect(item, label).toBeTruthy();
  return item!;
}

async function runImport(pick: (buttons: HTMLButtonElement[]) => HTMLButtonElement, file: File) {
  let picker: HTMLInputElement | undefined;
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) { picker = this; });
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  await act(async () => root.render(<Backstage open onClose={vi.fn()} onOpenSettings={vi.fn()} />));
  await click(backstageItem('import'));
  const buttons = [...node.querySelectorAll<HTMLButtonElement>('.bs-panel-options button:not([data-library-import])')];
  await click(pick(buttons));
  await vi.waitFor(() => expect(picker).toBeTruthy());
  Object.defineProperty(picker!, 'files', { value: [file] });
  await act(async () => { await (picker!.onchange as (e: unknown) => unknown)({ target: picker }); });
}

function expectNewFileOnly() {
  expect(ops.newFile).toHaveBeenCalledOnce();
  expect(ops.newEstimate).not.toHaveBeenCalled();
}

it('Import IFC still calls newFile', async () => {
  const step = 'ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n';
  await runImport(buttons => buttons[0], new File([step], 'model.ifc'));
  await vi.waitFor(() => expect(ops.newFile).toHaveBeenCalled());
  expectNewFileOnly();
});

it('Import of an XML format (CUF) still calls newFile', async () => {
  await runImport(buttons => buttons[1], new File(['<?xml version="1.0"?><CUF><PROJECTGEGEVENS PROJECTNAAM="Dutch"/></CUF>'], 'budget.cuf'));
  await vi.waitFor(() => expect(ops.newFile).toHaveBeenCalled());
  expectNewFileOnly();
});

it('Import Excel/CSV with column mapping still calls newFile', async () => {
  await runImport(buttons => buttons[2], new File(['Description;Quantity\nConcrete;2\n'], 'table.csv'));
  const confirm = await vi.waitFor(() => { const b = node.querySelector<HTMLButtonElement>('.stub-mapping-confirm'); expect(b).toBeTruthy(); return b!; });
  await click(confirm);
  expectNewFileOnly();
});

it('Import FIEBDC-3 (BC3) still calls newFile', async () => {
  const bc3 = '~V|SOFT|FIEBDC-3/2016|Test|\r\n~C|ROOT##||Root|0|010125|0|\r\n';
  await runImport(buttons => buttons[8], new File([bc3], 'budget.bc3'));
  await vi.waitFor(() => expect(ops.newFile).toHaveBeenCalled());
  expectNewFileOnly();
});

it('Import through an extension importer still calls newFile', async () => {
  useAppStore.setState({
    installedExtensions: { 'test-ext': { id: 'test-ext', status: 'enabled', manifest: {} } } as never,
    extensionImporters: [{ extensionId: 'test-ext', id: 'test-import', name: 'Test format', description: '', fileExtensions: ['.tst'], icon: '',
      handler: async () => ({ schedule: { name: 'Test' }, items: [] }) }] as never,
  });
  await runImport(buttons => buttons.find(b => b.textContent?.includes('Test format'))!, new File(['x'], 'budget.tst'));
  await vi.waitFor(() => expect(ops.newFile).toHaveBeenCalled());
  expectNewFileOnly();
});

it('Ctrl+N calls newEstimate', async () => {
  function Harness() { useKeyboardShortcuts(); return <div className="shortcut-target" tabIndex={0} />; }
  await act(async () => root.render(<Harness />));
  const target = node.querySelector<HTMLElement>('.shortcut-target')!;
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true })); });
  expectNewEstimateOnly();
});

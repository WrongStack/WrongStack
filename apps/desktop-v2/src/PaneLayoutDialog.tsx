import { X } from 'lucide-react';
import { useDesktopText } from './desktop-i18n';
import { Modal } from './Modal';
import {
  defaultPaneLayout,
  type PaneLayout,
  paneBounds,
  paneIds,
  paneLabels,
  panePresets,
} from './pane-layout';
import { usePaneLayout } from './pane-layout-context';
import { Button } from './ui';
import './pane-layout-dialog.css';

export function PaneLayoutDialog({ onClose }: { onClose: () => void }) {
  const { t } = useDesktopText();
  const layout = usePaneLayout();
  if (!layout) return null;
  const { panes, apply } = layout;
  const title = t('workspaceDialog.layout');
  return (
    <Modal onClose={onClose} title={title} className="pane-layout-modal">
      <div className="pane-layout-dialog">
        <header>
          <h2>{title}</h2>
          <Button
            variant="icon"
            size="icon-sm"
            aria-label="Close layout settings"
            onClick={onClose}
          >
            <X size={16} />
          </Button>
        </header>
        <div className="pane-layout-body">
          <p>
            Resize by dragging a pane edge, using the arrow keys on its divider, or entering a width
            here. Narrow windows adapt without changing saved widths.
          </p>
          <fieldset className="pane-layout-presets">
            <legend>Layout presets</legend>
            {Object.entries(panePresets).map(([name, preset]) => (
              <button
                className="pane-layout-preset"
                key={name}
                type="button"
                aria-pressed={paneIds.every(
                  (id) =>
                    panes[id].open === preset[id].open && panes[id].width === preset[id].width,
                )}
                onClick={() => apply(preset)}
              >
                <span className="pane-layout-thumbnail" aria-hidden="true">
                  {preset.explorer.open && <i className="pane-layout-thumbnail-explorer" />}
                  {preset.fileTree.open && <i className="pane-layout-thumbnail-tree" />}
                  <i className="pane-layout-thumbnail-center" />
                  {preset.inspector.open && <i className="pane-layout-thumbnail-inspector" />}
                </span>
                <span>{name}</span>
              </button>
            ))}
          </fieldset>
          <form
            id="pane-layout-form"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const next: PaneLayout = { ...panes };
              for (const id of paneIds) {
                const width = Number(data.get(`${id}-width`));
                if (
                  !Number.isInteger(width) ||
                  width < paneBounds[id].min ||
                  width > paneBounds[id].max
                )
                  return;
                next[id] = { width, open: data.has(`${id}-visible`) };
              }
              apply(next);
            }}
          >
            {paneIds.map((id) => (
              <div className="pane-layout-row" key={`${id}:${panes[id].width}:${panes[id].open}`}>
                <label>
                  <input type="checkbox" name={`${id}-visible`} defaultChecked={panes[id].open} />
                  {paneLabels[id]}
                </label>
                <label>
                  <input
                    type="number"
                    name={`${id}-width`}
                    aria-label={`${paneLabels[id]} width`}
                    defaultValue={panes[id].width}
                    {...paneBounds[id]}
                    required
                  />{' '}
                  px
                </label>
              </div>
            ))}
          </form>
          {layout.storageFailed && (
            <p role="alert">The layout changed, but could not be saved on this device.</p>
          )}
        </div>
        <footer className="pane-layout-actions">
          <Button variant="secondary" size="sm" onClick={() => apply(defaultPaneLayout)}>
            Reset layout
          </Button>
          <Button variant="primary" size="sm" type="submit" form="pane-layout-form">
            Apply pane settings
          </Button>
        </footer>
      </div>
    </Modal>
  );
}

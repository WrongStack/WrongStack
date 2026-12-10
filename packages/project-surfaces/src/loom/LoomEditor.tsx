import {
  type EditModel,
  freshNodeId,
  NODE_TYPES,
  type NodeType,
  nodeDefaults,
  PipelineEditDoc,
} from '@wrongstack/loom/edit';
import type { LoomIssueView, LoomWritableTier } from '@wrongstack/webui-protocol';
import { Copy, Play, Save, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSurfaceHost } from '../host';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { type CanvasSelection, LoomEditorCanvas } from './LoomEditorCanvas';
import { EdgeInspector, type EditOp, NodeInspector, PipelineInspector } from './LoomInspector';
import { sendLoom } from './LoomRunView';
import { useItemDraft } from './loom-draft';
import { INPUT_CLASS } from './loom-fields';
import { requestLoom, useLoomReply, useLoomStore } from './loom-store';

/** A YAML text box: the host's code editor when it has one, else a textarea. */
export function CodeText({
  value,
  onChange,
  language,
  readOnly,
}: {
  value: string;
  onChange(value: string): void;
  language: 'yaml' | 'markdown';
  readOnly?: boolean | undefined;
}) {
  const host = useSurfaceHost();
  const Editor = host.CodeEditor;
  if (Editor) {
    return <Editor value={value} onChange={onChange} language={language} readOnly={readOnly} />;
  }
  return (
    <textarea
      className="h-full min-h-[320px] w-full resize-none rounded-md border border-input bg-background p-2 font-mono text-xs"
      spellCheck={false}
      readOnly={readOnly}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function apply(doc: PipelineEditDoc, op: EditOp): void {
  switch (op.op) {
    case 'node.field':
      doc.setNodeField(op.id, op.key, op.value);
      return;
    case 'node.rename':
      doc.renameNode(op.from, op.to);
      return;
    case 'node.remove':
      doc.removeNode(op.id);
      return;
    case 'edge.set':
      doc.setEdge(op.index, op.patch);
      return;
    case 'edge.remove':
      doc.removeEdge(op.index);
      return;
    case 'edge.move':
      doc.moveEdge(op.index, op.to);
      return;
    case 'meta':
      doc.setMeta(op.key, op.value as string | string[] | undefined);
      return;
    case 'input.set':
      doc.setInput(op.name, op.def);
      return;
    case 'input.rename':
      doc.renameInput(op.from, op.to);
      return;
    case 'var.set':
      doc.setVar(op.name, op.value);
      return;
  }
}

/** Issues under `nodes.<id>`, by node, worst first. */
function problemsByNode(issues: LoomIssueView[]): Map<string, 'error' | 'warning'> {
  const out = new Map<string, 'error' | 'warning'>();
  for (const issue of issues) {
    const id = /^nodes\.([^.[]+)/.exec(issue.path)?.[1];
    if (!id) continue;
    if (issue.severity === 'error' || !out.has(id)) out.set(id, issue.severity);
  }
  return out;
}

function scopeOf(model: EditModel): string[] {
  return [
    ...Object.keys(model.inputs).map((n) => `inputs.${n}`),
    ...Object.keys(model.vars).map((n) => `vars.${n}`),
    ...Object.keys(model.nodes).flatMap((n) => [`${n}.output`, `${n}.ok`]),
  ];
}

export type EditorOpen = { ref: string } | { create: { tier: LoomWritableTier; id: string } };

interface Props {
  open: EditorOpen;
  available: boolean;
  onClose(): void;
  /** Open the start form of a saved pipeline. */
  onRun(ref: string): void;
  /** Open another item (after a duplicate). */
  onOpen(open: EditorOpen): void;
}

/**
 * The pipeline editor: a canvas with a node palette, an inspector for the
 * selection, a YAML tab, validation as you type, and save pinned to the
 * version that was opened.
 */
export function LoomEditor({ open, available, onClose, onRun, onOpen }: Props) {
  const { t } = useAppTranslation('activity');
  const draft = useItemDraft(
    'pipeline',
    'ref' in open
      ? { ref: open.ref }
      : {
          create: {
            ...open.create,
            text: PipelineEditDoc.create(open.create.id).toString(),
          },
        },
  );
  const state = useLoomStore((s) => s.state);
  const catalog = useLoomStore((s) => s.catalog);
  const [tab, setTab] = useState<'graph' | 'yaml'>('graph');
  const inspectorId = useId();
  const inspectorRef = useRef<HTMLElement>(null);
  const [selection, setSelection] = useState<CanvasSelection>(null);
  const [opError, setOpError] = useState<string | null>(null);
  const [saveTier, setSaveTier] = useState<LoomWritableTier>(
    'create' in open ? open.create.tier : 'user',
  );
  const [copyId, setCopyId] = useState('');
  const [copyToken, setCopyToken] = useState<string | null>(null);
  const lastGood = useRef<EditModel | null>(null);

  useEffect(() => {
    if (!catalog && available) sendLoom('loom.catalog.get');
  }, [catalog, available]);

  const parsed = useMemo(() => {
    if (draft.text === null) return { model: null, error: null as string | null };
    try {
      const model = PipelineEditDoc.parse(draft.text).model();
      lastGood.current = model;
      return { model, error: null };
    } catch (err) {
      return { model: lastGood.current, error: (err as Error).message };
    }
  }, [draft.text]);
  const model = parsed.model;
  const readOnly = !draft.editable;

  const run = (op: EditOp) => {
    if (draft.text === null || readOnly) return;
    try {
      const doc = PipelineEditDoc.parse(draft.text);
      apply(doc, op);
      setOpError(null);
      draft.setText(doc.toString());
      if (op.op === 'node.rename' && selection?.kind === 'node' && selection.id === op.from) {
        setSelection({ kind: 'node', id: op.to });
      }
      if (op.op === 'node.remove' || op.op === 'edge.remove') setSelection(null);
    } catch (err) {
      setOpError((err as Error).message);
    }
  };

  const addNode = (type: NodeType) => {
    if (draft.text === null || readOnly) return;
    try {
      const doc = PipelineEditDoc.parse(draft.text);
      const id = freshNodeId(doc, type);
      doc.addNode(id, nodeDefaults(type));
      // Placed after the selected node, it is wired in at once.
      if (selection?.kind === 'node' && doc.hasNode(selection.id)) {
        doc.addEdge({ from: selection.id, to: id });
      }
      draft.setText(doc.toString());
      setSelection({ kind: 'node', id });
      setOpError(null);
    } catch (err) {
      setOpError((err as Error).message);
    }
  };

  const connect = (from: string, to: string) => {
    if (draft.text === null || readOnly) return;
    try {
      const doc = PipelineEditDoc.parse(draft.text);
      const index = doc.addEdge({ from, to });
      draft.setText(doc.toString());
      setSelection({ kind: 'edge', index });
    } catch (err) {
      setOpError((err as Error).message);
    }
  };

  const deleteSelection = (nodes: string[], edges: number[]) => {
    if (draft.text === null || readOnly) return;
    try {
      const doc = PipelineEditDoc.parse(draft.text);
      // Delete edges by original index before removing nodes, which also removes incident edges.
      for (const index of edges.sort((a, b) => b - a)) doc.removeEdge(index);
      for (const id of nodes) doc.removeNode(id);
      draft.setText(doc.toString());
      setSelection(null);
      setOpError(null);
    } catch (error) {
      setOpError((error as Error).message);
    }
  };

  const copyReply = useLoomReply(copyToken);
  useEffect(() => {
    if (copyReply?.type !== 'loom.result') return;
    const result = copyReply.payload as { ok: boolean; message: string };
    if (result.ok) onOpen({ ref: `user:${copyId}` });
    else setOpError(result.message);
    setCopyToken(null);
  }, [copyReply, copyId, onOpen]);

  const issues = draft.issues;
  const errors = issues.filter((i) => i.severity === 'error');
  const problems = useMemo(() => problemsByNode(issues), [issues]);
  const ctx = useMemo(
    () => ({
      catalog,
      library: state?.library ?? [],
      scope: model ? scopeOf(model) : [],
      nodes: model ? Object.keys(model.nodes) : [],
    }),
    [catalog, state, model],
  );

  if (draft.loadError) {
    return (
      <div className="flex flex-col gap-2 p-3 text-sm">
        <p role="alert" className="wrap-anywhere text-destructive">
          {draft.loadError}
        </p>
        <Button type="button" variant="outline" size="sm" className="w-fit" onClick={onClose}>
          {t('loom.editor.close')}
        </Button>
      </div>
    );
  }
  if (draft.text === null || !model) {
    return (
      <p role="status" className="p-3 text-sm text-muted-foreground">
        {t('loom.loading')}
      </p>
    );
  }

  const isNew = draft.base === 'new';
  const ref = isNew ? null : `${draft.tier}:${draft.id}`;
  const idMismatch = !isNew && model.id !== draft.id;
  const canSave =
    available &&
    !readOnly &&
    !draft.saving &&
    (draft.dirty || isNew) &&
    errors.length === 0 &&
    parsed.error === null &&
    !idMismatch &&
    /^[a-z0-9][a-z0-9._-]{0,63}$/.test(model.id);
  const pipelineIssues = issues.filter((i) => !/^(nodes|edges)/.test(i.path));
  const selectedNode =
    selection?.kind === 'node' && model.nodes[selection.id] ? selection.id : null;
  const selectedEdge =
    selection?.kind === 'edge' ? model.edges.find((e) => e.index === selection.index) : undefined;

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        if (value === 'graph' || value === 'yaml') setTab(value);
      }}
      className="@container flex h-full min-h-0 min-w-0 flex-col gap-2 overflow-y-auto overscroll-contain"
      data-testid="loom-editor"
    >
      <datalist id="loom-scope">
        {ctx.scope.map((name) => (
          <option key={name} value={`{{ ${name} }}`} />
        ))}
      </datalist>
      <header className="flex shrink-0 flex-wrap items-center gap-2">
        <h2 className="min-w-0 wrap-anywhere text-base font-semibold">
          {ref ?? t('loom.editor.newPipeline')}
          {draft.dirty ? <span className="ml-1 text-warning">•</span> : null}
        </h2>
        {readOnly ? (
          <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground text-xs">
            {t('loom.editor.readOnly')}
          </span>
        ) : null}
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2 pointer-coarse:[&_button]:min-h-11">
          {readOnly ? (
            <>
              <input
                className={cn(INPUT_CLASS, 'w-40 max-w-full font-mono text-xs')}
                aria-label={t('loom.editor.copyId')}
                placeholder={t('loom.editor.copyId')}
                value={copyId}
                onChange={(e) => setCopyId(e.target.value.trim())}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!available || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(copyId) || !ref}
                onClick={() =>
                  setCopyToken(
                    requestLoom('loom.item.duplicate', {
                      kind: 'pipeline',
                      from: ref,
                      tier: 'user',
                      id: copyId,
                    }),
                  )
                }
              >
                <Copy className="h-3.5 w-3.5" />
                {t('loom.editor.duplicate')}
              </Button>
            </>
          ) : null}
          {isNew && !readOnly ? (
            <select
              className="h-9 rounded-md border border-input bg-background px-2 text-xs"
              value={saveTier}
              aria-label={t('loom.editor.tier')}
              onChange={(e) => setSaveTier(e.target.value as LoomWritableTier)}
            >
              <option value="user">{t('loom.editor.tierUser')}</option>
              <option value="project">{t('loom.editor.tierProject')}</option>
            </select>
          ) : null}
          {!readOnly ? (
            <Button
              type="button"
              size="sm"
              disabled={!canSave}
              onClick={() => draft.save(isNew ? { tier: saveTier, id: model.id } : undefined)}
            >
              <Save className="h-3.5 w-3.5" />
              {draft.saving ? t('loom.editor.saving') : t('loom.editor.save')}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!ref || draft.dirty}
            title={draft.dirty ? t('loom.editor.saveFirst') : undefined}
            onClick={() => ref && onRun(ref)}
          >
            <Play className="h-3.5 w-3.5" />
            {t('loom.start.run')}
          </Button>
          <button
            type="button"
            className="inline-flex min-w-8 items-center justify-center rounded px-1 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-w-11"
            aria-label={t('loom.editor.close')}
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>
      {draft.result ? (
        <p
          role={draft.result.ok ? 'status' : 'alert'}
          className={cn(
            'shrink-0 wrap-anywhere text-xs',
            draft.result.ok ? 'text-success' : 'text-destructive',
          )}
        >
          {draft.result.message}
        </p>
      ) : null}
      {idMismatch ? (
        <p role="alert" className="shrink-0 wrap-anywhere text-xs text-destructive">
          {t('loom.editor.idMismatch', { id: draft.id })}
        </p>
      ) : null}
      {opError || parsed.error ? (
        <p
          role="alert"
          className="shrink-0 wrap-anywhere whitespace-pre-wrap text-xs text-destructive"
        >
          {opError ?? parsed.error}
        </p>
      ) : null}
      <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 text-xs">
        <TabsList
          aria-label={ref ?? t('loom.editor.newPipeline')}
          className="min-h-0 rounded-lg bg-muted/40"
        >
          {(['graph', 'yaml'] as const).map((id) => (
            <TabsTrigger
              key={id}
              value={id}
              className="rounded-md px-2 py-1 text-xs pointer-coarse:min-h-11"
            >
              {t(`loom.editor.tab.${id}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-controls={inspectorId}
          className="pointer-coarse:min-h-11 @3xl:hidden"
          onClick={() => {
            inspectorRef.current?.scrollIntoView({ block: 'start' });
            inspectorRef.current?.focus({ preventScroll: true });
          }}
        >
          {t('loom.editor.settings')}
        </Button>
        <span role="status" className="ml-auto text-muted-foreground">
          {errors.length
            ? t('loom.editor.errors', { count: errors.length })
            : t('loom.editor.valid')}
        </span>
      </div>
      <div className="grid min-w-0 flex-1 auto-rows-max grid-cols-[minmax(0,1fr)] gap-2 @3xl:min-h-0 @3xl:auto-rows-fr @3xl:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
        <TabsContent
          value={tab}
          className="mt-0 flex min-h-80 min-w-0 flex-col overflow-hidden rounded-lg border border-border/60"
        >
          {tab === 'graph' ? (
            <>
              {!readOnly ? (
                <div
                  className="flex flex-wrap gap-1 border-border/60 border-b p-1"
                  data-testid="loom-palette"
                >
                  {NODE_TYPES.map((type) => (
                    <button
                      key={type}
                      type="button"
                      className="rounded border border-border px-2 py-1 text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11"
                      title={t(`loom.nodeType.${type}`)}
                      onClick={() => addNode(type)}
                    >
                      + {type}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="min-h-80 min-w-0 flex-1 @3xl:min-h-0">
                <LoomEditorCanvas
                  model={model}
                  selection={selection}
                  onSelect={setSelection}
                  onConnect={connect}
                  onDelete={deleteSelection}
                  problems={problems}
                  readOnly={readOnly}
                />
              </div>
            </>
          ) : (
            <div className="min-h-0 flex-1 p-1">
              <CodeText
                value={draft.text}
                onChange={(text) => draft.setText(text)}
                language="yaml"
                readOnly={readOnly}
              />
            </div>
          )}
        </TabsContent>
        <aside
          id={inspectorId}
          ref={inspectorRef}
          tabIndex={-1}
          aria-label={t('loom.editor.settings')}
          className="min-h-0 min-w-0 scroll-mt-2 rounded-lg border border-border/60 p-3 wrap-anywhere text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @3xl:overflow-auto"
        >
          {selectedNode ? (
            <NodeInspector
              key={selectedNode}
              id={selectedNode}
              model={model}
              ctx={ctx}
              issues={issues.filter(
                (i) =>
                  i.path === `nodes.${selectedNode}` || i.path.startsWith(`nodes.${selectedNode}.`),
              )}
              apply={run}
              readOnly={readOnly}
            />
          ) : selectedEdge ? (
            <EdgeInspector edge={selectedEdge} model={model} apply={run} readOnly={readOnly} />
          ) : (
            <PipelineInspector
              model={model}
              ctx={ctx}
              issues={pipelineIssues}
              apply={run}
              readOnly={readOnly}
            />
          )}
        </aside>
      </div>
    </Tabs>
  );
}

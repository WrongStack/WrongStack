import type {
  LoomIssueView,
  LoomItemKind,
  LoomItemView,
  LoomResultView,
  LoomValidationView,
  LoomWritableTier,
} from '@wrongstack/webui-protocol';
import { useEffect, useRef, useState } from 'react';
import { requestLoom, useLoomReply } from './loom-store';

/**
 * The text of one library item being edited, and what the server says about
 * it: the hash it was opened at (every save is pinned to it), validation of
 * the current text, and the result of the last save.
 */
export interface ItemDraft {
  kind: LoomItemKind;
  /** Null until the item has loaded (a new item is ready at once). */
  text: string | null;
  setText(text: string): void;
  tier: LoomWritableTier | 'bundled';
  id: string;
  /** The hash the draft was opened (or last saved) at; 'new' for an unsaved item. */
  base: string;
  editable: boolean;
  dirty: boolean;
  issues: LoomIssueView[];
  /** False while the text is not YAML. */
  parsed: boolean;
  loadError: string | null;
  saving: boolean;
  /** The outcome of the last save. */
  result: { ok: boolean; message: string } | null;
  save(target?: { tier: LoomWritableTier; id: string }): void;
  /** Read the item again (after a restore changed it). */
  reload(): void;
}

const VALIDATE_DELAY_MS = 350;

export function useItemDraft(
  kind: LoomItemKind,
  open: { ref: string } | { create: { tier: LoomWritableTier; id: string; text: string } },
): ItemDraft {
  const [text, setText] = useState<string | null>('create' in open ? open.create.text : null);
  const [saved, setSaved] = useState<string | null>('create' in open ? null : null);
  const [tier, setTier] = useState<LoomWritableTier | 'bundled'>(
    'create' in open ? open.create.tier : 'user',
  );
  const [id, setId] = useState('create' in open ? open.create.id : '');
  const [base, setBase] = useState('new');
  const [editable, setEditable] = useState('create' in open);
  const [loadToken, setLoadToken] = useState<string | null>(null);
  const [validateToken, setValidateToken] = useState<string | null>(null);
  const [saveToken, setSaveToken] = useState<string | null>(null);
  const [result, setResult] = useState<ItemDraft['result']>(null);
  const savingText = useRef<string | null>(null);
  const openKey = 'ref' in open ? open.ref : `new:${open.create.tier}:${open.create.id}`;

  useEffect(() => {
    savingText.current = null;
    setSaveToken(null);
    setValidateToken(null);
    setLoadError(null);
    setResult(null);
    if ('ref' in open) {
      setText(null);
      setLoadToken(requestLoom('loom.item.get', { kind, ref: open.ref }));
    } else {
      setLoadToken(null);
      setText(open.create.text);
      setSaved(null);
      setTier(open.create.tier);
      setId(open.create.id);
      setBase('new');
      setEditable(true);
    }
    // Reload only when another item is opened.
  }, [openKey, kind]);

  const loaded = useLoomReply(loadToken);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    if (!loaded) return;
    if (loaded.type === 'loom.error') {
      setLoadError((loaded.payload as { message: string }).message);
      return;
    }
    const item = loaded.payload as LoomItemView;
    setLoadError(null);
    setText(item.text);
    setSaved(item.text);
    setTier(item.tier);
    setId(item.id);
    setBase(item.hash);
    setEditable(item.editable);
  }, [loaded]);

  useEffect(() => {
    if (text === null) return;
    const timer = setTimeout(() => {
      setValidateToken(requestLoom('loom.validate', { kind, text }));
    }, VALIDATE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, kind]);
  const validation = useLoomReply(validateToken);
  const view =
    validation?.type === 'loom.validation' ? (validation.payload as LoomValidationView) : null;

  const saveReply = useLoomReply(saveToken);
  useEffect(() => {
    if (!saveReply) return;
    if (saveReply.type === 'loom.error') {
      setResult({ ok: false, message: (saveReply.payload as { message: string }).message });
    } else {
      const r = saveReply.payload as LoomResultView;
      setResult({ ok: r.ok, message: r.message });
      if (r.ok && r.hash) {
        setBase(r.hash);
        setSaved(savingText.current);
        if (r.ref) {
          const [t, i] = r.ref.split(':');
          if (t === 'user' || t === 'project') setTier(t);
          if (i) setId(i);
        }
      }
    }
    setSaveToken(null);
  }, [saveReply]);

  return {
    kind,
    text,
    setText: (next) => {
      setText(next);
      setResult(null);
    },
    tier,
    id,
    base,
    editable,
    dirty: text !== null && text !== saved,
    issues: view?.issues ?? [],
    parsed: view?.parsed ?? true,
    loadError,
    saving: saveToken !== null,
    result,
    reload() {
      if ('ref' in open || base !== 'new') {
        const ref = 'ref' in open ? open.ref : `${tier}:${id}`;
        setLoadToken(requestLoom('loom.item.get', { kind, ref }));
      }
    },
    save(target) {
      if (text === null) return;
      const to = target ?? (tier === 'bundled' ? null : { tier, id });
      if (!to) return;
      // Saving under another tier or id is a new item there.
      const pinned = target && (target.tier !== tier || target.id !== id) ? 'new' : base;
      savingText.current = text;
      setResult(null);
      setSaveToken(
        requestLoom('loom.item.save', { kind, tier: to.tier, id: to.id, text, base: pinned }),
      );
    },
  };
}

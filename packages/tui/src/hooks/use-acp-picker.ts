import { useCallback, useRef, useState } from 'react';
import {
  type AcpPickerHost,
  type AcpPickerState,
  adjacentAcpChoice,
  buildAcpPickerRows,
  filterAcpChoices,
  INITIAL_ACP_PICKER_STATE,
} from '../acp-settings-picker-model.js';
import type { KeyEvent } from '../components/input.js';
import { pickerBackspace } from '../picker-text-input.js';

export interface AcpPickerController {
  acpPicker: AcpPickerState;
  openAcpPicker: (agentId: string) => void;
  closeAcpPicker: () => void;
  handleAcpPickerKey: (input: string, key: KeyEvent, isEnter: boolean) => boolean;
}

export function useAcpPicker(acpPickerHost?: AcpPickerHost | undefined): AcpPickerController {
  const [acpPicker, setAcpPicker] = useState<AcpPickerState>(INITIAL_ACP_PICKER_STATE);
  const stateRef = useRef(acpPicker);
  stateRef.current = acpPicker;
  const seqRef = useRef(0);

  const loadAgent = useCallback(
    async (agentId: string, bypassCache = false) => {
      if (!acpPickerHost) {
        setAcpPicker((prev) => ({
          ...prev,
          loading: false,
          hint: 'ACP settings host is unavailable in this session.',
        }));
        return;
      }
      const version = ++seqRef.current;
      setAcpPicker((prev) => ({
        ...prev,
        open: true,
        agentId,
        loading: true,
        hint: undefined,
      }));
      try {
        const snap = await acpPickerHost.load(agentId, bypassCache);
        if (seqRef.current !== version) return;
        setAcpPicker((prev) => ({
          ...prev,
          loading: false,
          options: snap.options,
          modes: snap.modes,
          rowSelected: Math.min(
            prev.rowSelected,
            Math.max(0, snap.options.length + snap.modes.length - 1),
          ),
          hint: undefined,
        }));
      } catch (err) {
        if (seqRef.current !== version) return;
        setAcpPicker((prev) => ({
          ...prev,
          loading: false,
          hint: err instanceof Error ? err.message : String(err),
        }));
      }
    },
    [acpPickerHost],
  );

  const openAcpPicker = useCallback(
    (agentId: string) => {
      if (!agentId) return;
      setAcpPicker({
        ...INITIAL_ACP_PICKER_STATE,
        open: true,
        agentId,
        loading: true,
      });
      void loadAgent(agentId, false);
    },
    [loadAgent],
  );

  const closeAcpPicker = useCallback(() => {
    seqRef.current++;
    setAcpPicker(INITIAL_ACP_PICKER_STATE);
  }, []);

  const applyChoice = useCallback(
    async (kind: 'option' | 'mode', optionId: string, value: string, label: string) => {
      const cur = stateRef.current;
      if (!acpPickerHost || !cur.agentId) return;
      const version = ++seqRef.current;
      setAcpPicker((prev) => ({ ...prev, saving: true, hint: undefined }));
      try {
        if (kind === 'option') {
          const options = await acpPickerHost.setOption(cur.agentId, optionId, value);
          if (seqRef.current !== version) return;
          setAcpPicker((prev) => ({
            ...prev,
            saving: false,
            view: 'rows',
            searchQuery: '',
            options,
            hint: `Applied ${optionId} = ${label}`,
          }));
        } else {
          const modes = await acpPickerHost.setMode(cur.agentId, optionId, value);
          if (seqRef.current !== version) return;
          setAcpPicker((prev) => ({
            ...prev,
            saving: false,
            view: 'rows',
            searchQuery: '',
            modes,
            hint: `Mode switched to ${label}`,
          }));
        }
      } catch (err) {
        if (seqRef.current !== version) return;
        setAcpPicker((prev) => ({
          ...prev,
          saving: false,
          hint: err instanceof Error ? err.message : String(err),
        }));
      }
    },
    [acpPickerHost],
  );

  const resetAll = useCallback(async () => {
    const cur = stateRef.current;
    if (!acpPickerHost || !cur.agentId) return;
    const version = ++seqRef.current;
    setAcpPicker((prev) => ({ ...prev, saving: true, hint: undefined }));
    try {
      const options = await acpPickerHost.reset(cur.agentId);
      if (seqRef.current !== version) return;
      setAcpPicker((prev) => ({
        ...prev,
        saving: false,
        options,
        hint: 'Reset overrides to agent defaults',
      }));
    } catch (err) {
      if (seqRef.current !== version) return;
      setAcpPicker((prev) => ({
        ...prev,
        saving: false,
        hint: err instanceof Error ? err.message : String(err),
      }));
    }
  }, [acpPickerHost]);

  const handleAcpPickerKey = useCallback(
    (input: string, key: KeyEvent, isEnter: boolean): boolean => {
      const cur = stateRef.current;
      if (!cur.open) return false;
      if (key.ctrl || key.meta) return true;

      const rows = buildAcpPickerRows(cur.agentId, cur.options, cur.modes);
      const clampedRow = Math.max(0, Math.min(cur.rowSelected, Math.max(0, rows.length - 1)));
      const activeRow = rows[clampedRow];

      // ── Choices sub-view (searchable list) ────────────────────────────
      if (cur.view === 'choices' && activeRow) {
        const filtered = filterAcpChoices(activeRow.choices, cur.searchQuery);
        if (key.escape) {
          if (cur.searchQuery) {
            setAcpPicker((prev) => ({ ...prev, searchQuery: '', choiceSelected: 0 }));
          } else {
            setAcpPicker((prev) => ({ ...prev, view: 'rows', searchQuery: '', choiceSelected: 0 }));
          }
          return true;
        }
        if (key.upArrow || key.downArrow || key.mouse?.kind === 'wheel') {
          if (filtered.length === 0) return true;
          const delta = key.upArrow
            ? -1
            : key.downArrow
              ? 1
              : key.mouse && key.mouse.wheel > 0
                ? -1
                : 1;
          setAcpPicker((prev) => ({
            ...prev,
            choiceSelected: (prev.choiceSelected + delta + filtered.length) % filtered.length,
          }));
          return true;
        }
        if (isEnter && !cur.saving) {
          const picked = filtered[Math.max(0, Math.min(cur.choiceSelected, filtered.length - 1))];
          if (!picked) return true;
          if (!picked.selectable) {
            setAcpPicker((prev) => ({
              ...prev,
              hint: `${picked.name} is managed by WrongStack and cannot be selected directly.`,
            }));
            return true;
          }
          void applyChoice(activeRow.kind, activeRow.id, picked.value, picked.name);
          return true;
        }
        if (key.backspace) {
          setAcpPicker((prev) => ({
            ...prev,
            searchQuery: pickerBackspace(prev.searchQuery),
            choiceSelected: 0,
          }));
          return true;
        }
        if (input && !key.tab) {
          const printable = Array.from(input)
            .filter((ch) => ch.charCodeAt(0) >= 0x20 && ch.charCodeAt(0) !== 0x7f)
            .join('');
          if (printable.length > 0) {
            setAcpPicker((prev) => ({
              ...prev,
              searchQuery: prev.searchQuery + printable,
              choiceSelected: 0,
            }));
          }
        }
        return true;
      }

      // ── Rows main view ────────────────────────────────────────────────
      if (key.escape) {
        closeAcpPicker();
        return true;
      }
      if (key.upArrow || key.downArrow || key.mouse?.kind === 'wheel') {
        if (rows.length === 0) return true;
        const delta = key.upArrow
          ? -1
          : key.downArrow
            ? 1
            : key.mouse && key.mouse.wheel > 0
              ? -1
              : 1;
        setAcpPicker((prev) => ({
          ...prev,
          rowSelected: (prev.rowSelected + delta + rows.length) % rows.length,
        }));
        return true;
      }
      if ((key.leftArrow || key.rightArrow) && activeRow && !cur.loading && !cur.saving) {
        const next = adjacentAcpChoice(activeRow, key.leftArrow ? -1 : 1);
        if (next) void applyChoice(activeRow.kind, activeRow.id, next.value, next.name);
        return true;
      }
      if (isEnter && activeRow && !cur.loading && !cur.saving) {
        const currentIndex = Math.max(
          0,
          activeRow.choices.findIndex((c) => c.value === activeRow.currentValue),
        );
        setAcpPicker((prev) => ({
          ...prev,
          view: 'choices',
          choiceSelected: currentIndex,
          searchQuery: '',
          hint: undefined,
        }));
        return true;
      }
      if (input === 'r' && !cur.loading && !cur.saving) {
        void loadAgent(cur.agentId, true);
        return true;
      }
      if (input === 'R' && !cur.loading && !cur.saving) {
        void resetAll();
        return true;
      }
      return true;
    },
    [applyChoice, closeAcpPicker, loadAgent, resetAll],
  );

  return { acpPicker, openAcpPicker, closeAcpPicker, handleAcpPickerKey };
}

import { toErrorMessage } from '@wrongstack/core/utils/error';
import { skillOriginTool, skillProvenance } from '@wrongstack/project-surfaces/skill-provenance';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useScrollPosition } from '@/hooks/useScrollPosition';
import { useWebSocket } from '@/hooks/useWebSocket';
import { i18n, useAppTranslation } from '@/i18n';
import { safeId } from '@/lib/utils';
import { showPanel } from '@/lib/view-navigation';
import { useUIStore } from '@/stores/ui-store';
import type { WSSkillContent, WSSkillsEdited, WSSkillsUpdated } from '@/types';

export function useSkillDetail({ className }: { className?: string }) {
  const { t } = useAppTranslation();
  const { client } = useWebSocket();
  const skillsState = useUIStore((s) => s.skillsState);
  const setSkillsState = useUIStore((s) => s.setSkillsState);

  const selectedSkill = skillsState.selectedSkill;
  const navHistory = skillsState.navHistory;
  const historyIndex = skillsState.historyIndex;

  const name = selectedSkill?.name;
  const source = selectedSkill?.source;
  const path = selectedSkill?.path;
  const writable = source === 'project' || source === 'user';
  const provenance = skillProvenance(selectedSkill?.sourceUrl);
  const canUpdate = writable && provenance.canUpdate;
  const canUninstall = writable && provenance.canUninstall;
  const { repository } = provenance;
  const [loaded, setSkillContent] = useState<SkillContent | null>(null);
  const skillContent =
    loaded && loaded.name === name && loaded.source === source && (!path || loaded.path === path)
      ? loaded
      : null;
  const [contentLoading, setContentLoading] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);

  // Scroll-position hook must be called unconditionally — calling it inside
  // JSX within the isEditing/skillContent/contentError ternary violates the
  // Rules of Hooks (React error 310) when skillContent toggles between null
  // and non-null.
  const skillScrollRef = useScrollPosition<HTMLDivElement>('skill-detail', Boolean(skillContent));

  // Edit mode state
  const [editMode, setEditMode] = useState(false);
  const [editContent, setEditContent] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [splitPreview, setSplitPreview] = useState(false);

  // Draft state
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  // Legacy name-only drafts have no verifiable owner. Leave them untouched.
  const draftKey = skillContent?.path
    ? 'skills_draft_v2:' +
      JSON.stringify([skillContent.source, skillContent.path, skillContent.name])
    : null;
  const editBase = useRef('');
  const lastSavedDraftRef = useRef('');
  const clearDraft = useCallback(() => {
    setDraftRestored(false);
    setDraftSavedAt(null);
    if (!draftKey) return;
    try {
      localStorage.removeItem(draftKey);
    } catch {
      // Storage can be disabled. Never block saving or canceling the editor.
    }
  }, [draftKey]);

  // Update check state
  const [checkingForUpdates, setCheckingForUpdates] = useState(false);
  // Fail-safe timer for the update-check round-trip (cleared on reply/unmount).
  const updateCheckTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [updateResult, setUpdateResult] = useState<{
    available?: WSSkillsUpdated['payload']['available'];
    updated: Array<{ name: string; oldRef: string; newRef: string }>;
    unchanged: string[];
    errors: Array<{ name: string; error: string }>;
  } | null>(null);

  // Copy source URL feedback
  const [copiedSourceUrl, setCopiedSourceUrl] = useState(false);

  // Uninstall state
  const [uninstallConfirmSkill, setUninstallConfirmSkill] = useState<typeof selectedSkill>(null);
  const [uninstalling, setUninstalling] = useState(false);
  const cancelUninstall = useRef<(() => void) | null>(null);

  // Skills list (for finding related skills)
  const [skills, setSkills] = useState<import('@/types').WSSkillsList['payload']['skills']>([]);
  const skillsStateRef = useRef(skillsState);
  skillsStateRef.current = skillsState;

  const isNavigatingBack = useRef(false);

  // Edit stats
  const editStats = useMemo(() => {
    if (!editContent) return { lines: 0, words: 0, chars: 0 };
    const lines = editContent.split('\n').length;
    const words = editContent.trim() ? editContent.trim().split(/\s+/).length : 0;
    const chars = editContent.length;
    return { lines, words, chars };
  }, [editContent]);

  // localStorage warning
  const charsWarning = useMemo((): null | {
    level: 'warn' | 'critical';
    used: number;
    limit: number;
  } => {
    if (!editContent) return null;
    const LOCALSTORAGE_LIMIT = 5 * 1024 * 1024;
    const SOFT_LIMIT = 4 * 1024 * 1024;
    const sizeBytes = new Blob([editContent]).size;
    if (sizeBytes >= LOCALSTORAGE_LIMIT)
      return { level: 'critical', used: sizeBytes, limit: LOCALSTORAGE_LIMIT };
    if (sizeBytes >= SOFT_LIMIT)
      return { level: 'warn', used: sizeBytes, limit: LOCALSTORAGE_LIMIT };
    return null;
  }, [editContent]);

  // Clear draftSavedAt after 2 seconds
  useEffect(() => {
    if (!draftSavedAt) return;
    const t = setTimeout(() => setDraftSavedAt(null), 2000);
    return () => clearTimeout(t);
  }, [draftSavedAt]);

  // Keep the original read alongside the draft. Reopening must not silently
  // rebase the edit onto a newer document and bypass the server's conflict check.
  useEffect(() => {
    if (!editMode || !draftKey || editContent === lastSavedDraftRef.current) return;
    const timer = setTimeout(() => {
      const savedAt = Date.now();
      try {
        if (editContent === editBase.current) localStorage.removeItem(draftKey);
        else
          localStorage.setItem(
            draftKey,
            JSON.stringify({ content: editContent, expectedBody: editBase.current, savedAt }),
          );
        lastSavedDraftRef.current = editContent;
        setDraftSavedAt(savedAt);
      } catch {
        // Quota or access failure: keep the in-memory edit without claiming a save.
        setDraftSavedAt(null);
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [editMode, editContent, draftKey]);

  // A retry or a return to the same skill must not accept an earlier reply.
  const [readRevision, setReadRevision] = useState(0);
  const reloadContent = useCallback(() => setReadRevision((n) => n + 1), []);
  const cancelSave = useRef<(() => void) | null>(null);
  const updateId = useRef<string | null>(null);
  useEffect(() => {
    setSkillContent(null);
    setContentError(null);
    if (!client || !name || !source) {
      setContentLoading(false);
      return;
    }
    setContentLoading(true);
    const requestId = safeId();
    let pending = true;
    const timeoutId = setTimeout(() => {
      dispose();
      setContentLoading(false);
      setContentError(i18n.t('activity:skillDetail.timeoutError'));
    }, 10_000);
    function dispose() {
      if (!pending) return;
      pending = false;
      clearTimeout(timeoutId);
      client?.off('skills.content', onContent);
    }
    function onContent(msg: unknown) {
      const { payload } = msg as WSSkillContent;
      if (!pending || payload.requestId !== requestId) return;
      if (!payload.error && (payload.name !== name || payload.source !== source)) return;
      dispose();
      setContentLoading(false);
      if (payload.error) setContentError(payload.error);
      else if (path && payload.path !== path)
        setContentError(i18n.t('activity:skillDetail.loadFailed'));
      else setSkillContent(payload);
    }
    client.on('skills.content', onContent);
    try {
      if (
        client.send({
          type: 'skills.content',
          payload: { name, source, ...(path ? { path } : {}), requestId },
        }) === false
      ) {
        dispose();
        setContentLoading(false);
        setContentError(i18n.t('activity:skillDetail.loadFailed'));
      }
    } catch (error) {
      dispose();
      setContentLoading(false);
      setContentError(toErrorMessage(error));
    }
    return dispose;
  }, [client, name, source, path, readRevision]);

  useEffect(() => {
    if (!client || !name) return;
    const handleSkillsUpdated = (msg: unknown) => {
      const m = msg as WSSkillsUpdated;
      if (!updateId.current || m.payload.requestId !== updateId.current) return;
      updateId.current = null;
      // The reply settles the round-trip: cancel the fail-safe so a late
      // timeout cannot overwrite the real result.
      if (updateCheckTimeoutRef.current !== null) {
        clearTimeout(updateCheckTimeoutRef.current);
        updateCheckTimeoutRef.current = null;
      }
      setCheckingForUpdates(false);
      if (m.payload.success) {
        setUpdateResult({
          available: m.payload.available,
          updated: m.payload.updated ?? [],
          unchanged: m.payload.unchanged ?? [],
          errors: m.payload.errors ?? [],
        });
        if (m.payload.updated?.some((entry) => entry.name === name)) {
          reloadContent();
          client.send({ type: 'skills.list' }, { echoToChat: false });
        }
      } else {
        setUpdateResult({
          updated: [],
          unchanged: [],
          errors: [
            { name: '', error: m.payload.error ?? i18n.t('activity:skillDetail.updateFailed') },
          ],
        });
      }
    };

    const handleSkillsList = (msg: unknown) => {
      const m = msg as { payload: { enabled: boolean; skills: typeof skills } };
      if (m.payload.skills) setSkills(m.payload.skills);
    };

    client.on('skills.updated', handleSkillsUpdated as (msg: unknown) => void);
    client.on('skills.list', handleSkillsList as (msg: unknown) => void);
    return () => {
      cancelSave.current?.();
      cancelUninstall.current?.();
      setUninstalling(false);
      updateId.current = null;
      // A pending update check belongs to THIS skill's view: cancel its
      // fail-safe and drop the spinner so navigating away mid-check cannot
      // strand it (and unmount never leaves a live timer behind).
      if (updateCheckTimeoutRef.current !== null) {
        clearTimeout(updateCheckTimeoutRef.current);
        updateCheckTimeoutRef.current = null;
      }
      setCheckingForUpdates(false);
      client.off('skills.updated', handleSkillsUpdated as (msg: unknown) => void);
      client.off('skills.list', handleSkillsList as (msg: unknown) => void);
    };
  }, [client, name, source, path, reloadContent]);

  // The same name can occur in two different projects or scopes.
  useEffect(() => {
    setEditMode(false);
    setEditContent('');
    setEditError(null);
    setEditSaving(false);
    setUninstallConfirmSkill(null);
    setUpdateResult(null);
  }, [name, source, path]);

  // Find a skill by name (case-insensitive)
  const findSkillByName = useCallback(
    (name: string) => skills.find((s) => s.name.toLowerCase() === name.toLowerCase()),
    [skills],
  );

  // Navigate to a skill by name
  const handleNavigateToSkill = useCallback(
    (name: string) => {
      const skill = findSkillByName(name);
      if (skill) {
        isNavigatingBack.current = false;
        const newHistory = navHistory.slice(0, historyIndex + 1);
        newHistory.push(skill);
        setSkillsState({
          ...skillsStateRef.current,
          selectedSkill: skill,
          navHistory: newHistory,
          historyIndex: newHistory.length - 1,
        });
        setEditMode(false);
        setEditContent('');
        setUpdateResult(null);
      }
    },
    [findSkillByName, navHistory, historyIndex, setSkillsState],
  );

  // Breadcrumb navigation
  const handleBreadcrumbBack = useCallback(() => {
    if (historyIndex <= 0) return;
    isNavigatingBack.current = true;
    const newIndex = historyIndex - 1;
    const skill = navHistory[newIndex];
    setSkillsState({
      ...skillsStateRef.current,
      selectedSkill: skill,
      historyIndex: newIndex,
    });
    setEditMode(false);
    setEditContent('');
    setUpdateResult(null);
  }, [historyIndex, navHistory, setSkillsState]);

  const handleBreadcrumbForward = useCallback(() => {
    if (historyIndex >= navHistory.length - 1) return;
    isNavigatingBack.current = true;
    const newIndex = historyIndex + 1;
    const skill = navHistory[newIndex];
    setSkillsState({
      ...skillsStateRef.current,
      selectedSkill: skill,
      historyIndex: newIndex,
    });
    setEditMode(false);
    setEditContent('');
    setUpdateResult(null);
  }, [historyIndex, navHistory, setSkillsState]);

  // Close detail and go back to chat
  const handleClose = useCallback(() => {
    showPanel('chat');
  }, []);

  // Start editing
  const handleStartEdit = useCallback(() => {
    if (!skillContent || updateId.current) return;
    let content = skillContent.body;
    editBase.current = content;
    if (draftKey) {
      try {
        const raw = localStorage.getItem(draftKey);
        const draft = raw && JSON.parse(raw);
        if (
          typeof draft?.content === 'string' &&
          typeof draft.expectedBody === 'string' &&
          draft.content !== content
        ) {
          content = draft.content;
          editBase.current = draft.expectedBody;
        }
      } catch {
        // Unavailable storage or an invalid draft: start from the server read.
      }
    }
    setEditContent(content);
    lastSavedDraftRef.current = content;
    setDraftRestored(content !== skillContent.body);
    setEditError(null);
    setEditMode(true);
    setSplitPreview(false);
  }, [skillContent, draftKey]);

  const handleCancelEdit = useCallback(() => {
    setEditMode(false);
    setEditContent('');
    setEditError(null);
    setSplitPreview(false);
    clearDraft();
  }, [clearDraft]);

  const handleDiscardDraft = useCallback(() => {
    if (!skillContent) return;
    clearDraft();
    setEditError(null);
    editBase.current = skillContent.body;
    setEditContent(skillContent.body);
    lastSavedDraftRef.current = skillContent.body;
  }, [skillContent, clearDraft]);

  // Save edited content
  const handleSaveEdit = useCallback(() => {
    if (
      !client ||
      !selectedSkill ||
      !skillContent ||
      !editMode ||
      cancelSave.current ||
      !editContent.trim()
    )
      return;
    const requestId = safeId();
    setEditSaving(true);
    setEditError(null);

    // The ack must be failure-safe: a lost reply (server restart, socket
    // drop) or a throwing send must not leave the spinner stuck forever with
    // a leaked listener — the content fetch in this hook applies the same
    // protection with its 10s timeout.
    let settled = false;
    let failSafe: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      cancelSave.current = null;
      client.off('skills.edited', handler);
      clearTimeout(failSafe);
    };
    const handler = (msg: unknown) => {
      const m = msg as WSSkillsEdited;
      if (settled || m.payload.requestId !== requestId) return;
      finish();
      setEditSaving(false);
      if (m.payload.success) {
        clearDraft();
        setEditMode(false);
        reloadContent();
        client.send({ type: 'skills.list' }, { echoToChat: false });
      } else {
        setEditError(m.payload.error ?? i18n.t('activity:skillDetail.saveFailed'));
      }
    };
    failSafe = setTimeout(() => {
      finish();
      setEditSaving(false);
      setEditError(i18n.t('activity:skillDetail.saveFailed'));
    }, 15_000);
    cancelSave.current = finish;
    client.on('skills.edited', handler);
    try {
      client.editSkill(selectedSkill.name, editContent, editBase.current, requestId, {
        source: skillContent.source,
        path: skillContent.path,
      });
    } catch (err) {
      finish();
      setEditSaving(false);
      setEditError(toErrorMessage(err));
    }
  }, [client, selectedSkill, skillContent, editMode, editContent, reloadContent, clearDraft]);

  // Check for updates
  const requestUpdate = useCallback(
    (apply: boolean) => {
      if (!client || !selectedSkill || !canUpdate || editMode || uninstalling || updateId.current)
        return;
      if (
        apply &&
        !updateResult?.available?.some(
          (item) => item.name === selectedSkill.name && item.scope === selectedSkill.source,
        )
      )
        return;
      const requestId = safeId();
      updateId.current = requestId;
      setCheckingForUpdates(true);
      setUpdateResult(null);
      // Fail-safe: a lost `skills.updated` frame (server restart, socket drop)
      // must not leave the spinner stuck — the same contract handleSaveEdit /
      // handleUninstallSkill carry, and SkillsList's refresh fail-safe for this
      // same frame (30s: an update check can be a slow git fetch).
      if (updateCheckTimeoutRef.current !== null) clearTimeout(updateCheckTimeoutRef.current);
      updateCheckTimeoutRef.current = setTimeout(() => {
        updateId.current = null;
        updateCheckTimeoutRef.current = null;
        setCheckingForUpdates(false);
        setUpdateResult({
          updated: [],
          unchanged: [],
          errors: [{ name: '', error: i18n.t('activity:skillDetail.updateFailed') }],
        });
      }, 30_000);
      try {
        if (apply) {
          client.send({
            type: 'skills.update',
            payload: {
              name: selectedSkill.name,
              global: selectedSkill.source === 'user',
              requestId,
            },
          });
        } else
          client.checkForUpdates(selectedSkill.name, selectedSkill.source === 'user', requestId);
      } catch (err) {
        updateId.current = null;
        if (updateCheckTimeoutRef.current !== null) {
          clearTimeout(updateCheckTimeoutRef.current);
          updateCheckTimeoutRef.current = null;
        }
        setCheckingForUpdates(false);
        setUpdateResult({
          updated: [],
          unchanged: [],
          errors: [{ name: '', error: toErrorMessage(err) }],
        });
      }
    },
    [client, selectedSkill, editMode, canUpdate, uninstalling, updateResult],
  );

  // Copy source URL
  const handleCopySourceUrl = useCallback(() => {
    if (!repository) return;
    navigator.clipboard.writeText(repository).then(() => {
      setCopiedSourceUrl(true);
      setTimeout(() => setCopiedSourceUrl(false), 2000);
    });
  }, [repository]);

  // Export single skill
  const handleExportSkill = useCallback(() => {
    if (!skillContent?.body) return;
    const blob = new Blob([skillContent.body], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${skillContent.name.replace(/\//g, '_')}-SKILL.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [skillContent]);

  // Uninstall skill
  const handleUninstallSkill = useCallback(
    async (skill: typeof selectedSkill) => {
      if (
        !client ||
        !skill ||
        !canUninstall ||
        uninstalling ||
        editMode ||
        updateId.current ||
        skill.name !== name ||
        skill.source !== source ||
        skill.path !== path
      )
        return;
      setEditError(null);
      const requestId = safeId();
      setUninstalling(true);

      // Same failure-safe contract as handleSaveEdit: a lost ack or a
      // throwing send must not leave the spinner stuck forever with a
      // leaked listener.
      let settled = false;
      let failSafe: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        if (settled) return;
        settled = true;
        cancelUninstall.current = null;
        client.off('skills.uninstalled', handler);
        clearTimeout(failSafe);
      };
      const handler = (msg: unknown) => {
        const m = msg as import('@/types').WSSkillsUninstalled;
        if (settled || m.payload.requestId !== requestId) return;
        finish();
        setUninstalling(false);
        if (m.payload.success) {
          setUninstallConfirmSkill(null);
          client.send({ type: 'skills.list' }, { echoToChat: false });
          handleClose();
        } else {
          setEditError(m.payload.error ?? i18n.t('activity:skillDetail.uninstallFailed'));
        }
      };
      failSafe = setTimeout(() => {
        finish();
        setUninstalling(false);
        setEditError(i18n.t('activity:skillDetail.uninstallFailed'));
      }, 15_000);
      cancelUninstall.current = finish;
      client.on('skills.uninstalled', handler);
      try {
        await client.uninstallSkill(skill.name, skill.source === 'user', requestId);
      } catch (err) {
        if (settled) return;
        finish();
        setUninstalling(false);
        setEditError(toErrorMessage(err));
      }
    },
    [client, handleClose, canUninstall, uninstalling, editMode, name, source, path],
  );
  return {
    selectedSkill,
    writable,
    repository,
    canUpdate,
    canUninstall,
    originTool: skillOriginTool(source, selectedSkill?.originTool),
    t,
    handleClose,
    className,
    handleCopySourceUrl,
    copiedSourceUrl,
    updateResult,
    handleCheckForUpdates: () => requestUpdate(false),
    handleApplyUpdate: () => requestUpdate(true),
    checkingForUpdates,
    editMode,
    handleExportSkill,
    handleStartEdit,
    setUninstallConfirmSkill: (skill: typeof selectedSkill) => {
      setEditError(null);
      setUninstallConfirmSkill(skill);
    },
    navHistory,
    handleBreadcrumbBack,
    historyIndex,
    handleBreadcrumbForward,
    isNavigatingBack,
    setSkillsState,
    skillsStateRef,
    setEditMode,
    setEditContent,
    setUpdateResult,
    skillContent,
    findSkillByName,
    handleNavigateToSkill,
    contentLoading,
    editStats,
    charsWarning,
    draftSavedAt,
    draftRestored,
    editError,
    handleDiscardDraft,
    handleCancelEdit,
    setSplitPreview,
    splitPreview,
    handleSaveEdit,
    editSaving,
    editContent,
    skillScrollRef,
    contentError,
    reloadContent,
    uninstallConfirmSkill,
    uninstalling,
    handleUninstallSkill,
  };
}

export interface SkillContent {
  name: string;
  body: string;
  path: string;
  source: string;
  relatedFiles: string[];
  references: string[];
}

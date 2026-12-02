/**
 * Campus — a 3D simulation of the project office: one team building per live session, agents
 * at their desks while they work and in the cafeteria or garden while they wait, the models
 * they run on as server racks, envelopes flying through the post office as mail arrives, and
 * a cat. Everything shown comes from the live office feed unless the viewer switches on the
 * clearly badged sample agents. Loaded lazily: three.js only downloads when this tab opens.
 */

import { isMailboxMessageUnread } from '@wrongstack/contracts/types/mailbox';
import { Building2, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppTranslation } from '../../lib/i18n';
import { useOfficeFeed, WEBUI_SELF } from '../feed';
import { SessionWatchDrawer } from '../OfficeMapCanvas/CanvasPanels.js';
import { resolveClients } from '../OfficeMapCanvas/resolve.js';
import { useRecentlyFinishedFleetAgents } from '../OfficeMapCanvas/use-recently-finished.js';
import {
  CampusDetails,
  CampusIdentity,
  CampusLabels,
  CampusLegend,
  CampusToolbar,
} from './CampusPanels';
import { MailWatcher } from './campus-mail';
import { buildCampusModel, stickyDeskCapacity } from './campus-model';
import { sampleOffice } from './sample-office';
import { CampusScene, type CampusSelection } from './three/campus-scene';
import type { CampusTimeMode } from './three/sky';
import './campus.css';

function useTicker(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!query) return;
    const onChange = () => setReduced(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/** The clients the campus shows: the live feed, or the sample office when switched on. */
function useCampusClients(sample: boolean, now: number) {
  const feed = useOfficeFeed();
  const liveSessions = feed.useLiveSessions();
  const fleetAgents = feed.useFleetAgents();
  const mailboxAgents = feed.useMailboxAgents();
  const liveMessages = feed.useMailboxMessages();
  const recentlyFinished = useRecentlyFinishedFleetAgents(fleetAgents);
  return useMemo(() => {
    if (sample) {
      const office = sampleOffice(now);
      return {
        clients: resolveClients(
          office.sessions,
          office.fleet,
          office.mailboxAgents,
          new Map(),
          now,
        ),
        messages: office.mailboxMessages,
      };
    }
    return {
      clients: resolveClients(
        liveSessions,
        fleetAgents,
        mailboxAgents,
        recentlyFinished.map,
        recentlyFinished.now,
        feed.self ?? WEBUI_SELF,
      ),
      messages: liveMessages,
    };
  }, [
    sample,
    now,
    liveSessions,
    fleetAgents,
    mailboxAgents,
    liveMessages,
    recentlyFinished,
    feed.self,
  ]);
}

export function CampusView() {
  const { t } = useAppTranslation();
  const feed = useOfficeFeed();
  const projectName = feed.useProjectName();
  const reducedMotion = useReducedMotion();
  const [sample, setSample] = useState(false);
  const [timeMode, setTimeMode] = useState<CampusTimeMode>('auto');
  const [showLabels, setShowLabels] = useState(true);
  const [selection, setSelection] = useState<CampusSelection | null>(null);
  const [following, setFollowing] = useState(false);
  const [watch, setWatch] = useState<{ sessionId: string; label: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const now = useTicker(sample ? 2_000 : 5_000);
  const { clients, messages } = useCampusClients(sample, now);
  const capacityRef = useRef(new Map<string, number>());
  const model = useMemo(() => {
    capacityRef.current = stickyDeskCapacity(clients, capacityRef.current);
    return buildCampusModel(clients, now, capacityRef.current);
  }, [clients, now]);
  const unread = useMemo(
    () => messages.filter((m) => isMailboxMessageUnread(m)).length,
    [messages],
  );

  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CampusScene | null>(null);
  const watcherRef = useRef(new MailWatcher());
  const labelElements = useRef(new Map<string, HTMLElement>());
  // Bumped when a scene is (re)created so the effects below push their state into it.
  const [sceneVersion, setSceneVersion] = useState(0);

  // Mount the scene once; WebGL may be missing (old GPUs, blocked contexts, tests).
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let scene: CampusScene;
    try {
      scene = new CampusScene(host, {
        reducedMotion,
        signs: {
          cafeteria: t('activity:campus.signCafeteria'),
          cafeteriaSub: t('activity:campus.signCafeteriaSub'),
          machineHall: t('activity:campus.signMachineHall'),
          machineHallSub: t('activity:campus.signMachineHallSub'),
          postOffice: t('activity:campus.postOffice'),
          mailbox: t('activity:campus.signMailbox'),
          unread: (count) => t('activity:campus.signUnread', { count }),
          allRead: t('activity:campus.signAllRead'),
        },
        onSelect: (next) => {
          setSelection(next);
          setFollowing(false);
        },
      });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
      return;
    }
    sceneRef.current = scene;
    for (const [id, element] of labelElements.current) scene.bindLabel(id, element);
    setSceneVersion((version) => version + 1);
    return () => {
      sceneRef.current = null;
      scene.dispose();
    };
    // A new display language repaints the signs, which are textures: rebuild the scene.
  }, [reducedMotion, t]);

  useEffect(() => {
    sceneRef.current?.setTimeMode(timeMode);
  }, [timeMode, sceneVersion]);

  useEffect(() => {
    watcherRef.current.reset();
  }, [sample]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.update(model, unread);
    scene.deliver(watcherRef.current.next(messages, clients));
  }, [model, unread, messages, clients, sceneVersion]);

  // Keep the scene's selection ring in step; drop a selection whose target left.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.select(selection, following);
  }, [selection, following, sceneVersion]);
  useEffect(() => {
    if (selection?.kind === 'agent' && !model.agents.some((a) => a.id === selection.id))
      setSelection(null);
    if (selection?.kind === 'office' && !model.offices.some((o) => o.id === selection.id))
      setSelection(null);
    if (selection?.kind === 'rack' && !model.machines.some((m) => m.id === selection.id))
      setSelection(null);
  }, [model, selection]);

  useEffect(() => {
    if (!selection && !watch) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (watch) setWatch(null);
      else setSelection(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, watch]);

  const labelRefs = useRef(new Map<string, (element: HTMLElement | null) => void>());
  const bindLabel = useCallback((id: string) => {
    let ref = labelRefs.current.get(id);
    if (!ref) {
      ref = (element: HTMLElement | null) => {
        if (element) labelElements.current.set(id, element);
        else labelElements.current.delete(id);
        sceneRef.current?.bindLabel(id, element);
      };
      labelRefs.current.set(id, ref);
    }
    return ref;
  }, []);

  const select = useCallback((next: CampusSelection) => {
    setSelection(next);
    setFollowing(false);
  }, []);

  const liveAgents = model.stats.total;

  return (
    <div
      className="campus relative h-full w-full overflow-hidden bg-background"
      data-testid="office-campus"
    >
      <div ref={hostRef} className="absolute inset-0" />
      {failure ? (
        <div className="absolute inset-0 grid place-items-center bg-background p-6">
          <div className="max-w-sm rounded-lg border border-border bg-card p-5 text-center shadow-lg">
            <Building2 className="mx-auto mb-2 h-6 w-6 text-muted-foreground" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-foreground">
              {t('activity:campus.noWebglTitle')}
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">{t('activity:campus.noWebglBody')}</p>
          </div>
        </div>
      ) : (
        <>
          {showLabels && <CampusLabels model={model} bind={bindLabel} onSelect={select} />}
          <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-wrap items-start justify-between gap-2">
            <CampusIdentity project={projectName} model={model} sample={sample} />
            <CampusToolbar
              timeMode={timeMode}
              onTimeMode={setTimeMode}
              showLabels={showLabels}
              onToggleLabels={() => setShowLabels((value) => !value)}
              sample={sample}
              onToggleSample={() => {
                setSample((value) => !value);
                setSelection(null);
              }}
              onOverview={() => {
                setSelection(null);
                setFollowing(false);
                sceneRef.current?.overview();
              }}
            />
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3 z-20">
            <CampusLegend />
          </div>
          {selection && (
            <div className="pointer-events-none absolute right-3 top-20 z-20">
              <CampusDetails
                selection={selection}
                model={model}
                messages={messages}
                unread={unread}
                following={following}
                onClose={() => setSelection(null)}
                onFollow={() => setFollowing((value) => !value)}
                onWatch={(sessionId, label) => setWatch({ sessionId, label })}
                onSelect={select}
              />
            </div>
          )}
          {liveAgents === 0 && !sample && (
            <div className="pointer-events-none absolute inset-x-0 bottom-6 z-20 flex justify-center px-4">
              <div className="pointer-events-auto flex max-w-md items-center gap-3 rounded-lg border border-border/70 bg-card/92 px-4 py-3 text-xs shadow-lg backdrop-blur-md">
                <span className="text-muted-foreground">{t('activity:campus.emptyHint')}</span>
                <button
                  type="button"
                  onClick={() => setSample(true)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 py-1 font-medium text-primary hover:bg-primary/15"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('activity:campus.showSample')}
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {watch && (
        <SessionWatchDrawer
          closeTitle={t('activity:office.closeEsc')}
          label={watch.label}
          onClose={() => setWatch(null)}
          sessionId={watch.sessionId}
          streamTitle={t('activity:office.fullOperationStream')}
        />
      )}
    </div>
  );
}

export default CampusView;

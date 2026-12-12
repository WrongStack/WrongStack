/**
 * Campus — a 3D simulation of the project office: one team building per live session, agents
 * at their desks while they work and in the cafeteria or garden while they wait, the models
 * they run on as server racks, a mailbox, and a cat. The view uses live data unless the viewer switches on the
 * clearly badged sample agents. Loaded lazily: three.js only downloads when this tab opens.
 */

import { isMailboxMessageUnread } from '@wrongstack/contracts/types/mailbox';
import { Building2, Users } from 'lucide-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSurfaceHost } from '../../host';
import { useAppTranslation } from '../../lib/i18n';
import { useOfficeFeed, WEBUI_SELF } from '../feed';
import { SessionWatchDrawer } from '../OfficeMapCanvas/CanvasPanels.js';
import { resolveClients } from '../OfficeMapCanvas/resolve.js';
import { useRecentlyFinishedFleetAgents } from '../OfficeMapCanvas/use-recently-finished.js';
import { CampusBroadcast, CampusDispatchInspector } from './CampusBroadcast';
import { CampusDirectory, CampusDock, CampusInspector } from './CampusControl';
import { CampusDetails, CampusIdentity, CampusLabels, CampusToolbar } from './CampusPanels';
import { CampusStationContent } from './CampusStationContent';
import {
  agentDispatches,
  type CampusDispatch,
  campusDispatches,
  mergeAgentDispatches,
  mergeDispatches,
} from './campus-dispatch';
import { buildCampusModel, stickyDeskCapacity } from './campus-model';
import { campusFiles, campusToolReceipts } from './campus-operations';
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
function useCampusClients(demoStart: number | null, now: number) {
  const feed = useOfficeFeed();
  const liveSessions = feed.useLiveSessions();
  const fleetAgents = feed.useFleetAgents();
  const mailboxAgents = feed.useMailboxAgents();
  const liveMessages = feed.useMailboxMessages();
  const recentlyFinished = useRecentlyFinishedFleetAgents(fleetAgents);
  return useMemo(() => {
    if (demoStart !== null) {
      const office = sampleOffice(Math.max(now, demoStart), demoStart);
      return {
        clients: resolveClients(
          office.sessions,
          office.fleet,
          office.mailboxAgents,
          new Map(),
          now,
        ),
        messages: office.mailboxMessages,
        sampleEvents: office.events,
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
    demoStart,
    now,
    liveSessions,
    fleetAgents,
    mailboxAgents,
    liveMessages,
    recentlyFinished,
    feed.self,
  ]);
}

export function CampusView({ initialOfficeId }: { initialOfficeId?: string | undefined } = {}) {
  const { t } = useAppTranslation();
  const feed = useOfficeFeed();
  const projectName = feed.useProjectName();
  const toolEvents = feed.useToolEvents();
  const vizEvents = useDeferredValue((feed.useRuntimeEvents ?? feed.useVizEvents)());
  const host = useSurfaceHost();
  const connected = host.useConnected();
  const reducedMotion = useReducedMotion();
  const [demoStart, setDemoStart] = useState<number | null>(null);
  const sample = demoStart !== null;
  const [timeMode, setTimeMode] = useState<CampusTimeMode>('day');
  const [showLabels, setShowLabels] = useState(true);
  const [showInteriors, setShowInteriors] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [selection, setSelection] = useState<CampusSelection | null>(() =>
    initialOfficeId ? { kind: 'office', id: initialOfficeId } : null,
  );
  const [travellingAgentId, setTravellingAgentId] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const [touring, setTouring] = useState(false);
  const [director, setDirector] = useState(false);
  const [onAir, setOnAir] = useState<CampusDispatch | null>(null);
  const [review, setReview] = useState<CampusDispatch | null>(null);
  const [journal, setJournal] = useState<{
    project: CampusDispatch[];
    agents: ReadonlyMap<string, CampusDispatch[]>;
  }>(() => ({ project: [], agents: new Map() }));
  const [watch, setWatch] = useState<{ sessionId: string; label: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const now = useTicker(sample ? 750 : 2_000);
  const { clients, messages, sampleEvents } = useCampusClients(demoStart, now);
  const capacityRef = useRef(new Map<string, number>());
  const model = useMemo(() => {
    capacityRef.current = stickyDeskCapacity(clients, capacityRef.current);
    return buildCampusModel(clients, now, capacityRef.current);
  }, [clients, now]);
  const unread = useMemo(
    () => messages.filter((m) => isMailboxMessageUnread(m)).length,
    [messages],
  );
  const receipts = useMemo(
    () => campusToolReceipts(model.agents, sampleEvents ?? toolEvents),
    [model.agents, sampleEvents, toolEvents],
  );
  const files = useMemo(() => campusFiles(model.agents, receipts), [model.agents, receipts]);
  const dispatchSnapshot = useMemo(
    () => campusDispatches(model, clients, receipts, messages, sampleEvents ?? vizEvents),
    [model, clients, receipts, messages, sampleEvents, vizEvents],
  );
  const previousModel = useRef<typeof model | undefined>(undefined);

  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CampusScene | null>(null);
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
        onFollowChange: setFollowing,
        onAgentTravelChange: setTravellingAgentId,
        onDirectorChange: setDirector,
        onBroadcast: setOnAir,
        signs: {
          office: t('activity:agentOffice.office'),
          cafeteria: t('activity:campus.signCafeteria'),
          machineHall: t('activity:campus.signMachineHall'),
          postOffice: t('activity:campus.postOffice'),
        },
        onSelect: (next, follow) => {
          setReview(null);
          setOnAir(null);
          setSelection(next);
          setFollowing(Boolean(follow));
        },
        onTourChange: (active) => setTouring(active),
      });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
      return;
    }
    setFailure(null);
    setTravellingAgentId(null);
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
    sceneRef.current?.setInteriors(showInteriors);
  }, [showInteriors, sceneVersion]);

  useEffect(() => {
    sceneRef.current?.setTour(touring);
  }, [touring, sceneVersion]);

  useEffect(() => {
    sceneRef.current?.setDirector(director);
  }, [director, sceneVersion]);

  useEffect(() => {
    sceneRef.current?.clearDispatches();
    previousModel.current = undefined;
    setJournal({ project: [], agents: new Map() });
    setOnAir(null);
    setReview(null);
  }, [demoStart, projectName]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.update(model, unread);
  }, [model, unread, sceneVersion]);

  useEffect(() => {
    const now = Date.now();
    const transitions = previousModel.current
      ? agentDispatches(previousModel.current, model, now)
      : [];
    previousModel.current = model;
    const events = [...dispatchSnapshot, ...transitions];
    const projectEvents = mergeDispatches([], events);
    const agentIds = new Set(model.agents.map((agent) => agent.id));
    sceneRef.current?.receiveDispatches(projectEvents, now);
    setJournal((previous) => ({
      project: mergeDispatches(previous.project, projectEvents),
      agents: mergeAgentDispatches(previous.agents, events, agentIds),
    }));
  }, [model, dispatchSnapshot, sceneVersion]);

  useEffect(() => {
    sceneRef.current?.updateWorkstations(journal.agents, Date.now());
  }, [journal.agents, sceneVersion]);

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
    if (!selection && !watch && !review) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (watch) setWatch(null);
      else if (review) setReview(null);
      else setSelection(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, watch, review]);

  const labelRefs = useRef(new Map<string, (element: HTMLElement | null) => void>());
  useEffect(() => {
    const active = new Set([
      ...model.offices.map((office) => `office:${office.id}`),
      ...model.agents.map((agent) => `agent:${agent.id}`),
      ...model.machines.map((machine) => `rack:${machine.id}`),
    ]);
    for (const id of labelRefs.current.keys()) if (!active.has(id)) labelRefs.current.delete(id);
  }, [model]);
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
    setReview(null);
    setOnAir(null);
    setSelection(next);
    setFollowing(false);
  }, []);
  const selectAgent = (id: string) => select({ kind: 'agent', id });
  const toggleSample = () => {
    setDemoStart(sample ? null : Date.now());
    setSelection(null);
    setWatch(null);
    setFollowing(false);
    sceneRef.current?.overview();
    setTouring(false);
    setDirector(false);
  };
  const reviewEvent = (event: CampusDispatch) => {
    setSelection(null);
    setFollowing(false);
    setTouring(false);
    setDirector(false);
    setOnAir(null);
    setReview(event);
  };
  const closeSelection = () => setSelection(null);
  const station = selection?.kind === 'station' ? selection.id : undefined;
  const stationAgentId = selection?.kind === 'station' ? selection.agentId : undefined;
  const reviewFile = review?.file;
  const navigation = host.campusNavigation;

  return (
    <div className="campus" data-testid="office-campus">
      <header className="campus-header">
        <CampusIdentity project={projectName} model={model} sample={sample} connected={connected} />
        <CampusToolbar
          timeMode={timeMode}
          onTimeMode={setTimeMode}
          showLabels={showLabels}
          onToggleLabels={() => setShowLabels((value) => !value)}
          showInteriors={showInteriors}
          onToggleInteriors={() => setShowInteriors((value) => !value)}
          sample={sample}
          onToggleSample={toggleSample}
          onOverview={() => {
            setSelection(null);
            setFollowing(false);
            setTouring(false);
            setDirector(false);
            setReview(null);
            sceneRef.current?.overview();
          }}
          touring={touring}
          onTour={() => {
            setDirector(false);
            setSelection(null);
            setReview(null);
            setFollowing(false);
            setTouring((value) => !value);
          }}
          tourDisabled={reducedMotion || Boolean(failure)}
          sceneUnavailable={Boolean(failure)}
        />
      </header>
      <div className="campus-workspace">
        <div className="campus-stage">
          <div ref={hostRef} className="absolute inset-0" />
          {failure ? (
            <div className="absolute inset-0 grid place-items-center bg-background p-6">
              <div className="max-w-sm rounded-lg border border-border bg-card p-5 text-center shadow-lg">
                <Building2
                  className="mx-auto mb-2 h-6 w-6 text-muted-foreground"
                  aria-hidden="true"
                />
                <h3 className="text-sm font-semibold text-foreground">
                  {t('activity:campus.noWebglTitle')}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('activity:campus.noWebglBody')}
                </p>
              </div>
            </div>
          ) : (
            showLabels && <CampusLabels model={model} bind={bindLabel} onSelect={select} />
          )}
        </div>
        {review && (
          <CampusDispatchInspector
            event={review}
            onClose={() => setReview(null)}
            onInspect={select}
            onShowOnMap={
              sceneRef.current?.canShowDispatch(review) && !failure
                ? () => sceneRef.current?.reviewDispatch(review)
                : undefined
            }
            onFile={
              !sample && reviewFile && navigation
                ? () => navigation.openFile(reviewFile.path, reviewFile.line, reviewFile.endLine)
                : undefined
            }
          />
        )}
        {station && (
          <CampusInspector
            title={t(`activity:campus.control.station.${station}`)}
            station={station}
            onClose={closeSelection}
          >
            <CampusStationContent
              key={`${station}:${sample}:${stationAgentId ?? ''}`}
              id={station}
              sample={sample}
              model={model}
              receipts={receipts}
              files={files}
              onAgent={selectAgent}
              {...(stationAgentId
                ? {
                    agentId: stationAgentId,
                    onClearAgent: () => select({ kind: 'station', id: station }),
                  }
                : {})}
            />
          </CampusInspector>
        )}
        {selection?.kind === 'directory' && (
          <CampusInspector
            title={t('activity:campus.control.agents')}
            icon={Users}
            onClose={closeSelection}
          >
            <CampusDirectory agents={model.agents} onAgent={selectAgent} onSample={toggleSample} />
          </CampusInspector>
        )}
        {selection && selection.kind !== 'station' && selection.kind !== 'directory' && (
          <CampusDetails
            selection={selection}
            allowKanban={!sample}
            model={model}
            messages={messages}
            unread={unread}
            following={following}
            travelling={selection.id === travellingAgentId}
            activity={journal.agents.get(selection.id) ?? []}
            onActivityFile={
              !sample && navigation
                ? (file) => navigation.openFile(file.path, file.line, file.endLine)
                : undefined
            }
            onClose={closeSelection}
            onFollow={failure ? undefined : () => setFollowing((value) => !value)}
            onWatch={sample ? undefined : (sessionId, label) => setWatch({ sessionId, label })}
            onSelect={select}
          />
        )}
      </div>
      {activityOpen && (
        <CampusBroadcast
          events={journal.project}
          current={review ?? (director ? onAir : null)}
          onReview={reviewEvent}
          now={now}
          onSample={sample ? undefined : toggleSample}
          director={director}
          canDirect={!reducedMotion && !failure}
          onDirector={() => {
            setSelection(null);
            setReview(null);
            setOnAir(null);
            setTouring(false);
            setDirector((active) => !active);
          }}
        />
      )}
      <CampusDock
        selection={selection}
        agents={model.stats.total}
        unread={unread}
        activityOpen={activityOpen}
        onToggleActivity={() => setActivityOpen((value) => !value)}
        onSelect={select}
      />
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

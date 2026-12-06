import {
  Bell,
  Clock,
  FolderLock,
  GitBranch,
  Layers,
  LayoutDashboard,
  Lock,
  Pencil,
  RotateCcw,
  Shield,
  Terminal,
  Webhook,
} from 'lucide-react';
import { ExternalDoc, PageHero, PageNext, SectionIntro } from '@/components/site/primitives';

const bundledPipelines: [string, string][] = [
  [
    'implement-review',
    'An implementer makes a change, the checks run, a reviewer gives a verdict, and failures go back with the feedback.',
  ],
  [
    'make-it-pass',
    'Runs a command; while it fails, an agent fixes what the output points at. No model runs when it already passes.',
  ],
  [
    'bug-hunt-round',
    'Finds one bug tied to a contract, writes a proof that must fail, then fixes until the proof passes and the checks stay green.',
  ],
  [
    'safe-refactor',
    'Stops if the checks already fail, then refactors through implement-review with a task that forbids behaviour changes.',
  ],
  ['test-gap', 'Finds behaviour no test pins, then a test writer adds the tests.'],
  [
    'plan-and-build',
    'A planner splits a goal into steps; after you approve the plan, each step runs through implement-review in order.',
  ],
  [
    'dependency-upgrade',
    'Bumps one dependency, adapts the code to its breaking changes, and loops until install, checks and review pass.',
  ],
  [
    'review-gate',
    'Several focused reviewers (correctness, security, tests by default), then one pass or block verdict.',
  ],
  [
    'security-review',
    'Reports exploitable problems with severity; a high or critical one waits for a person to accept the risk or block.',
  ],
  ['pr-description', 'Writes a pull request title and description from the commits and diff.'],
  [
    'issue-to-pr',
    'Plans from an issue, builds and commits it on a loom/<run-id> branch, then pushes and opens a PR only after your approval.',
  ],
  [
    'release-notes',
    'Drafts release notes from a commit range and, after your approval, adds them to the changelog.',
  ],
  [
    'docs-refresh',
    'Updates the documentation for what changed since a base, runs a docs check, and asks whether to keep the result.',
  ],
  [
    'triage-inbox',
    'Reads a public GitHub repository’s newest open issues, classifies them and adds a Kanban card per issue.',
  ],
  [
    'kanban-worker',
    'Works a Kanban column as a queue: every ready task goes through implement-review.',
  ],
  ['daily-digest', 'A weekday 09:00 digest of the commits since yesterday, in the run log.'],
  [
    'flaky-test-hunt',
    'Runs a test command several times and says whether it is stable, flaky or broken.',
  ],
];

const nodeTypes: [string, string][] = [
  ['agent', 'A headless wstack run with a profile’s model, tools and system prompt.'],
  ['llm', 'One answer without project tools: classify, summarise, extract.'],
  ['check', 'A shell command; ok is exit code 0. Route on it instead of failing the run.'],
  ['switch', 'Routing only. Guards pick the first edge whose condition is true.'],
  ['approval', 'Parks the run until someone answers, with options and an optional timeout.'],
  [
    'pipeline / map',
    'Runs another pipeline as a child, or once per item with bounded concurrency.',
  ],
  ['set / wait / notify', 'Assign variables, sleep, or write a line to the run log.'],
  [
    'http / kanban / script',
    'Allowlisted requests, Kanban task updates and read-only ToolFlow programs.',
  ],
];

export function LoomPage() {
  return (
    <>
      <PageHero
        index="23"
        eyebrow="Loom"
        title={
          <>
            Agent pipelines <span className="text-brand">that loop until they pass.</span>
          </>
        }
        description="Loom runs pipelines: graphs whose steps are headless agent runs, shell checks and routing decisions. When a check or a reviewer says “not yet”, a loop edge sends the work back with the feedback, until it passes or the loop bound is hit."
        aside={<ExternalDoc path="docs/loom.md">Open the Loom guide</ExternalDoc>}
      />

      <section className="site-section site-container">
        <SectionIntro
          index="01"
          eyebrow="Pipelines"
          title="Graphs of agents, checks and decisions."
          description="A pipeline is a YAML graph with typed inputs, variables, nodes and guarded edges. Every cycle needs a loop bound; two identical rounds in a row stop the loop as stalled. A budget caps the whole run’s cost and wall time."
        />
        <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {nodeTypes.map(([type, body]) => (
            <article key={type} className="bg-card p-6">
              <code className="font-mono text-sm font-black text-brand">{type}</code>
              <p className="mt-3 text-sm leading-6 text-muted">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="site-section site-section--short site-container">
          <SectionIntro
            index="02"
            eyebrow="Library"
            title="Bundled, user and project tiers."
            description="A bare id resolves project → user → bundled. Items a bundled or user pipeline references never resolve to a project file, so a project cannot shadow them."
          />
          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {[
              {
                icon: Layers,
                title: 'Bundled',
                body: 'Ships with WrongStack and is read-only: 17 pipelines, 3 building blocks (review-one, kanban-card, repeat-check) and 8 agent profiles. Duplicate one to change it.',
              },
              {
                icon: Pencil,
                title: 'User',
                body: 'Your own pipelines, profiles and prompts in ~/.wrongstack/loom/, with saved revisions you can diff and restore.',
              },
              {
                icon: FolderLock,
                title: 'Project',
                body: 'Shared through git in <project>/.wrongstack/loom/. Untrusted until you run wstack loom trust, which shows what it can do first.',
              },
            ].map(({ icon: Icon, title, body }) => (
              <article key={title} className="rounded-2xl border border-line bg-card p-7">
                <Icon className="size-5 text-brand" />
                <h2 className="mt-8 text-xl font-black text-fg">{title}</h2>
                <p className="mt-3 text-sm leading-7 text-muted">{body}</p>
              </article>
            ))}
          </div>
          <p className="mt-8 max-w-3xl text-sm leading-7 text-muted">
            No bundled profile pins a model: each step runs on your default model unless you
            duplicate the profile and set a provider and model.
          </p>
        </div>
      </section>

      <section className="site-section site-container">
        <SectionIntro
          index="03"
          eyebrow="Bundled pipelines"
          title="Seventeen ready-made pipelines."
          description="Run them as they are with their inputs, or duplicate one into your library to change it. wstack loom show <id> prints one with every input it takes."
        />
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {bundledPipelines.map(([id, body]) => (
            <div key={id} className="rounded-xl border border-line bg-card p-5">
              <code className="font-mono text-sm font-black text-brand">{id}</code>
              <p className="mt-2 text-xs leading-5 text-muted">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="site-section site-section--short site-container">
          <SectionIntro
            index="04"
            eyebrow="Surfaces"
            title="Edit visually, follow runs live."
            description="Every surface drives runs through the same wstack loom commands, so trust checks, leases and grants are the CLI’s."
          />
          <div className="mt-12 grid gap-6 lg:grid-cols-4">
            {[
              {
                icon: LayoutDashboard,
                title: 'WebUI & desktop',
                body: 'Tools → Loom or a project’s Loom page: runs with a live graph, pipelines, library, triggers and approvals tabs.',
              },
              {
                icon: Pencil,
                title: 'Visual editor',
                body: 'Add nodes from a palette, drag routes between them, edit settings in an inspector, or switch to the YAML tab. Validation runs as you type.',
              },
              {
                icon: GitBranch,
                title: 'VibeUI Pipelines',
                body: 'Pending approvals, recent runs and the library as cards. Start a pipeline, follow its steps, resume, pause, retry or cancel.',
              },
              {
                icon: Terminal,
                title: 'CLI & /loom',
                body: 'wstack loom runs in the foreground; /loom answers reading verbs in place and starts run, resume, approve and retry in the background.',
              },
            ].map(({ icon: Icon, title, body }) => (
              <div key={title} className="rounded-xl border border-line bg-card p-6">
                <Icon className="size-5 text-brand" />
                <h2 className="mt-4 text-lg font-black text-fg">{title}</h2>
                <p className="mt-2 text-sm leading-6 text-muted">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-container">
        <SectionIntro
          index="05"
          eyebrow="Triggers"
          title="Armed explicitly, fired only while serve runs."
          description="A pipeline’s triggers block never starts anything by itself. wstack loom arm approves it pinned to the content, so an edited pipeline stays paused until you arm it again."
        />
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
          {[
            {
              icon: Terminal,
              title: 'Manual',
              body: 'wstack loom run, /loom run, or the start form in the WebUI, desktop or VibeUI.',
            },
            {
              icon: Layers,
              title: 'Kanban queue',
              body: 'Claims the next ready task, runs the pipeline with it, then completes the task with a loom://run link or fails it.',
            },
            {
              icon: Clock,
              title: 'Cron',
              body: 'Five-field cron. Missed fires collapse into one run; a fire is skipped while the previous run is active.',
            },
            {
              icon: Webhook,
              title: 'Webhook',
              body: 'Local POST signed with HMAC-SHA256 (or GitHub’s signature header); each delivery id is accepted once.',
            },
            {
              icon: Bell,
              title: 'Watch',
              body: 'Matching files changed; never fires on changes made while a Loom run is active.',
            },
          ].map(({ icon: Icon, title, body }) => (
            <article key={title} className="rounded-2xl border border-line bg-card p-6">
              <Icon className="size-5 text-brand" />
              <h2 className="mt-6 text-lg font-black text-fg">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-muted">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="site-section site-section--short site-container">
          <SectionIntro index="06" eyebrow="Safety" title="Your autonomy mode, never more." />
          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {[
              {
                icon: Shield,
                title: 'No escalation',
                body: 'Agent steps run with your autonomy mode. A tool call your mode would ask about is denied, because steps are non-interactive.',
              },
              {
                icon: Lock,
                title: 'Untrusted input stays data',
                body: 'Issue text, Kanban tasks and webhook payloads reach agents labelled as untrusted, never a shell command. Anything leaving your machine waits for an approval.',
              },
              {
                icon: RotateCcw,
                title: 'Durable journal',
                body: 'Ctrl+C pauses a run; resume continues from the journal without repeating finished steps. Retry or skip a failed node; writes take a project-wide lock.',
              },
            ].map(({ icon: Icon, title, body }) => (
              <article key={title} className="rounded-2xl border border-line bg-card p-7">
                <Icon className="size-5 text-brand" />
                <h2 className="mt-8 text-xl font-black text-fg">{title}</h2>
                <p className="mt-3 text-sm leading-7 text-muted">{body}</p>
              </article>
            ))}
          </div>
          <p className="mt-8 max-w-3xl text-sm leading-7 text-muted">
            Script nodes call tools read-only by default. Extra capabilities are granted with{' '}
            <code className="font-mono text-brand">--allow</code> on run, resume, approve or serve;
            a pipeline file cannot grant them.
          </p>
        </div>
      </section>

      <section className="site-section site-container">
        <SectionIntro index="07" eyebrow="Commands" title="List, run, approve, trust." />
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { cmd: 'wstack loom list', desc: 'Library items in every tier.' },
            {
              cmd: 'wstack loom run implement-review task="…" checks="bun run test"',
              desc: 'Run a pipeline in the foreground with its inputs.',
            },
            {
              cmd: 'wstack loom approve <run-id> <choice>',
              desc: 'Answer a run parked at an approval node.',
            },
            {
              cmd: 'wstack loom trust <ref>',
              desc: 'Review and approve a project pipeline before it can run.',
            },
            { cmd: 'wstack loom arm <ref>', desc: 'Turn a pipeline’s triggers on.' },
            { cmd: 'wstack loom serve', desc: 'Fire armed triggers until Ctrl+C.' },
            { cmd: '/loom runs', desc: 'Run history from the prompt.' },
            {
              cmd: '/loom run <ref> name=value',
              desc: 'Start a run in the background and keep the prompt free.',
            },
          ].map(({ cmd, desc }) => (
            <div key={cmd} className="rounded-xl border border-line bg-card p-5">
              <code className="break-words font-mono text-sm font-black text-brand">{cmd}</code>
              <p className="mt-2 text-xs leading-5 text-muted">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      <PageNext
        label="Goal"
        title="Let the agent drive across worktrees"
        body="Fully autonomous phased work with worktree isolation, checkpoints, and rollback."
        href="/goal"
      />
    </>
  );
}

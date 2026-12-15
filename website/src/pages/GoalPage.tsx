import { CheckCircle, GitBranch, Play, RotateCcw, Target, Timer } from 'lucide-react';
import { ExternalDoc, PageHero, PageNext, SectionIntro } from '@/components/site/primitives';
import { Link } from '@/lib/router';

export function GoalPage() {
  return (
    <>
      <PageHero
        index="22"
        eyebrow="Goal"
        title={
          <>
            From a task list to a <span className="text-brand">branch you can review.</span>
          </>
        }
        description="Describe what to build and how to check it. WrongStack plans the work in phases, saves progress and shows which checks ran. You decide when to merge."
        aside={
          <ExternalDoc path="docs/architecture/project-goals.md">
            Open the project Goal guide
          </ExternalDoc>
        }
      />

      <section className="site-section site-container">
        <SectionIntro
          index="01"
          eyebrow="Choose a workflow"
          title="An ongoing mission or a specific change?"
          description="A project can have one persistent mission and several independent Goal runs. You can start a run without setting a mission first."
        />
        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {[
            {
              icon: Target,
              title: 'Project mission',
              command: '/goal set Keep imports reliable',
              body: 'Give eternal or parallel autonomy an ongoing objective. Follow its iterations with /goal journal. Setting the mission does not start a phase run.',
            },
            {
              icon: Play,
              title: 'Executable Goal',
              command: '/goal start Reject CSV rows with missing headers',
              body: 'Start a run with its own ID, tasks and verification results. Use /goals to find it again, even if another run has the same title.',
            },
          ].map(({ icon: Icon, title, command, body }) => (
            <article key={title} className="rounded-xl border border-line bg-card p-6">
              <Icon className="size-5 text-brand" />
              <h3 className="mt-6 text-lg font-black text-fg">{title}</h3>
              <code className="mt-3 block font-mono text-sm text-brand">{command}</code>
              <p className="mt-3 text-sm leading-6 text-muted">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="site-section site-section--short site-container">
          <SectionIntro
            index="02"
            eyebrow="Phase lifecycle"
            title="Follow a CSV change through the checks."
            description="For example, the importer and its tests might depend on a shared header parser. The planner can put that parser first. Normal tool permissions and approvals still apply."
          />
          <ol className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {[
              [
                '01',
                'Plan',
                'Break the request into tasks and dependencies. Save the plan under the run ID.',
              ],
              [
                '02',
                'Implement',
                'Workers pick up ready tasks. An isolated Git run has its own checkout. Separate phase worktrees are optional.',
              ],
              [
                '03',
                'Verify',
                'Run configured checks in the checkout being changed. A failed phase check can trigger a limited number of repairs and rechecks.',
              ],
              [
                '04',
                'Review',
                'Phase changes land on the Goal branch. Inspect the combined diff and final check before merging into the project.',
              ],
            ].map(([step, title, body]) => (
              <li key={step} className="bg-card p-7">
                <span className="font-mono text-xs font-black text-brand-2">{step}</span>
                <h3 className="mt-8 text-xl font-black text-fg">{title}</h3>
                <p className="mt-3 text-sm leading-7 text-muted">{body}</p>
              </li>
            ))}
          </ol>
          <p className="mt-6 max-w-3xl text-sm leading-7 text-muted">
            <strong className="text-fg">All tasks done, final check skipped?</strong> The checklist
            is complete, but the result is still unverified. Run the relevant checks on the Goal
            branch before you merge.
          </p>
        </div>
      </section>

      <section className="site-section site-container">
        <SectionIntro
          index="03"
          eyebrow="Execution budgets"
          title="Decide when the next task can start."
          description="Budgeted runs work on one task at a time. WrongStack checks limits before each attempt. A running task can cross a limit. The run then stops before the next task and keeps its progress."
        />
        <dl className="mt-10 divide-y divide-line border-y border-line">
          {[
            [
              'Task attempts',
              'Retries count. If you have used 50 attempts, raising the limit to 80 leaves up to 30 more.',
            ],
            [
              'Elapsed time',
              'A live pause counts toward the limit. Time between stopping and resuming does not.',
            ],
            [
              'Worker tokens',
              'Counts reported input, output and cache usage for task responses. Planning and assessment are separate.',
            ],
            [
              'Estimated cost',
              'Uses prices for task responses, not the entire session. A host without pricing cannot start a cost-limited task.',
            ],
          ].map(([label, body]) => (
            <div key={label} className="grid gap-2 py-5 sm:grid-cols-[1fr_3fr] sm:gap-8">
              <dt className="font-bold text-fg">{label}</dt>
              <dd className="max-w-3xl text-sm leading-6 text-muted">{body}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="site-section site-section--short site-container">
          <SectionIntro
            index="04"
            eyebrow="Recovery"
            title="Pick up work or undo an integration."
            description="Each live run has one owner. Use its controls for changes. If a saved revision, checkout or branch no longer matches, reload and inspect the run before retrying."
          />
          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {[
              {
                icon: Timer,
                title: 'Pause or stop',
                body: 'Pause lets active tasks finish without starting new ones. Stop cancels work in progress. Neither action undoes commits.',
              },
              {
                icon: CheckCircle,
                title: 'Resume or retry',
                body: 'Resume keeps recorded usage. Retry requeues eligible work. If only final verification was interrupted, resume can repeat just that check.',
              },
              {
                icon: RotateCcw,
                title: 'Revert',
                body: 'Revert checks Git history and targets only recorded Goal integration commits. Review older branches manually if the commit record is missing.',
              },
            ].map(({ icon: Icon, title, body }) => (
              <article key={title} className="rounded-2xl border border-line bg-card p-7">
                <Icon className="size-5 text-brand" />
                <h3 className="mt-8 text-xl font-black text-fg">{title}</h3>
                <p className="mt-3 text-sm leading-7 text-muted">{body}</p>
              </article>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap gap-5">
            <Link href="/checkpoints" className="text-sm font-bold text-brand">
              Compare resume and file restoration →
            </Link>
            <ExternalDoc path="docs/goal-pause-resume-stage-reporting.md">
              Budget and recovery examples
            </ExternalDoc>
          </div>
        </div>
      </section>

      <section className="site-section site-container">
        <SectionIntro
          index="05"
          eyebrow="My Goals"
          title="Find the right run across sessions."
          description="Use the CLI or TUI to inspect the project catalog. In WebUI and Desktop, select a Goal to follow its board. Switching views does not stop another run or transfer control from its owner."
        />
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {[
            ['/goals', 'Find the full run ID and owning session.'],
            ['/goal status <id>', 'Inspect task progress, blockers, branch and verification.'],
            [
              '/goal resume',
              'Continue a paused run in its terminal. With no attached run, this targets the mission.',
            ],
            ['/goal load <id> --resume', 'Use the full ID in the CLI to reopen a stopped run.'],
          ].map(([cmd, desc]) => (
            <div key={cmd} className="rounded-xl border border-line bg-card p-5">
              <code className="font-mono text-sm font-black text-brand">{cmd}</code>
              <p className="mt-2 text-sm leading-6 text-muted">{desc}</p>
            </div>
          ))}
        </div>
        <div className="mt-8 flex items-start gap-4">
          <GitBranch className="mt-1 size-5 shrink-0 text-brand" />
          <p className="max-w-3xl text-sm leading-7 text-muted">
            <strong className="text-fg">Starting from Kanban?</strong> An authorized launch returns
            the board ID and Goal ID together. The board mirrors the first phase. A launch confirms
            the run was accepted, not that it passed verification.
          </p>
        </div>
        <div className="mt-6 flex flex-wrap gap-5 text-sm font-bold text-brand">
          <Link href="/commands/goal">Goal controls →</Link>
          <Link href="/commands/goals">Catalog commands →</Link>
        </div>
      </section>
      <PageNext
        label="Ensemble"
        title="Parallel multi-agent reviews"
        body="Fan one task to multiple ACP agents for independent perspectives."
        href="/ensemble"
      />
    </>
  );
}

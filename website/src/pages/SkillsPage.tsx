import { FileText, Globe, GraduationCap, PackageOpen } from 'lucide-react';
import { ExternalDoc, PageHero, PageNext, SectionIntro } from '@/components/site/primitives';

export function SkillsPage() {
  return (
    <>
      <PageHero
        index="16"
        eyebrow="Skills system"
        title={
          <>
            Teach the agent <span className="text-brand">new capabilities.</span>
          </>
        }
        description="Skills are installable packages of instructions and trigger descriptions. The agent surfaces them from the available-skills list and loads the body on demand — no mode switch, no manual loading."
        aside={<ExternalDoc path="docs/skills.md">Open Skills docs</ExternalDoc>}
      />

      <section className="site-section site-container">
        <SectionIntro
          index="01"
          eyebrow="How they work"
          title="Descriptions steer skill selection."
          description="Each skill carries a description (and an optional `trigger` line) that is surfaced in the available-skills list. The agent selects relevant skills from those descriptions and loads the full body with the skill tool — no mode switch needed."
        />
        <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-3">
          {[
            {
              step: '01',
              title: 'A task matches',
              body: 'Type "help me with the security audit." The agent reads each skill\u2019s description — or its explicit "Use when…" trigger line — to decide which skills are relevant.',
            },
            {
              step: '02',
              title: 'Skill body loads',
              body: "The selected skill's full instruction text — methodology, checklists, code patterns — is delivered through the skill tool (progressive mode) or injected into the system prompt within its budget (eager mode).",
            },
            {
              step: '03',
              title: 'Agent applies it',
              body: "The agent follows the skill's detailed instructions alongside its baseline rules. Use `/skill use <name> <task>` to select one explicitly.",
            },
          ].map(({ step, title, body }) => (
            <article key={step} className="bg-card p-7">
              <span className="font-mono text-xs font-black text-brand-2">{step}</span>
              <h2 className="mt-8 text-xl font-black text-fg">{title}</h2>
              <p className="mt-3 text-sm leading-7 text-muted">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="site-section site-section--short site-container">
          <SectionIntro
            index="02"
            eyebrow="Lifecycle"
            title="Seven commands for the full skill lifecycle."
          />
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { cmd: '/skill', desc: 'List all discovered skills or load one body.' },
              { cmd: '/skill-search', desc: 'Search the registry by name, tag, or capability.' },
              {
                cmd: '/skill-install',
                desc: 'Install from GitHub or skills.sh. Add --dry-run to preview the files and destinations.',
              },
              {
                cmd: '/skill-import',
                desc: 'Copy or link local skills. Preview with /skill-import --from claude --check.',
              },
              {
                cmd: '/skill-gen',
                desc: 'Author a new skill with model-assisted content generation.',
              },
              {
                cmd: '/skill-update',
                desc: 'Refresh project skills at their recorded Git refs. Add --check to compare without applying.',
              },
              {
                cmd: '/skill-uninstall',
                desc: 'List installed skills, or preview removal with /skill-uninstall review --dry-run.',
              },
            ].map(({ cmd, desc }) => (
              <div key={cmd} className="rounded-xl border border-line bg-card p-5">
                <code className="font-mono text-sm font-black text-brand">{cmd}</code>
                <p className="mt-2 text-xs leading-5 text-muted">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-container">
        <SectionIntro
          index="03"
          eyebrow="Sources"
          title="Where skills come from."
          description="WrongStack discovers skills from multiple locations. Layering means you can override a bundled skill with your own version without touching shipped files."
        />
        <div className="mt-12 grid gap-6 lg:grid-cols-3">
          {[
            {
              icon: PackageOpen,
              title: 'Bundled',
              path: 'Shipped with @wrongstack/core',
              body: 'Bundled skills cover design, mobile and native apps, web and backend frameworks, authorized SSH/Linux operations, containers, deployment and recovery, plus data, authentication, billing, testing and security workflows.',
            },
            {
              icon: Globe,
              title: 'Registry',
              path: 'skills.sh',
              body: 'Use /skill-search and copy the full install reference, including the skill selector. Example: /skill-install skills.sh:octocat/toolkit/review.',
            },
            {
              icon: FileText,
              title: 'GitHub',
              path: 'github.com/user/repo',
              body: 'Install directly from any public GitHub repository. Must contain a valid SKILL.md with frontmatter. Supports version pinning.',
            },
          ].map(({ icon: Icon, title, path, body }) => (
            <article key={title} className="rounded-2xl border border-line bg-card p-7">
              <Icon className="size-5 text-brand" />
              <h2 className="mt-8 text-xl font-black text-fg">{title}</h2>
              <code className="mt-2 block font-mono text-xs text-faint">{path}</code>
              <p className="mt-4 text-sm leading-7 text-muted">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="site-section site-container">
        <SectionIntro
          index="04"
          eyebrow="Project practice"
          title="Skills grow into your codebase."
          description="A bundled skill teaches the general method. What it means to apply that method here is learned from the work — captured from real runs, distilled, and attached to the skill itself."
        />
        <div className="mt-12 grid gap-6 lg:grid-cols-3">
          {[
            {
              title: 'Captured',
              path: '## LEARNED [skill: testing]',
              body: 'A roster agent ends a run with a durable directive and tags the skill it refines. Untagged directives are routed by wording. Failed runs count too — an agent that hit a wall and wrote down why is the best source there is.',
            },
            {
              title: 'Distilled',
              path: '.wrongstack/agents/<role>/skills/<skill>.md',
              body: 'A background pass groups the directives per skill and writes the delta between the general method and how it must be applied in this repository. It runs unattended; /agent-improve <role> optimize forces it early.',
            },
            {
              title: 'Applied',
              path: 'Injected beneath the bundled skill body',
              body: 'On the next spawn the addendum sits directly under that skill, with the instruction to prefer it where the two differ. Which skills load is ranked by what this project actually developed.',
            },
          ].map(({ title, path, body }) => (
            <article key={title} className="rounded-2xl border border-line bg-card p-7">
              <GraduationCap className="size-5 text-brand" />
              <h2 className="mt-8 text-xl font-black text-fg">{title}</h2>
              <code className="mt-2 block font-mono text-xs text-faint">{path}</code>
              <p className="mt-4 text-sm leading-7 text-muted">{body}</p>
            </article>
          ))}
        </div>
        <p className="mt-8 text-sm leading-7 text-muted">
          These files are committed, so a fresh clone starts with the roster already trained on your
          conventions.
        </p>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="site-section site-section--short site-container">
          <SectionIntro
            index="05"
            eyebrow="Authoring"
            title="Write a skill once, use it everywhere."
            description="Every skill is a markdown file with YAML frontmatter. The model can help you author one with /skill-gen."
          />
          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {[
              { label: 'name', body: 'Unique identifier. Used for installation and resolution.' },
              { label: 'description', body: 'Short summary shown in listings and search results.' },
              {
                label: 'trigger',
                body: 'Optional "Use when…" line shown in the available-skills list.',
              },
              {
                label: 'allowed-tools',
                body: 'Optional tool list — informational, never enforced.',
              },
              {
                label: 'body',
                body: 'The full instruction text delivered by the skill tool or injected eagerly.',
              },
              { label: 'version', body: 'Optional SemVer string — informational only.' },
            ].map(({ label, body }) => (
              <div key={label} className="rounded-xl border border-line bg-card p-5">
                <h3 className="font-black text-sm text-fg">{label}</h3>
                <p className="mt-2 text-xs leading-5 text-muted">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <PageNext
        label="Prompts library"
        title="Reusable steering templates"
        body="Build a library of prompt templates with variables, favorites, and layered resolution."
        href="/prompts"
      />
    </>
  );
}

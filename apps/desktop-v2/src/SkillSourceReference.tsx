import { ArrowRight } from 'lucide-react';
import { skillSourceLink } from './skill-model';

export function SkillSourceReference({
  sourceUrl,
  onOpen,
}: {
  sourceUrl: unknown;
  onOpen: (url: string) => void;
}) {
  if (typeof sourceUrl !== 'string' || !sourceUrl) return null;
  const repository = skillSourceLink(sourceUrl);
  if (!repository) return <code>{sourceUrl}</code>;
  return (
    <button type="button" onClick={() => onOpen(repository)}>
      {sourceUrl}
      <ArrowRight size={12} />
    </button>
  );
}

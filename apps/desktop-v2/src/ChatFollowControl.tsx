import { useDesktopText } from './desktop-i18n';

/**
 * The jump-to-latest control shown while the operator scrolled away from the
 * conversation's end: it resumes following and scrolls to the end marker.
 */
export function ChatFollowControl({
  show,
  newCount,
  end,
  onJump,
}: {
  show: boolean;
  newCount: number;
  end: { current: HTMLDivElement | null };
  onJump: () => void;
}) {
  const { t } = useDesktopText();
  if (!show) return null;
  return (
    <div className="chat-follow-control">
      <button
        type="button"
        onClick={() => {
          onJump();
          end.current?.scrollIntoView({ block: 'nearest' });
        }}
      >
        {t('chatView.jumpToLatest')}
        {newCount > 0 && ` \u00b7 ${t('chatView.newMessages', { count: newCount })}`}
      </button>
    </div>
  );
}

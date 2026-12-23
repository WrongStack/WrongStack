import type { Config } from '@wrongstack/contracts/types/config';

/**
 * Make `yolo` and its alias `autonomy.yolo` agree after all layers merged.
 *
 * An explicit flag wins; otherwise an opt-out in either field wins.
 * Turning YOLO off also clears YOLO+.
 */
export function alignYoloAlias<T extends Pick<Partial<Config>, 'yolo' | 'autonomy'>>(
  cfg: T,
  flag: boolean | undefined,
): T {
  const yolo = flag ?? (cfg.yolo === true && cfg.autonomy?.yolo === true);
  const autonomy = { ...cfg.autonomy, yolo, ...(yolo ? {} : { yoloPlus: false }) };
  return { ...cfg, yolo, autonomy };
}

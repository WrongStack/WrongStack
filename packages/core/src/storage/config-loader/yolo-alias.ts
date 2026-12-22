import type { Config } from '@wrongstack/contracts/types/config';

/**
 * Make `yolo` and its alias `autonomy.yolo` agree after all layers merged.
 *
 * Both default to `true`, so a layer that turned only one of them off left the
 * other on: the terminal reads `yolo`, a WebUI tab was seeded from
 * `autonomy.yolo`, and `--no-yolo` never reached the tab. The flag decides when
 * given; otherwise "off" in either place wins.
 */
export function alignYoloAlias<T extends Pick<Partial<Config>, 'yolo' | 'autonomy'>>(
  cfg: T,
  flag: boolean | undefined,
): T {
  const yolo = flag ?? (cfg.yolo !== false && cfg.autonomy?.yolo !== false);
  return { ...cfg, yolo, autonomy: { ...cfg.autonomy, yolo } };
}

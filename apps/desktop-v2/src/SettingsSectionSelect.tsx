import { useDesktopText } from './desktop-i18n';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from './ui';

/** One settings section as the navigation lists it. */
export interface SettingsSectionChoice {
  id: string;
  title: string;
  group: string;
}

/**
 * The settings sections in one picker, grouped like the list. A narrow window shows this in
 * place of the list, which would otherwise fill the screen above the section it opens. When a
 * search hides the open section, the picker shows its placeholder and asks for a choice.
 */
export function SettingsSectionSelect({
  sections,
  section,
  onSelect,
}: {
  sections: readonly SettingsSectionChoice[];
  section: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useDesktopText();
  const listed = sections.some((item) => item.id === section);
  // A wrapper, not the trigger, is the navigation's child: the list's `> button` rules (padding,
  // hover, hiding the list in a narrow window) must not reach the picker's own button.
  return (
    <div className="settings-section-select">
      <Select value={listed ? section : ''} onValueChange={onSelect}>
        <SelectTrigger aria-label={t('settings.sectionPicker')}>
          <SelectValue placeholder={t('settings.choose')} />
        </SelectTrigger>
        <SelectContent>
          {[...new Set(sections.map((item) => item.group))].map((group) => (
            <SelectGroup key={group}>
              <SelectLabel>{group}</SelectLabel>
              {sections
                .filter((item) => item.group === group)
                .map((item) => (
                  <SelectItem key={item.id} value={item.id} data-section={item.id}>
                    {item.title}
                  </SelectItem>
                ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

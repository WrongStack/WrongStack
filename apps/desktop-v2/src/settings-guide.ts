import type { settingsNavigation } from './settings-navigation';

type Section = (typeof settingsNavigation)[number]['id'];

// Keep the familiar menu names. These are the questions behind them, also used in search.
const questions = {
  setup: ['How do I start my first chat?', 'İlk sohbetimi nasıl başlatırım?'],
  providers: ['Which AI accounts can I use?', 'Hangi yapay zekâ hesaplarını kullanabilirim?'],
  models: ['What can each model do?', 'Her model neler yapabilir?'],
  'model-visibility': ['Which models belong on my shortlist?', 'Hangi modeller listemde görünsün?'],
  availability: ['When is each model on duty?', 'Hangi model ne zaman görevde?'],
  routing: ['Who takes over if my first choice is busy?', 'İlk tercihim meşgulse kim devralır?'],
  'model-routing': [
    'Which model plans, writes or reviews?',
    'Hangi model planlasın, yazsın veya incelesin?',
  ],
  'cost-tiers': [
    'When is a more expensive model worth it?',
    'Daha pahalı bir modele ne zaman geçilsin?',
  ],
  execution: ['Which actions need my approval?', 'Hangi işlemler için onayım gerekiyor?'],
  refinement: [
    'Can I review a clearer draft before sending?',
    'Göndermeden önce daha açık bir taslağı inceleyebilir miyim?',
  ],
  context: [
    'How much of our conversation stays in view?',
    'Sohbetin ne kadarı modelin önünde kalsın?',
  ],
  instructions: [
    'Can I set a standing rule, like “Flag rounding differences”?',
    '“Yuvarlama farklarını belirt” gibi kalıcı bir kural koyabilir miyim?',
  ],
  'resource-limits': [
    'How much can each assistant use?',
    'Her asistan ne kadar kaynak kullanabilir?',
  ],
  reviews: ['Who gives changes a second look?', 'Değişiklikleri kim tekrar kontrol etsin?'],
  'acp-clients': [
    'Which other apps can I use with WrongStack?',
    'WrongStack ile başka hangi uygulamaları kullanabilirim?',
  ],
  capabilities: ['What extra help should I turn on?', 'Hangi ek özellikleri açayım?'],
  'tool-access': ['Which tools can the assistant reach?', 'Asistan hangi araçlara erişebilir?'],
  fleet: ['How many assistants can work together?', 'Kaç asistan birlikte çalışabilir?'],
  brain: ['When should the assistant ask for help?', 'Asistan ne zaman yardım istesin?'],
  skills: [
    'Which routines can I reuse across projects?',
    'Hangi adımları başka projelerde de kullanabilirim?',
  ],
  integrations: ['What other services can I connect?', 'Başka hangi hizmetleri bağlayabilirim?'],
  'project-sync': [
    'How do I keep project records in sync across devices?',
    'Proje kayıtlarını cihazlarım arasında nasıl eşitlerim?',
  ],
  notifications: [
    'How do I stay in the loop away from my desk?',
    'Masamdan uzaktayken nasıl haber alırım?',
  ],
  'acp-doctor': ['Why won’t my editor connect?', 'Editörüm neden bağlanmıyor?'],
  health: ['Are my AI services responding?', 'Yapay zekâ hizmetlerim yanıt veriyor mu?'],
  quota: ['How much of my plan is left?', 'Planımda ne kadar kullanım hakkım kaldı?'],
  'model-tests': ['Can I give this model a test run?', 'İşe başlamadan önce modeli nasıl sınarım?'],
  'terminal-display': ['What should I see in the terminal?', 'Terminalde neleri göreyim?'],
  logging: [
    'How detailed should the activity record be?',
    'Etkinlik kaydı ne kadar ayrıntılı olsun?',
  ],
} satisfies Record<Section, [string, string]>;

export function settingsGuide(section: Section, language: string) {
  if (language === 'tr') return questions[section][1];
  if (language === 'en') return questions[section][0];
  return undefined;
}

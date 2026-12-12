import type { Role } from '@modaragna/contracts';
import type { Messages } from '@/i18n/en';

export type NavKey = keyof Messages['nav'];
export type NavGroup = { label: NavKey; items: { href: string; label: NavKey; icon: string }[] };

/** What each role sees in the navigation. Access itself is enforced by the services. */
export function navFor(role: Role): NavGroup[] {
  const account: NavGroup = {
    label: 'groupAccount',
    items: [
      { href: '/notifications', label: 'notifications', icon: 'bell' },
      { href: '/settings', label: 'settings', icon: 'settings' },
    ],
  };
  switch (role) {
    case 'student':
      return [
        {
          label: 'groupLearning',
          items: [
            { href: '/today', label: 'today', icon: 'sun' },
            { href: '/timetable', label: 'timetable', icon: 'calendar' },
            { href: '/lectures', label: 'lectures', icon: 'book' },
            { href: '/ask', label: 'ask', icon: 'message' },
            { href: '/attendance', label: 'attendance', icon: 'check' },
          ],
        },
        account,
      ];
    case 'instructor':
      return [
        {
          label: 'groupLearning',
          items: [
            { href: '/teaching', label: 'teaching', icon: 'qr' },
            { href: '/lectures', label: 'recordings', icon: 'mic' },
            { href: '/timetable', label: 'timetable', icon: 'calendar' },
          ],
        },
        account,
      ];
    case 'administrator':
      return [
        {
          label: 'groupCampus',
          items: [
            { href: '/twin', label: 'twin', icon: 'map' },
            { href: '/timetable', label: 'timetable', icon: 'calendar' },
            { href: '/reports', label: 'reports', icon: 'file' },
          ],
        },
        account,
      ];
    case 'facility_manager':
      return [
        {
          label: 'groupCampus',
          items: [
            { href: '/twin', label: 'twin', icon: 'map' },
            { href: '/energy', label: 'energy', icon: 'zap' },
            { href: '/reports', label: 'reports', icon: 'file' },
          ],
        },
        account,
      ];
    case 'it_administrator':
      return [
        {
          label: 'groupAdmin',
          items: [
            { href: '/users', label: 'users', icon: 'users' },
            { href: '/courses', label: 'courses', icon: 'book' },
            { href: '/campus', label: 'campus', icon: 'building' },
            { href: '/campus/cameras', label: 'cameras', icon: 'camera' },
            { href: '/audit', label: 'audit', icon: 'shield' },
            { href: '/simulator', label: 'simulator', icon: 'sliders' },
            { href: '/reports', label: 'reports', icon: 'file' },
          ],
        },
        account,
      ];
  }
}

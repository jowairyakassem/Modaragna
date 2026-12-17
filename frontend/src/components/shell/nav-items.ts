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
        {
          label: 'groupOperations',
          items: [
            { href: '/dashboard', label: 'dashboard', icon: 'gauge' },
            { href: '/requests', label: 'requests', icon: 'door' },
            { href: '/access', label: 'labs', icon: 'flask' },
            { href: '/maintenance', label: 'maintenance', icon: 'wrench' },
          ],
        },
        account,
      ];
    case 'teaching_assistant':
      return [
        {
          label: 'groupOperations',
          items: [
            { href: '/dashboard', label: 'dashboard', icon: 'gauge' },
            { href: '/requests', label: 'requests', icon: 'door' },
            { href: '/access', label: 'labs', icon: 'flask' },
            { href: '/maintenance', label: 'maintenance', icon: 'wrench' },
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
            { href: '/dashboard', label: 'dashboard', icon: 'gauge' },
            { href: '/twin', label: 'twin', icon: 'map' },
            { href: '/timetable', label: 'timetable', icon: 'calendar' },
            { href: '/insights', label: 'insights', icon: 'trend' },
            { href: '/assistant', label: 'assistant', icon: 'message' },
            { href: '/reports', label: 'reports', icon: 'file' },
          ],
        },
        {
          label: 'groupOperations',
          items: [
            { href: '/requests', label: 'requests', icon: 'door' },
            { href: '/requests/rules', label: 'priority', icon: 'scale' },
            { href: '/access/manage', label: 'accessAdmin', icon: 'flask' },
            { href: '/access/log', label: 'accessLog', icon: 'list' },
            { href: '/alerts', label: 'alerts', icon: 'alert' },
            { href: '/maintenance', label: 'maintenance', icon: 'wrench' },
          ],
        },
        {
          label: 'groupAdmin',
          items: [
            { href: '/users', label: 'users', icon: 'users' },
            { href: '/departments', label: 'departments', icon: 'layers' },
            { href: '/courses', label: 'courses', icon: 'book' },
            { href: '/campus', label: 'campus', icon: 'building' },
            { href: '/campus/cameras', label: 'cameras', icon: 'camera' },
            { href: '/audit', label: 'audit', icon: 'shield' },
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
          label: 'groupOperations',
          items: [
            { href: '/dashboard', label: 'dashboard', icon: 'gauge' },
            { href: '/alerts', label: 'alerts', icon: 'alert' },
            { href: '/access/log', label: 'accessLog', icon: 'list' },
            { href: '/access/manage', label: 'accessAdmin', icon: 'flask' },
            { href: '/maintenance', label: 'maintenance', icon: 'wrench' },
            { href: '/requests', label: 'requests', icon: 'door' },
            { href: '/assistant', label: 'assistant', icon: 'message' },
          ],
        },
        {
          label: 'groupAdmin',
          items: [
            { href: '/users', label: 'users', icon: 'users' },
            { href: '/campus', label: 'campus', icon: 'building' },
            { href: '/campus/cameras', label: 'cameras', icon: 'camera' },
            { href: '/audit', label: 'audit', icon: 'shield' },
            { href: '/reports', label: 'reports', icon: 'file' },
          ],
        },
        account,
      ];
  }
}

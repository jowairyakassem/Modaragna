/**
 * Roles and the permission matrix (FR 2.2, 2.3, 2.4, 13.6).
 * This is the single source of truth: services enforce it, the web app uses it
 * only to decide which navigation to show.
 */
export const ROLES = ['student', 'instructor', 'teaching_assistant', 'administrator', 'facility_manager', 'it_administrator'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = {
  /* Accounts. The Administrator has full access; the IT administrator keeps account support
     (viewing accounts, unlocking them) for technical incidents. */
  'users.manage': ['administrator'],
  'users.support': ['administrator', 'it_administrator'],
  'courses.assign': ['administrator'],
  'audit.read': ['administrator', 'it_administrator'],
  'departments.manage': ['administrator'],
  'campus.read': ['student', 'instructor', 'teaching_assistant', 'administrator', 'facility_manager', 'it_administrator'],
  'campus.manage': ['administrator'],
  'cameras.manage': ['administrator', 'it_administrator'],
  'equipment.manage': ['administrator', 'it_administrator'],
  'occupancy.read': ['administrator', 'facility_manager', 'it_administrator'],
  'twin.read': ['administrator', 'facility_manager'],
  'prediction.read': ['administrator', 'facility_manager'],
  'energy.read': ['administrator', 'facility_manager'],
  'energy.decide': ['facility_manager'],
  'energy.configure': ['facility_manager'],
  'energy.upload': ['facility_manager'],
  'lecture.manage': ['instructor'],
  'minutes.edit': ['instructor'],
  'minutes.read': ['student', 'instructor'],
  'search.ask': ['student'],
  'notifications.own': ['student', 'instructor', 'teaching_assistant', 'administrator', 'facility_manager', 'it_administrator'],
  'reports.read': ['administrator', 'facility_manager', 'it_administrator'],
  'timetable.read': ['student', 'instructor', 'teaching_assistant', 'administrator'],
  'timetable.manage': ['administrator'],
  'attendance.submit': ['student'],
  'attendance.own': ['student'],
  'attendance.session': ['instructor'],
  'simulator.control': ['administrator', 'it_administrator'],
  /* Room requests. A TA also needs the rooms.request capability granted by an administrator. */
  'rooms.request': ['instructor', 'teaching_assistant'],
  'rooms.review': ['administrator'],
  'rooms.read_all': ['administrator', 'it_administrator'],
  'priority.configure': ['administrator'],
  /* Laboratory access. */
  'access.attempt': ['instructor', 'teaching_assistant', 'administrator', 'it_administrator'],
  'access.request': ['instructor', 'teaching_assistant'],
  'access.policies.manage': ['administrator'],
  'access.grants.manage': ['administrator'],
  'access.logs.read': ['administrator', 'it_administrator'],
  'alerts.read': ['administrator', 'it_administrator'],
  'alerts.manage': ['it_administrator'],
  /* Maintenance. Anyone who teaches can report a fault; IT and administrators work on tickets. */
  'maintenance.report': ['instructor', 'teaching_assistant', 'administrator', 'it_administrator'],
  'maintenance.manage': ['administrator', 'it_administrator'],
  /* Dashboards and AI. */
  'dashboard.campus': ['administrator', 'it_administrator'],
  'dashboard.own': ['instructor', 'teaching_assistant'],
  'insights.read': ['administrator'],
  'assistant.ask': ['administrator', 'it_administrator'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

/** Which report types each role may view and export (FR 13.6). */
export const REPORT_TYPES = ['utilization', 'energy', 'prediction_accuracy', 'privacy'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_ACCESS: Record<ReportType, readonly Role[]> = {
  utilization: ['administrator', 'facility_manager'],
  energy: ['administrator', 'facility_manager'],
  prediction_accuracy: ['administrator', 'facility_manager'],
  privacy: ['it_administrator'],
};
export function canViewReport(role: Role | undefined | null, type: ReportType): boolean {
  return !!role && REPORT_ACCESS[type].includes(role);
}

/**
 * Extra rights an administrator grants to one person, optionally until a date.
 * A teaching assistant cannot submit room requests or ask for laboratory access without them.
 */
export const CAPABILITIES = ['rooms.request', 'labs.request'] as const;
export type Capability = (typeof CAPABILITIES)[number];

/** Roles that may never hold restricted laboratory access on their own (they need an explicit grant). */
export const GRANT_ONLY_ROLES: readonly Role[] = ['teaching_assistant', 'student'];

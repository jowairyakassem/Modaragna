/**
 * Roles and the permission matrix (FR 2.2, 2.3, 2.4, 13.6).
 * This is the single source of truth: services enforce it, the web app uses it
 * only to decide which navigation to show.
 */
export const ROLES = ['student', 'instructor', 'administrator', 'facility_manager', 'it_administrator'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = {
  'users.manage': ['it_administrator'],
  'courses.assign': ['it_administrator'],
  'audit.read': ['it_administrator'],
  'campus.read': ['student', 'instructor', 'administrator', 'facility_manager', 'it_administrator'],
  'campus.manage': ['it_administrator'],
  'cameras.manage': ['it_administrator'],
  'occupancy.read': ['administrator', 'facility_manager', 'it_administrator'],
  'twin.read': ['administrator', 'facility_manager'],
  'prediction.read': ['administrator', 'facility_manager'],
  'energy.read': ['facility_manager'],
  'energy.decide': ['facility_manager'],
  'energy.configure': ['facility_manager'],
  'energy.upload': ['facility_manager'],
  'lecture.manage': ['instructor'],
  'minutes.edit': ['instructor'],
  'minutes.read': ['student', 'instructor'],
  'search.ask': ['student'],
  'notifications.own': ['student', 'instructor', 'administrator', 'facility_manager', 'it_administrator'],
  'reports.read': ['administrator', 'facility_manager', 'it_administrator'],
  'timetable.read': ['student', 'instructor', 'administrator'],
  'timetable.manage': ['administrator'],
  'attendance.submit': ['student'],
  'attendance.own': ['student'],
  'attendance.session': ['instructor'],
  'simulator.control': ['it_administrator'],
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

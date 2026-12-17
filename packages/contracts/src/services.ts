/** Service registry: names match Table 2.5 service folders. */
export const SERVICES = {
  user: { port: 4001, prefix: 'users' },
  campus: { port: 4002, prefix: 'campus' },
  occupancy: { port: 4003, prefix: 'occupancy' },
  twin: { port: 4004, prefix: 'twin' },
  prediction: { port: 4005, prefix: 'prediction' },
  energy: { port: 4006, prefix: 'energy' },
  lecture: { port: 4007, prefix: 'lectures' },
  minutes: { port: 4008, prefix: 'minutes' },
  search: { port: 4009, prefix: 'search' },
  notification: { port: 4010, prefix: 'notifications' },
  report: { port: 4011, prefix: 'reports' },
  timetable: { port: 4012, prefix: 'timetable' },
  attendance: { port: 4013, prefix: 'attendance' },
  allocation: { port: 4014, prefix: 'allocation' },
  access: { port: 4015, prefix: 'access' },
  externals: { port: 4100, prefix: 'externals' },
} as const;
export type ServiceName = keyof typeof SERVICES;

/** Base URL of a service, overridable with e.g. CAMPUS_SERVICE_URL. */
export function serviceUrl(name: ServiceName, env: Record<string, string | undefined> = process.env): string {
  const key = `${name.toUpperCase()}_SERVICE_URL`;
  return env[key] ?? `http://127.0.0.1:${SERVICES[name].port}`;
}

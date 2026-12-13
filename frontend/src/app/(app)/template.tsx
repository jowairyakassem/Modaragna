/** Re-mounts on every navigation, so each screen fades in. The animation is off under reduced motion (globals.css). */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}

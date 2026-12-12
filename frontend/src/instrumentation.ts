export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.DEMO_IN_PROCESS === 'true') {
    const { installFetchBridge } = await import('./lib/demo-backend');
    installFetchBridge();
  }
}

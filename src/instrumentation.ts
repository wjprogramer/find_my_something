// Next.js server 啟動時呼叫一次：啟動背景排程（爬蟲＋Claude 判斷＋通知）。
// register() 必須在 server 開始接受請求前結束，所以排程在背景跑，不 await。
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  if (process.env.FMS_SCHEDULER === 'off') return;

  const [{ startScheduler }, { getDb }, { DATA_DIR }, { ADAPTERS }, { runClaudeCli }, { macNotifier }] = await Promise.all([
    import('./worker/scheduler'),
    import('./shared/db/singleton'),
    import('./shared/db/client'),
    import('./sources'),
    import('./judge/claude'),
    import('./worker/notify'),
  ]);

  startScheduler({
    db: getDb(),
    adapters: ADAPTERS,
    runClaude: runClaudeCli,
    notifier: macNotifier,
    lockDir: DATA_DIR,
    log: (m) => console.log(`[scheduler ${new Date().toISOString()}] ${m}`),
  });
}

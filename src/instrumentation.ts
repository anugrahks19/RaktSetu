
const globalWorker = globalThis as typeof globalThis & { raktsetuWorkerStarted?: boolean };

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { settings } = await import("./server/access");
    let config: ReturnType<typeof settings>;
    try {
      config = settings();
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Invalid RaktSetu runtime configuration.");
      process.exit(78);
    }
    if (
      !globalWorker.raktsetuWorkerStarted
      && !config.publicWorkspace
      && process.env.NODE_ENV !== "test"
      && process.env.NEXT_PHASE !== "phase-production-build"
      && process.env.VERCEL !== "1"
    ) {
      globalWorker.raktsetuWorkerStarted = true;
      const timer = setInterval(async () => {
        try {
          const { runMaintenance } = await import("./server/operations");
          await runMaintenance();
        } catch {}
      }, 60_000);
      timer.unref();
    }
  }
}

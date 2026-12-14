export async function register() {
  // Wrapping the imports in this exact check lets Next drop them from the Edge bundle.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.DISABLE_SCHEDULER !== "true") {
      try {
        const { startScheduler } = await import("./lib/scheduler");
        startScheduler();
      } catch (err) {
        console.error("[scheduler] not started:", err);
      }
    }
    try {
      const { startSftpServer } = await import("./lib/sftp-server");
      startSftpServer();
    } catch (err) {
      console.error("[sftp] not started:", err);
    }
  }
}

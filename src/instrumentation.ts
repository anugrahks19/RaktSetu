
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { settings } = await import("./server/access");
    try {
      settings();
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Invalid RaktSetu runtime configuration.");
      process.exit(78);
    }
  }
}

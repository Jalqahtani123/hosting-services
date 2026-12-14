export const dynamic = "force-dynamic";

/** Tiny no-cache endpoint for the browser ping tester on /status. */
export function GET() {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store, max-age=0", "Timing-Allow-Origin": "*" } });
}

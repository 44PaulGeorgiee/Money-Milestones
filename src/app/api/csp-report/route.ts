/**
 * Receives Content-Security-Policy violation reports (from the Report-Only header) and writes a
 * one-line summary to the server log (Vercel → Logs). Nothing is stored. Public by design: browsers
 * send reports without cookies. Bodies over 8 KB are ignored and nothing from the report is echoed.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const text = await request.text();
    if (text.length <= 8192) {
      const body = JSON.parse(text) as Record<string, unknown>;
      const r = (body["csp-report"] ?? body) as Record<string, unknown>;
      const pick = (k: string) => String(r[k] ?? "").slice(0, 200);
      console.warn(
        `[csp] ${pick("effective-directive") || pick("violated-directive")} blocked=${pick("blocked-uri")} page=${pick("document-uri")}`,
      );
    }
  } catch {
    // Malformed report: ignore.
  }
  return new Response(null, { status: 204 });
}

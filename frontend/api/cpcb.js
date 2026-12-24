/**
 * GET /api/cpcb: CPCB's public station feed (XML), passed on unchanged.
 * CPCB refuses connections from outside India, and the backend runs in Singapore, so this
 * function runs in Mumbai ("regions" in vercel.json) and fetches it for the backend.
 * The address is fixed and nothing from the request is used, so it can't fetch anything else.
 */
const FEED = 'https://airquality.cpcb.gov.in/caaqms/rss_feed'

export async function GET() {
  try {
    const r = await fetch(FEED, { signal: AbortSignal.timeout(8000) })
    const xml = await r.text()
    if (!r.ok || !xml.includes('<AqIndex')) throw new Error(`unexpected reply, HTTP ${r.status}`)
    return new Response(xml, {
      headers: {
        'content-type': 'application/xml; charset=utf-8',
        // Vercel keeps a copy for 10 minutes, so CPCB (updated hourly) is rarely asked.
        'cache-control': 'public, max-age=0, s-maxage=600',
      },
    })
  } catch (e) {
    console.error('CPCB feed failed:', e)
    return Response.json({ error: 'CPCB feed unavailable' }, { status: 502, headers: { 'cache-control': 'no-store' } })
  }
}

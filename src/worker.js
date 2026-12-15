// Serves /video/<day> (1-10) from the R2 bucket "videos", with Range support so players can seek.
// Everything else falls through to the static site in ./public.
const CANDIDATES = {
  1: ["fish", "goldfish", "day1"],
  2: ["penguin", "penguins", "day2"],
  3: ["elephant", "elephants", "day3"],
  4: ["ibis", "day4", "1215(1)"],
  5: ["whale", "whales", "day5"],
  6: ["turtle", "turtles", "day6"],
  7: ["butterfly", "butterflies", "day7"],
  8: ["wombat", "hairynosed", "fharirynosed", "hairy-nosed-wombat", "day8"],
  9: ["parrot", "parrots", "day9"],
  10: ["frog", "Frog(1)", "frogs", "day10"],
};
const EXTS = [".mp4", ".MP4", ".mov", ".MOV"];

async function findObject(env, day) {
  for (const base of CANDIDATES[day] || []) {
    for (const ext of EXTS) {
      const head = await env.VIDEOS.head(base + ext);
      if (head) return head;
    }
  }
  return null;
}

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || "");
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start, end;
  if (m[1] === "") { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1; }
  else { start = parseInt(m[1], 10); end = m[2] === "" ? size - 1 : Math.min(parseInt(m[2], 10), size - 1); }
  if (start > end || start >= size) return "bad";
  return { start, end };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = /^\/video\/(\d{1,2})$/.exec(url.pathname);
    if (!match) return env.ASSETS.fetch(request);

    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });

    // Only play on this site (blocks other sites embedding the file).
    const ref = request.headers.get("Referer");
    if (ref) {
      try { if (new URL(ref).host !== url.host) return new Response("Forbidden", { status: 403 }); } catch (e) {}
    }

    const day = parseInt(match[1], 10);
    const head = await findObject(env, day);
    if (!head) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

    const size = head.size;
    const headers = new Headers({
      "Content-Type": (head.httpMetadata && head.httpMetadata.contentType) || "video/mp4",
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=3600",
      "ETag": head.httpEtag,
    });

    const range = parseRange(request.headers.get("Range"), size);
    if (range === "bad") {
      headers.set("Content-Range", `bytes */${size}`);
      return new Response(null, { status: 416, headers });
    }
    if (request.method === "HEAD") {
      headers.set("Content-Length", String(size));
      return new Response(null, { status: 200, headers });
    }
    if (range) {
      const length = range.end - range.start + 1;
      const obj = await env.VIDEOS.get(head.key, { range: { offset: range.start, length } });
      headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
      headers.set("Content-Length", String(length));
      return new Response(obj.body, { status: 206, headers });
    }
    const obj = await env.VIDEOS.get(head.key);
    headers.set("Content-Length", String(size));
    return new Response(obj.body, { status: 200, headers });
  },
};

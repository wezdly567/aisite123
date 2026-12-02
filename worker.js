// Cloudflare Worker: прокси к Groq. Ключ хранится как секрет Cloudflare, в репозитории его нет.
const MODEL = "openai/gpt-oss-120b"; // единственная 
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const allowed = env.ALLOWED_ORIGIN; // например https://username.github.io
    const cors = {
      "Access-Control-Allow-Origin": allowed,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin", 
    };
    const json = (code, obj, extra = {}) =>
      new Response(JSON.stringify(obj), { status: code, headers: { "Content-Type": "application/json; charset=utf-8", ...cors, ...extra } });

    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    // запросы с чужих сайтов отклоняем
    if (origin && origin !== allowed) return json(403, { error: { message: "Origin not allowed" } });

    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/api/health") return json(200, { ok: true });
    if (req.method !== "POST" || url.pathname !== "/api/chat") return json(404, { error: { message: "Not found" } });

    let j;
    try { j = await req.json(); } catch (e) { return json(400, { error: { message: "Некорректный JSON" } }); }
    if (!Array.isArray(j.messages) || !j.messages.length) return json(400, { error: { message: "Нет messages" } });

    const payload = {
      model: MODEL,
      messages: j.messages.map((m) => ({ role: String(m.role), content: String(m.content) })),
      max_tokens: Math.min(Math.max(+j.max_tokens || 1200, 100), 6000),
      temperature: typeof j.temperature === "number" ? Math.min(Math.max(j.temperature, 0), 1) : 0.2,
      reasoning_effort: ["low", "medium", "high"].includes(j.reasoning_effort) ? j.reasoning_effort : "low",
    };
    try {
      const r = await fetch(GROQ_URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.GROQ_API_KEY }, body: JSON.stringify(payload) });
      const ra = r.headers.get("retry-after");
      return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json; charset=utf-8", ...cors, ...(ra ? { "Retry-After": ra, "Access-Control-Expose-Headers": "Retry-After" } : {}) } });
    } catch (e) { return json(502, { error: { message: "Не удалось связаться с Groq" } }); }
  },
};
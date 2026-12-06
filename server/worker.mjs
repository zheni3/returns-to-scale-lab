import { handleFeedback } from "./feedback.mjs";
import systemPrompt from "./system-prompt.md";
import teachingNotes from "../materials/teaching-notes.md";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname !== "/api/feedback") {
      return new Response("Not found", { status: 404 });
    }

    const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
    const siteOrigin = env.SITE_ORIGIN?.trim();
    const origin = request.headers.get("Origin");
    if (!siteOrigin) {
      return Response.json({ error: "AI 反馈服务暂未配置。" }, { status: 503, headers });
    }
    if (origin !== siteOrigin) {
      return Response.json({ error: "请从学习网页提交反馈请求。" }, { status: 403, headers });
    }
    headers.set("Access-Control-Allow-Origin", origin);

    if (request.method === "OPTIONS") {
      headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "Content-Type");
      headers.set("Access-Control-Max-Age", "600");
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "POST") {
      headers.set("Allow", "POST, OPTIONS");
      return Response.json({ error: "请使用 POST 提交学习反馈请求。" }, { status: 405, headers });
    }

    const address = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const { success } = await env.FEEDBACK_RATE_LIMIT.limit({ key: address });
    if (!success) {
      headers.set("Retry-After", "60");
      return Response.json({ error: "提交次数较多，请稍后再试。" }, { status: 429, headers });
    }

    const response = await handleFeedback(request, { apiKey: env.DEEPSEEK_API_KEY, systemPrompt, teachingNotes });
    response.headers.forEach((value, key) => headers.set(key, value));
    return new Response(response.body, { status: response.status, headers });
  },
};

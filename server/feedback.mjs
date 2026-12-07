const PREDICTIONS = new Set(["below", "equal", "above"]);
const TEACHING_SOURCE_PAGES = new Set([23, 27, 28, 29, 30, 31]);
const MAX_BODY_BYTES = 4096;
const MAX_REASON_LENGTH = 600;
const MAX_FEEDBACK_LENGTH = 500;
const RESPONSE_HEADERS = { "Cache-Control": "no-store" };
const DEEPSEEK_ERRORS = {
  400: "DeepSeek 拒绝了反馈请求的格式（400）。请联系网页维护者。",
  401: "DeepSeek 密钥验证失败（401）。请核对 Cloudflare 中的 DeepSeek API Key。",
  402: "DeepSeek API 余额不足（402）。请在 DeepSeek 开放平台查看账户余额。",
  403: "DeepSeek 拒绝了反馈请求（403）。请在 DeepSeek 开放平台检查 API 访问权限。",
  404: "DeepSeek 未找到要调用的接口或模型（404）。请联系网页维护者。",
  422: "DeepSeek 拒绝了模型请求的参数（422）。请联系网页维护者。",
  429: "DeepSeek 请求达到频率限制（429）。请稍后再试。",
};

function reject(status, error, headers = {}) {
  return Response.json({ error }, { status, headers: { ...RESPONSE_HEADERS, ...headers } });
}

async function readInput(request) {
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) return { tooLarge: true };
  if (!request.body) return {};

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let byteLength = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_BODY_BYTES) {
        await reader.cancel();
        return { tooLarge: true };
      }
      text += decoder.decode(value, { stream: true });
    }
    return { input: JSON.parse(text + decoder.decode()) };
  } catch {
    return {};
  } finally {
    reader.releaseLock();
  }
}

export async function handleFeedback(request, { apiKey, systemPrompt, teachingNotes, fetchImpl = fetch }) {
  if (request.method !== "POST") {
    return reject(405, "请使用 POST 提交学习反馈请求。", { Allow: "POST" });
  }

  const contentType = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") return reject(415, "请以 JSON 格式提交预测和理由。");

  const { input, tooLarge } = await readInput(request);
  if (tooLarge) return reject(413, "提交内容太长，请缩短理由或问题后重试。");

  const prediction = input?.prediction;
  const reason = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!PREDICTIONS.has(prediction) || !reason || reason.length > MAX_REASON_LENGTH) {
    return reject(400, "请选择预测，并填写 600 字以内的理由或问题。");
  }
  const key = apiKey?.trim();
  if (!key || !systemPrompt?.trim() || !teachingNotes?.trim()) {
    return reject(503, "AI 反馈服务暂未配置。");
  }

  const signal = AbortSignal.timeout(15_000);
  let upstream;
  try {
    upstream = await fetchImpl("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      redirect: "manual",
      signal,
      body: JSON.stringify({
        model: "deepseek-flash",
        thinking: { type: "disabled" },
        max_tokens: 360,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt + "\n\n# 供反馈核对的课堂教学材料\n\n" + teachingNotes },
          { role: "user", content: JSON.stringify({ prediction, reason }) },
        ],
      }),
    });
  } catch {
    return signal.aborted
      ? reject(504, "等待 DeepSeek 回复超时，请稍后重试。")
      : reject(502, "反馈服务器连接 DeepSeek 失败，请稍后重试。");
  }

  if (!upstream.ok) {
    const error = DEEPSEEK_ERRORS[upstream.status] ??
      `DeepSeek 接口暂不可用（HTTP ${upstream.status}）。请稍后再试。`;
    return reject(upstream.status === 429 ? 429 : 502, error);
  }

  try {
    const completion = (await upstream.json())?.choices?.[0];
    const content = completion?.message?.content;
    if (completion?.finish_reason !== "stop" || typeof content !== "string" || !content.trim()) {
      return reject(502, "AI 反馈未完整返回，请重试。");
    }

    const outcome = JSON.parse(content);
    if (typeof outcome?.in_scope !== "boolean" || typeof outcome.feedback !== "string") {
      return reject(502, "AI 反馈格式有误，请重试。");
    }

    const feedback = outcome.feedback.trim();
    const pages = outcome.source_pages;
    const hasSource = Array.isArray(pages) && pages.length >= 1 && pages.length <= 3 &&
      pages.every((page) => TEACHING_SOURCE_PAGES.has(page));
    if (!outcome.in_scope || !hasSource || feedback === "无法回答") {
      return Response.json({ feedback: "无法回答" }, { headers: RESPONSE_HEADERS });
    }
    if (!feedback || feedback.length > MAX_FEEDBACK_LENGTH) return reject(502, "AI 反馈格式有误，请重试。");

    const pageList = [...new Set(pages)].sort((first, second) => first - second).join("、");
    return Response.json({ feedback: feedback + "\n依据为 Lec 8 第 " + pageList + " 页。" }, { headers: RESPONSE_HEADERS });
  } catch {
    return signal.aborted
      ? reject(504, "等待 DeepSeek 回复超时，请稍后重试。")
      : reject(502, "DeepSeek 返回了无法解析的反馈，请重试。");
  }
}

"use strict";

const exponent = 2 / 3;

function production(labor, equipment) {
  return labor ** exponent * equipment ** exponent;
}

function updateBar(bar, value, maximum) {
  bar.style.setProperty("--bar-size", `${100 * value / maximum}%`);
}

function updateRangeProgress(control) {
  const minimum = Number(control.min);
  const span = Number(control.max) - minimum;
  control.style.setProperty("--range-progress", `${100 * (control.valueAsNumber - minimum) / span}%`);
}

const laborControl = document.getElementById("labor-control");
const laborOutput = document.getElementById("labor-output");
const laborRows = Array.from({ length: 3 }, (_, index) => ({
  label: document.getElementById(`labor-label-${index}`),
  value: document.getElementById(`labor-value-${index}`),
  bar: document.getElementById(`labor-bar-${index}`),
}));
const firstIncrement = document.getElementById("increment-first");
const secondIncrement = document.getElementById("increment-second");

function renderLabor() {
  const start = laborControl.valueAsNumber;
  const equipment = 1;
  const quantities = [start, start + 1, start + 2];
  const totals = quantities.map((labor) => production(labor, equipment));
  laborOutput.textContent = start;
  updateRangeProgress(laborControl);

  laborRows.forEach(({ label, value, bar }, index) => {
    label.textContent = `劳动 ${quantities[index]}`;
    value.textContent = totals[index].toFixed(3);
    updateBar(bar, totals[index], totals[2]);
  });

  firstIncrement.textContent = `+${(totals[1] - totals[0]).toFixed(3)}`;
  secondIncrement.textContent = `+${(totals[2] - totals[1]).toFixed(3)}`;
}

const scaleControl = document.getElementById("scale-control");
const scaleOutput = document.getElementById("scale-output");
const referenceOutput = document.getElementById("scale-reference");
const totalOutput = document.getElementById("scale-total");
const inputFactor = document.getElementById("input-factor");
const outputFactor = document.getElementById("output-factor");
const startBar = document.getElementById("scale-bar-0");
const referenceBar = document.getElementById("scale-bar-1");
const actualBar = document.getElementById("scale-bar-2");

function renderScale() {
  const factor = scaleControl.valueAsNumber;
  const start = production(1, 1);
  const reference = start * factor;
  const total = production(factor, factor);
  const factorLabel = `${factor} 倍`;

  scaleOutput.textContent = factorLabel;
  scaleControl.setAttribute("aria-valuetext", factorLabel);
  updateRangeProgress(scaleControl);
  inputFactor.textContent = factorLabel;
  outputFactor.textContent = `${(total / start).toFixed(3)} 倍`;
  referenceOutput.textContent = reference.toFixed(3);
  totalOutput.textContent = total.toFixed(3);
  updateBar(startBar, start, total);
  updateBar(referenceBar, reference, total);
  updateBar(actualBar, total, total);
}

laborControl.addEventListener("input", renderLabor);
scaleControl.addEventListener("input", renderScale);
renderLabor();
renderScale();

const practice = document.getElementById("practice-form");
const reason = document.getElementById("reason");
const result = document.getElementById("practice-result");
const status = document.getElementById("prediction-status");
const feedbackButton = document.getElementById("feedback-button");
const feedbackNote = document.getElementById("feedback-note");
const feedbackStatus = document.getElementById("feedback-status");
const modelResult = document.getElementById("model-result");
const modelFeedback = document.getElementById("model-feedback");
const feedbackEndpoint = document.querySelector('meta[name="feedback-endpoint"]').content;
const feedbackAvailable = Boolean(feedbackEndpoint) && ["https:", "http:"].includes(location.protocol);
let pendingFeedback = null;

if (feedbackAvailable) {
  feedbackButton.disabled = false;
} else {
  feedbackNote.textContent = "发布后的网页可以使用 AI 反馈。";
}

practice.addEventListener("input", () => {
  reason.setCustomValidity("");
  result.hidden = true;
  feedbackStatus.hidden = true;
  modelResult.hidden = true;
  pendingFeedback?.abort();
  pendingFeedback = null;
  feedbackButton.disabled = !feedbackAvailable;
});

async function requestFeedback(prediction, explanation) {
  if (!feedbackAvailable || pendingFeedback) return;

  const request = new AbortController();
  pendingFeedback = request;
  feedbackButton.disabled = true;
  modelResult.hidden = true;
  feedbackStatus.textContent = "正在获取反馈…";
  feedbackStatus.hidden = false;

  try {
    const response = await fetch(feedbackEndpoint, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prediction, reason: explanation }),
      signal: request.signal,
    });
    const payload = await response.json();
    if (pendingFeedback !== request) return;

    if (!response.ok || typeof payload?.feedback !== "string" || !payload.feedback.trim()) {
      feedbackStatus.textContent = typeof payload?.error === "string"
        ? payload.error
        : "暂时无法获取反馈，请稍后重试。";
      return;
    }

    modelFeedback.textContent = payload.feedback;
    modelResult.hidden = false;
    feedbackStatus.textContent = "反馈已生成。";
  } catch {
    if (pendingFeedback === request) {
      feedbackStatus.textContent = "暂时无法获取反馈，请稍后重试。";
    }
  } finally {
    if (pendingFeedback === request) {
      pendingFeedback = null;
      feedbackButton.disabled = false;
    }
  }
}

practice.addEventListener("submit", (event) => {
  event.preventDefault();

  if (!reason.value.trim()) {
    reason.setCustomValidity("请写一句理由，说明哪些投入发生了变化。");
    reason.reportValidity();
    return;
  }

  const choice = new FormData(practice).get("prediction");
  if (event.submitter?.value === "feedback") {
    void requestFeedback(choice, reason.value.trim());
    return;
  }

  status.textContent = choice === "above"
    ? "预测正确。请用参考解释核对你的理由。"
    : "这个预测需要再看一步。请对照下面的解释。";
  result.hidden = false;
});

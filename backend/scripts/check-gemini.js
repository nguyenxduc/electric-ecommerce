// Model Gemini nao dang chay tot NGAY LUC NAY?
//
// Hai ban flash-lite thay nhau qua tai theo gio. Backend tu chuyen sang model du phong khi model
// chinh hong, nhung moi lan chuyen mat toi 8 s, nen truoc khi demo hoac do dac hay chay lenh nay
// roi dat model khoe lam model chinh.
//
//   npm run ai:check                      # hai model mac dinh, moi model 4 luot
//   npm run ai:check -- gemini-3.6-flash  # them model khac de so
import {
  assertGeminiApiKey,
  GEMINI_API_KEY,
  GEMINI_BASE_URL,
  GEMINI_CHAT_MODEL,
  GEMINI_FALLBACK_MODEL,
} from "../ai/geminiConfig.js";

const ROUNDS = 4;
const SILENT_MS = 8_000; // bang AI_FIRST_CHUNK_TIMEOUT_MS: ung dung cung bo cuoc o moc nay
const TOTAL_MS = 25_000;
const models = [
  ...new Set([
    GEMINI_CHAT_MODEL,
    GEMINI_FALLBACK_MODEL,
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    ...process.argv.slice(2),
  ]),
];

// Gan giong phan So sanh san pham: JSON vai chuc dong, du dai de lo model cham
const body = JSON.stringify({
  contents: [
    {
      role: "user",
      parts: [
        {
          text: 'Return JSON {"rows":[{"feature":"","a":"","b":""}]} comparing two phones with 10 rows.',
        },
      ],
    },
  ],
  generationConfig: { responseMimeType: "application/json", maxOutputTokens: 2048 },
});

// Phai goi theo luong nhu chatbot: khi qua tai Gemini van tra HTTP 200, gui vai mau chu roi moi
// chen loi 503 vao giua luong. Goi thuong khong thay duoc kieu hong nay.
const callOnce = async (model) => {
  const started = Date.now();
  try {
    const res = await fetch(`${GEMINI_BASE_URL}/models/${model}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
      body,
      signal: AbortSignal.timeout(TOTAL_MS),
    });
    let firstMs = null;
    let text = "";
    const decoder = new TextDecoder();
    for await (const part of res.body) {
      firstMs ??= Date.now() - started;
      text += decoder.decode(part, { stream: true });
    }
    const error = text.match(/"code":\s*(\d+)/);
    if (!res.ok || error) return { ok: false, why: `loi ${error?.[1] ?? res.status}` };
    if (firstMs > SILENT_MS) return { ok: false, why: `im lang ${(firstMs / 1000).toFixed(0)} s` };
    return { ok: true, seconds: (Date.now() - started) / 1000 };
  } catch (err) {
    return { ok: false, why: err.name === "TimeoutError" ? `treo qua ${TOTAL_MS / 1000} s` : err.message };
  }
};

assertGeminiApiKey();
const results = await Promise.all(
  models.map(async (model) => {
    const runs = [];
    for (let i = 0; i < ROUNDS; i++) runs.push(await callOnce(model));
    const times = runs.filter((r) => r.ok).map((r) => r.seconds).sort((a, b) => a - b);
    return { model, ok: times.length, median: times[Math.floor(times.length / 2)] ?? Infinity, runs };
  })
);

for (const r of results) {
  const errors = [...new Set(r.runs.filter((x) => !x.ok).map((x) => x.why))].join(", ");
  const time = r.ok ? `, trung vi ${r.median.toFixed(1)} s` : "";
  console.log(`${r.model.padEnd(24)} ${r.ok}/${ROUNDS} luot tot${time}${errors ? ` (${errors})` : ""}`);
}

const [best] = [...results].sort((a, b) => b.ok - a.ok || a.median - b.median);
const current = results.find((r) => r.model === GEMINI_CHAT_MODEL);
if (!best.ok) {
  console.log("\nKhong model nao tra loi duoc: thu lai sau vai phut, hoac dung video du phong.");
  process.exitCode = 1;
} else if (current.ok === ROUNDS && current.median < 8) {
  console.log(`\nModel chinh ${current.model}: on, giu nguyen.`);
} else {
  console.log(
    `\nNen dat ${best.model} lam model chinh: sua GEMINI_CHAT_MODEL, GEMINI_MODEL, IMAGE_SEARCH_MODEL` +
      " trong .env roi khoi dong lai backend."
  );
}

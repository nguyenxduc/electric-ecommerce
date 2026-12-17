// Bat tracing OpenTelemetry. Chi nap khi chay `node --import ./instrumentation.js ...`: tren k8s platform dat qua
// NODE_OPTIONS cho api va worker. Dev local va job migrate/seed khong nap file nay.
// Endpoint, ten service va danh sach instrumentation lay tu bien OTEL_* do platform dat.
import { register } from "node:module";

// Hook ESM phai dang ky truoc khi nap SDK: thieu no, express (import tu ESM) khong duoc patch, span khong co route.
register("@opentelemetry/instrumentation/hook.mjs", import.meta.url);
await import("@opentelemetry/auto-instrumentations-node/register");

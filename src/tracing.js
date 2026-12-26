"use strict";

// OpenTelemetry tracing for API requests, Postgres and AI calls. Off until
// OTEL_EXPORTER_OTLP_ENDPOINT is set; the standard OTEL_* variables configure it.
// Must be required before express and pg.
if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  const { startNodeSdk } = require("@opentelemetry/sdk-node");
  const { OTLPTraceExporter } = require("@opentelemetry/exporter-trace-otlp-http");
  const { SimpleSpanProcessor } = require("@opentelemetry/sdk-trace");
  const { HttpInstrumentation } = require("@opentelemetry/instrumentation-http");
  const { ExpressInstrumentation } = require("@opentelemetry/instrumentation-express");
  const { PgInstrumentation } = require("@opentelemetry/instrumentation-pg");

  process.env.OTEL_SERVICE_NAME ||= "ami-bridge";
  process.env.OTEL_METRICS_EXPORTER ||= "none";
  process.env.OTEL_LOGS_EXPORTER ||= "none";

  startNodeSdk({
    // Sends each span at once, because a paused instance never flushes a batch
    spanProcessors: [new SimpleSpanProcessor({ exporter: new OTLPTraceExporter() })],
    instrumentations: [
      new HttpInstrumentation({
        // Page addresses can hold a password reset token, and searches hold names
        ignoreIncomingRequestHook: (req) => !req.url.startsWith("/api/"),
        applyCustomAttributesOnSpan: (span) => {
          for (const name of ["url.query", "url.full", "http.url", "http.target"]) {
            if (span.attributes?.[name]) span.setAttribute(name, String(span.attributes[name]).split("?")[0]);
          }
          if (span.attributes?.["url.query"]) span.setAttribute("url.query", "[removed]");
        },
      }),
      new ExpressInstrumentation({ ignoreLayersType: ["middleware"] }),
      new PgInstrumentation(),
    ],
  });
}

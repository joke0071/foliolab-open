// Mandatory ETF/source gate: credential retirement + retained direct-provider paths.
await import('./browser-provider-retirement.mjs');
await import('./browser-alpha-vantage.mjs');
await import('./browser-marketstack.mjs');
await import('./browser-refresh-frequency.mjs');
await import('./browser-fx-age-release.mjs');
await import('./browser-booking-reference-fx.mjs');
await import('./browser-history-gap-recovery.mjs');

await import('./browser-ap46-benchmark.mjs');

await import('./browser-allocation-plan.mjs');

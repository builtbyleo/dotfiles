import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { channel } from "node:diagnostics_channel";
import type { ClientRequest, IncomingMessage } from "node:http";

type Period = "5h" | "1w";
type Usage = { percent: number; resetAt?: number };
type Limits = Partial<Record<Period, Usage>>;
type CodexWindow = { used_percent: number; window_minutes?: number; reset_at?: number };
type CodexEvent = {
	type: string;
	rate_limits?: { primary?: CodexWindow; secondary?: CodexWindow };
};

/** pi-multi-pass names extra accounts "openai-codex-2", "anthropic-3" and so on. */
const baseOf = (provider?: string) => provider?.replace(/-\d+$/, "");

function parseNumber(value: unknown): number | undefined {
	if (typeof value === "string" && value.trim()) value = Number(value);
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function bar(theme: Theme, label: Period, usage?: Usage): string {
	const width = 6;
	const pct = usage?.percent;
	const color = pct === undefined ? "dim" : pct >= 90 ? "error" : pct >= 70 ? "warning" : "accent";
	const filled = Math.round(((pct ?? 0) / 100) * width);
	const meter = theme.fg(color, "█".repeat(filled)) + theme.fg("dim", "░".repeat(width - filled));
	const text = `${theme.fg("muted", label)} ${meter} ${theme.fg(color, `${pct ?? "--"}%`)}`;
	if (label !== "5h" || !usage?.resetAt) return text;
	return `${text} ${theme.fg("dim", `↻${countdown(usage.resetAt - Date.now())}`)}`;
}

function countdown(ms: number): string {
	const minutes = Math.max(0, Math.ceil(ms / 60_000));
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	return h > 0 ? `${h}h${String(m).padStart(2, "0")}m` : `${m}m`;
}

export default function (pi: ExtensionAPI) {
	const limits = new Map<string, Limits>();
	let ui: ExtensionContext["ui"] | undefined;
	let provider: string | undefined;
	let timer: NodeJS.Timeout | undefined;

	function render() {
		clearTimeout(timer);
		if (!ui) return;
		if (!provider) return ui.setStatus("usage-bars", undefined);
		const current = limits.get(provider) ?? {};
		let nextReset = Infinity;
		for (const period of ["5h", "1w"] as const) {
			const reset = current[period]?.resetAt;
			if (reset === undefined) continue;
			if (reset <= Date.now()) delete current[period];
			else nextReset = Math.min(nextReset, reset);
		}
		if (Number.isFinite(nextReset)) {
			// Refresh at least every minute so the reset countdown stays current.
			const delay = Math.min(nextReset - Date.now(), 60_000);
			timer = setTimeout(render, delay).unref();
		}
		ui.setStatus("usage-bars", `${bar(ui.theme, "5h", current["5h"])}  ${bar(ui.theme, "1w", current["1w"])}`);
	}

	function select(id?: string) {
		provider = ["openai-codex", "claude-code", "anthropic"].includes(baseOf(id) ?? "") ? id : undefined;
		render();
	}

	function update(period: Period, percent: number | undefined, reset: unknown) {
		if (!provider || percent === undefined) return;
		const current = limits.get(provider) ?? {};
		const seconds = parseNumber(reset);
		current[period] = {
			percent: Math.round(Math.min(100, Math.max(0, percent))),
			resetAt: seconds && seconds > 0 ? seconds * 1000 : undefined,
		};
		limits.set(provider, current);
	}

	function claude(headers: IncomingMessage["headers"]) {
		for (const [period, window] of [["5h", "5h"], ["1w", "7d"]] as const) {
			const prefix = `anthropic-ratelimit-unified-${window}`;
			const fraction = parseNumber(headers[`${prefix}-utilization`]);
			if (fraction !== undefined) update(period, fraction * 100, headers[`${prefix}-reset`]);
		}
		render();
	}

	// pi-claude-code relays /v1/messages through node:https without firing after_provider_response.
	const responses = channel("http.client.response.finish");
	function onResponse(message: unknown) {
		if (baseOf(provider) !== "claude-code") return;
		const { request, response } = message as { request: ClientRequest; response: IncomingMessage };
		if (request.host === "api.anthropic.com" && request.path.split("?")[0] === "/v1/messages") {
			claude(response.headers);
		}
	}

	function codex(primary?: CodexWindow, secondary?: CodexWindow) {
		for (const [window, fallback] of [[primary, 300], [secondary, 10080]] as const) {
			if (!window) continue;
			const minutes = window.window_minutes ?? fallback;
			if (minutes !== 300 && minutes !== 10080) continue;
			update(minutes === 300 ? "5h" : "1w", parseNumber(window.used_percent), window.reset_at);
		}
		render();
	}

	pi.on("session_start", (_, ctx) => {
		if (ctx.mode !== "tui") return;
		ui = ctx.ui;
		responses.subscribe(onResponse);
		select(ctx.model?.provider);
	});
	pi.on("model_select", ({ model }) => {
		if (ui) select(model.provider);
	});
	pi.on("after_provider_response", ({ headers }) => {
		if (baseOf(provider) === "anthropic") claude(headers);
		if (baseOf(provider) !== "openai-codex") return;
		function window(key: string) {
			const prefix = `x-codex-${key}`;
			const used = parseNumber(headers[`${prefix}-used-percent`]);
			if (used === undefined) return;
			return {
				used_percent: used,
				window_minutes: parseNumber(headers[`${prefix}-window-minutes`]),
				reset_at: parseNumber(headers[`${prefix}-reset-at`]),
			};
		}
		codex(window("primary"), window("secondary"));
	});
	pi.on("provider_stream_event", (event) => {
		if (baseOf(provider) !== "openai-codex" || event.provider !== provider) return;
		const data = event.data as CodexEvent | null;
		if (data?.type === "codex.rate_limits" && data.rate_limits) {
			codex(data.rate_limits.primary, data.rate_limits.secondary);
		}
	});
	pi.on("session_shutdown", () => {
		responses.unsubscribe(onResponse);
		clearTimeout(timer);
		ui?.setStatus("usage-bars", undefined);
		ui = undefined;
		provider = undefined;
		limits.clear();
	});
}

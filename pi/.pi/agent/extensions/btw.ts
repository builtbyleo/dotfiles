/**
 * /btw — read-only side conversation in a floating Rex pane.
 *
 *   /btw [question]   open the pane, or focus it if it's already open
 *   /btw:clear        forget the side conversation (also works inside the pane)
 *
 * The pane runs a second pi on its own session file in <agent dir>/btw/sessions,
 * so it never shows up in /resume and never touches the main session. The file is:
 *
 *   main conversation snapshot → instructions → marker entry → btw thread
 *
 * Reopening takes a fresh snapshot and puts the existing thread back on top.
 */
import { getAgentDir, SessionManager, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { randomBytes } from "node:crypto";
import {
	existsSync,
	type FSWatcher,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	watch,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MARKER = "btw-start";
const TOOLS = "read,grep,find,ls";
const BOUNDS = [0.15, 0.1, 0.7, 0.8]; // x, y, w, h as fractions of the window
const KEEP_DAYS = 7;
const DIR = join(getAgentDir(), "btw", "sessions");

// The pane skips all extensions except these.
const EXTENSIONS = [
	// model providers
	"git/github.com/earendil-works/pi-claude-code/src/index.ts",
	"npm/node_modules/pi-multi-pass/extensions/multi-sub.ts",
	// look and feel
	"npm/node_modules/pi-polish/extensions/tools.ts",
	"npm/node_modules/pi-polish/extensions/chrome.ts",
	"npm/node_modules/pi-polish/extensions/markdown.ts",
	"npm/node_modules/pi-vim/index.ts",
].map((p) => join(getAgentDir(), p));

const PROMPT =
	"You are in a 'btw' side conversation: a read-only fork of the main conversation above. " +
	"The main agent is separate and carries on with its own work. Do not continue its task. " +
	"If a request above has no reply yet, the main agent is already handling it: don't answer or mention it. " +
	"Just answer the user's side questions, briefly. You can read and search files but cannot " +
	"change anything or run commands.";

/** Where main leaves a question for a pane that's already open. Typing it in would break in vim's NORMAL mode. */
const askFile = (sessionFile: string) => `${sessionFile}.ask`;

const isMarker = (e: any) => e.type === "custom" && e.customType === MARKER;

/** Drop a trailing tool call that is still running, since it has no result yet. */
function settled(entries: any[]): any[] {
	const done = new Set(entries.map((e) => e.message?.toolCallId).filter(Boolean));
	const i = entries.findIndex(
		(e, n) =>
			e.message?.role === "assistant" &&
			e.message.content.some((c: any) => c.type === "toolCall" && !done.has(c.id)) &&
			!entries.slice(n + 1).some((later) => later.message?.role === "assistant"),
	);
	return i < 0 ? entries : entries.slice(0, i);
}

/** The btw thread saved in a file: everything after the last marker. */
function readThread(file: string): any[] {
	if (!existsSync(file)) return [];
	try {
		const branch = SessionManager.open(file).getBranch() as any[];
		const i = branch.findLastIndex(isMarker);
		return i < 0 ? [] : branch.slice(i + 1);
	} catch {
		return [];
	}
}

function writeSession(file: string, ctx: ExtensionContext) {
	const thread = readThread(file);
	const main = settled(ctx.sessionManager.getBranch() as any[]);
	const timestamp = new Date().toISOString();
	const id = () => randomBytes(4).toString("hex");
	const note = {
		type: "custom_message",
		customType: "btw-note",
		content: PROMPT,
		display: false,
		id: id(),
		parentId: main.at(-1)?.id ?? null,
		timestamp,
	};
	const marker = { type: "custom", customType: MARKER, id: id(), parentId: note.id, timestamp };
	if (thread[0]) thread[0] = { ...thread[0], parentId: marker.id };
	const header = { type: "session", version: 3, id: crypto.randomUUID(), timestamp, cwd: ctx.cwd };
	mkdirSync(DIR, { recursive: true });
	writeFileSync(file, [header, ...main, note, marker, ...thread].map((e) => `${JSON.stringify(e)}\n`).join(""), {
		mode: 0o600,
	});
}

function prune() {
	if (!existsSync(DIR)) return;
	const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
	for (const name of readdirSync(DIR)) {
		const path = join(DIR, name);
		if (statSync(path).mtimeMs < cutoff) rmSync(path, { force: true });
	}
}

/** Runs inside the floating pane. */
function pane(pi: ExtensionAPI) {
	let watcher: FSWatcher | undefined;
	pi.on("session_start", (_event, ctx) => {
		ctx.ui.setWidget("btw", [ctx.ui.theme.fg("accent", "btw · read-only · /btw:clear to reset")]);

		const file = ctx.sessionManager.getSessionFile();
		if (!file) return;
		const ask = askFile(file);
		const receive = () => {
			if (!existsSync(ask)) return;
			const question = readFileSync(ask, "utf8");
			rmSync(ask, { force: true });
			pi.sendUserMessage(question, { deliverAs: "followUp" });
		};
		watcher = watch(DIR, receive);
		receive();
	});
	pi.on("session_shutdown", () => watcher?.close());
	pi.registerCommand("btw:clear", {
		description: "Forget this side conversation, keep the main context",
		handler: async (_args, ctx) => {
			const marker = (ctx.sessionManager.getBranch() as any[]).findLast(isMarker);
			if (!marker) return ctx.ui.notify("Nothing to clear.", "warning");
			ctx.abort();
			await ctx.waitForIdle();
			await ctx.navigateTree(marker.id);
			pi.appendEntry(MARKER); // saves the cleared position to the file
		},
	});
}

/** Runs in the main pi. */
function main(pi: ExtensionAPI) {
	const rex = async (...args: string[]) => {
		const r = await pi.exec("rex", args, { timeout: 10_000 });
		if (r.code !== 0) throw new Error(r.stderr.trim() || `rex ${args[0]} failed`);
		return r.stdout;
	};
	const call = (session: string, method: string, args: object) =>
		rex("api", "call", "-s", session, method, JSON.stringify({ session_id: session, ...args }));

	const fileFor = (ctx: ExtensionContext) => join(DIR, `${ctx.sessionManager.getSessionId()}.jsonl`);
	const labelFor = (ctx: ExtensionContext) => `btw ${ctx.sessionManager.getSessionId().slice(-6)}`;

	// Looked up by label every time, so it survives /reload and panes closed by hand.
	const locate = async (ctx: ExtensionContext) => {
		const self = JSON.parse(await rex("block", "inspect", process.env.REX_BLOCK!, "--json"));
		const session: string = self.session_id;
		const { blocks } = JSON.parse(await rex("block", "ls", "-s", session, "--json"));
		const open: string | undefined = blocks.find((b: any) => b.label === labelFor(ctx))?.block_id;
		return { session, window: self.block.window_id as string, open };
	};

	const command = (name: string, description: string, run: (args: string, ctx: ExtensionContext) => Promise<void>) =>
		pi.registerCommand(name, {
			description,
			handler: async (args, ctx) => {
				if (!process.env.REX_BLOCK) return ctx.ui.notify("/btw needs to run inside Rex.", "error");
				try {
					await run(args.trim(), ctx);
				} catch (e) {
					ctx.ui.notify(`btw: ${e instanceof Error ? e.message : e}`, "error");
				}
			},
		});

	command("btw", "Read-only side conversation in a floating pane", async (question, ctx) => {
		const { session, window, open } = await locate(ctx);
		if (open) {
			await call(session, "session.focus_block", { block_id: open });
			if (question) {
				const ask = askFile(fileFor(ctx));
				writeFileSync(`${ask}.tmp`, question, { mode: 0o600 });
				renameSync(`${ask}.tmp`, ask); // so the pane never reads half a question
			}
			return;
		}

		prune();
		const file = fileFor(ctx);
		rmSync(askFile(file), { force: true });
		writeSession(file, ctx);

		const cmd = ["pi", "--session", file, "--tools", TOOLS, "--no-mcp", "--no-extensions"];
		for (const ext of [fileURLToPath(import.meta.url), ...EXTENSIONS]) if (existsSync(ext)) cmd.push("-e", ext);
		if (ctx.model) cmd.push("--model", `${ctx.model.provider}/${ctx.model.id}`);
		cmd.push("--thinking", pi.getThinkingLevel());
		if (question) cmd.push("--", question);

		await call(session, "session.new_layer", {
			window_id: window,
			bounds: BOUNDS,
			focus: true,
			layout: {
				block: {
					flavor: "com.superlogical.terminal.shell",
					label: labelFor(ctx),
					// interactive: node is only on the PATH that ~/.zshrc sets up
					options: { command: cmd, interactive: true, cwd: ctx.cwd, env: { PI_BTW_PANE: "1" } },
				},
			},
		});
	});

	const closePane = async (ctx: ExtensionContext) => {
		const { open } = await locate(ctx);
		if (open) await rex("block", "close", open);
	};

	command("btw:clear", "Close the btw pane and forget its conversation", async (_args, ctx) => {
		await closePane(ctx);
		rmSync(fileFor(ctx), { force: true });
		rmSync(askFile(fileFor(ctx)), { force: true });
		ctx.ui.notify("btw cleared", "info");
	});

	pi.on("session_shutdown", async (event, ctx) => {
		if (event.reason === "reload" || !process.env.REX_BLOCK || !existsSync(fileFor(ctx))) return;
		await closePane(ctx).catch(() => {});
	});
}

export default process.env.PI_BTW_PANE ? pane : main;

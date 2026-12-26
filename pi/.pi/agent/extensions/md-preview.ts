/**
 * /preview — show Pi's latest response as rendered markdown in a Rex pane (via mdd).
 *
 *   /preview            same as /preview split
 *   /preview split      open mdd in a side split (right, 45%) showing the last response
 *   /preview float      open mdd in a floating layer showing the last response
 *   /preview refresh    update the open preview to the latest response
 *   /preview close      close the preview pane
 *
 * The preview is a snapshot: it never auto-updates. Use /preview refresh to pull
 * in the latest response; mdd's file watcher re-renders it.
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Mode = "split" | "float";

const textOf = (content: unknown): string =>
	typeof content === "string"
		? content
		: Array.isArray(content)
			? content.filter((b: any) => b?.type === "text").map((b: any) => b.text).join("\n\n").trim()
			: "";

export default function (pi: ExtensionAPI) {
	let blockId: string | undefined;
	let file: string | undefined;

	const rex = (args: string[]) => pi.exec("rex", args, { timeout: 5000 });

	const lastResponse = (ctx: ExtensionContext): string => {
		const branch = ctx.sessionManager.getBranch() as any[];
		for (let i = branch.length - 1; i >= 0; i--) {
			const m = branch[i]?.type === "message" ? branch[i].message : undefined;
			if (m?.role !== "assistant") continue;
			const t = textOf(m.content);
			if (t) return t;
		}
		return "_No response yet._";
	};

	const write = (text: string) => {
		if (file) writeFileSync(file, text.endsWith("\n") ? text : `${text}\n`);
	};

	const alive = async () => !!blockId && (await rex(["block", "inspect", blockId])).code === 0;

	const close = async () => {
		if (blockId) await rex(["block", "close", blockId]).catch(() => {});
		blockId = undefined;
	};

	const open = async (mode: Mode, ctx: ExtensionContext) => {
		if (!process.env.REX_BLOCK) return ctx.ui.notify("Not running inside Rex.", "error");
		if (await alive()) await close(); // reopen in requested mode

		file = join(tmpdir(), `pi-preview-${ctx.sessionManager.getSessionId()}.md`);
		write(lastResponse(ctx));

		const split = await rex([
			"split", "-b", process.env.REX_BLOCK, "--split", "right", "--ratio", "45",
			"--focus=false", "--label", "pi preview", "--json", "--", "mdd", file,
		]);
		if (split.code !== 0) return ctx.ui.notify(`rex split failed: ${split.stderr.trim()}`, "error");
		blockId = JSON.parse(split.stdout).block_ids?.[0];
		if (!blockId) return ctx.ui.notify("rex split returned no block id.", "error");

		if (mode === "float") {
			const info = await rex(["block", "inspect", blockId, "--json"]);
			const session: string | undefined = info.code === 0 ? JSON.parse(info.stdout).session_id : undefined;
			const res = session
				? await rex(["api", "call", "-s", session, "session.float_block",
					JSON.stringify({ session_id: session, block_id: blockId, bounds: [0.5, 0.05, 0.48, 0.9] })])
				: undefined;
			if (!res || res.code !== 0) ctx.ui.notify(`Couldn't float preview, left as split. ${res?.stderr.trim() ?? ""}`, "warning");
		}
	};

	pi.registerCommand("preview", {
		description: "Preview last response as markdown in a Rex pane (split | float | refresh | close)",
		getArgumentCompletions: (prefix) =>
			["split", "float", "refresh", "close"]
				.filter((v) => v.startsWith(prefix))
				.map((v) => ({ value: v, label: v })),
		handler: async (args, ctx) => {
			const arg = args.trim() || "split";
			switch (arg) {
				case "split":
				case "float":
					return open(arg, ctx);
				case "close":
					return close();
				case "refresh":
					if (!(await alive())) {
						blockId = undefined;
						return ctx.ui.notify("No preview open. Use /preview split or /preview float.", "warning");
					}
					return write(lastResponse(ctx));
				default:
					return ctx.ui.notify("Usage: /preview [split|float|refresh|close]", "warning");
			}
		},
	});

	pi.on("session_shutdown", async () => {
		await close();
	});
}

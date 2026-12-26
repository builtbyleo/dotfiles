/**
 * /skillmanager — list the skills pi has loaded, open them in your editor, delete the ones you own.
 *
 *   ↑↓ move · enter open in $VISUAL / $EDITOR (nvim) · p preview · d delete · esc close
 *
 * Preview renders the skill with mdd in a Rex split and leaves the list open;
 * pressing p on another skill replaces it.
 *
 * Deleting moves the skill to the Trash. Skills that come from a package are
 * listed but can't be deleted: the next package update would bring them back.
 */
import { DynamicBorder, type ExtensionAPI, type ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Container, SelectList, Text } from "@earendil-works/pi-tui";
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, sep } from "node:path";

type Skill = { name: string; description: string; path: string; from: string; owned: boolean };
type Action = { type: "open" | "delete"; skill: Skill };

const tilde = (path: string) => (path.startsWith(homedir() + sep) ? `~${path.slice(homedir().length)}` : path);

function loadSkills(pi: ExtensionAPI): Skill[] {
	return pi
		.getCommands()
		.filter((c) => c.source === "skill")
		.map((c) => {
			const { path, source, scope, origin } = c.sourceInfo;
			const owned = origin === "top-level" && scope !== "temporary" && !source.startsWith("extension:");
			return {
				name: c.name.replace(/^skill:/, ""),
				description: (c.description ?? "").replace(/\s+/g, " "),
				path,
				from: owned ? scope : source,
				owned,
			};
		})
		.sort((a, b) => Number(b.owned) - Number(a.owned) || a.name.localeCompare(b.name));
}

/** The skill's folder, or just its file when the folder holds more than this one skill. */
function deleteTarget(skill: Skill, all: Skill[], cwd: string): string {
	const dir = dirname(skill.path);
	const inside = (path: string) => path === dir || path.startsWith(dir + sep);
	const ownFolder =
		basename(skill.path) === "SKILL.md" &&
		basename(dir) !== "skills" &&
		!existsSync(`${dir}${sep}.git`) &&
		!inside(cwd) &&
		!inside(homedir()) &&
		!all.some((other) => other !== skill && inside(other.path));
	return ownFolder ? dir : skill.path;
}

const modified = (path: string) => (existsSync(path) ? statSync(path).mtimeMs : 0);

/** Hand the terminal to the editor until it exits. Resolves to an error message if it couldn't start. */
function openInEditor(ctx: ExtensionCommandContext, path: string) {
	const editor = process.env.VISUAL || process.env.EDITOR || "nvim";
	return ctx.ui.custom<string | undefined>((tui, _theme, _keybindings, done) => {
		let finished = false;
		const finish = (error?: string) => {
			if (finished) return;
			finished = true;
			tui.start();
			tui.requestRender(true);
			done(error);
		};
		tui.stop();
		// through sh so an editor with arguments, like "code --wait", works too
		const child = spawn("/bin/sh", ["-c", `${editor} "$1"`, "sh", path], { stdio: "inherit" });
		child.on("error", (e) => finish(e.message));
		child.on("close", (code) => finish(code === 127 ? `${editor} not found` : undefined));
		return { render: () => [], invalidate: () => {} };
	});
}

function show(ctx: ExtensionCommandContext, skills: Skill[], start: number, preview: (skill: Skill) => void) {
	return ctx.ui.custom<Action | undefined>((tui, theme, _keybindings, done) => {
		const list = new SelectList(
			skills.map((s) => ({ value: s.path, label: s.name, description: `[${s.from}] ${s.description}` })),
			Math.min(skills.length, 12),
			{
				selectedPrefix: (t) => theme.fg("accent", t),
				selectedText: (t) => theme.fg("accent", t),
				description: (t) => theme.fg("muted", t),
				scrollInfo: (t) => theme.fg("dim", t),
				noMatch: (t) => theme.fg("warning", t),
			},
		);
		list.setSelectedIndex(start);

		const selected = () => skills.find((s) => s.path === list.getSelectedItem()?.value);
		const help = new Text("", 1, 0);
		const refresh = () => {
			const s = selected();
			if (!s) return;
			const keys = ["↑↓ move", "enter open", "p preview", s.owned ? "d delete" : `from ${s.from}, can't delete`, "esc close"];
			help.setText(theme.fg("dim", keys.join(" · ")));
		};
		refresh();

		list.onSelect = () => done({ type: "open", skill: selected()! });
		list.onCancel = () => done(undefined);

		const border = () => new DynamicBorder((t: string) => theme.fg("accent", t));
		const box = new Container();
		box.addChild(border());
		box.addChild(new Text(theme.fg("accent", theme.bold(`Skills (${skills.length})`)), 1, 0));
		box.addChild(list);
		box.addChild(new Text("", 0, 0));
		box.addChild(help);
		box.addChild(border());

		return {
			capturesViewportInput: list.capturesViewportInput,
			render: (width: number) => box.render(width),
			invalidate: () => {
				box.invalidate();
				refresh();
			},
			handleInput: (data: string) => {
				const s = selected();
				if (data === "p") {
					if (s) preview(s);
					return;
				}
				if (data === "d") {
					if (s?.owned) done({ type: "delete", skill: s });
					return;
				}
				list.handleInput(data);
				refresh();
				tui.requestRender();
			},
		};
	});
}

export default function (pi: ExtensionAPI) {
	let previewBlock: string | undefined;
	let previewing = false;

	const rex = (args: string[]) => pi.exec("rex", args, { timeout: 5000 });

	const closePreview = async () => {
		if (previewBlock) await rex(["block", "close", previewBlock]).catch(() => {});
		previewBlock = undefined;
	};

	const openPreview = async (ctx: ExtensionCommandContext, skill: Skill) => {
		if (!process.env.REX_BLOCK) return ctx.ui.notify("Not running inside Rex.", "error");
		if (previewing) return;
		previewing = true;
		try {
			await closePreview();
			const split = await rex([
				"split", "-b", process.env.REX_BLOCK, "--split", "right", "--ratio", "45",
				"--focus=false", "--label", `skill: ${skill.name}`, "--json", "--", "mdd", skill.path,
			]);
			if (split.code !== 0) throw new Error(split.stderr.trim() || "rex split failed");
			previewBlock = JSON.parse(split.stdout).block_ids?.[0];
			if (!previewBlock) throw new Error("rex split returned no block id");
		} catch (e) {
			ctx.ui.notify(`Couldn't preview ${skill.name}: ${e instanceof Error ? e.message : e}`, "error");
		} finally {
			previewing = false;
		}
	};

	pi.on("session_shutdown", closePreview);

	pi.registerCommand("skillmanager", {
		description: "List skills, preview or open them in your editor, delete the ones you own",
		handler: async (_args, ctx) => {
			if (ctx.mode !== "tui") return;
			let skills = loadSkills(pi);
			let index = 0;
			let changed = false;

			while (skills.length > 0) {
				const action = await show(ctx, skills, index, (s) => void openPreview(ctx, s));
				if (!action) break;
				const { skill } = action;
				index = skills.indexOf(skill);
				if (action.type === "open") {
					const before = modified(skill.path);
					const error = await openInEditor(ctx, skill.path);
					if (error) ctx.ui.notify(`Couldn't open ${skill.name}: ${error}`, "error");
					if (modified(skill.path) !== before) changed = true;
					continue;
				}

				const target = deleteTarget(skill, skills, ctx.cwd);
				if (!(await ctx.ui.confirm(`Delete skill "${skill.name}"?`, `Moves to Trash: ${tilde(target)}`))) continue;
				const result = await pi.exec("trash", [target], { timeout: 10_000 });
				if (result.code !== 0) {
					ctx.ui.notify(`Couldn't delete ${skill.name}: ${result.stderr.trim() || "trash failed"}`, "error");
					continue;
				}
				ctx.ui.notify(`Moved ${skill.name} to Trash`, "info");
				skills = skills.filter((s) => s !== skill);
				index = Math.min(index, skills.length - 1);
				changed = true;
			}

			if (skills.length === 0) ctx.ui.notify("No skills installed.", "info");
			if (!changed) return;
			// pi keeps offering the old version of a skill to the model until it reloads
			if (ctx.isIdle()) await ctx.reload();
			else ctx.ui.notify("Run /reload once the agent is done to apply your skill changes.", "info");
		},
	});
}

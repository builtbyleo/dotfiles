-- Rex config. Reload with `ctrl+a r` or `rex config reload`.
-- See what loaded: `rex keymap`. List app actions: `rex -C <client> actions`.
--
-- A key's bindings form a stack: the app runs the newest one it can perform and
-- falls back to older ones. If none can run, the key goes to the terminal.

-- Prefix ---------------------------------------------------------------------
-- ctrl+a starts a sequence; press it twice to send a real ctrl+a to the shell.
rex.bind("ctrl+a>ctrl+a", "pane.send_key", { key = "ctrl+a" })
rex.bind("ctrl+a>r", "client.config.reload")

-- Tabs (tmux "windows") ------------------------------------------------------
rex.bind("ctrl+a>c", "client.tab.new")
rex.bind("ctrl+a>shift+x", "client.tab.close") -- X
rex.bind("ctrl+a>,", "client.tab.rename")
rex.bind("ctrl+a>left", "client.tab.move.backward")
rex.bind("ctrl+a>right", "client.tab.move.forward")
for i = 1, 9 do
	rex.bind("ctrl+a>" .. i, "client.tab.goto", { index = i })
end

-- n/p wrap around. One action computes the target tab itself, so there's a
-- single binding per key and nothing falls through to the shell.
rex.action({
	name = "tab_cycle",
	title = "Cycle Tabs (wrapping)",
	args = { step = "number" },
	run = function(_, args)
		local view, err = rex.session.view({})
		if view == nil then
			error(err, 0)
		end
		local n = #view.windows
		if n <= 1 then
			return
		end
		local cur = 1
		for i, w in ipairs(view.windows) do
			if w.window_id == view.active_window_id then
				cur = i
				break
			end
		end
		rex.client.queue("client.tab.goto", { index = (cur - 1 + args.step) % n + 1 })
	end,
})
rex.bind("ctrl+a>n", "tab_cycle", { step = 1 })
rex.bind("ctrl+a>p", "tab_cycle", { step = -1 })

-- Sessions -------------------------------------------------------------------
rex.bind("ctrl+a>s", "session.switch") -- picker
rex.bind("ctrl+a>shift+s", "session.new") -- S
rex.bind("ctrl+a>shift+4", "session.rename") -- $
rex.bind("ctrl+a>shift+9", "session.previous") -- (
rex.bind("ctrl+a>shift+0", "session.next") -- )

-- Panes & splits -------------------------------------------------------------
-- Focus is ctrl+h/j/k/l via rex-navigator (bottom of file), shared with nvim.
rex.bind("ctrl+a>shift+\\", "pane.split", { direction = "right" }) -- |
rex.bind("ctrl+a>-", "pane.split", { direction = "down" })
rex.bind("ctrl+a>enter", "pane.split.auto") -- best fit, same as cmd+enter
rex.bind("ctrl+a>x", "pane.close")
rex.bind("ctrl+a>m", "pane.zoom")
rex.bind("ctrl+a>=", "pane.balance")
rex.bind("ctrl+a>shift+1", "pane.move_to_new_tab") -- !
rex.bind("ctrl+a>shift+[", "pane.move.left") -- {
rex.bind("ctrl+a>shift+]", "pane.move.right") -- }

-- Resize mode ----------------------------------------------------------------
-- ctrl+a h/j/k/l resizes once and enters resize mode, so further h/j/k/l keep
-- resizing (like tmux `bind -r`). enter or escape leaves.
rex.action({
	name = "resize_start",
	title = "Resize Pane (enter resize mode)",
	args = { direction = "string" },
	run = function(_, args)
		rex.client.queue("pane.resize", { direction = args.direction, amount = 5 })
		rex.client.queue("client.mode.enter", { name = "resize" })
	end,
})

rex.mode("resize", { exclusive = true })
for key, dir in pairs({ h = "left", j = "down", k = "up", l = "right" }) do
	rex.bind("ctrl+a>" .. key, "resize_start", { direction = dir })
	rex.bind("resize/" .. key, "pane.resize", { direction = dir, amount = 5 })
	rex.bind("resize/shift+" .. key, "pane.resize", { direction = dir, amount = 15 })
end
rex.bind("resize/=", "pane.balance")
rex.bind("resize/enter", "client.mode.exit") -- escape already leaves any mode

-- Copy mode ------------------------------------------------------------------
rex.bind("ctrl+a>y", "pane.copy_mode.enter")

-- Extras ---------------------------------------------------------------------
rex.bind("ctrl+a>a", "client.sidebar.activity.toggle") -- also cmd+.
rex.bind("ctrl+a>/", "client.find.open")

-- Plugins --------------------------------------------------------------------
local data = os.getenv("XDG_DATA_HOME") or (os.getenv("HOME") .. "/.local/share")
local plugin = data .. "/nvim/lazy/rex-navigator.nvim"
local ok, err = pcall(function()
	dofile(plugin .. "/rex/navigator.lua").setup()
end)
if not ok then
	rex.log("warn", "rex-navigator not loaded: " .. tostring(err))
end

local SHELL = "com.superlogical.terminal.shell"

-- Working directory of the focused pane. The terminal's `pwd` is only set if
-- the shell reports it (OSC 7), so fall back to the foreground process's cwd.
local function focused_pwd(ctx)
	local args = { session_id = ctx.session_id, block_id = ctx.block_id }
	local pwd = rex.block.call("com.superlogical.terminal", "pwd", args)
	if type(pwd) == "table" and pwd.pwd and pwd.pwd ~= "" then
		return pwd.pwd
	end
	local proc = rex.block.call("com.superlogical.terminal", "process", args)
	if type(proc) == "table" then
		if proc.foreground and proc.foreground.cwd then
			return proc.foreground.cwd
		end
		if proc.ancestors and proc.ancestors[1] then
			return proc.ancestors[1].cwd
		end
	end
	return nil
end

-- Open a floating pane in the focused pane's directory. command = nil runs a shell.
local function open_float(ctx, bounds, command)
	local _, err = rex.session.new_layer({
		bounds = bounds,
		focus = true,
		layout = rex.layout.block({
			flavor = SHELL,
			options = { command = command, cwd = focused_pwd(ctx) },
		}),
	})
	if err ~= nil then
		error(err, 0)
	end
end

rex.action({
	name = "lazygit_float",
	title = "Open Lazygit in Floating Pane",
	keywords = "git",
	run = function(ctx)
		open_float(ctx, { 0.05, 0.05, 0.9, 0.9 }, { "lazygit" })
	end,
})
rex.bind("ctrl+a>g", "lazygit_float")

rex.action({
	name = "scratch_float",
	title = "Open Scratch Terminal in Floating Pane",
	keywords = "shell terminal popup",
	run = function(ctx)
		open_float(ctx, { 0.1, 0.1, 0.8, 0.8 })
	end,
})
rex.bind("ctrl+a>t", "scratch_float")

-- Amber (brew: amber-rex) manages GitHub plugins, pinned in amber-lock.json.
-- After adding one: `rex config reload && amber install`. Update: `amber update`.
local amber_root = data .. "/rex/plugins"
local amber = dofile("/opt/homebrew/opt/amber-rex/libexec/amber.lua")
amber.setup({
	root = amber_root,
	plugins = {
		{
			"xeind/rex-fingers",
			build = "go build -o bin/rex-fingers .",
			opts = {
				binary = amber_root .. "/xeind/rex-fingers/bin/rex-fingers",
				key = "ctrl+a>f",
				window_key = "ctrl+a>shift+f",
				-- qwerty hint letters minus "a": ctrl+hint opens a match, and ctrl+a is the prefix.
				alphabet = "sdfwerzxvjkluopghtyb",
			},
		},
		-- Worktrees via worktrunk (`wt`). Needs Rex → Settings → Rex Server → Remote Control.
		{ "haxybaxy/rex-worktrunk", opts = { base = "@", group = "current-tab", picker = "native" } },
	},
})
rex.bind("ctrl+a>shift+a", "amber") -- A: plugin window in a float
rex.bind("ctrl+a>w", "worktree") -- switch / create
rex.bind("ctrl+a>shift+w", "worktree_remove") -- W

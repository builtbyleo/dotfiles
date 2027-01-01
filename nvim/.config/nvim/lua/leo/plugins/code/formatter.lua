return {
	"stevearc/conform.nvim",
	event = "BufWritePre",
	cmd = "ConformInfo",
	config = function()
		local conform = require("conform")
		conform.setup({
			formatters_by_ft = {
				javascript = { "biome", "oxfmt", stop_after_first = true },
				typescript = { "biome", "oxfmt", stop_after_first = true },
				javascriptreact = { "biome", "oxfmt", stop_after_first = true },
				typescriptreact = { "biome", "oxfmt", stop_after_first = true },
				svelte = { "oxfmt" },
				css = { "oxfmt" },
				html = { "oxfmt" },
				json = { "oxfmt" },
				jsonc = { "oxfmt_jsonc" },
				yaml = { "oxfmt" },
				lua = { "stylua" },
				python = { "ruff" },
				solidity = { "forge_fmt" },
				astro = { "oxfmt" },
				sh = { "shfmt" },
				zsh = { "shfmt" },
				markdown = { "oxfmt" },
				rust = { "rustfmt" },
			},
			formatters = {
				biome = { require_cwd = true },
				oxfmt_jsonc = {
					inherit = "oxfmt",
					prepend_args = function(self, ctx)
						if self.cwd and self.cwd(self, ctx) then
							return {}
						end
						return { "--config", vim.fn.stdpath("config") .. "/oxfmt-jsonc.json" }
					end,
				},
				rustfmt = {
					command = vim.fn.expand("~/.cargo/bin/rustfmt"),
					prepend_args = { "+nightly" },
				},
			},
			format_on_save = function()
				if vim.g.autoformat == false then
					return
				end
				return {
					timeout_ms = 1000,
					lsp_format = "fallback",
				}
			end,
		})
	end,
	keys = {
		{
			"<leader>uf",
			function()
				vim.g.autoformat = not (vim.g.autoformat ~= false)
				vim.notify("Format on save " .. (vim.g.autoformat and "enabled" or "disabled"))
			end,
			desc = "Toggle Format on Save",
		},
	},
}

return {
	"gbprod/substitute.nvim",
	opts = {
		-- animate with tiny-glimmer instead of the built-in highlight; required on
		-- use so glimmer stays lazy-loaded
		on_substitute = function(param)
			require("tiny-glimmer.support.substitute").substitute_cb(param)
		end,
		highlight_substituted_text = { enabled = false },
		range = {
			prefix = "r",
		},
	},
	config = function(_, opts)
		require("substitute").setup(opts)
		vim.keymap.set("n", "r", require("substitute").operator, { noremap = true })
		vim.keymap.set("n", "rr", require("substitute").line, { noremap = true })
		vim.keymap.set("n", "R", require("substitute").eol, { noremap = true })
		vim.keymap.set("x", "r", require("substitute").visual, { noremap = true })
	end,
}

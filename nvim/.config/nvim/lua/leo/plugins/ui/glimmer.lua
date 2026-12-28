return {
	"rachartier/tiny-glimmer.nvim",
	event = "VeryLazy",
	opts = {
		overwrite = {
			undo = {
				enabled = true,
			},
			redo = {
				enabled = true,
			},
		},
		-- needs on_substitute in code/substitute.lua
		support = {
			substitute = {
				enabled = true,
			},
		},
	},
}

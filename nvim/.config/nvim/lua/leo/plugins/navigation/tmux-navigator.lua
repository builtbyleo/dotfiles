return {
	{
		"baggiponte/rex-navigator.nvim",
		main = "rex-navigator",
		lazy = false,
		opts = {},
	},
	{
		"christoomey/vim-tmux-navigator",
		-- Only inside tmux; otherwise it overrides rex-navigator's <C-hjkl> maps.
		enabled = vim.env.TMUX ~= nil and vim.env.TMUX ~= "",
	},
}

# ~~~~~~~~~~~ Environment Variables ~~~~~~~~~~~
export EDITOR=nvim
export VISUAL=nvim
export ZVM_SYSTEM_CLIPBOARD_ENABLED=true

export SCRIPTS="$HOME/scripts"
export FOUNDRY="$HOME/.foundry/bin"
export XDG_CACHE_HOME="$HOME/.cache"
export HOMEBREW_PREFIX="/opt/homebrew"

# cached `eval "$(tool init zsh)"` (see zsh/smartcache.zsh)
source ~/dotfiles/zsh/zsh/smartcache.zsh

# file colours for eza + completion menus; 'ansi' follows the terminal palette (carvion)
_vivid_init() { print -r -- "export LS_COLORS=${(q)$(vivid generate ansi)}"; }
(($+commands[vivid])) && smartcache eval _vivid_init

# ~~~~~~~~~~~ History + Options ~~~~~~~~~~~

HISTSIZE=100000
SAVEHIST=100000
setopt hist_ignore_all_dups hist_ignore_space share_history extended_history
setopt interactive_comments no_beep

# ~~~~~~~~~~~ Path Configuration ~~~~~~~~~~~

# executables
path=(
    $HOME/.local/share/mise/shims
    $HOMEBREW_PREFIX/opt/ffmpeg-full/bin
    $HOMEBREW_PREFIX/bin
    $HOMEBREW_PREFIX/sbin
    $path
    $FOUNDRY
    $HOME/bin
    $HOME/.local/bin
    $SCRIPTS
    "$HOME/Library/Application Support/carapace/bin"
)

# Remove duplicates + non-existent dirs
typeset -U path
path=($^path(N-/))

export PATH

# needed for completions + pure prompt
fpath=(
    $HOME/.zsh/completions
    $HOMEBREW_PREFIX/share/zsh/site-functions
    $HOMEBREW_PREFIX/share/zsh-completions
    $fpath
)

# ~~~~~~~~~~~ Aliases ~~~~~~~~~~~

alias ls="eza --color=auto --long --git --no-filesize --all --icons=auto --no-time --no-user --no-permissions --group-directories-first"
alias gl="git log --oneline --color=always | fzf --ansi --preview 'git show --color=always {1}'"
alias s="exec zsh"
alias c="clear"
alias v="nvim"
alias t="tmux"
# bare `amber` in a Rex pane opens its window in a float; subcommands run inline
amber() {
    if (($# == 0)) && [[ -n $REX_BLOCK ]]; then
        rex do amber >/dev/null
    else
        command amber "$@"
    fi
}

# ~~~~~~~~~~~ Completion ~~~~~~~~~~~

# case-insensitive matching ("doc" -> "Documents")
zstyle ':completion:*' matcher-list 'm:{a-z}={A-Za-z}'
# menu handled by fzf-tab
zstyle ':completion:*' menu no
zstyle ':completion:*' list-colors "${(s.:.)LS_COLORS}"
zstyle ':fzf-tab:complete:cd:*' fzf-preview 'eza -1 --color=always --icons=always $realpath'

# use the cached dump unless a completion dir changed since it was written
# (e.g. brew install / gen-completions added a file), then rebuild it
autoload -Uz compinit
_zcompdump="${ZDOTDIR:-$HOME}/.zcompdump"
_stale_fpath=($^fpath(N-/e:'[[ $REPLY -nt $_zcompdump ]]':))
if [[ -f $_zcompdump ]] && ((! $#_stale_fpath)); then
    compinit -C -d $_zcompdump
else
    rm -f $_zcompdump
    compinit -d $_zcompdump
fi
unset _zcompdump _stale_fpath

# carapace: multi-shell completions (must come after compinit, before fzf-tab)
export CARAPACE_BRIDGES='zsh,fish,bash,inshellisense'
# its PATH line depends on the current $PATH (would churn the cache); path is
# handled above instead
_carapace_init() { carapace _carapace | grep -v 'carapace/bin:\$PATH'; }
smartcache eval _carapace_init
# Register the custom spec even when smartcache predates it.
compdef _carapace_completer cr

# ~~~~~~~~~~~ Sourcing and Plugins ~~~~~~~~~~~

# fzf
smartcache eval fzf --zsh

export FZF_CTRL_T_COMMAND='fd --type f --hidden --exclude .git'
export FZF_CTRL_T_OPTS="--preview 'bat --color=always --style=numbers {} 2>/dev/null || cat {}'"

# fzf completions
source $HOMEBREW_PREFIX/opt/fzf-tab/share/fzf-tab/fzf-tab.zsh

# atuin
zvm_after_init_commands+=(
    'smartcache eval atuin init zsh'
)

# vim mode
# p/P paste from the system clipboard (the "+ register), unless another register
# is named, e.g. "ap. Yanks already go there via ZVM_SYSTEM_CLIPBOARD_ENABLED.
clip_put_after() {
    : ${ZVM_REGISTER:=+}
    zvm_vi_put_after
}
clip_put_before() {
    : ${ZVM_REGISTER:=+}
    zvm_vi_put_before
}
clip_replace_selection() {
    : ${ZVM_REGISTER:=+}
    zvm_vi_replace_selection
}
_clip_put_bindings() {
    local w
    for w in clip_put_after clip_put_before clip_replace_selection; do
        zvm_define_widget $w
    done
    zvm_bindkey vicmd 'p' clip_put_after
    zvm_bindkey vicmd 'P' clip_put_before
    zvm_bindkey visual 'p' clip_replace_selection
    zvm_bindkey visual 'P' clip_replace_selection
}
zvm_after_lazy_keybindings_commands+=(_clip_put_bindings)
source $HOMEBREW_PREFIX/opt/zsh-vi-mode/share/zsh-vi-mode/zsh-vi-mode.plugin.zsh

# zoxide
smartcache eval zoxide init zsh --cmd cd

# pure prompt
source ~/dotfiles/zsh/zsh/prompt.zsh

# autosuggestions
source $HOMEBREW_PREFIX/share/zsh-autosuggestions/zsh-autosuggestions.zsh

# colour syntax highlights
smartcache eval $HOMEBREW_PREFIX/bin/zsh-patina activate

# worktrunk
(($+commands[wt])) && smartcache eval wt config shell init zsh

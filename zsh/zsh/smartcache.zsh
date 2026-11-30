# smartcache: cache the output of `eval "$(tool init zsh)"`-style commands so
# shell startup doesn't spawn a process per tool. The cache is sourced
# immediately and refreshed in the background; changes apply next launch.
#
#   smartcache eval <cmd...>   instead of   eval "$(<cmd...>)"
#   smartcache comp <cmd...>   for commands that print a completion function
#
# Refresh: automatic. Every launch re-runs the commands in the background and
# rewrites any cache whose output changed (prints "smartcache: ... updated").
# Force:   rm -rf ~/.cache/zsh-smartcache   (or `zupdate`)
# Bypass:  ZSH_SMARTCACHE_DISABLE=1 zsh      (A/B test if something seems off)

ZSH_SMARTCACHE_DIR=${ZSH_SMARTCACHE_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/zsh-smartcache}

_smartcache-eval() {
    local cache=$ZSH_SMARTCACHE_DIR/eval-$1; shift
    if [[ ! -f $cache ]] {
        local output=$("$@")
        eval $output
        {
            printf '%s' $output >| $cache
            zcompile $cache
        } &!
    } else {
        source $cache
        {
            local output=$("$@")
            [[ $output == "$(<$cache)" ]] && return
            printf '%s' $output >| $cache
            zcompile $cache
            print "smartcache: '$@' updated (takes effect next launch)"
        } &!
    }
}

_smartcache-comp() {
    local cache=$ZSH_SMARTCACHE_DIR/_$1; shift
    if [[ ! -f $cache ]] {
        "$@" >| $cache
    } else {
        {
            local output=$("$@")
            [[ $output == "$(<$cache)" ]] && return
            printf '%s' $output >| $cache
            print "smartcache: '$@' updated (takes effect next launch)"
        } &!
    }
    # fpath is set unique by default so it's OK to append multiple times.
    fpath+=($ZSH_SMARTCACHE_DIR)
}

# Cache key: <name>-<FNV-1a hash of the args>. Sets REPLY.
_smartcache-key() {
    emulate -LR zsh -o extended_glob

    # Doing these lately as users might change settings after plugin loading.
    [[ -d $ZSH_SMARTCACHE_DIR ]] || mkdir -p $ZSH_SMARTCACHE_DIR

    local -i hash=2166136261
    local c
    for c in ${(s::)@:2}; (( hash = ((hash ^ #c) * 16777619) & 0xffffffff ))
    REPLY=${1:t}-$(([##16]hash))
}

# The emulate/err_return scope stays inside _smartcache-key: the cached script
# must run with the user's options (and any setopt it does must persist),
# and one failing line in it mustn't abort before the cache is written.
smartcache() {
    if [[ -n $ZSH_SMARTCACHE_DISABLE ]] {
        [[ $1 == eval ]] && eval "$("${@:2}")"
        return
    }
    local REPLY
    _smartcache-key "${@:2}"
    _smartcache-$1 $REPLY "${@:2}"
}

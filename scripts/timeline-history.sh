#!/usr/bin/env bash
# Exchange just the cumulative timeline with a separate, data-only Git branch.
set -euo pipefail
ref=refs/heads/timeline-history
file=data/history.jsonl

case "$1" in
  restore)
    # A failed request must never be treated as an empty first run.
    parent=$(git ls-remote origin "$ref" | cut -f1)
    if [[ -n "$parent" ]]; then
      git fetch --depth=1 origin "$parent"
      mkdir -p data
      git show "$parent:history.jsonl" > "$file.tmp"
      mv "$file.tmp" "$file"
    fi
    echo "parent=$parent" >> "$GITHUB_OUTPUT"
    ;;
  save)
    # Use the exact parent read by the build. A concurrent update then makes
    # this a non-fast-forward push, which Git rejects. Never force it.
    test -s "$file"
    parents=()
    if [[ -n "$PARENT" ]]; then
      git fetch --depth=1 origin "$PARENT"
      parents=(-p "$PARENT")
    fi
    blob=$(git hash-object -w "$file")
    tree=$(printf '100644 blob %s\thistory.jsonl\n' "$blob" | git mktree)
    commit=$(git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
      commit-tree "$tree" "${parents[@]}" -m "Timeline snapshot for $GITHUB_SHA")
    git push origin "$commit:$ref"
    ;;
  *) exit 1 ;;
esac

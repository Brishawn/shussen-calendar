#!/bin/bash
# 前回の結果を取り出し、読み直して、data ブランチに置く
set -e
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
if git fetch --depth 1 origin data; then git worktree add -B data ../data origin/data
else git worktree add --detach ../data; (cd ../data && git checkout --orphan data && git rm -rfq .); fi
# 時間指定の実行は遅れたり抜けたりするので、1時間に2回起きて、前回から2時間半たっていれば読む
if [ "$GITHUB_EVENT_NAME" = "schedule" ] && [ -f ../data/model.json ]; then
  age=$(( $(date +%s) - $(node -p 'JSON.parse(require("fs").readFileSync("../data/model.json")).at/1000|0') ))
  if [ "$age" -lt 9000 ]; then echo "前回から${age}秒。まだ読まない"; exit 0; fi
fi
echo "ran=1" >> "$GITHUB_OUTPUT"; echo "at=$(date +%s)" >> "$GITHUB_OUTPUT"
node tools/collect.mjs ../data/boats.json ../data/boats.json
cd ../data
git add boats.json model.json
git commit -qm "予約と釣果を更新"
git push origin data

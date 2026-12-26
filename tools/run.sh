#!/bin/bash
# 前回の結果を取り出し、読み直して、data ブランチに置く
set -e
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
if git fetch --depth 1 origin data; then git worktree add -B data ../data origin/data
else git worktree add --detach ../data; (cd ../data && git checkout --orphan data && git rm -rfq .); fi
node tools/collect.mjs ../data/boats.json ../data/boats.json
cd ../data
git add boats.json model.json
git commit -qm "予約と釣果を更新"
git push origin data

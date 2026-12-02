#!/usr/bin/env bash
# 把作业推到 GitHub 仓库（macOS 自带 git，双击不行，用终端跑：bash push-to-github.sh）
# 用法：在「工程心理学学习智能体」目录下执行
#   bash push-to-github.sh
# 第一次会要求输入用户名和 Personal Access Token（不是登录密码，GitHub 早已不支持密码推送）。

set -euo pipefail

REPO="https://github.com/BNU-EngPsy-Fall26/WANG-XINGRUI-202411998069-hw3.git"
BRANCH="main"

echo "① 检查是否在正确的目录…"
if [ ! -f index.html ] || [ ! -f agent.js ]; then
  echo "✗ 请先 cd 到「工程心理学学习智能体」目录再运行（当前目录没有 index.html）"
  exit 1
fi

echo "② 设置提交身份（只需一次，已设置可跳过）"
git config user.name  >/dev/null 2>&1 || git config user.name  "WANG-XINGRUI"
git config user.email >/dev/null 2>&1 || git config user.email "202411998069@bnu.edu.cn"

echo "③ 关联远程仓库"
if git remote | grep -q '^origin$'; then
  git remote set-url origin "$REPO"
else
  git remote add origin "$REPO"
fi

echo "④ 拉一下远端（如果仓库里已经有 README 之类的初始提交，先合并进来）"
git fetch origin "$BRANCH" || echo "  （远端还没有 $BRANCH 分支，直接推）"
if git rev-parse --verify "origin/$BRANCH" >/dev/null 2>&1; then
  git merge --allow-unrelated-histories --no-edit "origin/$BRANCH" || true
fi

echo "⑤ 推送"
git push -u origin "$BRANCH"

echo
echo "✓ 推送完成。接下来去网页点两下，把 Pages 打开："
echo "  https://github.com/BNU-EngPsy-Fall26/WANG-XINGRUI-202411998069-hw3/settings/pages"
echo "  Source 选 Deploy from a branch → Branch 选 main → 目录选 /(root) → Save"
echo "  等 1–2 分钟，公开链接是："
echo "  https://bnu-engpsy-fall26.github.io/WANG-XINGRUI-202411998069-hw3/"

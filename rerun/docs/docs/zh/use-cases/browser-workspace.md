---
outline: [2, 3]
description: 在 Olares 上安装 Browser Workspace，通过邮箱验证码登录，并打开带浏览器引擎的首个工作区。
head:
  - - meta
    - name: keywords
      content: "Olares, Browser Workspace, Rerun, Supabase, 邮箱登录, 浏览器引擎"
app_version: "0.1.7"
doc_version: "1.0"
doc_updated: "2026-12-10"
---

# 在 Olares 上打开你的第一个 Browser Workspace 工作区

:::warning
本文档由 AI 自动翻译，仅供参考。涉及关键操作或信息时，请以[英文原文](../../use-cases/browser-workspace.md)为准。
:::

Browser Workspace 基于 Rerun，为 AI 同事提供浏览器和可持久保存的文件。本教程从本机的空 Supabase 项目开始，带你完成首次登录并进入工作区。

## 学习目标

- 安装 Browser Workspace 及其使用的本机数据库和邮件登录服务。
- 通过邮箱验证码登录，进入已连接浏览器引擎的工作区。

## 准备登录邮件

准备一台 **amd64** 架构的 Olares 设备，并为当前 Olares 用户配置 SMTP。Browser Workspace 通过这个发件服务发送验证码，Supabase 保留自己的邮件模板。

使用同一用户已安装的市场版 **Supabase**（0.0.15 或更高版本）。首次初始化时请使用空项目，已有 Browser Workspace 项目可继续使用。避免将含有其他应用数据的 Supabase 项目用于此安装，因为上游迁移会在公共 schema、认证和存储中创建对象。

## 安装并登录

1. 管理员在**应用市场**选择 **Browser Workspace**，点击**安装**。把同一项目的 **anon** key 填入 `SUPABASE_PUBLISHABLE_KEY`，把 **service_role** key 填入 `SUPABASE_SECRET_KEY`（仅服务端）。只需在安装时填写一次。应用会读取本机 Supabase 地址并初始化数据库。等待应用开始运行。
2. 从 Olares 桌面打开 **Browser Workspace**。登录页显示上游应用名 Rerun。输入邮箱地址，点击 **Continue with email**。
3. 打开登录邮件，在刚才的页面输入六位验证码。如果没有收到邮件，检查垃圾邮件文件夹，并确认 Olares 用户的发件配置正常。

## 进入工作区

按欢迎页面的提示操作。第一个工作区自带一个浏览器引擎。引擎就绪后即可进入工作区，全新安装时默认名称为 **My workspace**。关闭标签页后，再从 Olares 桌面打开应用即可回到原工作区。

让 AI 同事执行任务前，先连接模型提供商。账号和工作区记录保存在 Supabase 中，工作区文件保存在浏览器引擎的应用数据中。迁移或备份时，请保留两个应用的数据以及 Rerun 的应用密钥。

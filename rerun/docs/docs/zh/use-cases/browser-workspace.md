---
outline: [2, 3]
description: 在 Olares 上安装 Browser Workspace，通过邮箱验证码登录，并打开带浏览器引擎的首个工作区。
head:
  - - meta
    - name: keywords
      content: "Olares, Browser Workspace, Rerun, Supabase, 邮箱登录, 浏览器引擎"
app_version: "0.1.5"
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

准备一台 **amd64** 架构的 Olares 设备和一个能正常收信的邮箱。在安装 Supabase 之前，为当前 Olares 用户配置邮件发送服务（SMTP）。Supabase 会使用这项配置发送登录验证码。

用同一 Olares 用户在**应用市场**中安装 **Supabase** 0.0.20 或更高版本，等待应用启动。请为 Browser Workspace 准备专用实例。首次启动时，Browser Workspace 会在其中创建数据表和存储桶。

## 安装并登录

1. 在**应用市场**中打开 **Browser Workspace**，点击**安装**，等待应用开始运行。安装过程中会自动连接本机 Supabase 并初始化数据库。
2. 从 Olares 桌面打开 **Browser Workspace**。登录页显示上游应用名 Rerun。输入邮箱地址，点击 **Continue with email**。
3. 打开登录邮件，在刚才的页面输入六位验证码。如果没有收到邮件，检查垃圾邮件文件夹，并确认 Supabase 使用的发件配置正常。

## 进入工作区

按欢迎页面的提示操作。第一个工作区自带一个浏览器引擎。引擎就绪后即可进入工作区，全新安装时默认名称为 **My workspace**。关闭标签页后，再从 Olares 桌面打开应用即可回到原工作区。

让 AI 同事执行任务前，先连接模型提供商。账号和工作区记录保存在 Supabase 中，工作区文件保存在浏览器引擎的应用数据中。迁移或备份时，请保留两个应用的数据以及 Rerun 的应用密钥。

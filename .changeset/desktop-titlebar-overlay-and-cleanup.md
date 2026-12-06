---
"@weekly-git-report/desktop": patch
---

修复 Windows 无边框标题栏右上角窗口关闭按钮与右侧抽屉（添加/编辑仓库、批量导入仓库、窄窗口侧边栏）关闭按钮重叠的问题，并将全部 Sheet、Dialog、AlertDialog、Popover、Select、DropdownMenu、Tooltip 与顶部加载进度条统一对齐到 36px 标题栏下方安全区；移除报告库中未生效的“包含历史版本”筛选项，并将报告回收站、诊断与 AI/飞书状态逻辑下沉至共享核心层复用。

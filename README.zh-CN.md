# LoopQuench

AI 助手跑了很久，究竟在哪一步开始重复工作？

[打开在线工作台](https://voidaim.github.io/loopquench/) · [下载离线版](https://github.com/VoidAim/loopquench/releases/latest/download/loopquench.html) · [调研数据](docs/research/README.md) · [评测方法](docs/benchmark.md) · [English](README.md)

## 三分钟核验

1. 进入“结算模块循环”，点击第 12 次调用处的“重复序列”。核对第 7、9、11 次调用的参数与结果。打开“重复热点”看哪些返回内容出现次数最多。
2. 切换到公开轨迹 #15420。连续向上滚动，命令没变，读到的内容却不同。只比命令会报警，默认规则不会。
3. 切换到 #76207。第 15 至 144 次调用得到相同结果，任务最终仍然解决了。重复需要人判断。
4. 拖入自己的记录。在“对比”中比较两次尝试，在“规则实验”中修改重复次数或调用预算。检查“接续任务”的英文草稿，自己补充目标、已验证结果和下一步，再决定要不要交给另一个助手。

支持 Codex、Claude Code、OpenCode、SWE-agent 的部分导出格式和自定义事件。每个文件上限 32 MiB，解析能力见[格式说明](docs/formats.md)。原始内容默认留在当前标签页。只有主动选择保存，才在浏览器中以未加密方式保存。敏感记录建议使用下载的离线 HTML。没有模型密钥也能使用。

## 本地运行

需要 Node.js 22 或更高版本。命令行不依赖第三方运行库。

```sh
git clone https://github.com/VoidAim/loopquench.git
cd loopquench
node bin/loopquench.mjs demo
node bin/loopquench.mjs compare examples/reads.jsonl examples/progress.jsonl
node tools/rehearse.mjs
```

下载[发行包](https://github.com/VoidAim/loopquench/releases/latest)后可用 `npm install -g ./loopquench-0.1.1.tgz` 安装。运行 `loopquench watch 文件名.jsonl` 跟踪新增完整行。监视模式不会终止任何进程。控制自己编写的 Agent 可使用 [ReadGuard](README.md#intervene-inside-an-agent)。Claude Code 用户可按[文档](docs/guard.md)单独选择是否启用读取拦截。

## 实测边界

1,000 条独立留出的历史轨迹来自 86 个问题。只按命令比较时标记了 103 条，其中 9 条最终成功。同时核对返回内容时标记了 55 条，其中 1 条最终成功。更严格的规则也漏掉了 40 条最终失败的轨迹中的重复信号。这个实验没有标注每次重复是否合理，不能给出线上误报率、节省金额或成功率提升。

另有脚本进行实际文件读取。无保护时读 12 次，开启保护时第 4 次被拒绝，内容持续改变时全部 12 次放行。这是受控对照。尚未通过真实付费会话测试。Claude 日志可能延迟，匹配不到当前待执行操作时不会拦截。

[核对数据与限制](docs/benchmark.md) · [安全与隐私](SECURITY.md) · [参与项目](CONTRIBUTING.md)

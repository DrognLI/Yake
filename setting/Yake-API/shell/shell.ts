// 工具：shell。在工作区执行命令，返回退出码与合并输出。
// 语义参照 opencode 的 shell：不因非零退出码报错，把结果交给模型判断。

import { spawn } from "node:child_process"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"

const MAX_OUTPUT = 200_000
const MAX_TIMEOUT = 120

type ShellInput = { command: string; timeout?: number }

function readInput(input: unknown): ShellInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  if (typeof record.command !== "string" || !record.command.trim()) throw new Error("command 必须是非空字符串")
  const timeout = typeof record.timeout === "number" ? record.timeout : 120
  return { command: record.command, timeout: Math.min(Math.max(1, timeout), MAX_TIMEOUT) }
}

export const shellTool: ToolDefinition = {
  name: "shell",
  description:
    "Execute a shell command in the workspace. Returns the exit code plus combined stdout/stderr. Use for running tools, tests, adb/frida/jadx, grep/find, and scripts. Non-zero exit is reported, not thrown.",
  parameters: {
    type: "object",
    properties: {
      command: { type: "string", description: "要执行的 shell 命令" },
      timeout: { type: "number", description: `超时秒数，1-${MAX_TIMEOUT}，默认 120` },
    },
    required: ["command"],
    additionalProperties: false,
  },

  execute(rawInput, context) {
    const input = readInput(rawInput)

    return new Promise((resolve, reject) => {
      const child = spawn(input.command, {
        shell: true,
        cwd: context.workspace,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      })

      let stdout = ""
      let stderr = ""
      let truncated = false
      let timedOut = false

      const append = (current: string, chunk: Buffer): string => {
        if (current.length >= MAX_OUTPUT) {
          truncated = true
          return current
        }
        const next = current + chunk.toString("utf8")
        if (next.length > MAX_OUTPUT) {
          truncated = true
          return next.slice(0, MAX_OUTPUT)
        }
        return next
      }

      child.stdout.on("data", (chunk: Buffer) => {
        stdout = append(stdout, chunk)
      })
      child.stderr.on("data", (chunk: Buffer) => {
        stderr = append(stderr, chunk)
      })

      const timer = setTimeout(() => {
        timedOut = true
        child.kill("SIGTERM")
        setTimeout(() => child.kill("SIGKILL"), 2000)
      }, (input.timeout ?? 120) * 1000)

      const abort = () => {
        child.kill("SIGTERM")
        setTimeout(() => child.kill("SIGKILL"), 2000)
      }
      context.signal.addEventListener("abort", abort, { once: true })

      const cleanup = () => {
        clearTimeout(timer)
        context.signal.removeEventListener("abort", abort)
      }

      child.on("error", (error) => {
        cleanup()
        reject(error)
      })

      child.on("close", (code, signal) => {
        cleanup()
        const sections = [`exit ${code ?? signal ?? "unknown"}`]
        if (stdout) sections.push(`[stdout]\n${stdout}`)
        if (stderr) sections.push(`[stderr]\n${stderr}`)
        if (timedOut) sections.push(`[timeout] 超过 ${input.timeout ?? 120}s，进程已终止`)
        if (truncated) sections.push(`[truncated] 输出超过 ${MAX_OUTPUT} 字符`)
        resolve({
          title: input.command.slice(0, 80),
          output: sections.join("\n"),
        })
      })
    })
  },
}

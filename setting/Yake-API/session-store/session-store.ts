// 会话持久化：项目本身不存会话，全部写到工作区的 .Yake/session/ 下。
// 每个会话一个 JSON 文件；空会话不落盘。

import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import type { UiMessage } from "../session/session.ts"

export type StoredSession = {
  version: 1
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: UiMessage[]
}

export type SessionStore = {
  workspace: string
  dir: string
  init: () => Promise<void>
  load: () => Promise<StoredSession[]>
  save: (session: StoredSession) => void
  remove: (id: string) => void
  flush: () => Promise<void>
}

export function createSessionStore(workspace: string): SessionStore {
  const dir = path.join(workspace, ".Yake", "session")
  const textDir = path.join(workspace, ".Yake", "text")
  const pending = new Map<string, StoredSession>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let chain: Promise<void> = Promise.resolve()

  const fileOf = (id: string) => path.join(dir, `${id}.json`)

  const init = async () => {
    await mkdir(dir, { recursive: true })
    await mkdir(textDir, { recursive: true })
  }

  const writeOne = async (data: StoredSession) => {
    if (!data.messages.length) {
      await rm(fileOf(data.id), { force: true })
      return
    }
    await mkdir(dir, { recursive: true })
    const tmp = `${fileOf(data.id)}.tmp`
    await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8")
    await rename(tmp, fileOf(data.id))
  }

  const flush = async () => {
    if (timer) {
      clearTimeout(timer)
      timer = undefined
    }
    const batch = [...pending.values()]
    pending.clear()
    for (const data of batch) chain = chain.then(() => writeOne(data)).catch(() => undefined)
    await chain
  }

  const schedule = () => {
    if (timer) return
    timer = setTimeout(() => {
      timer = undefined
      void flush()
    }, 250)
  }

  return {
    workspace,
    dir,

    init,

    async load() {
      await init()
      const files = (await readdir(dir).catch(() => [] as string[])).filter((name) => name.endsWith(".json"))
      const sessions: StoredSession[] = []
      for (const name of files) {
        try {
          const parsed = JSON.parse(await readFile(path.join(dir, name), "utf8")) as StoredSession
          if (parsed?.id && Array.isArray(parsed.messages)) sessions.push(parsed)
        } catch {
          // 损坏的会话文件直接跳过，不影响启动。
        }
      }
      return sessions.sort((a, b) => b.updatedAt - a.updatedAt)
    },

    save(session) {
      pending.set(session.id, session)
      schedule()
    },

    remove(id) {
      pending.delete(id)
      chain = chain.then(() => rm(fileOf(id), { force: true })).catch(() => undefined)
    },

    flush,
  }
}
